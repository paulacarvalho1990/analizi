import { ANALYTICS_TIMEZONE, isoDateInTimeZone, shiftDate, validDate } from './dates'
import { Env } from './env'
import { compactText, json } from './http'
import { trackerId } from './tracker-sites'

export const SQL_NORMALIZED_SOURCE = `case
  when lower(source) in ('l.wl.co', 'wl.co', 'wa.me', 'whatsapp', 'api.whatsapp.com', 'web.whatsapp.com') or lower(source) like '%whatsapp.com' then 'WhatsApp'
  when lower(source) in ('facebook.com', 'm.facebook.com', 'l.facebook.com', 'lm.facebook.com', 'web.facebook.com', 'touch.facebook.com', 'fb.com', 'fb.me', 'facebook') or lower(source) like '%facebook.com' then 'Facebook'
  when lower(source) in ('instagram.com', 'l.instagram.com', 'm.instagram.com', 'ig', 'ig.me', 'instagram') or lower(source) like '%instagram.com' then 'Instagram'
  when lower(source) in ('google', 'google.com', 'google.com.br', 'www.google.com') or lower(source) like '%google.com%' then 'Google'
  when lower(source) in ('tiktok', 'tiktok.com', 'vm.tiktok.com', 'm.tiktok.com') or lower(source) like '%tiktok.com' then 'TikTok'
  when lower(source) in ('youtube', 'youtube.com', 'youtu.be', 'm.youtube.com') or lower(source) like '%youtube.com' then 'YouTube'
  when lower(source) in ('t.co', 'twitter', 'twitter.com', 'x.com', 'mobile.twitter.com') then 'X (Twitter)'
  when lower(source) in ('linkedin', 'linkedin.com', 'lnkd.in', 'm.linkedin.com') then 'LinkedIn'
  when lower(source) in ('pinterest', 'pinterest.com', 'pin.it', 'br.pinterest.com') then 'Pinterest'
  when lower(source) in ('telegram', 't.me', 'telegram.org', 'telegram.me', 'web.telegram.org') then 'Telegram'
  when lower(source) in ('threads', 'threads.net', 'l.threads.net') then 'Threads'
  when lower(source) in ('mercadolivre', 'mercadolivre.com.br', 'mercadolivre.com', 'mercadolibre.com') then 'Mercado Livre'
  when lower(source) in ('shopee', 'shopee.com.br', 'shopee.com', 'shp.ee') then 'Shopee'
  when lower(source) in ('bing', 'bing.com') then 'Bing'
  when lower(source) in ('yahoo', 'yahoo.com', 'br.yahoo.com') then 'Yahoo'
  when lower(source) in ('duckduckgo', 'duckduckgo.com') then 'DuckDuckGo'
  when lower(source) in ('kwai', 'kwai.com', 'kwai.app') then 'Kwai'
  when lower(source) in ('reddit', 'reddit.com', 'redd.it') then 'Reddit'
  when lower(source) in ('globo', 'globo.com', 'g1.globo.com', 'ge.globo.com') then 'Globo'
  when lower(source) in ('uol', 'uol.com.br', 'noticias.uol.com.br') then 'UOL'
  when lower(source) in ('direto', 'direct', '(direct)', 'none', '') or source is null then 'Direto'
  else source
end`

export const SQL_NORMALIZED_MEDIUM = `case
  when lower(coalesce(medium, '')) in ('', 'none', '(none)', 'null') then 'direto'
  else lower(trim(medium))
end`

export const SQL_NORMALIZED_DEVICE = `coalesce(nullif(lower(trim(device_type)), ''), 'desktop')`
export const SQL_NORMALIZED_BROWSER = `coalesce(nullif(trim(browser), ''), 'Outro')`
export const SQL_NORMALIZED_CAMPAIGN = `coalesce(trim(campaign), '')`

export async function analytics(id: string, env: Env, query: URLSearchParams) {
  const safeId = trackerId(id)
  if (!safeId) return json({ error: 'Identificação inválida.' }, 400)
  const requestedDays = Math.min(730, Math.max(1, Math.floor(Number(query.get('days') || 7))))
  const requestedEnd = query.get('end')
  const requestedStart = query.get('start')
  const today = isoDateInTimeZone(new Date(), ANALYTICS_TIMEZONE)
  // Os dados são consolidados uma vez por dia (00h de Brasília), então os relatórios vão até ontem (D-1).
  const yesterday = shiftDate(today, -1)
  const end = validDate(requestedEnd) && requestedEnd! <= yesterday ? requestedEnd! : yesterday
  let start = validDate(requestedStart) ? requestedStart! : shiftDate(end, -requestedDays + 1)
  if (start > end) start = end
  const rawDays = Math.floor((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) + 1
  const period = Math.min(730, Math.max(1, rawDays))
  if (rawDays > 730) start = shiftDate(end, -729)
  const previousStart = shiftDate(start, -period)
  const group = query.get('group') || 'day'
  const groupExpressionsConsolidated: Record<string, string> = {
    day: "metric_date",
    week: "strftime('%Y-W%W', metric_date)",
    month: "strftime('%Y-%m', metric_date)",
    quarter: "strftime('%Y', metric_date) || '-T' || cast(((cast(strftime('%m', metric_date) as integer) - 1) / 3 + 1) as text)",
    semester: "strftime('%Y', metric_date) || '-S' || case when cast(strftime('%m', metric_date) as integer) <= 6 then '1' else '2' end",
    year: "strftime('%Y', metric_date)"
  }
  const groupConsolidated = groupExpressionsConsolidated[group] || groupExpressionsConsolidated.day
  const page = compactText(query.get('page'), 1024)
  const source = compactText(query.get('source'), 120)
  const medium = compactText(query.get('medium'), 120)
  const campaign = compactText(query.get('campaign'), 240)
  const device = compactText(query.get('device'), 32)
  const browser = compactText(query.get('browser'), 80)

  const hasDimensionFilter = Boolean(page || source || medium || campaign || device || browser)

  const buildSmWhere = (alias = '') => {
    const p = alias ? `${alias}.` : ''
    let sql = ''
    const params: unknown[] = []
    if (page) { sql += ` and ${p}page_path = ?`; params.push(page) }
    if (source) { sql += ` and lower(${p}source) = lower(?)`; params.push(source) }
    if (medium) { sql += ` and lower(${p}medium) = lower(?)`; params.push(medium) }
    if (campaign) { sql += ` and lower(${p}campaign) = lower(?)`; params.push(campaign) }
    if (device) { sql += ` and lower(${p}device_type) = lower(?)`; params.push(device) }
    if (browser) { sql += ` and lower(${p}browser) = lower(?)`; params.push(browser) }
    return { sql, params }
  }

  const smWhere = buildSmWhere()
  const pageFilterDaily = page ? ' and page_path = ?' : ''
  const sourceFilterDaily = source ? ' and lower(source) = lower(?)' : ''

  // 100% das métricas são extraídas das tabelas consolidadas diárias
  const results = await env.ANALIZI_EVENTS.batch([
    // 0: totals (Conceitos alinhados ao GA4: Key Events para contacts, Sessões convertidas para contactSessions, e Tempo médio de engajamento por usuário ativo)
    hasDimensionFilter
      ? env.ANALIZI_EVENTS.prepare(`
          select
            coalesce(sum(r.page_views), 0) as pageViews,
            coalesce(sum(r.sessions), 0) as sessions,
            coalesce(sum(r.users), 0) as users,
            coalesce(sum(r.new_users), 0) as newUsers,
            coalesce(sum(r.whatsapp_clicks + r.sign_ups + r.form_submits), 0) as contacts,
            coalesce(sum(r.conversions), 0) as contactSessions,
            coalesce(sum(r.whatsapp_clicks), 0) as whatsappContacts,
            coalesce(sum(r.sign_ups), 0) as signUps,
            coalesce(sum(r.logins), 0) as logins,
            coalesce(
              (select round(sum(p.average_engagement_seconds * coalesce(nullif(p.users, 0), p.page_views)) / nullif(sum(coalesce(nullif(p.users, 0), p.page_views)), 0))
               from daily_pages p
               where p.tracker_site_id = ? and p.metric_date >= ? and p.metric_date <= ?${page ? ' and p.page_path = ?' : ''}),
              0
            ) as attentionSeconds
          from daily_source_medium_results r
          where r.tracker_site_id = ? and r.metric_date >= ? and r.metric_date <= ?${smWhere.sql}
        `).bind(...[safeId, start, end, ...(page ? [page] : []), safeId, start, end, ...smWhere.params])
      : env.ANALIZI_EVENTS.prepare(`
          select
            coalesce(sum(m.page_views), 0) as pageViews,
            coalesce(sum(m.sessions), 0) as sessions,
            coalesce(sum(m.users), 0) as users,
            coalesce(sum(m.new_users), 0) as newUsers,
            coalesce(sum(m.whatsapp_contacts + m.sign_ups + m.form_submits), 0) as contacts,
            coalesce(sum(m.conversions), 0) as contactSessions,
            coalesce(sum(m.whatsapp_contacts), 0) as whatsappContacts,
            coalesce(sum(m.sign_ups), 0) as signUps,
            coalesce(sum(m.logins), 0) as logins,
            round(sum(m.average_engagement_seconds * coalesce(nullif(m.users, 0), m.sessions)) / nullif(sum(coalesce(nullif(m.users, 0), m.sessions)), 0)) as attentionSeconds
          from daily_metrics m
          where m.tracker_site_id = ? and m.metric_date >= ? and m.metric_date <= ?
        `).bind(safeId, start, end),
    // 1: sources
    hasDimensionFilter
      ? env.ANALIZI_EVENTS.prepare(`
          select source as name, sum(page_views) as value
          from daily_source_medium_results
          where tracker_site_id = ? and metric_date >= ? and metric_date <= ?${smWhere.sql}
          group by source
          order by value desc limit 8
        `).bind(safeId, start, end, ...smWhere.params)
      : env.ANALIZI_EVENTS.prepare(`
          select ${SQL_NORMALIZED_SOURCE} as name, sum(page_views) as value
          from daily_sources
          where tracker_site_id = ? and metric_date >= ? and metric_date <= ?
          group by ${SQL_NORMALIZED_SOURCE}
          order by value desc limit 8
        `).bind(safeId, start, end),
    // 2: pages (GA4: Tempo médio de engajamento por usuário na página e Taxa de saída = sessões não engajadas / sessões da página)
    hasDimensionFilter
      ? env.ANALIZI_EVENTS.prepare(`
          select
            r.page_path as path,
            (select max(dp.page_title) from daily_pages dp where dp.tracker_site_id = r.tracker_site_id and dp.page_path = r.page_path) as title,
            sum(r.page_views) as views,
            (select round(sum(dp.average_engagement_seconds * coalesce(nullif(dp.users, 0), dp.page_views)) / nullif(sum(coalesce(nullif(dp.users, 0), dp.page_views)), 0))
             from daily_pages dp where dp.tracker_site_id = r.tracker_site_id and dp.page_path = r.page_path and dp.metric_date >= ? and dp.metric_date <= ?) as attentionSeconds,
            (select round(sum(dp.exit_rate * dp.page_views) / nullif(sum(dp.page_views), 0), 1)
             from daily_pages dp where dp.tracker_site_id = r.tracker_site_id and dp.page_path = r.page_path and dp.metric_date >= ? and dp.metric_date <= ?) as exitRate,
            (select round(sum(dp.average_load_time_ms * dp.page_views) / nullif(sum(dp.page_views), 0))
             from daily_pages dp where dp.tracker_site_id = r.tracker_site_id and dp.page_path = r.page_path and dp.metric_date >= ? and dp.metric_date <= ?) as loadTimeMs
          from daily_source_medium_results r
          where r.tracker_site_id = ? and r.metric_date >= ? and r.metric_date <= ?${smWhere.sql}
          group by r.page_path
          order by views desc limit 250
        `).bind(start, end, start, end, start, end, safeId, start, end, ...smWhere.params)
      : env.ANALIZI_EVENTS.prepare(`
          select
            coalesce(page_path, '/') as path,
            max(page_title) as title,
            sum(page_views) as views,
            round(sum(average_engagement_seconds * coalesce(nullif(users, 0), page_views)) / nullif(sum(coalesce(nullif(users, 0), page_views)), 0)) as attentionSeconds,
            round(sum(exit_rate * page_views) / nullif(sum(page_views), 0), 1) as exitRate,
            round(sum(average_load_time_ms * page_views) / nullif(sum(page_views), 0)) as loadTimeMs
          from daily_pages
          where tracker_site_id = ? and metric_date >= ? and metric_date <= ?
          group by coalesce(page_path, '/')
          order by views desc limit 250
        `).bind(safeId, start, end),
    // 3: daily
    hasDimensionFilter
      ? env.ANALIZI_EVENTS.prepare(`
          select
            ${groupConsolidated} as date,
            sum(sessions) as sessions,
            sum(users) as users,
            sum(page_views) as pageViews,
            sum(whatsapp_clicks + sign_ups + form_submits) as contacts
          from daily_source_medium_results
          where tracker_site_id = ? and metric_date >= ? and metric_date <= ?${smWhere.sql}
          group by ${groupConsolidated}
          order by date
        `).bind(safeId, start, end, ...smWhere.params)
      : env.ANALIZI_EVENTS.prepare(`
          select
            ${groupConsolidated} as date,
            sum(sessions) as sessions,
            sum(users) as users,
            sum(page_views) as pageViews,
            sum(whatsapp_contacts + sign_ups + form_submits) as contacts
          from daily_metrics
          where tracker_site_id = ? and metric_date >= ? and metric_date <= ?
          group by ${groupConsolidated}
          order by date
        `).bind(safeId, start, end),
    // 4: sourcePages
    hasDimensionFilter
      ? env.ANALIZI_EVENTS.prepare(`
          select
            source,
            page_path as path,
            sum(page_views) as views,
            sum(users) as users
          from daily_source_medium_results
          where tracker_site_id = ? and metric_date >= ? and metric_date <= ?${smWhere.sql}
          group by source, page_path
          order by views desc limit 250
        `).bind(safeId, start, end, ...smWhere.params)
      : env.ANALIZI_EVENTS.prepare(`
          select
            ${SQL_NORMALIZED_SOURCE} as source,
            page_path as path,
            sum(page_views) as views,
            sum(users) as users
          from daily_source_pages
          where tracker_site_id = ? and metric_date >= ? and metric_date <= ?${pageFilterDaily}${sourceFilterDaily}
          group by ${SQL_NORMALIZED_SOURCE}, page_path
          order by views desc limit 250
        `).bind(...[safeId, start, end, ...(page ? [page] : []), ...(source ? [source] : [])]),
    // 5: contactDetails
    env.ANALIZI_EVENTS.prepare(`
      select
        metric_date as date,
        contact_type as type,
        page_path as path,
        sum(contacts) as contacts
      from daily_contacts
      where tracker_site_id = ? and metric_date >= ? and metric_date <= ?${pageFilterDaily}
      group by metric_date, contact_type, page_path
      order by date desc, contacts desc limit 250
    `).bind(...[safeId, start, end, ...(page ? [page] : [])]),
    // 6: clickDetails
    env.ANALIZI_EVENTS.prepare(`
      select
        metric_date as date,
        page_path as path,
        button_label as label,
        button_id as buttonId,
        destination,
        contact_intent as intent,
        is_contact_lead as isContactLead,
        sum(clicks) as clicks,
        sum(sessions) as sessions
      from daily_button_clicks
      where tracker_site_id = ? and metric_date >= ? and metric_date <= ?${pageFilterDaily}
      group by metric_date, page_path, button_label, button_id, destination, contact_intent, is_contact_lead
      order by clicks desc, date desc limit 250
    `).bind(...[safeId, start, end, ...(page ? [page] : [])]),
    // 7: previousTotals
    hasDimensionFilter
      ? env.ANALIZI_EVENTS.prepare(`
          select
            coalesce(sum(r.page_views), 0) as pageViews,
            coalesce(sum(r.sessions), 0) as sessions,
            coalesce(sum(r.users), 0) as users,
            coalesce(sum(r.new_users), 0) as newUsers,
            coalesce(sum(r.whatsapp_clicks + r.sign_ups + r.form_submits), 0) as contacts,
            coalesce(sum(r.conversions), 0) as contactSessions,
            coalesce(sum(r.whatsapp_clicks), 0) as whatsappContacts,
            coalesce(sum(r.sign_ups), 0) as signUps,
            coalesce(sum(r.logins), 0) as logins,
            coalesce(
              (select round(sum(p.average_engagement_seconds * coalesce(nullif(p.users, 0), p.page_views)) / nullif(sum(coalesce(nullif(p.users, 0), p.page_views)), 0))
               from daily_pages p
               where p.tracker_site_id = ? and p.metric_date >= ? and p.metric_date < ?${page ? ' and p.page_path = ?' : ''}),
              0
            ) as attentionSeconds
          from daily_source_medium_results r
          where r.tracker_site_id = ? and r.metric_date >= ? and r.metric_date < ?${smWhere.sql}
        `).bind(...[safeId, previousStart, start, ...(page ? [page] : []), safeId, previousStart, start, ...smWhere.params])
      : env.ANALIZI_EVENTS.prepare(`
          select
            coalesce(sum(m.page_views), 0) as pageViews,
            coalesce(sum(m.sessions), 0) as sessions,
            coalesce(sum(m.users), 0) as users,
            coalesce(sum(m.new_users), 0) as newUsers,
            coalesce(sum(m.whatsapp_contacts + m.sign_ups + m.form_submits), 0) as contacts,
            coalesce(sum(m.conversions), 0) as contactSessions,
            coalesce(sum(m.whatsapp_contacts), 0) as whatsappContacts,
            coalesce(sum(m.sign_ups), 0) as signUps,
            coalesce(sum(m.logins), 0) as logins,
            round(sum(m.average_engagement_seconds * coalesce(nullif(m.users, 0), m.sessions)) / nullif(sum(coalesce(nullif(m.users, 0), m.sessions)), 0)) as attentionSeconds
          from daily_metrics m
          where m.tracker_site_id = ? and m.metric_date >= ? and m.metric_date < ?
        `).bind(safeId, previousStart, start),
    // 8: pageComparison
    env.ANALIZI_EVENTS.prepare(`
      select
        coalesce(page_path, '/') as path,
        sum(case when metric_date >= ? and metric_date <= ? then page_views else 0 end) as currentViews,
        sum(case when metric_date >= ? and metric_date < ? then page_views else 0 end) as previousViews
      from daily_pages
      where tracker_site_id = ? and metric_date >= ? and metric_date <= ?
      group by path
      having currentViews > 0 or previousViews > 0
      order by currentViews desc limit 30
    `).bind(start, end, previousStart, start, safeId, previousStart, end),
    // 9: filterPages
    env.ANALIZI_EVENTS.prepare(`
      select distinct page_path as path from daily_pages where tracker_site_id = ? and metric_date >= ? and metric_date <= ? order by path limit 250
    `).bind(safeId, start, end),
    // 10: filterSources
    env.ANALIZI_EVENTS.prepare(`
      select distinct source from daily_source_medium_results where tracker_site_id = ? and metric_date >= ? and metric_date <= ? and source != '' order by source limit 100
    `).bind(safeId, start, end),
    // 11: locations (Cidade, Estado e País consolidados)
    env.ANALIZI_EVENTS.prepare(`
      select
        country,
        region,
        city,
        sum(page_views) as views,
        sum(users) as users,
        sum(sessions) as sessions,
        sum(conversions) as conversions
      from daily_locations
      where tracker_site_id = ? and metric_date >= ? and metric_date <= ?
      group by country, region, city
      order by views desc, users desc limit 250
    `).bind(safeId, start, end),
    // 12: filterMediums
    env.ANALIZI_EVENTS.prepare(`
      select distinct medium from daily_source_medium_results where tracker_site_id = ? and metric_date >= ? and metric_date <= ? and medium != '' order by medium limit 100
    `).bind(safeId, start, end),
    // 13: filterCampaigns
    env.ANALIZI_EVENTS.prepare(`
      select distinct campaign from daily_source_medium_results where tracker_site_id = ? and metric_date >= ? and metric_date <= ? and campaign != '' order by campaign limit 100
    `).bind(safeId, start, end),
    // 14: filterDevices
    env.ANALIZI_EVENTS.prepare(`
      select distinct device_type as device from daily_source_medium_results where tracker_site_id = ? and metric_date >= ? and metric_date <= ? and device_type != '' order by device limit 50
    `).bind(safeId, start, end),
    // 15: filterBrowsers
    env.ANALIZI_EVENTS.prepare(`
      select distinct browser from daily_source_medium_results where tracker_site_id = ? and metric_date >= ? and metric_date <= ? and browser != '' order by browser limit 50
    `).bind(safeId, start, end),
    // 16: devices (Tabela de Dispositivo na tela de Público)
    env.ANALIZI_EVENTS.prepare(`
      select
        device_type as device,
        browser,
        sum(sessions) as sessions,
        sum(page_views) as views,
        sum(users) as users,
        sum(new_users) as newUsers,
        sum(conversions) as conversions
      from daily_source_medium_results
      where tracker_site_id = ? and metric_date >= ? and metric_date <= ?${smWhere.sql}
      group by device_type, browser
      order by views desc, sessions desc limit 100
    `).bind(safeId, start, end, ...smWhere.params),
    // 17: sourceMediumResults (Tabela de Source/Medium na tela de Resultados)
    env.ANALIZI_EVENTS.prepare(`
      select
        source,
        medium,
        campaign,
        sum(sessions) as sessions,
        sum(page_views) as pageViews,
        sum(users) as users,
        sum(general_clicks) as generalClicks,
        sum(contact_clicks) as contactClicks,
        sum(whatsapp_clicks) as whatsappClicks,
        sum(sign_ups) as signUps,
        sum(conversions) as conversions
      from daily_source_medium_results
      where tracker_site_id = ? and metric_date >= ? and metric_date <= ?${smWhere.sql}
      group by source, medium, campaign
      order by sessions desc, pageViews desc limit 250
    `).bind(safeId, start, end, ...smWhere.params),
    // 18: peakHours (Distribuição por Dia da Semana e Hora do Dia para mapa de horários de pico)
    env.ANALIZI_EVENTS.prepare(`
      select
        cast(strftime('%w', occurred_at) as integer) as dayOfWeek,
        cast(strftime('%H', occurred_at) as integer) as hourOfDay,
        count(distinct session_id) as sessions,
        sum(event_name = 'page_view') as views,
        sum(event_name in ('whatsapp_contact', 'sign_up') or is_conversion = 1) as contacts
      from events
      where tracker_site_id = ? and date(occurred_at) >= ? and date(occurred_at) <= ?
      group by dayOfWeek, hourOfDay
      order by dayOfWeek asc, hourOfDay asc
    `).bind(safeId, start, end),
    // 19: conversões por página, sempre calculadas como sessões com contato ÷ sessões
    env.ANALIZI_EVENTS.prepare(`
      select
        page_path as path,
        sum(sessions) as sessions,
        sum(whatsapp_clicks) as whatsappClicks,
        sum(sign_ups) as signUps,
        sum(conversions) as contactSessions
      from daily_source_medium_results
      where tracker_site_id = ? and metric_date >= ? and metric_date <= ?${smWhere.sql}
      group by page_path
      order by contactSessions desc, sessions desc limit 250
    `).bind(safeId, start, end, ...smWhere.params),
    // 20: conversões e intenções detalhadas para a tela de Resultados
    env.ANALIZI_EVENTS.prepare(`
      select metric_date as date, conversion_type as type, conversion_name as name, conversion_stage as stage, page_path as path, sum(conversions) as conversions, sum(sessions) as sessions
      from daily_conversion_events
      where tracker_site_id = ? and metric_date >= ? and metric_date <= ?${smWhere.sql}
      group by metric_date, conversion_type, conversion_name, conversion_stage, page_path
      order by date desc, conversions desc limit 5000
    `).bind(safeId, start, end, ...smWhere.params),
  ]) as Array<{ results?: Array<Record<string, unknown>> }>

  const responseBody = {
    totals: results[0]?.results?.[0] ?? {},
    sources: results[1]?.results ?? [],
    pages: results[2]?.results ?? [],
    daily: results[3]?.results ?? [],
    sourcePages: results[4]?.results ?? [],
    contactDetails: results[5]?.results ?? [],
    clickDetails: results[6]?.results ?? [],
    previousTotals: results[7]?.results?.[0] ?? {},
    pageComparison: results[8]?.results ?? [],
    filterPages: results[9]?.results ?? [],
    filterSources: results[10]?.results ?? [],
    locations: results[11]?.results ?? [],
    filterMediums: results[12]?.results ?? [],
    filterCampaigns: results[13]?.results ?? [],
    filterDevices: results[14]?.results ?? [],
    filterBrowsers: results[15]?.results ?? [],
    devices: results[16]?.results ?? [],
    sourceMediumResults: results[17]?.results ?? [],
    peakHours: results[18]?.results ?? [],
    pageConversionResults: results[19]?.results ?? [],
    conversionEvents: results[20]?.results ?? [],
    periodDays: period, start, end, group,
    sourceKind: 'consolidated'
  }

  return json(responseBody, 200)
}
