import { useEffect, useState } from 'react'
import { BarChart3, Calendar, Check, CircleCheck, AlertTriangle, Clock, Lightbulb, Info, RefreshCw, Sparkles } from 'lucide-react'
import { type Page } from '../components/AppShell'
import { Button } from '../components/ui/Button'
import { useBusiness } from '../lib/business-context'
import { PageHeader } from '../components/page-parts'
import { selectedDays, useAnalytics } from '../lib/analytics'

export interface GeneratedInsight {
  key: string
  type: string
  title: string
  status: 'positive' | 'warning' | 'neutral'
  badge: string
  finding: string
  action: string
  projection: string
}

export const INSIGHT_GLOSSARY: Array<{ term: string; test: RegExp; text: string }> = [
  { term: 'CTA', test: /\bCTAs?\b/, text: 'Chamada para ação: botões ou links que levam a pessoa a entrar em contato, como “Fale no WhatsApp”.' },
  { term: 'tráfego orgânico', test: /tr[áa]fego org[âa]nico/i, text: 'Visitas que chegam sem anúncio pago, como pelo resultado normal do Google.' },
  { term: 'busca orgânica', test: /busca org[âa]nica/i, text: 'Visitas que chegam pelo resultado normal do Google, sem ser por anúncio pago.' },
  { term: 'remarketing', test: /remarketing/i, text: 'Anúncio mostrado para quem já visitou o seu site.' },
  { term: 'funil', test: /\bfunil\b/i, text: 'O caminho que a visita percorre até virar contato.' },
  { term: 'taxa de saída', test: /taxa de sa[íi]da/i, text: 'Percentual de visitas que deixam a página sem continuar no site.' },
  { term: 'taxa de rejeição', test: /taxa de rejei[çc][ãa]o|bounce/i, text: 'Percentual de visitas que saem do site sem interagir com nada.' },
  { term: 'UTM', test: /\bUTMs?\b/, text: 'Etiqueta colocada no link para mostrar de qual campanha a visita veio.' }
]

export function formatInsightText(value: string) {
  return value
    .replace(/([“"'])\/([”"'])/g, '$1página inicial$2')
    .replace(/(^|[\s("'“”])\/(?=$|[\s,.;:!?'"“”])/g, '$1página inicial')
    .replace(/página\s+\/(?=[\s,.;:!?]|$)/gi, 'página inicial')
}

export type InsightKind = 'warn' | 'opp' | 'good'
export const INSIGHT_KIND_LABEL: Record<InsightKind, string> = { warn: 'Precisa de atenção', opp: 'Oportunidade', good: 'Indo bem' }
export const INSIGHT_PRIORITY: Record<InsightKind, string> = { warn: 'Prioridade alta', opp: 'Prioridade média', good: 'Manter' }
export const insightKind = (status: GeneratedInsight['status']): InsightKind => status === 'warning' ? 'warn' : status === 'positive' ? 'good' : 'opp'

export function insightTarget(item: GeneratedInsight): { page: Page; label: string } | null {
  const text = `${item.type} ${item.badge} ${item.title}`.toLowerCase()
  if (/p[áa]gina|page|conte[úu]do|rolagem|scroll/.test(text)) return { page: 'pages', label: 'Ver em Páginas' }
  if (/whats|contato|convers|lead|formul|resultado/.test(text)) return { page: 'results', label: 'Ver em Resultados' }
  if (/origem|canal|campanha|instagram|google|tr[áa]fego|aquisi|source|utm|an[úu]ncio/.test(text)) return { page: 'acquisition', label: 'Ver em Aquisição' }
  if (/p[úu]blico|dispositivo|celular|hor[áa]rio|cidade|regi[ãa]o|audience/.test(text)) return { page: 'audience', label: 'Ver em Público' }
  return null
}

export function nextMonday(from = new Date()) {
  const d = new Date(from)
  const diff = (8 - d.getDay()) % 7 || 7
  d.setDate(d.getDate() + diff)
  return new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' }).format(d)
}

export function sparkPath(values: number[], w = 120, h = 34) {
  if (values.length < 2) return { line: '', area: '' }
  const max = Math.max(...values, 1)
  const min = Math.min(...values, 0)
  const span = max - min || 1
  const pts = values.map((v, i) => [Math.round((i / (values.length - 1)) * w * 10) / 10, Math.round((h - 3 - ((v - min) / span) * (h - 8)) * 10) / 10])
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0]} ${p[1]}`).join(' ')
  return { line, area: `${line} L${w} ${h} L0 ${h} Z` }
}

export function InsightKpi({ label, value, current, previous, series, color, invert }: { label: string; value: string; current?: number; previous?: number; series: number[]; color: string; invert?: boolean }) {
  const now = Number(current || 0)
  const before = Number(previous || 0)
  const pct = before ? Math.round(((now - before) / before) * 100) : null
  const up = pct !== null && pct >= 0
  const good = invert ? !up : up
  const sp = sparkPath(series)
  return (
    <div className="z-kpi">
      <small>{label}</small>
      <b>{value}</b>
      {pct === null
        ? <span className="z-delta neutral">Sem período anterior para comparar</span>
        : <span className={`z-delta ${good ? '' : 'dn'}`}>{up ? '▲' : '▼'} {Math.abs(pct)}% vs. período anterior</span>}
      {sp.line && (
        <svg className="z-spark" viewBox="0 0 120 34" preserveAspectRatio="none" aria-hidden="true">
          <path d={sp.area} fill={color} fillOpacity=".14" />
          <path d={sp.line} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </div>
  )
}

export function Insights({ setPage }: { setPage: (page: Page) => void }) {
  const analytics = useAnalytics();
  const { currentBusiness, currentSite } = useBusiness();
  const [insights, setInsights] = useState<GeneratedInsight[]>([]);
  const [loadingAI, setLoadingAI] = useState(false);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [awaitingWeeklyReport, setAwaitingWeeklyReport] = useState(false);
  const [filter, setFilter] = useState<'all' | InsightKind>('all');
  const [openGloss, setOpenGloss] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState<{ text: string; undoKey?: string } | null>(null);

  const [doneKeys, setDoneKeys] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('analizi-viewed-insights') || '[]'); } catch { return []; }
  });
  const saveDone = (next: string[]) => {
    setDoneKeys(next);
    try { localStorage.setItem('analizi-viewed-insights', JSON.stringify(next)); } catch { /* armazenamento indisponível */ }
  };
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const fetchInsights = async () => {
    if (!analytics || !currentSite) return;
    setLoadingAI(true);
    try {
      const res = await fetch('https://analizi.carvalhopaula1990.workers.dev/v1/ai-insights', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          trackerSiteId: currentSite.tracker_site_id,
          business: {
            name: currentBusiness?.name,
            segment: currentBusiness?.segment,
            subsegment: currentBusiness?.subsegment,
            segmentDetail: currentBusiness?.segment_detail,
            websiteUrl: currentBusiness?.website_url || currentSite.domain
          },
          metrics: {
            periodDays: analytics.periodDays ?? 7,
            totals: analytics.totals,
            previousTotals: analytics.previousTotals,
            sources: analytics.sources,
            pages: analytics.pages,
            daily: analytics.daily
          }
        })
      });
      if (res.ok) {
        const data = await res.json() as { insights?: GeneratedInsight[]; generatedAt?: string };
        if (data.insights && data.insights.length > 0) {
          setInsights(data.insights);
          setGeneratedAt(data.generatedAt || null);
          setAwaitingWeeklyReport(false);
        } else {
          setInsights([]);
          setAwaitingWeeklyReport(res.status === 202);
        }
      }
    } catch (err) {
      console.error('Erro ao gerar insights:', err);
    } finally {
      setLoadingAI(false);
      setLoadedOnce(true);
    }
  };

  useEffect(() => {
    if (analytics && currentSite) void fetchInsights();
  }, [currentSite?.id, analytics]);

  const order: Record<InsightKind, number> = { warn: 0, opp: 1, good: 2 };
  const all = insights
    .map((item) => ({ ...item, id: item.key || item.title, kind: insightKind(item.status) }))
    .sort((a, b) => order[a.kind] - order[b.kind]);
  const open = all.filter((item) => !doneKeys.includes(item.id));
  const done = all.filter((item) => doneKeys.includes(item.id));
  const visible = open.filter((item) => filter === 'all' || item.kind === filter);
  const count = (k: InsightKind) => open.filter((item) => item.kind === k).length;
  const total = all.length;
  const progress = total ? done.length / total : 0;

  const t = analytics?.totals;
  const p = analytics?.previousTotals;
  const daily = analytics?.daily ?? [];
  const rate = (c?: number, s?: number) => (s ? (Number(c || 0) / Number(s)) * 100 : 0);
  const contactRate = t?.sessions ? `${rate(t.contactSessions, t.sessions).toFixed(1).replace('.', ',')}%` : '—';
  const periodDays = analytics?.periodDays ?? selectedDays();
  const reportDate = generatedAt ? new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'long' }).format(new Date(generatedAt)) : null;

  const headline = (() => {
    if (!total) return '';
    const parts: string[] = [];
    if (count('warn')) parts.push(`${count('warn')} ${count('warn') === 1 ? 'ponto de atenção' : 'pontos de atenção'}`);
    if (count('opp')) parts.push(`${count('opp')} ${count('opp') === 1 ? 'oportunidade' : 'oportunidades'}`);
    if (count('good')) parts.push(`${count('good')} ${count('good') === 1 ? 'coisa indo bem' : 'coisas indo bem'}`);
    if (!parts.length) return 'Você concluiu todas as recomendações desta semana.';
    const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} e ${parts[parts.length - 1]}` : parts[0];
    return `Nesta semana, a IZI encontrou ${list} no seu site.`;
  })();

  const markDone = (id: string) => { saveDone([...doneKeys, id]); setToast({ text: 'Marcado como feito', undoKey: id }); };
  const undo = (id: string) => saveDone(doneKeys.filter((k) => k !== id));
  const C = 213.6;

  const chips: Array<{ id: 'all' | InsightKind; label: string; count: number }> = [
    { id: 'all', label: 'Todos', count: open.length },
    { id: 'warn', label: 'Atenção', count: count('warn') },
    { id: 'opp', label: 'Oportunidades', count: count('opp') },
    { id: 'good', label: 'Indo bem', count: count('good') }
  ];

  return (
    <>
      <PageHeader
        title="Insights"
        subtitle="O que mudou no seu site e o que fazer a seguir, em ordem de prioridade."
        eyebrow="INTELIGÊNCIA ARTIFICIAL"
        icon={Sparkles}
        iconColor="#ff3cac"
      />

      {loadingAI && !insights.length ? (
        <section className="z-hero" aria-busy="true">
          <div className="z-hero-l">
            <span className="z-izi"><span className="z-pulse pink" />Gerando agora</span>
            <h2>Preparando o diagnóstico da semana</h2>
            <div className="z-hero-meta"><span>A IZI está comparando o comportamento do seu público com o seu segmento. Leva cerca de 1 minuto. Pode sair desta tela, o diagnóstico fica salvo.</span></div>
          </div>
          <div className="z-kpis">
            {[0, 1, 2].map((i) => <div className="z-kpi" key={i}><div className="z-skel dark" style={{ width: '60%' }} /><div className="z-skel dark" style={{ height: 26 }} /></div>)}
          </div>
        </section>
      ) : !total ? (
        <section className="z-card z-empty">
          <div className="z-empty-ic"><Clock size={26} /></div>
          <h3>{awaitingWeeklyReport ? 'Seu próximo diagnóstico fica pronto na segunda-feira' : loadedOnce ? 'Ainda não há insights para este site' : 'Carregando insights…'}</h3>
          <p>{awaitingWeeklyReport
            ? 'Os insights comparam semanas completas. Assim que a semana fechar, eles aparecem aqui sozinhos.'
            : 'Para comparar semanas, o Analizi precisa de pelo menos 7 dias de dados do seu site. Confira se o rastreador está recebendo visitas.'}</p>
          <Button variant="secondary" onClick={() => setPage('settings')}>Ver status do rastreador</Button>
        </section>
      ) : (
        <>
          <section className="z-hero" aria-label="Resumo da semana">
            <div className="z-hero-l">
              <span className="z-izi"><Sparkles size={13} />Resumo da IZI Intelligence</span>
              <h2>{headline}</h2>
              <div className="z-hero-meta">
                <span><Calendar size={14} />{reportDate ? `Diagnóstico gerado em ${reportDate}` : 'Diagnóstico semanal'}</span>
                <span><RefreshCw size={14} />Próximo: {nextMonday()}</span>
              </div>
            </div>
            <div className="z-kpis" aria-label={`Seus números nos últimos ${periodDays} dias`}>
              <InsightKpi label={`Usuários · ${periodDays} dias`} value={t?.users !== undefined ? Number(t.users).toLocaleString('pt-BR') : '—'} current={t?.users} previous={p?.users} series={daily.map((d) => Number(d.users || 0))} color="#8FB8FF" />
              <InsightKpi label="Contatos iniciados" value={t?.contacts !== undefined ? Number(t.contacts).toLocaleString('pt-BR') : '—'} current={t?.contacts} previous={p?.contacts} series={daily.map((d) => Number(d.contacts || 0))} color="#FF7AC6" />
              <InsightKpi label="Visitas que viram contato" value={contactRate} current={rate(t?.contactSessions, t?.sessions)} previous={rate(p?.contactSessions, p?.sessions)} series={daily.map((d) => rate(d.contacts, d.sessions))} color="#FFC48A" />
            </div>
          </section>

          <div className="z-ins-layout">
            <div className="z-ins-main">
              <div className="z-toolbar">
                <div className="z-seg" role="tablist" aria-label="Filtrar insights">
                  {chips.map((c) => (
                    <button key={c.id} type="button" role="tab" aria-selected={filter === c.id} className={`z-sg ${filter === c.id ? 'on' : ''}`} onClick={() => setFilter(c.id)}>
                      {c.id !== 'all' && <span className={`z-dot ${c.id}`} />}{c.label}<em>{c.count}</em>
                    </button>
                  ))}
                </div>
                <span className="z-muted-sm">Ordenado por prioridade</span>
              </div>

              <div className="z-list">
                {visible.map((item) => {
                  const terms = INSIGHT_GLOSSARY.filter((g) => g.test.test(`${item.title} ${item.finding} ${item.action} ${item.projection}`));
                  const target = insightTarget(item);
                  return (
                    <article className={`z-ins ${item.kind}`} key={item.id}>
                      <div className="z-ins-b">
                        <div>
                          <div className="z-ins-top">
                            <span className="z-kind">
                              {item.kind === 'warn' ? <AlertTriangle size={13} /> : item.kind === 'good' ? <CircleCheck size={13} /> : <Lightbulb size={13} />}
                              {INSIGHT_KIND_LABEL[item.kind]}
                            </span>
                            <span className="z-muted-sm">{INSIGHT_PRIORITY[item.kind]}</span>
                            {item.badge && <span className="z-mtag">{item.badge}</span>}
                          </div>
                          <h3>{formatInsightText(item.title)}</h3>
                          <p className="z-finding">{formatInsightText(item.finding)}</p>
                          {terms.length > 0 && (
                            <div className="z-gloss-row">
                              {terms.map((g) => {
                                const gk = `${item.id}:${g.term}`;
                                return (
                                  <div key={gk}>
                                    <button type="button" className="z-gl-btn" aria-expanded={!!openGloss[gk]} onClick={() => setOpenGloss({ ...openGloss, [gk]: !openGloss[gk] })}>O que é {g.term}?</button>
                                    {openGloss[gk] && <p className="z-gl">{g.text}</p>}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                          <div className="z-todo">
                            <span className="z-todo-ic"><Check size={15} /></span>
                            <div><h4>O que fazer?</h4><p>{formatInsightText(item.action)}</p></div>
                          </div>
                        </div>
                        <div className="z-evi">
                          <span className="z-evi-h">O que esperar?</span>
                          <p>{formatInsightText(item.projection)}</p>
                        </div>
                      </div>
                      <div className="z-ins-f">
                        <small><BarChart3 size={13} />Baseado nos dados do Rastreador Analizi</small>
                        <div className="z-ins-f-r">
                          {target && <button type="button" className="z-lnk" onClick={() => setPage(target.page)}>{target.label}</button>}
                          <button type="button" className="z-btn sec sm" onClick={() => markDone(item.id)}><Check size={14} />Marcar como feito</button>
                        </div>
                      </div>
                    </article>
                  );
                })}
                {!visible.length && (
                  <div className="z-card z-empty">
                    <div className="z-empty-ic"><CircleCheck size={26} /></div>
                    <h3>{open.length ? 'Nada nesta categoria esta semana' : 'Tudo feito por esta semana'}</h3>
                    <p>{open.length ? 'Escolha “Todos” para ver as outras recomendações.' : `Você concluiu todas as recomendações. O próximo diagnóstico chega ${nextMonday()}.`}</p>
                  </div>
                )}
              </div>

              {done.length > 0 && (
                <details className="z-done" open={!open.length}>
                  <summary>Feitos nesta semana ({done.length})</summary>
                  {done.map((item) => (
                    <div className="z-done-row" key={item.id}>
                      <span><CircleCheck size={16} />{formatInsightText(item.title)}</span>
                      <button type="button" className="z-btn ghost sm" onClick={() => undo(item.id)}>Desfazer</button>
                    </div>
                  ))}
                </details>
              )}
            </div>

            <aside className="z-rail">
              <div className="z-card">
                <h3>Seu progresso</h3>
                <p className="z-sub" style={{ marginBottom: 14 }}>Recomendações desta semana</p>
                <div className="z-ring">
                  <svg width="78" height="78" viewBox="0 0 80 80" role="img" aria-label={`${done.length} de ${total} feitos`}>
                    <circle cx="40" cy="40" r="34" fill="none" className="z-ring-bg" strokeWidth="8" />
                    <circle cx="40" cy="40" r="34" fill="none" stroke="#D61F83" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${(progress * C).toFixed(1)} ${C}`} transform="rotate(-90 40 40)" />
                  </svg>
                  <div><b>{done.length} de {total}</b><p className="z-sub" style={{ margin: 0 }}>{!open.length ? 'Semana concluída' : done.length ? `Faltam ${open.length}` : 'Comece pelos pontos de atenção'}</p></div>
                </div>
              </div>
              {open.length > 0 && (
                <div className="z-card">
                  <h3>Comece por aqui</h3>
                  <ol className="z-rl">
                    {open.slice(0, 3).map((item, n) => <li key={item.id}><i>{n + 1}</i><span>{formatInsightText(item.title)}</span></li>)}
                  </ol>
                </div>
              )}
              <div className="z-card z-soft">
                <h3 className="z-h-ic"><Info size={16} />Como os insights funcionam</h3>
                <p className="z-sub" style={{ marginTop: 8 }}>Toda segunda, a IZI compara a semana que fechou com a anterior, considerando o segmento do seu negócio{currentBusiness?.subsegment ? ` (${currentBusiness.subsegment})` : ''}. Por isso eles não mudam quando você troca as datas em outras telas.</p>
              </div>
            </aside>
          </div>
        </>
      )}

      {toast && (
        <div className="z-toast" role="status">
          <CircleCheck size={16} />{toast.text}
          {toast.undoKey && <button type="button" className="z-btn ghost sm" onClick={() => { undo(toast.undoKey!); setToast(null); }}>Desfazer</button>}
        </div>
      )}
    </>
  );
}
