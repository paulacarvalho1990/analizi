import { authenticatedUser, ownedSite } from './auth'
import { ANALYTICS_TIMEZONE, isoDateInTimeZone, monthStart, shiftDate, shiftMonths, validDate } from './dates'
import { D1Statement, Env } from './env'
import { b64decode, b64encode, compactText, json, sha256Hex } from './http'

export type Ga4Property = { id: string, name: string, accountName: string }
export function ga4Configured(env: Env) {
  return Boolean(env.SUPABASE_URL && env.SUPABASE_ANON_KEY && env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET && env.GA4_TOKEN_ENCRYPTION_KEY)
}

export async function tokenKey(env: Env) {
  if (!env.GA4_TOKEN_ENCRYPTION_KEY) throw new Error('Criptografia GA4 não configurada.')
  const raw = b64decode(env.GA4_TOKEN_ENCRYPTION_KEY)
  if (raw.byteLength !== 32) throw new Error('A chave de criptografia GA4 deve ter 32 bytes em Base64.')
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

export async function encryptToken(token: string, env: Env) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await tokenKey(env), new TextEncoder().encode(token))
  return { ciphertext: b64encode(new Uint8Array(encrypted)), iv: b64encode(iv) }
}

export async function decryptToken(ciphertext: string, iv: string, env: Env) {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64decode(iv) }, await tokenKey(env), b64decode(ciphertext))
  return new TextDecoder().decode(plain)
}

export async function googleJson(url: string, accessToken: string) {
  const response = await fetch(url, { headers: { authorization: `Bearer ${accessToken}` } })
  if (!response.ok) throw new Error(`Google Analytics respondeu ${response.status}.`)
  return response.json() as Promise<Record<string, unknown>>
}

export async function listGa4Properties(accessToken: string): Promise<Array<Ga4Property & { websiteUrl?: string }>> {
  const properties: Ga4Property[] = []
  let pageToken = ''
  do {
    const url = new URL('https://analyticsadmin.googleapis.com/v1beta/accountSummaries')
    url.searchParams.set('pageSize', '200')
    if (pageToken) url.searchParams.set('pageToken', pageToken)
    const data = await googleJson(url.toString(), accessToken) as { accountSummaries?: Array<{ displayName?: string, propertySummaries?: Array<{ property?: string, displayName?: string }> }>, nextPageToken?: string }
    for (const account of data.accountSummaries || []) for (const property of account.propertySummaries || []) {
      const id = property.property?.replace('properties/', '') || ''
      if (id) properties.push({ id, name: property.displayName || `Propriedade ${id}`, accountName: account.displayName || 'Google Analytics' })
    }
    pageToken = data.nextPageToken || ''
  } while (pageToken)
  return Promise.all(properties.map(async property => {
    try {
      const data = await googleJson(`https://analyticsadmin.googleapis.com/v1beta/properties/${property.id}/dataStreams`, accessToken) as { dataStreams?: Array<{ type?: string, webStreamData?: { defaultUri?: string } }> }
      const websiteUrl = data.dataStreams?.find(stream => stream.type === 'WEB_DATA_STREAM')?.webStreamData?.defaultUri
      return { ...property, websiteUrl }
    } catch { return property }
  }))
}

export async function ga4Properties(request: Request, env: Env) {
  const user = await authenticatedUser(request, env)
  if (!user) return json({ error: 'Sessão inválida.' }, 401)
  const body = await request.json().catch(() => ({})) as { accessToken?: string }
  if (!body.accessToken) return json({ error: 'A autorização do Google expirou. Autorize novamente.' }, 400)
  try { return json({ properties: await listGa4Properties(body.accessToken) }) }
  catch (error) { return json({ error: error instanceof Error ? error.message : 'Não foi possível listar propriedades.' }, 502) }
}

export async function ga4Connect(request: Request, env: Env) {
  if (!ga4Configured(env)) return json({ error: 'A integração GA4 ainda não foi configurada no servidor.' }, 503)
  const user = await authenticatedUser(request, env)
  if (!user) return json({ error: 'Sessão inválida.' }, 401)
  const body = await request.json().catch(() => ({})) as { siteId?: string, trackerSiteId?: string, businessId?: string, propertyId?: string, refreshToken?: string, googleUserId?: string }
  const propertyId = compactText(body.propertyId, 64).replace(/^properties\//i, '')
  const siteId = compactText(body.siteId, 64)
  if (!siteId) return json({ error: 'O site atual não foi informado. Recarregue a página e tente novamente.' }, 400)
  const site = await ownedSite(siteId, user, env, compactText(body.trackerSiteId, 32), compactText(body.businessId, 64))
  if (!site) return json({ error: 'Não encontramos este site na sua conta. Recarregue o painel para atualizar o site selecionado.' }, 404)
  if (!/^\d+$/.test(propertyId)) return json({ error: 'O identificador da propriedade GA4 é inválido. Selecione uma propriedade da lista.' }, 400)
  if (!body.refreshToken) return json({ error: 'O Google não forneceu um token de renovação. Autorize novamente.' }, 400)
  try {
    const encrypted = await encryptToken(body.refreshToken, env)
    await env.ANALIZI_EVENTS.batch([env.ANALIZI_EVENTS.prepare(`
      insert into ga4_connections (supabase_site_id, tracker_site_id, property_id, google_user_id, refresh_token_ciphertext, refresh_token_iv)
      values (?, ?, ?, ?, ?, ?)
      on conflict(supabase_site_id) do update set property_id = excluded.property_id, google_user_id = excluded.google_user_id,
        refresh_token_ciphertext = excluded.refresh_token_ciphertext, refresh_token_iv = excluded.refresh_token_iv,
        connected_at = current_timestamp, last_error = null
    `).bind(site.id, site.tracker_site_id, propertyId, compactText(body.googleUserId, 128) || null, encrypted.ciphertext, encrypted.iv)])
    return json({ connected: true, propertyId })
  } catch (error) { return json({ error: error instanceof Error ? error.message : 'Não foi possível salvar a conexão.' }, 500) }
}

export async function ga4Disconnect(request: Request, env: Env) {
  const user = await authenticatedUser(request, env)
  if (!user) return json({ error: 'Sessão inválida.' }, 401)
  const body = await request.json().catch(() => ({})) as { siteId?: string }
  const site = await ownedSite(compactText(body.siteId, 64), user, env)
  if (!site) return json({ error: 'Site não encontrado.' }, 404)
  await env.ANALIZI_EVENTS.batch([env.ANALIZI_EVENTS.prepare('delete from ga4_connections where supabase_site_id = ?').bind(site.id)])
  return json({ disconnected: true })
}

export async function ga4AccessToken(connection: { refresh_token_ciphertext: string, refresh_token_iv: string }, env: Env) {
  const refreshToken = await decryptToken(connection.refresh_token_ciphertext, connection.refresh_token_iv, env)
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.GOOGLE_OAUTH_CLIENT_ID!, client_secret: env.GOOGLE_OAUTH_CLIENT_SECRET!, refresh_token: refreshToken, grant_type: 'refresh_token' })
  })
  if (!response.ok) throw new Error('A autorização do Google expirou. Reconecte o GA4.')
  const body = await response.json() as { access_token?: string }
  if (!body.access_token) throw new Error('O Google não devolveu um token de acesso.')
  return body.access_token
}

export type Ga4DimensionFilter = {
  andGroup?: { expressions: Ga4DimensionFilter[] }
  orGroup?: { expressions: Ga4DimensionFilter[] }
  filter?: {
    fieldName: string
    stringFilter: { matchType: 'EXACT', value: string, caseSensitive: false }
  }
}

export type Ga4ReportRow = { dimensions: string[], metrics: number[] }
export type Ga4ReportResult = {
  rows: Ga4ReportRow[]
  rowCount: number
  propertyQuota?: unknown
}

export function ga4Filters(query: URLSearchParams, pageField = 'pagePathPlusQueryString'): Ga4DimensionFilter | undefined {
  const fields: Array<[string, string, number]> = [
    ['page', pageField, 1024],
    ['source', 'sessionSource', 120],
    ['medium', 'sessionMedium', 120],
    ['campaign', 'sessionCampaignName', 240],
    ['device', 'deviceCategory', 32],
    ['browser', 'browser', 80]
  ]
  const expressions = fields.flatMap(([parameter, fieldName, maxLength]) => {
    const value = compactText(query.get(parameter), maxLength)
    return value ? [{ filter: { fieldName, stringFilter: { matchType: 'EXACT' as const, value, caseSensitive: false as const } } }] : []
  })
  return expressions.length ? { andGroup: { expressions } } : undefined
}

export function ga4EventFilter(baseFilter: Ga4DimensionFilter | undefined, eventNames: string[]): Ga4DimensionFilter {
  const eventFilter: Ga4DimensionFilter = { orGroup: { expressions: eventNames.map(value => ({ filter: { fieldName: 'eventName', stringFilter: { matchType: 'EXACT', value, caseSensitive: false } } })) } }
  return baseFilter ? { andGroup: { expressions: [baseFilter, eventFilter] } } : eventFilter
}

export async function ga4Report(propertyId: string, accessToken: string, label: string, start: string, end: string, dimensions: string[], metrics: string[], dimensionFilter?: Ga4DimensionFilter): Promise<Ga4ReportResult> {
  const endpoint = `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`
  const limit = 100000
  const rows: Ga4ReportRow[] = []
  let rowCount = 0
  let offset = 0
  let propertyQuota: unknown
  let page = 0

  while (true) {
    let response: Response | null = null
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        response = await fetch(endpoint, {
          method: 'POST', headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
          body: JSON.stringify({ dateRanges: [{ startDate: start, endDate: end }], dimensions: dimensions.map(name => ({ name })), metrics: metrics.map(name => ({ name })), ...(dimensionFilter ? { dimensionFilter } : {}), limit, offset, returnPropertyQuota: true })
        })
      } catch (error) {
        if (attempt === 2) throw error
        await new Promise(resolve => setTimeout(resolve, 250 * (2 ** attempt)))
        continue
      }
      if (response.ok || ![429, 500, 502, 503, 504].includes(response.status) || attempt === 2) break
      await new Promise(resolve => setTimeout(resolve, 250 * (2 ** attempt)))
    }
    if (!response) throw new Error('Não foi possível consultar os dados GA4.')
    if (!response.ok) throw new Error(`Não foi possível consultar os dados GA4 (${response.status}).`)
    const payload = await response.json() as { rowCount?: number, propertyQuota?: unknown, rows?: Array<{ dimensionValues?: Array<{ value?: string }>, metricValues?: Array<{ value?: string }> }> }
    const pageRows = (payload.rows || []).map(row => ({ dimensions: (row.dimensionValues || []).map(value => value.value || ''), metrics: (row.metricValues || []).map(value => Number(value.value || 0)) }))
    rowCount = Number(payload.rowCount ?? rowCount + pageRows.length)
    propertyQuota = payload.propertyQuota ?? propertyQuota
    rows.push(...pageRows)
    console.log('ga4_report_measurement', JSON.stringify({ label, start, end, dimensions, metrics, page, offset, rowCount, returnedRows: pageRows.length, totalRows: rows.length, propertyQuota: payload.propertyQuota ?? null }))
    if (!pageRows.length || rows.length >= rowCount || pageRows.length < limit) break
    offset += pageRows.length
    page += 1
  }

  if (rowCount > rows.length) console.warn('ga4_report_truncated', JSON.stringify({ label, start, end, rowCount, returnedRows: rows.length, limit }))
  return { rows, rowCount, propertyQuota }
}

export type Ga4SyncConnection = {
  supabase_site_id: string
  property_id: string
  refresh_token_ciphertext: string
  refresh_token_iv: string
}

export type Ga4DailySyncReports = {
  dailyRange: Ga4ReportResult
  sources: Ga4ReportResult
  pages: Ga4ReportResult
  sourcePages: Ga4ReportResult
  devices: Ga4ReportResult
  locations: Ga4ReportResult
  conversionEvents: Ga4ReportResult
  eventDetails: Ga4ReportResult
  peakHours: Ga4ReportResult
  pageContactSessions: Ga4ReportResult
}

export function ga4DateValue(value: string) {
  return /^\d{8}$/.test(value) ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}` : value
}

export function ga4ConversionType(name: string) {
  if (name === 'whatsapp_contact' || name === 'whatsapp_click') return 'whatsapp'
  if (name === 'sign_up') return 'cadastro'
  if (name === 'form_submit') return 'contato'
  if (name === 'file_download') return 'download'
  if (name === 'checkout_start') return 'checkout'
  if (name === 'payment_start') return 'pagamento'
  if (name === 'subscription_start' || name === 'subscription') return 'assinatura'
  if (name === 'purchase') return 'compra'
  return 'outro'
}

export function ga4ClickIntent(eventName: string, destination: string) {
  if (eventName === 'file_download') return 'download'
  if (eventName === 'whatsapp_click' || eventName === 'whatsapp_contact' || /(?:wa\.me|api\.whatsapp\.com|web\.whatsapp\.com|whatsapp)/i.test(destination)) return 'whatsapp'
  return 'link_externo'
}

export async function ga4DailySyncReports(propertyId: string, accessToken: string, start: string, end: string): Promise<Ga4DailySyncReports> {
  const metricNames = ['screenPageViews', 'activeUsers', 'newUsers', 'sessions', 'keyEvents', 'averageSessionDuration']
  const contactEventFilter = ga4EventFilter(undefined, ['whatsapp_contact', 'whatsapp_click', 'sign_up', 'form_submit'])
  const [dailyRange, sources, pages, sourcePages, devices, locations, conversionEvents, eventDetails, peakHours, pageContactSessions] = await Promise.all([
    ga4Report(propertyId, accessToken, 'sync-daily', start, end, ['date'], metricNames),
    ga4Report(propertyId, accessToken, 'sync-sources', start, end, ['date', 'sessionSource', 'sessionMedium', 'sessionCampaignName'], metricNames.slice(0, 5)),
    ga4Report(propertyId, accessToken, 'sync-pages', start, end, ['date', 'pagePathPlusQueryString'], ['screenPageViews', 'activeUsers', 'keyEvents', 'averageSessionDuration', 'bounceRate', 'sessions']),
    ga4Report(propertyId, accessToken, 'sync-source-pages', start, end, ['date', 'sessionSource', 'landingPage'], ['sessions', 'activeUsers']),
    ga4Report(propertyId, accessToken, 'sync-devices', start, end, ['date', 'deviceCategory', 'browser'], metricNames.slice(0, 5)),
    ga4Report(propertyId, accessToken, 'sync-locations', start, end, ['date', 'country', 'region', 'city'], metricNames.slice(0, 5)),
    ga4Report(propertyId, accessToken, 'sync-conversion-events', start, end, ['date', 'eventName', 'pagePathPlusQueryString'], ['keyEvents', 'sessions']),
    ga4Report(propertyId, accessToken, 'sync-event-details', start, end, ['date', 'eventName', 'pagePathPlusQueryString', 'linkText', 'linkId', 'linkUrl'], ['eventCount', 'sessions']),
    ga4Report(propertyId, accessToken, 'sync-peak-hours', start, end, ['date', 'dayOfWeek', 'hour'], ['sessions', 'screenPageViews', 'keyEvents']),
    ga4Report(propertyId, accessToken, 'sync-page-contact-sessions', start, end, ['date', 'pagePathPlusQueryString'], ['sessions'], contactEventFilter),
  ])
  return { dailyRange, sources, pages, sourcePages, devices, locations, conversionEvents, eventDetails, peakHours, pageContactSessions }
}

export async function persistGa4DailyReports(env: Env, connection: Ga4SyncConnection, start: string, end: string, reports: Ga4DailySyncReports) {
  const statements: D1Statement[] = []
  const add = (sql: string, values: unknown[]) => statements.push(env.ANALIZI_EVENTS.prepare(sql).bind(...values))
  const dailyTables = [
    'ga4_daily_metrics',
    'ga4_daily_source_medium_results',
    'ga4_daily_pages',
    'ga4_daily_source_pages',
    'ga4_daily_devices',
    'ga4_daily_locations',
    'ga4_daily_contacts',
    'ga4_daily_clicks',
    'ga4_daily_conversion_events',
    'ga4_daily_peak_hours',
  ]
  const dates = []
  for (let date = start; date <= end; date = shiftDate(date, 1)) dates.push(date)
  const rowsOn = (report: Ga4ReportResult, date: string) => report.rows.filter(row => ga4DateValue(row.dimensions[0] || '') === date)

  for (const date of dates) {
    // Cada relatório representa um snapshot do dia. Limpar antes do upsert
    // evita manter dimensões que desapareceram no reprocessamento.
    for (const table of dailyTables) {
      add(`delete from ${table} where supabase_site_id = ? and property_id = ? and metric_date = ?`, [connection.supabase_site_id, connection.property_id, date])
    }
    for (const row of rowsOn(reports.dailyRange, date)) {
      add(`insert into ga4_daily_metrics (supabase_site_id, property_id, metric_date, sessions, users, new_users, page_views, key_events, average_session_duration)
        values (?, ?, ?, ?, ?, ?, ?, ?, ?)
        on conflict(supabase_site_id, property_id, metric_date) do update set sessions=excluded.sessions, users=excluded.users, new_users=excluded.new_users, page_views=excluded.page_views, key_events=excluded.key_events, average_session_duration=excluded.average_session_duration`,
      [connection.supabase_site_id, connection.property_id, date, row.metrics[3] || 0, row.metrics[1] || 0, row.metrics[2] || 0, row.metrics[0] || 0, row.metrics[4] || 0, row.metrics[5] || 0])
    }
    for (const row of rowsOn(reports.sources, date)) {
      const source = row.dimensions[1] || 'Direto'
      const medium = row.dimensions[2] || 'direto'
      const campaign = row.dimensions[3] || ''
      const keyEvents = row.metrics[4] || 0
      add(`insert into ga4_daily_source_medium_results (supabase_site_id, property_id, metric_date, source, medium, campaign, sessions, page_views, users, new_users, key_events, general_clicks, contact_clicks, whatsapp_clicks, sign_ups, logins, conversions)
        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, 0, 0, ?)
        on conflict(supabase_site_id, property_id, metric_date, source, medium, campaign) do update set sessions=excluded.sessions, page_views=excluded.page_views, users=excluded.users, new_users=excluded.new_users, key_events=excluded.key_events, contact_clicks=excluded.contact_clicks, conversions=excluded.conversions`,
      [connection.supabase_site_id, connection.property_id, date, source, medium, campaign, row.metrics[3] || 0, row.metrics[0] || 0, row.metrics[1] || 0, row.metrics[2] || 0, keyEvents, keyEvents, keyEvents])
    }
    for (const row of rowsOn(reports.pages, date)) {
      add(`insert into ga4_daily_pages (supabase_site_id, property_id, metric_date, page_path, page_views, users, sessions, key_events, bounce_rate, average_session_duration)
        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        on conflict(supabase_site_id, property_id, metric_date, page_path) do update set page_views=excluded.page_views, users=excluded.users, sessions=excluded.sessions, key_events=excluded.key_events, bounce_rate=excluded.bounce_rate, average_session_duration=excluded.average_session_duration`,
      [connection.supabase_site_id, connection.property_id, date, row.dimensions[1] || '/', row.metrics[0] || 0, row.metrics[1] || 0, row.metrics[5] || 0, row.metrics[2] || 0, row.metrics[4] || 0, row.metrics[3] || 0])
    }
    for (const row of rowsOn(reports.sourcePages, date)) {
      add(`insert into ga4_daily_source_pages (supabase_site_id, property_id, metric_date, source, landing_page, sessions, users)
        values (?, ?, ?, ?, ?, ?, ?)
        on conflict(supabase_site_id, property_id, metric_date, source, landing_page) do update set sessions=excluded.sessions, users=excluded.users`,
      [connection.supabase_site_id, connection.property_id, date, row.dimensions[1] || 'Direto', row.dimensions[2] || '/', row.metrics[0] || 0, row.metrics[1] || 0])
    }
    for (const row of rowsOn(reports.devices, date)) {
      add(`insert into ga4_daily_devices (supabase_site_id, property_id, metric_date, device_type, browser, sessions, users, new_users, page_views, key_events)
        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        on conflict(supabase_site_id, property_id, metric_date, device_type, browser) do update set sessions=excluded.sessions, users=excluded.users, new_users=excluded.new_users, page_views=excluded.page_views, key_events=excluded.key_events`,
      [connection.supabase_site_id, connection.property_id, date, row.dimensions[1] || 'desktop', row.dimensions[2] || 'Outro', row.metrics[3] || 0, row.metrics[1] || 0, row.metrics[2] || 0, row.metrics[0] || 0, row.metrics[4] || 0])
    }
    for (const row of rowsOn(reports.locations, date)) {
      add(`insert into ga4_daily_locations (supabase_site_id, property_id, metric_date, country, region, city, sessions, users, page_views, key_events)
        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        on conflict(supabase_site_id, property_id, metric_date, country, region, city) do update set sessions=excluded.sessions, users=excluded.users, page_views=excluded.page_views, key_events=excluded.key_events`,
      [connection.supabase_site_id, connection.property_id, date, row.dimensions[1] || '', row.dimensions[2] || '', row.dimensions[3] || '', row.metrics[3] || 0, row.metrics[1] || 0, row.metrics[0] || 0, row.metrics[4] || 0])
    }
    for (const row of rowsOn(reports.conversionEvents, date)) {
      const name = row.dimensions[1] || ''
      add(`insert into ga4_daily_conversion_events (supabase_site_id, property_id, metric_date, conversion_type, conversion_name, conversion_stage, page_path, conversions, sessions)
        values (?, ?, ?, ?, ?, 'confirmada', ?, ?, ?)
        on conflict(supabase_site_id, property_id, metric_date, conversion_type, conversion_name, conversion_stage, page_path) do update set conversions=excluded.conversions, sessions=excluded.sessions`,
      [connection.supabase_site_id, connection.property_id, date, ga4ConversionType(name), name, row.dimensions[2] || '/', row.metrics[0] || 0, row.metrics[1] || 0])
    }
    for (const row of rowsOn(reports.peakHours, date)) {
      add(`insert into ga4_daily_peak_hours (supabase_site_id, property_id, metric_date, day_of_week, hour_of_day, sessions, page_views, key_events)
        values (?, ?, ?, ?, ?, ?, ?, ?)
        on conflict(supabase_site_id, property_id, metric_date, day_of_week, hour_of_day) do update set sessions=excluded.sessions, page_views=excluded.page_views, key_events=excluded.key_events`,
      [connection.supabase_site_id, connection.property_id, date, Number(row.dimensions[1] || 0), Number(row.dimensions[2] || 0), row.metrics[0] || 0, row.metrics[1] || 0, row.metrics[2] || 0])
    }
    for (const row of rowsOn(reports.pageContactSessions, date)) {
      add(`insert into ga4_daily_contacts (supabase_site_id, property_id, metric_date, contact_type, page_path, contacts, sessions)
        values (?, ?, ?, 'contact_session', ?, 0, ?)
        on conflict(supabase_site_id, property_id, metric_date, contact_type, page_path) do update set contacts=excluded.contacts, sessions=excluded.sessions`,
      [connection.supabase_site_id, connection.property_id, date, row.dimensions[1] || '/', row.metrics[0] || 0])
    }
    for (const row of rowsOn(reports.eventDetails, date)) {
      const eventName = row.dimensions[1] || 'click'
      const path = row.dimensions[2] || '/'
      const label = row.dimensions[3] || (eventName === 'file_download' ? 'Download de arquivo' : 'Link externo')
      const buttonId = row.dimensions[4] || ''
      const destination = row.dimensions[5] || ''
      if (eventName === 'form_start' || eventName === 'form_submit') {
        add(`insert into ga4_daily_contacts (supabase_site_id, property_id, metric_date, contact_type, page_path, contacts, sessions)
          values (?, ?, ?, ?, ?, ?, ?)
          on conflict(supabase_site_id, property_id, metric_date, contact_type, page_path) do update set contacts=excluded.contacts, sessions=excluded.sessions`,
        [connection.supabase_site_id, connection.property_id, date, eventName, path, row.metrics[0] || 0, row.metrics[1] || 0])
      }
      if (['click', 'file_download', 'whatsapp_click', 'whatsapp_contact'].includes(eventName) || destination) {
        const intent = ga4ClickIntent(eventName, destination)
        const isContactLead = intent === 'whatsapp' ? 1 : 0
        const dimensionKey = await sha256Hex([path, label, buttonId, destination, intent, isContactLead].join('\u001f'))
        add(`insert into ga4_daily_clicks (supabase_site_id, property_id, metric_date, dimension_key, page_path, label, button_id, destination, intent, is_contact_lead, clicks, sessions)
          values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          on conflict(supabase_site_id, property_id, metric_date, dimension_key) do update set page_path=excluded.page_path, label=excluded.label, button_id=excluded.button_id, destination=excluded.destination, intent=excluded.intent, is_contact_lead=excluded.is_contact_lead, clicks=excluded.clicks, sessions=excluded.sessions`,
        [connection.supabase_site_id, connection.property_id, date, dimensionKey, path, label, buttonId, destination, intent, isContactLead, row.metrics[0] || 0, row.metrics[1] || 0])
      }
    }
  }

  let rowCount = 0
  for (let index = 0; index < statements.length; index += 80) {
    const batch = statements.slice(index, index + 80)
    await env.ANALIZI_EVENTS.batch(batch)
    rowCount += batch.length
  }
  return rowCount
}

export async function runScheduledGa4Sync(env: Env): Promise<void> {
  if (!ga4Configured(env)) {
    console.warn('GA4 cron ignorado: integração não configurada.')
    return
  }
  const today = isoDateInTimeZone(new Date(), ANALYTICS_TIMEZONE)
  const dates = [shiftDate(today, -3), shiftDate(today, -2), shiftDate(today, -1)]
  const start = dates[0]
  const end = dates[dates.length - 1]
  const connectionsResult = await env.ANALIZI_EVENTS.batch([
    env.ANALIZI_EVENTS.prepare('select supabase_site_id, property_id, refresh_token_ciphertext, refresh_token_iv from ga4_connections')
  ]) as Array<{ results?: Ga4SyncConnection[] }>
  const connections = connectionsResult[0]?.results ?? []

  for (const connection of connections) {
    const runId = `ga4_${connection.supabase_site_id}_${Date.now()}`
    try {
      await env.ANALIZI_EVENTS.batch([
        env.ANALIZI_EVENTS.prepare(`insert into ga4_sync_runs (id, supabase_site_id, property_id, sync_kind, period_start, period_end, status) values (?, ?, ?, 'daily', ?, ?, 'running')`).bind(runId, connection.supabase_site_id, connection.property_id, start, end),
        ...dates.map(date => env.ANALIZI_EVENTS.prepare(`insert into ga4_sync_periods (supabase_site_id, property_id, period_type, period_start, status, attempts, last_run_id, last_error, updated_at)
          values (?, ?, 'day', ?, 'running', 1, ?, null, current_timestamp)
          on conflict(supabase_site_id, property_id, period_type, period_start) do update set status='running', attempts=ga4_sync_periods.attempts + 1, last_run_id=excluded.last_run_id, last_error=null, updated_at=current_timestamp`).bind(connection.supabase_site_id, connection.property_id, date, runId))
      ])

      const accessToken = await ga4AccessToken(connection, env)
      const reports = await ga4DailySyncReports(connection.property_id, accessToken, start, end)
      const rowCount = await persistGa4DailyReports(env, connection, start, end, reports)
      const validation = await env.ANALIZI_EVENTS.batch([
        env.ANALIZI_EVENTS.prepare('select count(*) as row_count from ga4_daily_metrics where supabase_site_id = ? and property_id = ? and metric_date >= ? and metric_date <= ?').bind(connection.supabase_site_id, connection.property_id, start, end)
      ]) as Array<{ results?: Array<{ row_count: number }> }>
      const persistedRows = Number(validation[0]?.results?.[0]?.row_count || 0)
      const quotaJson = JSON.stringify({ reports: Object.fromEntries(Object.entries(reports).map(([label, report]) => [label, report.propertyQuota ?? null])) })
      await env.ANALIZI_EVENTS.batch([
        ...dates.map(date => env.ANALIZI_EVENTS.prepare(`update ga4_sync_periods set status='success', last_success_at=current_timestamp, last_error=null, updated_at=current_timestamp where supabase_site_id=? and property_id=? and period_type='day' and period_start=? and last_run_id=?`).bind(connection.supabase_site_id, connection.property_id, date, runId)),
        env.ANALIZI_EVENTS.prepare(`update ga4_sync_runs set status='success', report_count=10, row_count=?, quota_json=?, finished_at=current_timestamp where id=?`).bind(rowCount, quotaJson, runId),
        env.ANALIZI_EVENTS.prepare(`update ga4_connections set last_synced_at=current_timestamp, last_error=null where supabase_site_id=?`).bind(connection.supabase_site_id)
      ])
      console.log('ga4_sync_success', JSON.stringify({ siteId: connection.supabase_site_id, propertyId: connection.property_id, start, end, upsertStatements: rowCount, persistedMetricRows: persistedRows }))
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Falha desconhecida na sincronização GA4.'
      await env.ANALIZI_EVENTS.batch([
        ...dates.map(date => env.ANALIZI_EVENTS.prepare(`update ga4_sync_periods set status='failed', last_error=?, updated_at=current_timestamp where supabase_site_id=? and property_id=? and period_type='day' and period_start=? and last_run_id=?`).bind(message.slice(0, 1000), connection.supabase_site_id, connection.property_id, date, runId)),
        env.ANALIZI_EVENTS.prepare(`update ga4_sync_runs set status='failed', error_message=?, finished_at=current_timestamp where id=?`).bind(message.slice(0, 1000), runId),
        env.ANALIZI_EVENTS.prepare(`update ga4_connections set last_error=? where supabase_site_id=?`).bind(message.slice(0, 1000), connection.supabase_site_id)
      ]).catch(updateError => console.error('ga4_sync_failure_update_error', updateError))
      console.error('ga4_sync_failed', JSON.stringify({ siteId: connection.supabase_site_id, propertyId: connection.property_id, start, end, error: message }))
    }
  }
}

export async function ga4AnalyticsFromApi(request: Request, env: Env, query: URLSearchParams) {
  if (!ga4Configured(env)) return json({ error: 'A integração GA4 ainda não foi configurada no servidor.' }, 503)
  const user = await authenticatedUser(request, env)
  if (!user) return json({ error: 'Sessão inválida.' }, 401)
  const site = await ownedSite(compactText(query.get('siteId'), 64), user, env)
  if (!site) return json({ error: 'Site não encontrado.' }, 404)
  const result = await env.ANALIZI_EVENTS.batch([env.ANALIZI_EVENTS.prepare('select property_id, refresh_token_ciphertext, refresh_token_iv from ga4_connections where supabase_site_id = ?').bind(site.id)]) as Array<{ results?: Array<{ property_id: string, refresh_token_ciphertext: string, refresh_token_iv: string }> }>
  const connection = result[0]?.results?.[0]
  if (!connection) return json({ error: 'Nenhuma propriedade GA4 está conectada a este site.' }, 404)
  const today = isoDateInTimeZone(new Date(), ANALYTICS_TIMEZONE)
  const end = validDate(query.get('end')) && query.get('end')! < today ? query.get('end')! : shiftDate(today, -1)
  const start = validDate(query.get('start')) && query.get('start')! <= end ? query.get('start')! : shiftDate(end, -6)
  const previousStart = shiftDate(start, -Math.max(1, Math.floor((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) + 1))
  const dimensionFilter = ga4Filters(query)
  const sourcePageFilter = ga4Filters(query, 'landingPage')
  try {
    const accessToken = await ga4AccessToken(connection, env)
    const metricNames = ['screenPageViews', 'activeUsers', 'newUsers', 'sessions', 'keyEvents', 'averageSessionDuration']
    const contactEventFilter = ga4EventFilter(dimensionFilter, ['whatsapp_contact', 'whatsapp_click', 'sign_up', 'form_submit'])
    const [dailyRange, sourcesResult, pagesResult, sourcePagesResult, devicesResult, locationsResult, conversionEventsResult, eventDetailsResult, peakHoursResult, pageContactSessionsResult] = await Promise.all([
      ga4Report(connection.property_id, accessToken, 'daily-current-and-previous', previousStart, end, ['date'], metricNames, dimensionFilter),
      ga4Report(connection.property_id, accessToken, 'sources', start, end, ['sessionSource', 'sessionMedium', 'sessionCampaignName'], metricNames.slice(0, 5), dimensionFilter),
      ga4Report(connection.property_id, accessToken, 'pages', start, end, ['pagePathPlusQueryString'], ['screenPageViews', 'activeUsers', 'keyEvents', 'averageSessionDuration', 'bounceRate', 'sessions'], dimensionFilter),
      ga4Report(connection.property_id, accessToken, 'source-pages', start, end, ['sessionSource', 'landingPage'], ['sessions', 'activeUsers'], sourcePageFilter),
      ga4Report(connection.property_id, accessToken, 'devices', start, end, ['deviceCategory', 'browser'], metricNames.slice(0, 5), dimensionFilter),
      ga4Report(connection.property_id, accessToken, 'locations', start, end, ['country', 'region', 'city'], metricNames.slice(0, 5), dimensionFilter),
      ga4Report(connection.property_id, accessToken, 'conversion-events', start, end, ['date', 'eventName', 'pagePathPlusQueryString'], ['keyEvents', 'sessions'], dimensionFilter),
      ga4Report(connection.property_id, accessToken, 'event-details', start, end, ['date', 'eventName', 'pagePathPlusQueryString', 'linkText', 'linkId', 'linkUrl'], ['eventCount', 'sessions'], dimensionFilter),
      ga4Report(connection.property_id, accessToken, 'peak-hours', start, end, ['dayOfWeek', 'hour'], ['sessions', 'screenPageViews', 'keyEvents'], dimensionFilter),
      ga4Report(connection.property_id, accessToken, 'page-contact-sessions', start, end, ['date', 'pagePathPlusQueryString'], ['sessions'], contactEventFilter)
    ])
    const ga4Date = (value: string) => /^\d{8}$/.test(value) ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}` : value
    const daily = dailyRange.rows.filter(row => ga4Date(row.dimensions[0]) >= start && ga4Date(row.dimensions[0]) <= end)
    const previousDaily = dailyRange.rows.filter(row => ga4Date(row.dimensions[0]) >= previousStart && ga4Date(row.dimensions[0]) < start)
    const sources = sourcesResult.rows
    const pages = pagesResult.rows
    const sourcePages = sourcePagesResult.rows
    const devices = devicesResult.rows
    const locations = locationsResult.rows
    const conversionEvents = conversionEventsResult.rows
    const eventDetails = eventDetailsResult.rows
    const peakHours = peakHoursResult.rows.map(row => ({ dayOfWeek: Number(row.dimensions[0] || 0), hourOfDay: Number(row.dimensions[1] || 0), sessions: row.metrics[0] || 0, views: row.metrics[1] || 0, contacts: row.metrics[2] || 0 }))
    const pageContactSessions = pageContactSessionsResult.rows
    const dailyRows = daily.map(row => ({ date: `${row.dimensions[0].slice(0, 4)}-${row.dimensions[0].slice(4, 6)}-${row.dimensions[0].slice(6, 8)}`, pageViews: row.metrics[0], users: row.metrics[1], newUsers: row.metrics[2], sessions: row.metrics[3], contacts: row.metrics[4], attentionSeconds: row.metrics[5] }))
    const totals = dailyRows.reduce((sum, row) => ({ pageViews: sum.pageViews + row.pageViews, users: sum.users + row.users, newUsers: sum.newUsers + row.newUsers, sessions: sum.sessions + row.sessions, contacts: sum.contacts + row.contacts, contactSessions: sum.contactSessions + row.contacts, attentionSeconds: sum.attentionSeconds + row.attentionSeconds * row.sessions }), { pageViews: 0, users: 0, newUsers: 0, sessions: 0, contacts: 0, contactSessions: 0, attentionSeconds: 0 })
    totals.attentionSeconds = totals.sessions ? Math.round(totals.attentionSeconds / totals.sessions) : 0
    const previousRows = previousDaily.map(row => ({ pageViews: row.metrics[0], users: row.metrics[1], newUsers: row.metrics[2], sessions: row.metrics[3], contacts: row.metrics[4], attentionSeconds: row.metrics[5] }))
    const previousTotals = previousRows.reduce<{ pageViews: number, users: number, newUsers: number, sessions: number, contacts: number, contactSessions: number, attentionSeconds: number }>((sum, row) => ({ pageViews: sum.pageViews + row.pageViews, users: sum.users + row.users, newUsers: sum.newUsers + row.newUsers, sessions: sum.sessions + row.sessions, contacts: sum.contacts + row.contacts, contactSessions: sum.contactSessions + row.contacts, attentionSeconds: sum.attentionSeconds + row.attentionSeconds * row.sessions }), { pageViews: 0, users: 0, newUsers: 0, sessions: 0, contacts: 0, contactSessions: 0, attentionSeconds: 0 })
    previousTotals.attentionSeconds = previousTotals.sessions ? Math.round(previousTotals.attentionSeconds / previousTotals.sessions) : 0
    const sourceRows = sources.map(row => ({ source: row.dimensions[0] || 'Direto', medium: row.dimensions[1] || 'direto', campaign: row.dimensions[2] || '', page: '', device: '', browser: '', pageViews: row.metrics[0], users: row.metrics[1], newUsers: row.metrics[2], sessions: row.metrics[3], conversions: row.metrics[4], generalClicks: 0, contactClicks: row.metrics[4], whatsappClicks: 0, signUps: 0, logins: 0 }))
    const sourceTotals = Array.from(sourceRows.reduce((map, row) => map.set(row.source, (map.get(row.source) || 0) + row.sessions), new Map<string, number>())).map(([name, value]) => ({ name, value }))
    const isWhatsApp = (value: string) => /(?:wa\.me|api\.whatsapp\.com|web\.whatsapp\.com|whatsapp)/i.test(value)
    const clickDetails = eventDetails
      .filter(row => ['click', 'file_download', 'whatsapp_click', 'whatsapp_contact'].includes(row.dimensions[1]) || Boolean(row.dimensions[5]))
      .map(row => {
        const eventName = row.dimensions[1] || 'click'
        const destination = row.dimensions[5] || ''
        return {
          date: ga4Date(row.dimensions[0]), path: row.dimensions[2] || '/', label: row.dimensions[3] || (eventName === 'file_download' ? 'Download de arquivo' : isWhatsApp(destination) ? 'WhatsApp' : 'Link externo'), buttonId: row.dimensions[4] || undefined, destination: destination || undefined,
          intent: eventName === 'file_download' ? 'download' : isWhatsApp(destination) || eventName === 'whatsapp_click' || eventName === 'whatsapp_contact' ? 'whatsapp' : 'link_externo', isContactLead: isWhatsApp(destination) || eventName === 'whatsapp_click' || eventName === 'whatsapp_contact' ? 1 : 0,
          clicks: row.metrics[0], sessions: row.metrics[1]
        }
      })
    const contactDetails = eventDetails
      .filter(row => ['form_start', 'form_submit'].includes(row.dimensions[1]))
      .map(row => ({ date: ga4Date(row.dimensions[0]), type: row.dimensions[1], path: row.dimensions[2] || '/', contacts: row.metrics[0] }))
    const formClicks = contactDetails
      .filter(item => item.type === 'form_submit')
      .map(item => ({ date: item.date, path: item.path, label: 'Formulário enviado', intent: 'contato', isContactLead: 1, clicks: item.contacts, sessions: 0 }))
    const eventType = (name: string) => name === 'form_submit' ? 'contato' : name === 'file_download' ? 'download' : /whatsapp/i.test(name) ? 'whatsapp' : name === 'purchase' ? 'compra' : 'outro'
    const pageConversionMap = new Map<string, { path: string, sessions: number, whatsappClicks: number, signUps: number, contactSessions: number }>()
    pages.forEach(row => {
      const path = row.dimensions[0] || '/'
      pageConversionMap.set(path, { path, sessions: row.metrics[5] || 0, whatsappClicks: 0, signUps: 0, contactSessions: 0 })
    })
    pageContactSessions.forEach(row => {
      const path = row.dimensions[1] || '/'
      const current = pageConversionMap.get(path) || { path, sessions: 0, whatsappClicks: 0, signUps: 0, contactSessions: 0 }
      current.contactSessions += row.metrics[0] || 0
      pageConversionMap.set(path, current)
    })
    eventDetails.forEach(row => {
      const eventName = row.dimensions[1] || ''
      if (eventName !== 'whatsapp_contact' && eventName !== 'whatsapp_click' && eventName !== 'sign_up') return
      const path = row.dimensions[2] || '/'
      const current = pageConversionMap.get(path) || { path, sessions: 0, whatsappClicks: 0, signUps: 0, contactSessions: 0 }
      if (eventName === 'whatsapp_contact' || eventName === 'whatsapp_click') current.whatsappClicks += row.metrics[0] || 0
      if (eventName === 'sign_up') current.signUps += row.metrics[0] || 0
      pageConversionMap.set(path, current)
    })
    return json({ totals, previousTotals, daily: dailyRows, sources: sourceTotals, pages: pages.map(row => ({ path: row.dimensions[0] || '/', views: row.metrics[0], title: row.dimensions[0] || '/', attentionSeconds: Math.round(row.metrics[3]), exitRate: Math.round(row.metrics[4] * 1000) / 10 })), sourcePages: sourcePages.map(row => ({ source: row.dimensions[0] || 'Direto', path: row.dimensions[1] || '/', views: row.metrics[0], users: row.metrics[1] })), sourceMediumResults: sourceRows, devices: devices.map(row => ({ device: row.dimensions[0] || 'desktop', browser: row.dimensions[1] || 'Outro', views: row.metrics[0], users: row.metrics[1], newUsers: row.metrics[2], sessions: row.metrics[3], conversions: row.metrics[4] })), locations: locations.map(row => ({ country: row.dimensions[0], region: row.dimensions[1], city: row.dimensions[2], views: row.metrics[0], users: row.metrics[1], sessions: row.metrics[3], conversions: row.metrics[4] })), contactDetails, clickDetails: [...clickDetails, ...formClicks], conversionEvents: conversionEvents.filter(row => row.metrics[0] > 0).map(row => ({ date: ga4Date(row.dimensions[0]), type: eventType(row.dimensions[1]), name: row.dimensions[1] || 'Evento-chave GA4', stage: 'confirmada', path: row.dimensions[2] || '/', conversions: row.metrics[0], sessions: row.metrics[1] })), pageConversionResults: Array.from(pageConversionMap.values()).filter(row => row.sessions > 0 || row.contactSessions > 0), peakHours, filterPages: pages.map(row => ({ path: row.dimensions[0] || '/' })), filterSources: sourceRows.map(row => ({ source: row.source })), filterMediums: sourceRows.map(row => ({ medium: row.medium })), filterCampaigns: sourceRows.map(row => ({ campaign: row.campaign })), filterDevices: devices.map(row => ({ device: row.dimensions[0] || 'desktop' })), filterBrowsers: devices.map(row => ({ browser: row.dimensions[1] || 'Outro' })), periodDays: dailyRows.length, sourceKind: 'ga4' })
  } catch (error) { return json({ error: error instanceof Error ? error.message : 'Não foi possível consultar o GA4.' }, 502) }
}

export function ga4StoredRangeQuery(dailyTable: string, monthlyTable: string, columns: string[], siteId: string, propertyId: string, start: string, end: string, today: string) {
  const dailyCutoff = shiftMonths(today, -5)
  const monthlyEnd = monthStart(end < dailyCutoff ? end : shiftDate(dailyCutoff, -1))
  const parts: string[] = []
  const params: unknown[] = []
  if (start < dailyCutoff) {
    parts.push(`select ${columns.join(', ')}, month_start as period_date from ${monthlyTable} where supabase_site_id = ? and property_id = ? and month_start >= ? and month_start <= ?`)
    params.push(siteId, propertyId, monthStart(start), monthlyEnd)
  }
  if (end >= dailyCutoff) {
    parts.push(`select ${columns.join(', ')}, metric_date as period_date from ${dailyTable} where supabase_site_id = ? and property_id = ? and metric_date >= ? and metric_date <= ?`)
    params.push(siteId, propertyId, start > dailyCutoff ? start : dailyCutoff, end)
  }
  return { sql: parts.join(' union all '), params }
}

export function ga4Number(row: Record<string, unknown>, key: string) { return Number(row[key] || 0) }
export function ga4Text(row: Record<string, unknown>, key: string, fallback = '') { return typeof row[key] === 'string' && row[key] ? row[key] as string : fallback }
export function ga4FilterRows(rows: Array<Record<string, unknown>>, filters: Record<string, string>, fields: Record<string, string>) {
  return rows.filter(row => Object.entries(fields).every(([filter, column]) => !filters[filter] || ga4Text(row, column).toLowerCase() === filters[filter].toLowerCase()))
}

export function ga4Aggregate(rows: Array<Record<string, unknown>>, keys: string[], sums: string[]) {
  const map = new Map<string, Record<string, unknown>>()
  for (const row of rows) {
    const key = keys.map(column => ga4Text(row, column)).join('\u001f')
    const current = map.get(key) || Object.fromEntries(keys.map(column => [column, row[column]]))
    for (const column of sums) current[column] = ga4Number(current, column) + ga4Number(row, column)
    map.set(key, current)
  }
  return Array.from(map.values())
}

export async function ga4Analytics(request: Request, env: Env, query: URLSearchParams) {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return json({ error: 'A integração GA4 ainda não foi configurada no servidor.' }, 503)
  const user = await authenticatedUser(request, env)
  if (!user) return json({ error: 'Sessão inválida.' }, 401)
  const site = await ownedSite(compactText(query.get('siteId'), 64), user, env)
  if (!site) return json({ error: 'Site não encontrado.' }, 404)
  const connectionResult = await env.ANALIZI_EVENTS.batch([
    env.ANALIZI_EVENTS.prepare('select property_id, last_synced_at, last_error from ga4_connections where supabase_site_id = ?').bind(site.id)
  ]) as Array<{ results?: Array<{ property_id: string, last_synced_at?: string | null, last_error?: string | null }> }>
  const connection = connectionResult[0]?.results?.[0]
  if (!connection) return json({ error: 'Nenhuma propriedade GA4 está conectada a este site.' }, 404)

  const today = isoDateInTimeZone(new Date(), ANALYTICS_TIMEZONE)
  const end = validDate(query.get('end')) && query.get('end')! < today ? query.get('end')! : shiftDate(today, -1)
  const start = validDate(query.get('start')) && query.get('start')! <= end ? query.get('start')! : shiftDate(end, -6)
  const group = query.get('group') || 'day'
  const dailyCutoff = shiftMonths(today, -5)
  if (start < dailyCutoff && (group === 'day' || group === 'week')) {
    return json({ error: 'Períodos acima de seis meses só podem ser analisados com granularidade mensal ou superior.' }, 400)
  }
  const filters = {
    page: compactText(query.get('page'), 1024),
    source: compactText(query.get('source'), 120),
    medium: compactText(query.get('medium'), 120),
    campaign: compactText(query.get('campaign'), 240),
    device: compactText(query.get('device'), 32),
    browser: compactText(query.get('browser'), 80),
  }
  try {
    const periodDays = Math.max(1, Math.floor((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) + 1)
    const previousStart = shiftDate(start, -periodDays)
    const previousEnd = shiftDate(start, -1)
    const tableQueries = [
      ga4StoredRangeQuery('ga4_daily_metrics', 'ga4_monthly_metrics', ['sessions', 'users', 'new_users', 'page_views', 'key_events', 'average_session_duration'], site.id, connection.property_id, start, end, today),
      ga4StoredRangeQuery('ga4_daily_source_medium_results', 'ga4_monthly_source_medium_results', ['source', 'medium', 'campaign', 'sessions', 'page_views', 'users', 'new_users', 'key_events', 'general_clicks', 'contact_clicks', 'whatsapp_clicks', 'sign_ups', 'logins', 'conversions'], site.id, connection.property_id, start, end, today),
      ga4StoredRangeQuery('ga4_daily_pages', 'ga4_monthly_pages', ['page_path', 'page_views', 'users', 'sessions', 'key_events', 'bounce_rate', 'average_session_duration'], site.id, connection.property_id, start, end, today),
      ga4StoredRangeQuery('ga4_daily_source_pages', 'ga4_monthly_source_pages', ['source', 'landing_page', 'sessions', 'users'], site.id, connection.property_id, start, end, today),
      ga4StoredRangeQuery('ga4_daily_devices', 'ga4_monthly_devices', ['device_type', 'browser', 'sessions', 'users', 'new_users', 'page_views', 'key_events'], site.id, connection.property_id, start, end, today),
      ga4StoredRangeQuery('ga4_daily_locations', 'ga4_monthly_locations', ['country', 'region', 'city', 'sessions', 'users', 'page_views', 'key_events'], site.id, connection.property_id, start, end, today),
      ga4StoredRangeQuery('ga4_daily_contacts', 'ga4_monthly_contacts', ['contact_type', 'page_path', 'contacts', 'sessions'], site.id, connection.property_id, start, end, today),
      ga4StoredRangeQuery('ga4_daily_clicks', 'ga4_monthly_clicks', ['dimension_key', 'page_path', 'label', 'button_id', 'destination', 'intent', 'is_contact_lead', 'clicks', 'sessions'], site.id, connection.property_id, start, end, today),
      ga4StoredRangeQuery('ga4_daily_conversion_events', 'ga4_monthly_conversion_events', ['conversion_type', 'conversion_name', 'conversion_stage', 'page_path', 'conversions', 'sessions'], site.id, connection.property_id, start, end, today),
      ga4StoredRangeQuery('ga4_daily_peak_hours', 'ga4_monthly_peak_hours', ['day_of_week', 'hour_of_day', 'sessions', 'page_views', 'key_events'], site.id, connection.property_id, start, end, today),
      ga4StoredRangeQuery('ga4_daily_metrics', 'ga4_monthly_metrics', ['sessions', 'users', 'new_users', 'page_views', 'key_events', 'average_session_duration'], site.id, connection.property_id, previousStart, previousEnd, today),
    ]
    const result = await env.ANALIZI_EVENTS.batch(tableQueries.map(item => env.ANALIZI_EVENTS.prepare(item.sql).bind(...item.params))) as Array<{ results?: Array<Record<string, unknown>> }>
    const rows = result.map(item => item.results || [])
    const metricRows = rows[0]
    const sourceRows = ga4FilterRows(rows[1], filters, { source: 'source', medium: 'medium', campaign: 'campaign' })
    const pageRows = ga4FilterRows(rows[2], filters, { page: 'page_path' })
    const sourcePageRows = ga4FilterRows(rows[3], filters, { page: 'landing_page', source: 'source' })
    const deviceRows = ga4FilterRows(rows[4], filters, { device: 'device_type', browser: 'browser' })
    const locationRows = rows[5]
    const contactRows = ga4FilterRows(rows[6], filters, { page: 'page_path' })
    const clickRows = ga4FilterRows(rows[7], filters, { page: 'page_path' })
    const conversionRows = ga4FilterRows(rows[8], filters, { page: 'page_path' })
    const peakRows = rows[9]
    const previousMetricRows = rows[10]

    const daily = metricRows
      .map(row => ({ date: ga4Text(row, 'period_date'), pageViews: ga4Number(row, 'page_views'), users: ga4Number(row, 'users'), newUsers: ga4Number(row, 'new_users'), sessions: ga4Number(row, 'sessions'), contacts: ga4Number(row, 'key_events'), attentionSeconds: ga4Number(row, 'average_session_duration') }))
      .sort((a, b) => a.date.localeCompare(b.date))
    const totals = daily.reduce((sum, row) => ({ pageViews: sum.pageViews + row.pageViews, users: sum.users + row.users, newUsers: sum.newUsers + row.newUsers, sessions: sum.sessions + row.sessions, contacts: sum.contacts + row.contacts, contactSessions: sum.contactSessions + row.contacts, attentionSeconds: sum.attentionSeconds + row.attentionSeconds * row.sessions }), { pageViews: 0, users: 0, newUsers: 0, sessions: 0, contacts: 0, contactSessions: 0, attentionSeconds: 0 })
    totals.attentionSeconds = totals.sessions ? Math.round(totals.attentionSeconds / totals.sessions) : 0
    const sourceMediumResults = ga4Aggregate(sourceRows, ['source', 'medium', 'campaign'], ['sessions', 'page_views', 'users', 'new_users', 'key_events', 'general_clicks', 'contact_clicks', 'whatsapp_clicks', 'sign_ups', 'logins', 'conversions']).map(row => ({ source: ga4Text(row, 'source', 'Direto'), medium: ga4Text(row, 'medium', 'direto'), campaign: ga4Text(row, 'campaign'), page: '', device: '', browser: '', pageViews: ga4Number(row, 'page_views'), users: ga4Number(row, 'users'), newUsers: ga4Number(row, 'new_users'), sessions: ga4Number(row, 'sessions'), conversions: ga4Number(row, 'conversions'), generalClicks: ga4Number(row, 'general_clicks'), contactClicks: ga4Number(row, 'contact_clicks'), whatsappClicks: ga4Number(row, 'whatsapp_clicks'), signUps: ga4Number(row, 'sign_ups'), logins: ga4Number(row, 'logins') }))
    const sources = Array.from(sourceMediumResults.reduce((map, row) => map.set(row.source, (map.get(row.source) || 0) + row.sessions), new Map<string, number>())).map(([name, value]) => ({ name, value }))
    const pageAggregates = new Map<string, { page_views: number, users: number, sessions: number, key_events: number, attention_weight: number, bounce_weight: number }>()
    pageRows.forEach(row => {
      const path = ga4Text(row, 'page_path', '/')
      const current = pageAggregates.get(path) || { page_views: 0, users: 0, sessions: 0, key_events: 0, attention_weight: 0, bounce_weight: 0 }
      const sessions = ga4Number(row, 'sessions')
      current.page_views += ga4Number(row, 'page_views')
      current.users += ga4Number(row, 'users')
      current.sessions += sessions
      current.key_events += ga4Number(row, 'key_events')
      current.attention_weight += ga4Number(row, 'average_session_duration') * sessions
      current.bounce_weight += ga4Number(row, 'bounce_rate') * sessions
      pageAggregates.set(path, current)
    })
    const pages = Array.from(pageAggregates.entries()).map(([path, row]) => ({ path, views: row.page_views, title: path, attentionSeconds: row.sessions ? Math.round(row.attention_weight / row.sessions) : 0, exitRate: row.sessions ? Math.round((row.bounce_weight / row.sessions) * 10) / 10 : 0 }))
    const sourcePages = ga4Aggregate(sourcePageRows, ['source', 'landing_page'], ['sessions', 'users']).map(row => ({ source: ga4Text(row, 'source', 'Direto'), path: ga4Text(row, 'landing_page', '/'), views: ga4Number(row, 'sessions'), users: ga4Number(row, 'users') }))
    const devices = ga4Aggregate(deviceRows, ['device_type', 'browser'], ['page_views', 'users', 'new_users', 'sessions', 'key_events']).map(row => ({ device: ga4Text(row, 'device_type', 'desktop'), browser: ga4Text(row, 'browser', 'Outro'), views: ga4Number(row, 'page_views'), users: ga4Number(row, 'users'), newUsers: ga4Number(row, 'new_users'), sessions: ga4Number(row, 'sessions'), conversions: ga4Number(row, 'key_events') }))
    const locations = ga4Aggregate(locationRows, ['country', 'region', 'city'], ['page_views', 'users', 'sessions', 'key_events']).map(row => ({ country: ga4Text(row, 'country'), region: ga4Text(row, 'region'), city: ga4Text(row, 'city'), views: ga4Number(row, 'page_views'), users: ga4Number(row, 'users'), sessions: ga4Number(row, 'sessions'), conversions: ga4Number(row, 'key_events') }))
    const contactDetails = ga4Aggregate(contactRows, ['period_date', 'contact_type', 'page_path'], ['contacts', 'sessions']).map(row => ({ date: ga4Text(row, 'period_date'), type: ga4Text(row, 'contact_type'), path: ga4Text(row, 'page_path', '/'), contacts: ga4Number(row, 'contacts') }))
    const clickDetails = ga4Aggregate(clickRows, ['period_date', 'dimension_key'], ['clicks', 'sessions']).map(row => ({ date: ga4Text(row, 'period_date'), path: ga4Text(row, 'page_path', '/'), label: ga4Text(row, 'label', 'Link externo'), buttonId: ga4Text(row, 'button_id') || undefined, destination: ga4Text(row, 'destination') || undefined, intent: ga4Text(row, 'intent', 'link_externo'), isContactLead: ga4Number(row, 'is_contact_lead'), clicks: ga4Number(row, 'clicks'), sessions: ga4Number(row, 'sessions') }))
    const conversionEvents = ga4Aggregate(conversionRows, ['period_date', 'conversion_type', 'conversion_name', 'conversion_stage', 'page_path'], ['conversions', 'sessions']).map(row => ({ date: ga4Text(row, 'period_date'), type: ga4Text(row, 'conversion_type'), name: ga4Text(row, 'conversion_name'), stage: ga4Text(row, 'conversion_stage', 'confirmada'), path: ga4Text(row, 'page_path', '/'), conversions: ga4Number(row, 'conversions'), sessions: ga4Number(row, 'sessions') }))
    const peakHours = ga4Aggregate(peakRows, ['day_of_week', 'hour_of_day'], ['sessions', 'page_views', 'key_events']).map(row => ({ dayOfWeek: ga4Number(row, 'day_of_week'), hourOfDay: ga4Number(row, 'hour_of_day'), sessions: ga4Number(row, 'sessions'), views: ga4Number(row, 'page_views'), contacts: ga4Number(row, 'key_events') }))
    const previousTotals = previousMetricRows.reduce<{ pageViews: number, users: number, newUsers: number, sessions: number, contacts: number, contactSessions: number, attentionSeconds: number }>((sum, row) => ({ pageViews: sum.pageViews + ga4Number(row, 'page_views'), users: sum.users + ga4Number(row, 'users'), newUsers: sum.newUsers + ga4Number(row, 'new_users'), sessions: sum.sessions + ga4Number(row, 'sessions'), contacts: sum.contacts + ga4Number(row, 'key_events'), contactSessions: sum.contactSessions + ga4Number(row, 'key_events'), attentionSeconds: sum.attentionSeconds + ga4Number(row, 'average_session_duration') * ga4Number(row, 'sessions') }), { pageViews: 0, users: 0, newUsers: 0, sessions: 0, contacts: 0, contactSessions: 0, attentionSeconds: 0 })
    previousTotals.attentionSeconds = previousTotals.sessions ? Math.round(previousTotals.attentionSeconds / previousTotals.sessions) : 0
    const pageConversionMap = new Map<string, { path: string, sessions: number, whatsappClicks: number, signUps: number, contactSessions: number }>()
    pages.forEach(row => pageConversionMap.set(row.path, { path: row.path, sessions: 0, whatsappClicks: 0, signUps: 0, contactSessions: 0 }))
    pageRows.forEach(row => {
      const path = ga4Text(row, 'page_path', '/')
      const current = pageConversionMap.get(path) || { path, sessions: 0, whatsappClicks: 0, signUps: 0, contactSessions: 0 }
      current.sessions += ga4Number(row, 'sessions')
      pageConversionMap.set(path, current)
    })
    contactRows.forEach(row => {
      const path = ga4Text(row, 'page_path', '/')
      const current = pageConversionMap.get(path) || { path, sessions: 0, whatsappClicks: 0, signUps: 0, contactSessions: 0 }
      if (ga4Text(row, 'contact_type') === 'contact_session') current.contactSessions += ga4Number(row, 'sessions')
      if (ga4Text(row, 'contact_type') === 'form_submit') current.signUps += ga4Number(row, 'contacts')
      pageConversionMap.set(path, current)
    })
    clickRows.forEach(row => {
      if (ga4Text(row, 'intent') !== 'whatsapp') return
      const path = ga4Text(row, 'page_path', '/')
      const current = pageConversionMap.get(path) || { path, sessions: 0, whatsappClicks: 0, signUps: 0, contactSessions: 0 }
      current.whatsappClicks += ga4Number(row, 'clicks')
      pageConversionMap.set(path, current)
    })
    return json({ totals, previousTotals, daily, sources, pages, sourcePages, sourceMediumResults, devices, locations, contactDetails, clickDetails, conversionEvents, pageConversionResults: Array.from(pageConversionMap.values()).filter(row => row.sessions > 0 || row.contactSessions > 0), peakHours, filterPages: pages.map(row => ({ path: row.path })), filterSources: sourceMediumResults.map(row => ({ source: row.source })), filterMediums: sourceMediumResults.map(row => ({ medium: row.medium })), filterCampaigns: sourceMediumResults.map(row => ({ campaign: row.campaign })), filterDevices: devices.map(row => ({ device: row.device })), filterBrowsers: devices.map(row => ({ browser: row.browser })), periodDays: daily.length, sourceKind: 'ga4', dataSource: 'd1', granularity: start < dailyCutoff ? (end >= dailyCutoff ? 'mixed' : 'monthly') : 'daily', lastSyncedAt: connection.last_synced_at || null, lastSyncError: connection.last_error || null })
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Não foi possível consultar os dados persistidos do GA4.' }, 500)
  }
}
