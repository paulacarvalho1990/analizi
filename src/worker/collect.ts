import { D1Statement, Env } from './env'
import { compactText, json, layoutHash, requestedHost, safeMetadata } from './http'

export const ALLOWED_EVENTS = new Set([
  'page_view',
  'session_start',
  'first_visit',
  'button_click',
  'media_click',
  'sign_up',
  'form_submit',
  'checkout_start',
  'payment_start',
  'subscription_start',
  'purchase',
  'subscription',
  'cart_view',
  'add_to_cart',
  'schedule_click',
  'booking_click',
  'booking',
  'login',
  'whatsapp_contact',
  'outbound_click',
  'file_download',
  'form_start',
  'form_abandon',
  'page_layout',
  'scroll_depth',
])

export type TrackerEvent = {
  id: string
  trackerSiteId: string
  occurredAt: string
  eventName: string
  visitorId: string
  sessionId: string
  sessionNumber?: number
  pagePath?: string
  pageTitle?: string
  pageUrl?: string
  pageHostname?: string
  referrerHost?: string
  referrerUrl?: string
  source?: string
  medium?: string
  campaign?: string
  campaignContent?: string
  campaignTerm?: string
  deviceType?: string
  browser?: string
  operatingSystem?: string
  language?: string
  engagementTimeMs?: number
  loadTimeMs?: number
  isConversion?: boolean
  metadata?: Record<string, unknown>
}

export async function collect(request: Request, env: Env) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type' } })
  }
  if (request.method !== 'POST') return json({ error: 'Método não permitido.' }, 405)

  const size = Number(request.headers.get('content-length') || 0)
  if (size > 120_000) return json({ error: 'Evento muito grande.' }, 413)

  let payload: { events?: TrackerEvent[] }
  try {
    payload = await request.json()
  } catch {
    return json({ error: 'Formato inválido.' }, 400)
  }
  const events = Array.isArray(payload.events) ? payload.events.slice(0, 10) : []
  if (!events.length) return json({ error: 'Nenhum evento enviado.' }, 400)

  const siteId = compactText(events[0].trackerSiteId, 32)
  if (!siteId || events.some((event) => compactText(event.trackerSiteId, 32) !== siteId)) {
    return json({ error: 'Identificação do site inválida.' }, 400)
  }

  // D1's first() is omitted from the light local interface above; query through batch keeps Worker typing dependency-free.
  const siteResult = await env.ANALIZI_EVENTS.batch([env.ANALIZI_EVENTS.prepare('select tracker_site_id, domain, is_active from tracker_sites where tracker_site_id = ?').bind(siteId)]) as Array<{ results?: Array<{ tracker_site_id: string; domain: string; is_active: number }> }>
  const foundSite = siteResult[0]?.results?.[0]
  if (!foundSite || !foundSite.is_active) return json({ error: 'Site não encontrado.' }, 404)

  const originHost = requestedHost(request)
  const expectedHost = foundSite.domain.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0].toLowerCase()
  if (originHost && originHost !== expectedHost) return json({ error: 'Origem não autorizada.' }, 403)

  const statements: D1Statement[] = []
  const usageMonth = new Date().toISOString().slice(0, 7)

  // Captura localização geográfica anônima via Cloudflare Edge (request.cf) sem armazenar IP
  const cf = (request as Request & { cf?: { country?: string; region?: string; regionCode?: string; city?: string } }).cf
  const rawCountry = compactText(cf?.country || request.headers.get('cf-ipcountry'), 64)
  const geoCountry = rawCountry && rawCountry !== 'XX' && rawCountry !== 'T1' ? rawCountry : null
  const geoRegion = compactText(cf?.region || cf?.regionCode, 120) || null
  const geoCity = compactText(cf?.city, 120) || null

  const isAuthSource = (s?: string | null) => {
    if (!s) return false
    return /accounts\.google\.com|appleid\.apple\.com|login\.microsoftonline\.com|auth0\.com|supabase\.co/i.test(s) ||
      /(?:auth|login|oauth|accounts)/i.test(s)
  }

  const normalizeTrafficSource = (s?: string | null, ref?: string | null): { source: string; medium?: string } | null => {
    const check = (val?: string | null) => {
      if (!val) return null
      const h = val.toLowerCase().trim().replace(/^www\./, '')
      if (h === 'direto' || h === '(direct)' || h === 'direct' || h === 'none' || h === 'null' || h === '') return { source: 'Direto', medium: 'direto' }
      if (h === 'l.wl.co' || h === 'wl.co' || h === 'wa.me' || h === 'whatsapp' || /(?:^|\.)whatsapp\.com$/i.test(h)) return { source: 'WhatsApp', medium: 'social' }
      if (h === 'facebook' || h === 'fb.me' || h === 'fb.com' || /(?:^|\.)facebook\.com$/i.test(h)) return { source: 'Facebook', medium: 'social' }
      if (h === 'instagram' || h === 'ig' || h === 'ig.me' || /(?:^|\.)instagram\.com$/i.test(h)) return { source: 'Instagram', medium: 'social' }
      if (h === 'google' || h === 'google-play' || /(?:^|\.)google\.(?:com|com\.br|co\.[a-z]+|[a-z]{2})$/i.test(h)) return { source: 'Google', medium: 'orgânico' }
      if (h === 'tiktok' || /(?:^|\.)tiktok\.com$/i.test(h)) return { source: 'TikTok', medium: 'social' }
      if (h === 'youtube' || h === 'youtu.be' || /(?:^|\.)youtube\.com$/i.test(h)) return { source: 'YouTube', medium: 'social' }
      if (h === 'twitter' || h === 'x' || h === 't.co' || /(?:^|\.)twitter\.com$/i.test(h) || h === 'x.com') return { source: 'X (Twitter)', medium: 'social' }
      if (h === 'linkedin' || h === 'lnkd.in' || /(?:^|\.)linkedin\.com$/i.test(h)) return { source: 'LinkedIn', medium: 'social' }
      if (h === 'pinterest' || h === 'pin.it' || /(?:^|\.)pinterest\.com$/i.test(h)) return { source: 'Pinterest', medium: 'social' }
      if (h === 'telegram' || h === 't.me' || /(?:^|\.)telegram\.(?:org|me)$/i.test(h)) return { source: 'Telegram', medium: 'social' }
      if (h === 'threads' || /(?:^|\.)threads\.net$/i.test(h)) return { source: 'Threads', medium: 'social' }
      if (h === 'mercadolivre' || /(?:^|\.)mercadolivre\.com(?:\.br)?$/i.test(h) || /(?:^|\.)mercadolibre\.com$/i.test(h)) return { source: 'Mercado Livre', medium: 'referência' }
      if (h === 'shopee' || h === 'shp.ee' || /(?:^|\.)shopee\.com(?:\.br)?$/i.test(h)) return { source: 'Shopee', medium: 'referência' }
      if (h === 'bing' || /(?:^|\.)bing\.com$/i.test(h)) return { source: 'Bing', medium: 'orgânico' }
      if (h === 'yahoo' || /(?:^|\.)yahoo\.com(?:\.br)?$/i.test(h)) return { source: 'Yahoo', medium: 'orgânico' }
      if (h === 'duckduckgo' || /(?:^|\.)duckduckgo\.com$/i.test(h)) return { source: 'DuckDuckGo', medium: 'orgânico' }
      if (h === 'kwai' || /(?:^|\.)kwai\.(?:com|app)$/i.test(h)) return { source: 'Kwai', medium: 'social' }
      if (h === 'reddit' || h === 'redd.it' || /(?:^|\.)reddit\.com$/i.test(h)) return { source: 'Reddit', medium: 'social' }
      if (h === 'globo' || /(?:^|\.)globo\.com$/i.test(h)) return { source: 'Globo', medium: 'referência' }
      if (h === 'uol' || /(?:^|\.)uol\.com\.br$/i.test(h)) return { source: 'UOL', medium: 'referência' }
      return null
    }
    return check(s) || check(ref)
  }

  for (const event of events) {
    const name = compactText(event.eventName, 40)
    if (!ALLOWED_EVENTS.has(name)) continue
    const id = compactText(event.id, 64)
    const visitorId = compactText(event.visitorId, 80)
    const sessionId = compactText(event.sessionId, 80)
    if (!id || !visitorId || !sessionId) continue

    let rawSource = compactText(event.source, 120) || null
    let rawMedium = compactText(event.medium, 120)
    let rawCampaign = compactText(event.campaign, 240)
    const rawContent = compactText(event.campaignContent, 240) || null
    const rawTerm = compactText(event.campaignTerm, 240) || null
    const refHost = compactText(event.referrerHost, 253) || null

    // Trackers antigos (em cache) marcavam fbclid/ttclid sem UTM como anúncio. Essa combinação exata
    // é a que o tracker gerava sozinho, então vira tráfego social sem campanha.
    const autoPaid = rawMedium === 'paid-social' && ((rawSource === 'Meta Ads' && rawCampaign === '(meta-ads)') || (rawSource === 'TikTok Ads' && rawCampaign === '(tiktok-ads)'))
    if (autoPaid) {
      // Prefere a rede do referrer (ex.: link do Instagram também traz fbclid)
      rawSource = normalizeTrafficSource(null, refHost)?.source || (rawSource === 'TikTok Ads' ? 'TikTok' : 'Facebook')
      rawMedium = 'social'
      rawCampaign = ''
    }

    if (isAuthSource(rawSource)) {
      rawSource = 'Direto'
      rawMedium = rawMedium === 'referência' ? 'direto' : rawMedium
    } else {
      const known = normalizeTrafficSource(rawSource, refHost)
      if (known) {
        rawSource = known.source
        if (!rawMedium || rawMedium === 'referência' || rawMedium === 'referral') {
          rawMedium = known.medium || 'social'
        }
      }
    }

    // Trata armazenamento estrutural de Layout (sem gravar na tabela events para economizar espaço)
    if (name === 'page_layout') {
      const metadata = event.metadata as { layout?: { viewport_width?: number; viewport_height?: number; page_height?: number; blocks?: unknown[] }; layout_hash?: string } | undefined
      const layoutObj = metadata?.layout
      if (layoutObj && Array.isArray(layoutObj.blocks)) {
        const pagePath = compactText(event.pagePath, 1_024) || '/'
        const devType = compactText(event.deviceType, 32) || 'desktop'
        const vpW = Number(layoutObj.viewport_width) || 1280
        const vpH = Number(layoutObj.viewport_height) || 800
        const pageH = Number(layoutObj.page_height) || 1200
        const blocks = layoutObj.blocks.slice(0, 120)
        const layoutJson = JSON.stringify(blocks)
        const versionHash = compactText(metadata?.layout_hash, 40) || layoutHash(blocks)
        const seenAt = event.occurredAt || new Date().toISOString()
        statements.push(env.ANALIZI_EVENTS.prepare(`
          insert into page_layout_versions (tracker_site_id, page_path, device_type, layout_hash, viewport_width, viewport_height, page_height, layout_json, first_seen_at, last_seen_at, sample_count)
          values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
          on conflict(tracker_site_id, page_path, device_type, layout_hash) do update set
            viewport_width = excluded.viewport_width,
            viewport_height = excluded.viewport_height,
            page_height = excluded.page_height,
            last_seen_at = excluded.last_seen_at,
            sample_count = page_layout_versions.sample_count + 1
        `).bind(siteId, pagePath, devType, versionHash, vpW, vpH, pageH, layoutJson, seenAt, seenAt))
        statements.push(env.ANALIZI_EVENTS.prepare(`
          insert into page_layouts (tracker_site_id, page_path, device_type, viewport_width, viewport_height, page_height, layout_json, updated_at)
          values (?, ?, ?, ?, ?, ?, ?, current_timestamp)
          on conflict(tracker_site_id, page_path, device_type) do update set
            viewport_width = excluded.viewport_width,
            viewport_height = excluded.viewport_height,
            page_height = excluded.page_height,
            layout_json = excluded.layout_json,
            updated_at = current_timestamp
        `).bind(siteId, pagePath, devType, vpW, vpH, pageH, layoutJson))
      }
      continue
    }

    // Trata consolidação de Scroll Depth e captura do tempo de atenção final ao sair da página/aba
    if (name === 'scroll_depth') {
      const meta = event.metadata as { depth_brackets?: string[] } | undefined
      const brackets = Array.isArray(meta?.depth_brackets) ? meta.depth_brackets : []
      const pagePath = compactText(event.pagePath, 1_024) || '/'
      const devType = compactText(event.deviceType, 32) || 'desktop'
      const metricDate = (compactText(event.occurredAt, 40) || new Date().toISOString()).slice(0, 10)

      for (const bracket of brackets) {
        if (['0%', '25%', '50%', '75%', '100%'].includes(bracket)) {
          statements.push(env.ANALIZI_EVENTS.prepare(`
            insert into daily_page_scroll (tracker_site_id, metric_date, page_path, device_type, depth_bracket, visitors)
            values (?, ?, ?, ?, ?, 1)
            on conflict(tracker_site_id, metric_date, page_path, device_type, depth_bracket) do update set
              visitors = daily_page_scroll.visitors + 1
          `).bind(siteId, metricDate, pagePath, devType, bracket))
        }
      }
      // Não dá continue: permite registrar o evento na tabela events com seu engagement_time_ms
      // para que todo o tempo de leitura até fechar ou trocar de aba/página seja somado no Tempo de Atenção.
    }

    const metricDate = (compactText(event.occurredAt, 40) || new Date().toISOString()).slice(0, 10)

    statements.push(env.ANALIZI_EVENTS.prepare(`
      insert into events (
        id, tracker_site_id, occurred_at, received_at, event_name, visitor_id, session_id, session_number,
        page_path, page_title, page_url, page_hostname, referrer_host, referrer_url,
        source, medium, campaign, campaign_content, campaign_term, device_type, browser, operating_system, language,
        country, region, city,
        engagement_time_ms, load_time_ms, is_conversion, metadata_json
      ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      id, siteId, compactText(event.occurredAt, 40) || new Date().toISOString(), new Date().toISOString(), name, visitorId, sessionId,
      Number.isInteger(event.sessionNumber) ? event.sessionNumber : null,
      compactText(event.pagePath, 1_024) || null, compactText(event.pageTitle, 512) || null,
      compactText(event.pageUrl, 2_048) || null, compactText(event.pageHostname, 253) || null,
      compactText(event.referrerHost, 253) || null, compactText(event.referrerUrl, 2_048) || null,
      rawSource, rawMedium, rawCampaign, rawContent, rawTerm,
      compactText(event.deviceType, 32) || null, compactText(event.browser, 80) || null,
      compactText(event.operatingSystem, 80) || null, compactText(event.language, 35) || null,
      geoCountry, geoRegion, geoCity,
      Number.isFinite(event.engagementTimeMs) ? Math.max(0, Math.min(Number(event.engagementTimeMs), 3_600_000)) : null,
      Number.isFinite(event.loadTimeMs) ? Math.max(0, Math.min(Number(event.loadTimeMs), 60_000)) : null,
      event.isConversion ? 1 : 0, safeMetadata(event.metadata),
    ))

    // Atualiza consolidação diária de localização geográfica em tempo real para page_view, session_start e conversões
    if (geoCountry && (name === 'page_view' || name === 'session_start' || name === 'first_visit' || name === 'whatsapp_contact' || name === 'sign_up' || event.isConversion)) {
      const addPv = name === 'page_view' ? 1 : 0
      const addSess = name === 'session_start' ? 1 : 0
      const addUser = name === 'first_visit' || name === 'session_start' ? 1 : 0
      const addConv = name === 'whatsapp_contact' || name === 'sign_up' || event.isConversion ? 1 : 0
      statements.push(env.ANALIZI_EVENTS.prepare(`
        insert into daily_locations (tracker_site_id, metric_date, country, region, city, page_views, users, sessions, conversions)
        values (?, ?, ?, ?, ?, ?, ?, ?, ?)
        on conflict(tracker_site_id, metric_date, country, region, city) do update set
          page_views = daily_locations.page_views + excluded.page_views,
          users = max(daily_locations.users, daily_locations.users + excluded.users),
          sessions = daily_locations.sessions + excluded.sessions,
          conversions = daily_locations.conversions + excluded.conversions
      `).bind(
        siteId,
        metricDate,
        geoCountry,
        geoRegion || 'Não identificado',
        geoCity || 'Não identificada',
        addPv,
        addUser,
        addSess,
        addConv
      ))
    }
  }

  if (!statements.length) return json({ error: 'Eventos inválidos.' }, 400)
  statements.push(env.ANALIZI_EVENTS.prepare(`
    insert into monthly_event_usage (tracker_site_id, usage_month, event_count)
    values (?, ?, ?)
    on conflict(tracker_site_id, usage_month) do update set
      event_count = monthly_event_usage.event_count + excluded.event_count,
      updated_at = current_timestamp
  `).bind(siteId, usageMonth, statements.length))
  await env.ANALIZI_EVENTS.batch(statements)
  return json({ accepted: statements.length - 1 }, 202)
}
