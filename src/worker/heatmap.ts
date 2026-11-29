import { type AIInsight } from '../insights/engine'
import { SQL_NORMALIZED_MEDIUM, SQL_NORMALIZED_SOURCE } from './analytics'
import { Env } from './env'
import { compactText, json } from './http'
import { trackerId } from './tracker-sites'

export async function heatmapData(siteId: string, env: Env, searchParams: URLSearchParams): Promise<Response> {
  const safeId = trackerId(siteId)
  if (!safeId) return json({ error: 'Identificação inválida.' }, 400)

  const pagePath = searchParams.get('page') || '/'
  const deviceType = searchParams.get('device') || 'desktop'
  const requestedVersion = compactText(searchParams.get('version'), 40)
  const browser = compactText(searchParams.get('browser'), 80)
  const source = compactText(searchParams.get('source'), 120)
  const medium = compactText(searchParams.get('medium'), 120)
  const campaign = compactText(searchParams.get('campaign'), 240)
  const period = Math.min(Math.max(Number(searchParams.get('period')) || 30, 1), 90)

  const endDate = new Date().toISOString().slice(0, 10)
  const startDate = new Date(Date.now() - (period - 1) * 86400000).toISOString().slice(0, 10)

  let extraEventWhere = ''
  const extraEventParams: unknown[] = []
  if (browser) { extraEventWhere += ' and lower(coalesce(browser, \'\')) = lower(?)'; extraEventParams.push(browser) }
  if (source) { extraEventWhere += ` and lower(${SQL_NORMALIZED_SOURCE}) = lower(?)`; extraEventParams.push(source) }
  if (medium) { extraEventWhere += ` and lower(${SQL_NORMALIZED_MEDIUM}) = lower(?)`; extraEventParams.push(medium) }
  if (campaign) { extraEventWhere += ' and lower(coalesce(campaign, \'\')) = lower(?)'; extraEventParams.push(campaign) }

  // 1. Busca snapshots de layout que estiveram ativos no período.
  const versionsQuery = env.ANALIZI_EVENTS.prepare(`
    select layout_hash, viewport_width, viewport_height, page_height, layout_json, first_seen_at, last_seen_at, sample_count
    from page_layout_versions
    where tracker_site_id = ? and page_path = ? and device_type = ?
      and last_seen_at >= ? and first_seen_at <= ?
    order by sample_count desc, last_seen_at desc
    limit 30
  `).bind(safeId, pagePath, deviceType, startDate, `${endDate}T23:59:59`)
  const versionResults = await env.ANALIZI_EVENTS.batch([versionsQuery]) as Array<{ results?: Array<Record<string, unknown>> }>
  const versions = versionResults[0]?.results || []
  const activeVersion = versions.find((version) => String(version.layout_hash) === requestedVersion) || versions[0]

  // 2. Busca o layout atual como fallback para instalações anteriores à migration.
  const layoutQuery = env.ANALIZI_EVENTS.prepare(`
    select page_path, device_type, viewport_width, viewport_height, page_height, layout_json, updated_at
    from page_layouts
    where tracker_site_id = ? and page_path = ? and device_type = ?
    limit 1
  `).bind(safeId, pagePath, deviceType)

  // 2. Busca lista de páginas que têm layout gravado para o seletor
  const pagesListQuery = env.ANALIZI_EVENTS.prepare(`
    select distinct page_path from page_layouts where tracker_site_id = ? order by page_path asc limit 100
  `).bind(safeId)

  // 3. Busca cliques associados à versão selecionada.
  const clickVersionWhere = activeVersion?.layout_hash ? ` and json_extract(metadata_json, '$.layout_hash') = ?` : ''
  const clickVersionParams = activeVersion?.layout_hash ? [String(activeVersion.layout_hash)] : []
  const clicksQuery = env.ANALIZI_EVENTS.prepare(`
    select
      cast(json_extract(metadata_json, '$.click_x_pct') as integer) as x_pct,
      cast(json_extract(metadata_json, '$.click_y_px') as integer) as y_px,
      json_extract(metadata_json, '$.target_tag') as tag,
      json_extract(metadata_json, '$.button_label') as label,
      count(*) as count
    from events
    where tracker_site_id = ?
      and page_path = ?
      and (device_type = ? or (? = 'desktop' and device_type is null))
      and event_name in ('button_click', 'media_click', 'whatsapp_contact', 'sign_up', 'login', 'outbound_click', 'file_download')
      and json_extract(metadata_json, '$.click_x_pct') is not null
      and date(occurred_at) >= ? and date(occurred_at) <= ?${clickVersionWhere}${extraEventWhere}
    group by x_pct, round(y_px / 15), tag, label
    order by count desc
    limit 250
  `).bind(safeId, pagePath, deviceType, deviceType, startDate, endDate, ...clickVersionParams, ...extraEventParams)

  // 4. Busca consolidação de scroll depth
  const scrollQuery = env.ANALIZI_EVENTS.prepare(`
    select depth_bracket, sum(visitors) as visitors
    from daily_page_scroll
    where tracker_site_id = ? and page_path = ? and device_type = ?
      and metric_date >= ? and metric_date <= ?
    group by depth_bracket
  `).bind(safeId, pagePath, deviceType, startDate, endDate)

  // 5. Total de visitantes únicos na página para calcular % de retenção de scroll
  const visitorsQuery = env.ANALIZI_EVENTS.prepare(`
    select coalesce(sum(users), 0) as total_visitors
    from daily_pages
    where tracker_site_id = ? and page_path = ?
      and metric_date >= ? and metric_date <= ?
  `).bind(safeId, pagePath, startDate, endDate)

  // 6. Aberturas da página no mesmo aparelho (base para dados de rolagem anteriores ao marcador "0%")
  const pageOpensQuery = env.ANALIZI_EVENTS.prepare(`
    select count(*) as opens
    from events
    where tracker_site_id = ?
      and page_path = ?
      and (device_type = ? or (? = 'desktop' and device_type is null))
      and event_name = 'page_view'
      and date(occurred_at) >= ? and date(occurred_at) <= ?
  `).bind(safeId, pagePath, deviceType, deviceType, startDate, endDate)

  const results = await env.ANALIZI_EVENTS.batch([
    layoutQuery,
    pagesListQuery,
    clicksQuery,
    scrollQuery,
    visitorsQuery,
    pageOpensQuery
  ]) as Array<{ results?: Array<Record<string, unknown>> }>

  const layoutRow = activeVersion || results[0]?.results?.[0]
  const availablePages = (results[1]?.results || []).map((r) => String(r.page_path))
  const clicks = results[2]?.results || []
  const scrollRows = results[3]?.results || []
  const totalVisitors = Number(results[4]?.results?.[0]?.total_visitors || 0)

  let blocks: unknown[] = []
  if (layoutRow?.layout_json) {
    try {
      blocks = JSON.parse(String(layoutRow.layout_json))
    } catch {}
  }

  // Retenção de rolagem: % de quem abriu a página (no mesmo aparelho) e chegou a cada profundidade.
  // Base, em ordem de preferência:
  //   1. marcador "0%" enviado pelo rastreador a cada abertura de página (mesma origem do numerador);
  //   2. page_views do mesmo aparelho e página (eventos brutos ficam 30 dias);
  //   3. usuários da página (todos os aparelhos) — só como último recurso.
  const bracketVisitors: Record<string, number> = {}
  for (const s of scrollRows) bracketVisitors[String(s.depth_bracket)] = Number(s.visitors || 0)
  const pageOpens = Number(results[5]?.results?.[0]?.opens || 0)
  const deepest = Math.max(0, ...['25%', '50%', '75%', '100%'].map(k => bracketVisitors[k] || 0))
  const scrollBase = Math.max(bracketVisitors['0%'] || pageOpens || totalVisitors, deepest)

  const scrollRetention: Record<string, { visitors: number; percentage: number }> = {
    '0%': { visitors: scrollBase, percentage: scrollBase > 0 ? 100 : 0 },
    '25%': { visitors: 0, percentage: 0 },
    '50%': { visitors: 0, percentage: 0 },
    '75%': { visitors: 0, percentage: 0 },
    '100%': { visitors: 0, percentage: 0 },
  }
  for (const bracket of ['25%', '50%', '75%', '100%']) {
    const v = bracketVisitors[bracket] || 0
    scrollRetention[bracket] = { visitors: v, percentage: scrollBase > 0 ? Math.min(100, Math.round((v / scrollBase) * 100)) : 0 }
  }

  return json({
    pagePath,
    deviceType,
    availablePages,
    totalVisitors,
    layout: layoutRow ? {
      viewportWidth: layoutRow.viewport_width,
      viewportHeight: layoutRow.viewport_height,
      pageHeight: layoutRow.page_height,
      updatedAt: layoutRow.updated_at || layoutRow.last_seen_at,
      blocks
    } : null,
    activeVersion: activeVersion ? {
      hash: String(activeVersion.layout_hash),
      firstSeenAt: activeVersion.first_seen_at,
      lastSeenAt: activeVersion.last_seen_at,
      sampleCount: Number(activeVersion.sample_count || 0)
    } : null,
    versions: versions.map((version) => ({
      hash: String(version.layout_hash),
      firstSeenAt: version.first_seen_at,
      lastSeenAt: version.last_seen_at,
      sampleCount: Number(version.sample_count || 0)
    })),
    clicks,
    scrollRetention
  }, 200)
}

export type { AIInsight }
