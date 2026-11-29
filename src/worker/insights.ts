import { chatJSON } from '../insights/llm'
import { buildWeeklyInsights, lastClosedWeek, type AIInsight, type BusinessContext } from '../insights/engine'
import { analytics } from './analytics'
import { isoDate, shiftDate } from './dates'
import { Env } from './env'
import { json } from './http'
import { trackerId } from './tracker-sites'

export function getWeekCycle(d = new Date()): string {
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
  const dayNum = date.getUTCDay() || 7
  date.setUTCDate(date.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1))
  const weekNo = Math.ceil((((date.getTime() - yearStart.getTime()) / 86400000) + 1) / 7)
  return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`
}

export function determineTemporalScope(
  periodDays: number,
  totals: Record<string, unknown>,
  previousTotals: Record<string, unknown>
): 'semanal' | 'mensal' | 'anual' {
  if (periodDays >= 180) return 'anual'
  if (periodDays >= 28) return 'mensal'

  const currentViews = Number(totals.pageViews || 0)
  const prevViews = Number(previousTotals.pageViews || 0)
  const diffPct = prevViews > 0 ? Math.abs(((currentViews - prevViews) / prevViews) * 100) : 0

  if (diffPct > 80 && currentViews > 100) {
    return 'mensal'
  }
  return 'semanal'
}

export function buildRuleBasedFallback(
  business: { name?: string; segment?: string; subsegment?: string; segmentDetail?: string },
  metrics: {
    periodDays?: number
    totals?: Record<string, unknown>
    previousTotals?: Record<string, unknown>
    sources?: Array<{ name: string; value: number | string }>
    pages?: Array<{ path: string; views: number | string; attentionSeconds?: number; exitRate?: number }>
  },
  scope: 'semanal' | 'mensal' | 'anual'
): AIInsight[] {
  const period = metrics?.periodDays || 7

  const t = metrics?.totals || {}
  const p = metrics?.previousTotals || {}
  const views = Number(t.pageViews || 0)
  const prevViews = Number(p.pageViews || 0)
  const users = Number(t.users || 0)
  const contacts = Number(t.contacts || 0)
  const attention = Number(t.attentionSeconds || 0)

  const topSource = metrics?.sources?.[0]?.name || 'direto'
  const topSourceVal = Number(metrics?.sources?.[0]?.value || 0)
  const topPagePath = metrics?.pages?.[0]?.path || '/'
  const topPage = topPagePath === '/' ? 'PÁGINA INICIAL' : topPagePath
  const topPageViews = Number(metrics?.pages?.[0]?.views || 0)
  const riskiestPage = [...(metrics?.pages || [])]
    .filter((page) => Number(page.views || 0) > 0 && page.exitRate != null)
    .sort((a, b) => Number(b.exitRate || 0) - Number(a.exitRate || 0))[0]
  const conversionRate = users > 0 ? (contacts / users) * 100 : 0
  const previousUsers = Number(p.users || 0)
  const previousContacts = Number(p.contacts || 0)
  const previousConversionRate = previousUsers > 0 ? (previousContacts / previousUsers) * 100 : 0

  const list: AIInsight[] = []
  const growth = prevViews > 0 ? Math.round(((views - prevViews) / prevViews) * 100) : null
  const scopeLabel = scope === 'anual' ? 'no acumulado anual' : scope === 'mensal' ? 'no ciclo mensal' : `nos últimos ${period} dias`

  if (growth !== null && growth >= 0) {
    list.push({
      key: 'traffic_growth',
      type: 'traffic_growth',
      title: 'Tráfego cresce com sinal concreto',
      status: 'positive',
      badge: `Tendência ${scope.charAt(0).toUpperCase() + scope.slice(1)}`,
      finding: `Foram registradas ${views} visualizações ${scopeLabel}, crescendo ${growth}% sobre o ciclo anterior.`,
      action: `Identifique a campanha ou publicação que trouxe ${topSource} (${topSourceVal} acessos) e replique o formato uma vez nesta semana, levando para ${topPage}.`,
      projection: `Se o ritmo se mantiver, o próximo ciclo tende a ficar entre ${Math.round(views * 1.05)} e ${Math.round(views * 1.15)} visualizações; acompanhe se os contatos crescem junto.`
    })
  } else if (growth !== null && growth < 0) {
    list.push({
      key: 'traffic_drop',
      type: 'traffic_drop',
      title: 'Queda de tráfego pede reação',
      status: 'warning',
      badge: `Alerta ${scope.charAt(0).toUpperCase() + scope.slice(1)}`,
      finding: `Houve uma redução de ${Math.abs(growth)}% nas visualizações ${scopeLabel} (total de ${views} visitas).`,
      action: `Publique uma ação de reativação no canal ${topSource} com link direto para ${topPage}; use um link identificado para confirmar se a ação recuperou as visitas.`,
      projection: `Recuperar metade da queda adicionaria cerca de ${Math.round(Math.abs(views - prevViews) / 2)} visualizações no próximo ciclo.`
    })
  } else {
    list.push({
      key: 'traffic_growth',
      type: 'traffic_growth',
      title: 'Base de comparação ainda curta',
      status: 'positive',
      badge: `Consolidado ${scope.charAt(0).toUpperCase() + scope.slice(1)}`,
      finding: `Seu site contabilizou ${views} visualizações de ${users} pessoas únicas no período analisado.`,
      action: 'Divulgue um único link de campanha e mantenha a mesma página de destino nesta semana; isso cria uma referência confiável para a próxima comparação.',
      projection: 'Com dois ciclos completos, será possível separar uma oscilação normal de uma tendência real de aquisição.'
    })
  }

  if (users === 0) {
    list.push({
      key: 'lead_conversion',
      type: 'lead_conversion',
      title: 'Contatos ainda são poucos',
      status: 'neutral',
      badge: 'Dados insuficientes',
      finding: 'Ainda não há usuários suficientes no período para avaliar se o site transforma visitas em contatos.',
      action: 'Confira se o rastreador e os botões de WhatsApp/formulário foram testados em uma navegação real.',
      projection: 'Após uma semana de tráfego registrado, o diagnóstico mostrará a taxa de contato e a página que mais contribui para ela.'
    })
  } else if (conversionRate === 0) {
    list.push({
      key: 'lead_conversion',
      type: 'lead_conversion',
      title: 'Tráfego não vira conversa',
      status: 'warning',
      badge: 'Foco em contatos',
      finding: `${users} pessoas visitaram o site e nenhuma iniciou contato. O gargalo está entre a navegação e a proposta de próximo passo, não necessariamente na aquisição.`,
      action: `Na página ${topPage}, coloque uma chamada para ação (botão de contato ou link de formulário) visível na primeira tela com benefício claro, como “Pedir orçamento” ou “Falar com especialista”, e valide o clique no rastreador.`,
      projection: `A primeira meta é sair de 0 para ${Math.max(1, Math.ceil(users * 0.01))} contato${Math.max(1, Math.ceil(users * 0.01)) > 1 ? 's' : ''} no próximo ciclo; só então compare versões da chamada para ação.`
    })
  } else {
    const rateChange = previousConversionRate > 0 ? Math.round(((conversionRate - previousConversionRate) / previousConversionRate) * 100) : null
    list.push({
      key: 'lead_conversion',
      type: 'lead_conversion',
      title: 'Contatos precisam de escala',
      status: conversionRate >= previousConversionRate ? 'positive' : 'warning',
      badge: 'Prioridade comercial',
      finding: `${contacts} contato${contacts !== 1 ? 's' : ''} para ${users} usuários representam uma taxa de contato de ${conversionRate.toFixed(1).replace('.', ',')}%${rateChange !== null ? ` (${rateChange >= 0 ? '+' : ''}${rateChange}% vs. ciclo anterior)` : ''}.`,
      action: `Revise a página ${topPage}: deixe a oferta, uma prova de confiança e uma chamada para ação (botão de contato ou link de formulário) no mesmo trecho visível antes de pedir qualquer informação ao visitante.`,
      projection: `Elevar a taxa em 1 ponto percentual no volume atual adicionaria aproximadamente ${Math.max(1, Math.round(users / 100))} contato${Math.max(1, Math.round(users / 100)) > 1 ? 's' : ''} por ciclo.`
    })
  }

  {
    const hasSourceData = topSourceVal > 0 && views > 0
    const share = hasSourceData ? Math.round((topSourceVal / views) * 100) : 0
    list.push({
      key: 'top_channel',
      type: 'top_channel',
      title: hasSourceData ? `Dependência de ${topSource}` : 'Origem do tráfego sem leitura',
      status: 'neutral',
      badge: hasSourceData ? 'Canal de destaque' : 'Dados insuficientes',
      finding: hasSourceData
        ? `O canal "${topSource}" trouxe ${topSourceVal} acessos (${share}% do tráfego). ${share >= 60 ? 'Essa concentração é um risco: uma queda no canal afeta diretamente a demanda.' : 'A distribuição ainda permite testar um segundo canal sem depender de um único ponto de entrada.'}`
        : 'O volume atual não permite identificar de onde as visitas vieram com confiança.',
      action: hasSourceData
        ? (share >= 60 ? `Mantenha ${topSource} como canal principal, mas publique uma versão do mesmo conteúdo em um canal complementar com link para ${topPage}.` : `Compare os dois principais canais usando links identificados e aumente a frequência apenas no que leva visitantes até ${topPage}.`)
        : `Divulgue ${topPage} usando um link identificado em um único canal nesta semana para registrar a origem das próximas visitas.`,
      projection: hasSourceData
        ? (share >= 60 ? 'Se um segundo canal chegar a 20% do tráfego, a operação fica menos vulnerável a oscilações do canal principal.' : 'A próxima leitura mostrará qual canal sustenta mais tráfego qualificado, não apenas visitas.')
        : 'Na próxima segunda, o relatório poderá atribuir o tráfego ao canal testado e orientar onde concentrar o esforço.'
    })
  }

  const exitRate = Number(riskiestPage?.exitRate || 0)
  const riskiestPageName = riskiestPage?.path === '/' ? 'PÁGINA INICIAL' : riskiestPage?.path
  list.push({
    key: 'opportunity',
    type: 'opportunity',
    title: riskiestPage ? `Saída alta em ${riskiestPageName}` : `Prioridade na página ${topPage}`,
    status: riskiestPage && exitRate >= 50 ? 'warning' : 'neutral',
    badge: 'Experiência da página',
    finding: riskiestPage
      ? `A página "${riskiestPageName}" perde ${exitRate.toFixed(1).replace('.', ',')}% das visitas (${Number(riskiestPage.views || 0)} visualizações). ${Number(riskiestPage.attentionSeconds || 0) < attention ? 'Ela também segura menos atenção que a média do site.' : 'O conteúdo prende atenção, mas não conduz o visitante ao próximo passo.'}`
      : `A página "${topPage}" concentrou ${topPageViews} visualizações e média de ${attention}s de atenção; ainda não há taxa de saída suficiente para diagnosticar o ponto de abandono.`,
    action: riskiestPage
      ? `Revise os primeiros blocos de "${riskiestPageName}": deixe claro o benefício, retire distrações e adicione uma chamada para ação (botão de contato ou link de formulário) relacionada ao serviço antes de metade da página.`
      : `Use "${topPage}" como página prioritária: mostre o principal benefício, para quem é e uma chamada para ação (botão de contato ou link de formulário) antes de o visitante rolar a tela.`,
    projection: riskiestPage
      ? 'Na próxima segunda, compare a taxa de saída desta página; uma queda de 10 pontos mostrará que a mudança reduziu abandono de forma concreta.'
      : 'Quando houver mais sessões por página, o relatório apontará o trecho com maior risco de abandono para priorizar a próxima correção.'
  })

  return list
}

export async function runAIAnalysis(
  env: Env,
  business: { name?: string; segment?: string; subsegment?: string; segmentDetail?: string },
  metrics: {
    periodDays?: number
    totals?: Record<string, unknown>
    previousTotals?: Record<string, unknown>
    sources?: Array<{ name: string; value: number | string }>
    pages?: Array<{ path: string; views: number | string; attentionSeconds?: number; exitRate?: number }>
  },
  scope: 'semanal' | 'mensal' | 'anual'
): Promise<AIInsight[] | null> {
  const bName = business?.name || 'Seu Negócio'
  const bSeg = business?.segment || 'Serviços'
  const bSub = business?.subsegment || ''
  const bDet = business?.segmentDetail ? ` (${business.segmentDetail})` : ''
  const period = metrics?.periodDays || 7

  const t = metrics?.totals || {}
  const p = metrics?.previousTotals || {}
  const views = Number(t.pageViews || 0)
  const prevViews = Number(p.pageViews || 0)
  const users = Number(t.users || 0)
  const contacts = Number(t.contacts || 0)
  const whatsapp = Number(t.whatsappContacts || 0)
  const attention = Number(t.attentionSeconds || 0)

  const topSource = metrics?.sources?.[0]?.name || 'direto'
  const topSourceVal = Number(metrics?.sources?.[0]?.value || 0)
  const topPagePath = metrics?.pages?.[0]?.path || '/'
  const topPage = topPagePath === '/' ? 'PÁGINA INICIAL' : topPagePath
  const topPageViews = Number(metrics?.pages?.[0]?.views || 0)

  const prompt = `Você é o IZI INTELLIGENCE, o analista sênior de negócios do Analizi. Seu cliente é um pequeno ou médio empreendedor sem conhecimento técnico em métricas e web analytics.

CONTEXTO TEMPORAL E ESTATÍSTICO:
- Escopo da análise: ${scope.toUpperCase()} (leitura de tendências ${scope}s com base no comportamento e volume estatístico dos dados).
- Período avaliado: últimos ${period} dias (comparado com o ciclo anterior correspondente).

DADOS DO CLIENTE E NEGÓCIO:
- Nome da Empresa: ${bName}
- Categoria Principal: ${bSeg}
- Tipo / Subsegmento: ${bSub}${bDet}
- Visualizações atuais: ${views} (ciclo anterior: ${prevViews})
- Usuários únicos: ${users}
- Contatos/Leads totais: ${contacts}
- Contatos via WhatsApp: ${whatsapp}
- Tempo de atenção médio: ${attention} segundos
- Principal canal de tráfego: "${topSource}" (${topSourceVal} acessos)
- Página mais acessada: "${topPage}" (${topPageViews} visualizações)

TAREFA OBRIGATÓRIA:
Gere exatamente 4 insights pré-definidos padronizados em JSON, adaptados ao escopo ${scope}:
1. "traffic_growth" ou "traffic_drop": explique a causa mais provável usando a variação e o principal canal; não trate correlação como certeza.
2. "lead_conversion": calcule a taxa contatos/usuários, explique em linguagem simples onde a pessoa pode estar desistindo antes de entrar em contato e indique uma mudança específica na página prioritária.
3. "top_channel": informe a concentração percentual do principal canal e se ela representa risco; proponha um teste mensurável de aquisição.
4. "opportunity": diagnostique retenção/saída da página mais relevante e dê uma correção concreta para o conteúdo ou chamada para ação acima da primeira parte visível da página.

REGRAS DE QUALIDADE:
- Não use conselhos genéricos como "melhore o site", "continue divulgando" ou "mantenha a frequência" sem dizer onde, o que testar e qual métrica acompanhar.
- Não invente benchmarks, dados de mercado, taxas ou causalidades que não estejam nos dados fornecidos.
- Cada finding deve citar pelo menos um número real do contexto; se a base for insuficiente, diga isso explicitamente.
- Escreva para quem não conhece analytics: prefira palavras como "visitas", "pessoas" e "contatos".
- Todo termo de marketing digital ou web analytics deve vir imediatamente explicado entre parênteses, sem exceção. Exemplos: "CTA (chamada para ação, como botão de contato ou link de formulário)", "tráfego orgânico (visitas que chegam sem anúncio pago)", "remarketing (anúncio para quem já visitou seu site)", "funil (caminho da visita até o contato)" e "taxa de saída (percentual de visitas que deixam a página sem continuar)". Se não conseguir explicar o termo de modo simples, não o use.
- Cada action deve ter 2 ou 3 passos curtos, em ordem, executáveis em até 48 horas. Diga onde fazer a mudança, o que mudar e qual número acompanhar depois. Não chame cliques, formulários ou contatos de "conversões".
- Cada projection deve ser condicional e mensurável: diga qual métrica deve mudar na próxima leitura e em que direção, sem prometer vendas ou resultados garantidos.
- Nunca exiba o caminho "/". Sempre escreva exatamente "PÁGINA INICIAL" ao se referir a ele.

Responda ESTRITAMENTE um objeto JSON no formato:
{
  "insights": [
    {
      "key": "traffic_growth|traffic_drop",
      "type": "traffic_growth|traffic_drop",
      "title": "Título simples de até 6 palavras",
      "status": "positive|warning|neutral",
      "badge": "Ex: Tendência Semanal ou Alerta Mensal",
      "finding": "1 a 2 frases explicando o que aconteceu de forma simples",
      "action": "1 ação prática e direta que o dono do site pode fazer hoje",
      "projection": "1 projeção realista do que esperar se tomar a ação"
    }
  ]
}`

  try {
    const rawContent = await chatJSON(env, [
          {
            role: 'system',
            content: 'Você é o IZI INTELLIGENCE. Responda APENAS um JSON válido seguindo a estrutura solicitada sem textos adicionais.'
          },
          {
            role: 'user',
            content: prompt
          }
        ], 0.3)
    if (!rawContent) return null
    const parsed = JSON.parse(rawContent) as { insights?: AIInsight[] }
    return Array.isArray(parsed.insights) && parsed.insights.length > 0 ? parsed.insights : null
  } catch (err) {
    console.error('Falha na análise de IA:', err)
    return null
  }
}

// Busca nome e segmento do negócio no Supabase (via business_id salvo no D1).
export async function fetchBusinessContext(env: Env, siteId: string): Promise<BusinessContext | null> {
  const key = env.SUPABASE_SERVICE_ROLE_KEY
  if (!env.SUPABASE_URL || !key) return null
  try {
    const rows = (await env.ANALIZI_EVENTS.batch([
      env.ANALIZI_EVENTS.prepare('select business_id from tracker_sites where tracker_site_id = ? limit 1').bind(siteId)
    ])) as Array<{ results?: Array<{ business_id?: string }> }>
    const businessId = rows[0]?.results?.[0]?.business_id
    if (!businessId) return null
    const res = await fetch(`${env.SUPABASE_URL}/rest/v1/businesses?id=eq.${encodeURIComponent(businessId)}&select=name,segment,subsegment,segment_detail&limit=1`, {
      headers: { apikey: key, authorization: `Bearer ${key}` }
    })
    if (!res.ok) return null
    const b = ((await res.json()) as Array<{ name?: string; segment?: string; subsegment?: string; segment_detail?: string }>)[0]
    return b ? { name: b.name || undefined, segment: b.segment || undefined, subsegment: b.subsegment || undefined, segmentDetail: b.segment_detail || undefined } : null
  } catch (err) {
    console.error('Falha ao buscar segmento do negócio:', err)
    return null
  }
}

export async function generateAIInsights(request: Request, env: Env): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'POST, OPTIONS',
        'access-control-allow-headers': 'content-type'
      }
    })
  }
  if (request.method !== 'POST') return json({ error: 'Método não permitido.' }, 405)

  let body: {
    trackerSiteId?: string
    business?: {
      name?: string
      segment?: string
      subsegment?: string
      segmentDetail?: string
      websiteUrl?: string
    }
    metrics?: {
      periodDays?: number
      totals?: Record<string, unknown>
      previousTotals?: Record<string, unknown>
      sources?: Array<{ name: string; value: number | string }>
      pages?: Array<{ path: string; views: number | string; attentionSeconds?: number; exitRate?: number }>
      daily?: Array<Record<string, unknown>>
    }
  }

  try {
    body = await request.json()
  } catch {
    return json({ error: 'Payload JSON inválido.' }, 400)
  }

  const { trackerSiteId, business, metrics } = body
  const safeSiteId = trackerId(trackerSiteId)
  const currentWeek = getWeekCycle()

  // 1. Checa se já existe análise salva no D1 para o ciclo semanal atual.
  // Regra estrita: insights são fixados por semana e NÃO permitem regeneração sob demanda.
  if (safeSiteId) {
    try {
      const existing = (await env.ANALIZI_EVENTS.batch([
        env.ANALIZI_EVENTS.prepare(
          'select week_cycle, temporal_scope, insights_json, model, created_at from site_insights where tracker_site_id = ? and week_cycle = ? limit 1'
        ).bind(safeSiteId, currentWeek)
      ])) as Array<{
        results?: Array<{
          week_cycle: string
          temporal_scope: string
          insights_json: string
          model: string
          created_at: string
        }>
      }>

      const row = existing[0]?.results?.[0]
      if (row && row.insights_json) {
        const cachedInsights = JSON.parse(row.insights_json) as AIInsight[]
        return json({
          insights: cachedInsights,
          model: 'IZI INTELLIGENCE',
          scope: row.temporal_scope || 'semanal',
          weekCycle: row.week_cycle,
          cached: true,
          generatedAt: row.created_at
        })
      }
    } catch (d1Err) {
      console.error('Falha ao consultar cache D1 de insights:', d1Err)
    }
  }

  // Nenhuma análise para o ciclo atual (site novo ou cron que não cobriu o site):
  // gera UMA vez a partir das métricas enviadas e congela no D1 para a semana.
  // Próximas aberturas da tela leem o cache acima, sem regenerar.
  // Com site identificado o diagnóstico é sempre da última semana fechada.
  const scope = safeSiteId ? 'semanal' : determineTemporalScope(
    metrics?.periodDays || 7,
    metrics?.totals || {},
    metrics?.previousTotals || {}
  )
  let finalInsights: AIInsight[]
  if (safeSiteId) {
    // Insights comparativos calculados no servidor a partir do D1 (última semana fechada).
    const window = lastClosedWeek(isoDate(new Date()), shiftDate)
    const savedBusiness = await fetchBusinessContext(env, safeSiteId)
    finalInsights = (await buildWeeklyInsights(env.ANALIZI_EVENTS, safeSiteId, window, savedBusiness || business || {}, env)).insights
  } else {
    let generated: AIInsight[] | null = null
    if (env.AI || env.DEEPINFRA_API_KEY) {
      generated = await runAIAnalysis(env, business || {}, metrics || {}, scope)
    }
    finalInsights = generated || buildRuleBasedFallback(business || {}, metrics || {}, scope)
  }
  const nowIso = new Date().toISOString()

  if (safeSiteId && finalInsights.length) {
    try {
      await env.ANALIZI_EVENTS.batch([
        env.ANALIZI_EVENTS.prepare(`
          insert into site_insights (id, tracker_site_id, week_cycle, temporal_scope, insights_json, model, metadata_json, created_at)
          values (?, ?, ?, ?, ?, 'IZI INTELLIGENCE', ?, ?)
          on conflict(tracker_site_id, week_cycle) do nothing
        `).bind(
          `ins_${safeSiteId}_${currentWeek}`,
          safeSiteId,
          currentWeek,
          scope,
          JSON.stringify(finalInsights),
          JSON.stringify({ businessSegment: business?.segment, subsegment: business?.subsegment, origin: 'first_view' }),
          nowIso
        )
      ])
    } catch (saveErr) {
      console.error('Falha ao persistir insights no D1:', saveErr)
    }
  }

  return json({
    insights: finalInsights,
    model: 'IZI INTELLIGENCE',
    scope,
    weekCycle: currentWeek,
    cached: false,
    generatedAt: nowIso
  })
}

// Suspenso: substituído por runScheduledWeeklyReports. Mantido para reativação, se necessário.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function runScheduledWeeklyInsights(env: Env): Promise<void> {
  const currentWeek = getWeekCycle()
  // O relatório de segunda usa a última semana fechada (segunda a domingo),
  // a mesma janela usada quando o diagnóstico é gerado na abertura da tela.
  const week = lastClosedWeek(isoDate(new Date()), shiftDate)

  // Busca todos os sites ativos no D1
  const sitesResult = (await env.ANALIZI_EVENTS.batch([
    env.ANALIZI_EVENTS.prepare('select tracker_site_id from tracker_sites where is_active = 1')
  ])) as Array<{ results?: Array<{ tracker_site_id: string }> }>

  const sites = sitesResult[0]?.results ?? []
  for (const site of sites) {
    const sId = site.tracker_site_id
    try {
      const check = (await env.ANALIZI_EVENTS.batch([
        env.ANALIZI_EVENTS.prepare(
          'select 1 from site_insights where tracker_site_id = ? and week_cycle = ? limit 1'
        ).bind(sId, currentWeek)
      ])) as Array<{ results?: Array<Record<string, unknown>> }>

      if (check[0]?.results?.length) continue

      // Mesma lógica do endpoint: comparações calculadas no D1, IA só reescreve.
      const scope: 'semanal' = 'semanal'
      const { insights: finalInsights } = await buildWeeklyInsights(
        env.ANALIZI_EVENTS,
        sId,
        week,
        (await fetchBusinessContext(env, sId)) || {},
        env
      )
      const nowIso = new Date().toISOString()
      const insightId = `ins_${sId}_${currentWeek}`

      await env.ANALIZI_EVENTS.batch([
        env.ANALIZI_EVENTS.prepare(`
          insert into site_insights (id, tracker_site_id, week_cycle, temporal_scope, insights_json, model, metadata_json, created_at)
          values (?, ?, ?, ?, ?, 'IZI INTELLIGENCE', '{}', ?)
          on conflict(tracker_site_id, week_cycle) do update set
            temporal_scope = excluded.temporal_scope,
            insights_json = excluded.insights_json,
            model = excluded.model,
            created_at = excluded.created_at
        `).bind(insightId, sId, currentWeek, scope, JSON.stringify(finalInsights), nowIso)
      ])
    } catch (e) {
      console.error(`Erro no cron semanal para o site ${sId}:`, e)
    }
  }
}
