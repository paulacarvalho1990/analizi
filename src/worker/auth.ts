import { Env } from './env'
import { b64encode, json } from './http'

export async function isAdminUser(userId: string, env: Env): Promise<boolean> {
  const key = env.SUPABASE_SERVICE_ROLE_KEY
  if (!env.SUPABASE_URL || !key) return false
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}&select=plan&limit=1`, { headers: { apikey: key, authorization: `Bearer ${key}` } })
  return res.ok && ((await res.json()) as Array<{ plan?: string }>)[0]?.plan === 'admin'
}

export type AuthenticatedUser = { id: string, token: string }

export async function authenticatedUser(request: Request, env: Env): Promise<AuthenticatedUser | null> {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim()
  if (!token || !env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return null
  // Valida o token no Supabase Auth (assinatura, expiração e revogação).
  // Decodificar o JWT sem verificar permitiria forjar o "sub" de outro usuário.
  try {
    const response = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: env.SUPABASE_ANON_KEY, authorization: `Bearer ${token}` } })
    if (!response.ok) {
      console.warn('auth_validation_failed', JSON.stringify({ status: response.status }))
      return null
    }
    const body = await response.json() as { id?: string }
    return body.id ? { id: body.id, token } : null
  } catch {
    return null
  }
}

// Exige sessão válida e vínculo do usuário com o negócio dono do site.
// Retorna a resposta de erro ou null quando o acesso é permitido.
// Acessos já liberados, por isolate, para não repetir 3 a 5 consultas ao Supabase
// a cada chamada do painel. Chave: hash do token + site; vale 60 s.
export const siteAccessCache = new Map<string, number>()
export const SITE_ACCESS_TTL_MS = 60_000

export async function siteAccessKey(token: string, trackerSiteId: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${token}|${trackerSiteId}`))
  return b64encode(new Uint8Array(digest))
}

export async function requireSiteAccess(request: Request, env: Env, trackerSiteId: string): Promise<Response | null> {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return json({ error: 'Autenticação não configurada no servidor.' }, 503)
  const requested = trackerSiteId.toUpperCase()
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim()
  if (!token) return json({ error: 'Sessão inválida.' }, 401)
  const cacheKey = await siteAccessKey(token, requested)
  const now = Date.now()
  if ((siteAccessCache.get(cacheKey) || 0) > now) return null
  const denied = await checkSiteAccess(request, env, requested)
  if (!denied) {
    if (siteAccessCache.size > 1000) siteAccessCache.clear()
    siteAccessCache.set(cacheKey, now + SITE_ACCESS_TTL_MS)
  }
  return denied
}

export async function checkSiteAccess(request: Request, env: Env, requested: string): Promise<Response | null> {
  const user = await authenticatedUser(request, env)
  if (!user) return json({ error: 'Sessão inválida.' }, 401)
  // Passa o id também como fallback: sites antigos têm no D1 um tracker_site_id
  // diferente do gravado no Supabase, ligado pelo supabase_site_id.
  const site = await ownedSite(requested, user, env, requested)
  if (!site) return json({ error: 'Site não encontrado.' }, 404)
  if (site.tracker_site_id.toUpperCase() === requested) return null
  const linked = await env.ANALIZI_EVENTS.batch([env.ANALIZI_EVENTS.prepare('select supabase_site_id from tracker_sites where tracker_site_id = ? and is_active = 1').bind(requested)]) as Array<{ results?: Array<{ supabase_site_id: string }> }>
  return linked[0]?.results?.[0]?.supabase_site_id === site.id ? null : json({ error: 'Site não encontrado.' }, 404)
}

export async function ownedSite(siteId: string, user: AuthenticatedUser, env: Env, trackerSiteId = '', businessId = ''): Promise<{ id: string, tracker_site_id: string } | null> {
  // Nunca registra identificadores, e-mails ou tokens: estes marcadores existem
  // apenas para diagnosticar falhas de vínculo entre o painel e o Supabase.
  const audit = (stage: string, detail: Record<string, boolean | number> = {}) => console.warn('ga4_site_access', JSON.stringify({ stage, ...detail }))
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
    audit('supabase_not_configured')
    return null
  }
  // Sem a service role, as consultas usam o token do próprio usuário para que
  // o RLS do Supabase limite o que ele enxerga (nunca a chave anônima pura).
  const requestHeaders = env.SUPABASE_SERVICE_ROLE_KEY
    ? { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` }
    : { apikey: env.SUPABASE_ANON_KEY, authorization: `Bearer ${user.token}` }
  const encodedSite = encodeURIComponent(siteId)
  // sites.id é uuid: comparar com um identificador ANLZ… faz o PostgREST recusar a consulta inteira (400).
  const siteFilter = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(siteId)
    ? `or=(id.eq.${encodedSite},tracker_site_id.eq.${encodedSite})`
    : `tracker_site_id=eq.${encodedSite}`
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/sites?${siteFilter}&select=id,tracker_site_id,business_id`, { headers: requestHeaders })
  if (!response.ok) {
    audit('site_query_failed', { status: response.status, usingServiceRole: Boolean(env.SUPABASE_SERVICE_ROLE_KEY) })
    return null
  }
  const rows = await response.json() as Array<{ id: string, tracker_site_id: string, business_id: string }>
  audit('site_query_complete', { rows: rows.length, hasTrackerFallback: Boolean(trackerSiteId), hasBusinessFallback: Boolean(businessId) })
  const isMember = async (businessId: string) => {
    const memberResponse = await fetch(`${env.SUPABASE_URL}/rest/v1/business_members?business_id=eq.${encodeURIComponent(businessId)}&user_id=eq.${encodeURIComponent(user.id)}&select=user_id&limit=1`, { headers: requestHeaders })
    if (!memberResponse.ok) {
      audit('membership_query_failed', { status: memberResponse.status })
      return false
    }
    const members = await memberResponse.json() as Array<{ user_id: string }>
    return Boolean(members[0])
  }
  const canAccessBusiness = async (businessId: string) => {
    if (await isMember(businessId)) return true
    const ownerResponse = await fetch(`${env.SUPABASE_URL}/rest/v1/businesses?id=eq.${encodeURIComponent(businessId)}&owner_id=eq.${encodeURIComponent(user.id)}&select=id&limit=1`, { headers: requestHeaders })
    if (!ownerResponse.ok) audit('owner_query_failed', { status: ownerResponse.status })
    return ownerResponse.ok && Boolean((await ownerResponse.json() as Array<{ id: string }>)[0])
  }
  if (rows[0] && await canAccessBusiness(rows[0].business_id)) return { id: rows[0].id, tracker_site_id: rows[0].tracker_site_id }
  if (trackerSiteId) {
    const fallback = await env.ANALIZI_EVENTS.batch([env.ANALIZI_EVENTS.prepare('select supabase_site_id, tracker_site_id from tracker_sites where tracker_site_id = ? and is_active = 1').bind(trackerSiteId)]) as Array<{ results?: Array<{ supabase_site_id: string, tracker_site_id: string }> }>
    const provisioned = fallback[0]?.results?.[0]
    if (provisioned?.supabase_site_id) {
      const verified = await fetch(`${env.SUPABASE_URL}/rest/v1/sites?id=eq.${encodeURIComponent(provisioned.supabase_site_id)}&select=id,tracker_site_id,business_id`, { headers: requestHeaders })
      if (verified.ok) {
        const verifiedRows = await verified.json() as Array<{ id: string, tracker_site_id: string, business_id: string }>
        if (verifiedRows[0] && await canAccessBusiness(verifiedRows[0].business_id)) return { id: verifiedRows[0].id, tracker_site_id: verifiedRows[0].tracker_site_id }
      }
    }
  }
  if (businessId) {
    if (await canAccessBusiness(businessId)) {
      const siteResponse = await fetch(`${env.SUPABASE_URL}/rest/v1/sites?business_id=eq.${encodeURIComponent(businessId)}&is_active=eq.true&select=id,tracker_site_id,business_id&order=created_at.asc&limit=1`, { headers: requestHeaders })
      if (siteResponse.ok) {
        const businessSites = await siteResponse.json() as Array<{ id: string, tracker_site_id: string, business_id: string }>
        if (businessSites[0]) return { id: businessSites[0].id, tracker_site_id: businessSites[0].tracker_site_id }
      }
    }
  }
  audit('access_not_resolved', { initialSiteFound: Boolean(rows[0]) })
  return null
}
