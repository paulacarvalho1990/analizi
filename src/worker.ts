import { analytics } from './worker/analytics'
import { requireSiteAccess } from './worker/auth'
import { collect } from './worker/collect'
import { runDailyConsolidationAndCleanup, runMonthlyConsolidationAndRetention } from './worker/consolidation'
import { Env } from './worker/env'
import { ga4Analytics, ga4Connect, ga4Disconnect, ga4Properties, runScheduledGa4Sync } from './worker/ga4'
import { heatmapData } from './worker/heatmap'
import { generateAIInsights } from './worker/insights'
import { provisionTrackerSite, trackerStatus } from './worker/tracker-sites'
import { runScheduledWeeklyReports, weeklyReport } from './worker/weekly-reports'

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (request.method === 'OPTIONS' && (url.pathname.startsWith('/v1/ga4/') || url.pathname === '/v1/weekly-report' || /^\/v1\/(analytics|heatmap)\/|^\/v1\/tracker-sites\/[^/]+\/status$/i.test(url.pathname))) {
      return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'authorization, content-type' } })
    }
    if (url.pathname === '/v1/events' || url.pathname === '/v1/sync' || url.pathname === '/v1/collect') {
      return collect(request, env)
    }
    if (url.pathname === '/izi.js' || url.pathname === '/app-client.js' || url.pathname === '/tracker.js') {
      const assetUrl = new URL('/tracker.js', url.origin)
      const assetRes = await env.ASSETS.fetch(new Request(assetUrl.toString(), request))
      const headers = new Headers(assetRes.headers)
      headers.set('access-control-allow-origin', '*')
      headers.set('cache-control', 'public, max-age=300')
      return new Response(assetRes.body, { status: assetRes.status, headers })
    }
    if (url.pathname === '/v1/tracker-sites') return provisionTrackerSite(request, env)
    if (url.pathname === '/v1/ga4/properties' && request.method === 'POST') return ga4Properties(request, env)
    if (url.pathname === '/v1/ga4/connect' && request.method === 'POST') return ga4Connect(request, env)
    if (url.pathname === '/v1/ga4/disconnect' && request.method === 'POST') return ga4Disconnect(request, env)
    if (url.pathname === '/v1/ga4/analytics' && request.method === 'GET') return ga4Analytics(request, env, url.searchParams)
    if (url.pathname === '/v1/weekly-report' && request.method === 'GET') return weeklyReport(request, env, url.searchParams)
    const statusMatch = url.pathname.match(/^\/v1\/tracker-sites\/(ANLZ[A-Z0-9]{5}-A)\/status$/i)
    if (statusMatch) return (await requireSiteAccess(request, env, statusMatch[1])) || trackerStatus(statusMatch[1], env)
    const analyticsMatch = url.pathname.match(/^\/v1\/analytics\/(ANLZ[A-Z0-9]{5}-A)$/i)
    if (analyticsMatch) return (await requireSiteAccess(request, env, analyticsMatch[1])) || analytics(analyticsMatch[1], env, url.searchParams)
    const heatmapMatch = url.pathname.match(/^\/v1\/heatmap\/(ANLZ[A-Z0-9]{5}-A)$/i)
    if (heatmapMatch) return (await requireSiteAccess(request, env, heatmapMatch[1])) || heatmapData(heatmapMatch[1], env, url.searchParams)
    if (url.pathname === '/v1/ai-insights') return generateAIInsights(request, env)
    return env.ASSETS.fetch(request)
  },
  async scheduled(event: { cron?: string }, env: Env, ctx: { waitUntil: (p: Promise<unknown>) => void }): Promise<void> {
    const jobs: Promise<void>[] = []
    const isDaily = event.cron === '0 3 * * *'
    // Na Cloudflare o dia 1 da semana é domingo; MON garante a execução na segunda.
    const isWeekly = event.cron === '15 3 * * MON'
    if (isDaily) {
      jobs.push(runDailyConsolidationAndCleanup(env), runScheduledGa4Sync(env))
    }
    if (isWeekly || !event.cron) {
      // O cron antigo de insights (runScheduledWeeklyInsights) está suspenso:
      // os insights agora fazem parte do relatório semanal.
      jobs.push(runMonthlyConsolidationAndRetention(env), runScheduledWeeklyReports(env))
    }
    ctx.waitUntil(Promise.all(jobs))
  },
}
