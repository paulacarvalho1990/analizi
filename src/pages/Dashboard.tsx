import * as R from '../components/report/kit'
import { useState } from 'react'
import { ArrowRight, Compass, FileText, Target, Users } from 'lucide-react'
import { type Page } from '../components/AppShell'
import { normalizeOriginName } from '../lib/origin'
import { ITEMS_PER_PAGE } from '../components/charts'
import { AnalyticsFilters, PageHeader } from '../components/page-parts'
import { readAnalyticsFilter, selectedDays, useAnalytics } from '../lib/analytics'
import { DEVICE_COLOR, aggregateDevices, bestPeakCell, weekdayPattern, weightedExitRate } from '../lib/format'

export function Dashboard() {
  const analytics = useAnalytics();
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const [metric, setMetric] = useState<'pageViews' | 'users' | 'contacts'>('pageViews');
  const [dailyPage, setDailyPage] = useState(0);
  const [dailyTab, setDailyTab] = useState<'all' | 'conversions'>('all');
  const t = analytics?.totals;
  const p = analytics?.previousTotals;
  const daily = analytics?.daily ?? [];
  const days = analytics?.periodDays ?? selectedDays();
  const filter = readAnalyticsFilter();
  const exitRate = weightedExitRate(analytics?.pages);
  const devices = aggregateDevices(analytics?.devices);
  const devTotal = devices.reduce((a, d) => a + d.sessions, 0);
  const sources = (analytics?.sources ?? []).map(s => ({ name: normalizeOriginName(s.name), value: Number(s.value || 0) }));
  const srcTotal = sources.reduce((a, s) => a + s.value, 0);
  const topPages = [...(analytics?.pages ?? [])].sort((a, b) => Number(b.views || 0) - Number(a.views || 0)).slice(0, 4);
  const regions = new Map<string, number>();
  (analytics?.locations ?? []).forEach(l => { const k = l.region || 'Não identificado'; regions.set(k, (regions.get(k) || 0) + Number(l.views || 0)); });
  const regionTotal = Array.from(regions.values()).reduce((a, b) => a + b, 0);
  const topRegion = Array.from(regions.entries()).sort((a, b) => b[1] - a[1])[0];
  const peak = bestPeakCell(analytics?.peakHours);
  const pattern = filter.group === 'day' ? weekdayPattern(daily) : null;
  const whatsapp = Number(t?.whatsappContacts || 0), signups = Number(t?.signUps || 0), contacts = Number(t?.contacts || 0);
  const otherContacts = Math.max(contacts - whatsapp - signups, 0);
  const contactRate = t?.sessions ? (Number(t.contactSessions || contacts) / Number(t.sessions)) * 100 : 0;
  const labels = daily.map(d => R.shortDate(d.date));
  const metricInfo = {
    pageViews: { label: 'Visualizações', unit: 'visualizações', colors: ['#3B82F6', '#7C5CF0', '#FF3CAC'] },
    users: { label: 'Usuários', unit: 'pessoas', colors: ['#3B82F6', '#3B82F6', '#7C5CF0'] },
    contacts: { label: 'Contatos', unit: 'contatos', colors: ['#FF3CAC', '#FF3CAC', '#FF8A3D'] },
  }[metric];
  const series = daily.map(d => Number(d[metric] || 0));
  const filteredDaily = (dailyTab === 'conversions' ? daily.filter(d => Number(d.contacts || 0) > 0) : daily).slice().reverse();
  const visibleDays = filteredDaily.slice(dailyPage * ITEMS_PER_PAGE, (dailyPage + 1) * ITEMS_PER_PAGE);
  const maxViews = Math.max(...daily.map(d => Number(d.pageViews || 0)), 1);
  const goTo = (page: Page, path: string) => { window.history.pushState({}, '', `${path}${window.location.search}`); window.dispatchEvent(new PopStateEvent('popstate')); void page; };
  const periodLabel = `${R.shortDate(filter.start)} a ${R.shortDate(filter.end)} · ${days} ${days === 1 ? 'dia' : 'dias'}`;
  const usesMonthlyGranularity = Boolean(analytics?.sourceKind === 'ga4' && analytics.granularity && analytics.granularity !== 'daily');
  const unitWord = usesMonthlyGranularity ? 'período' : 'dia';

  return (
    <>
      <PageHeader report title="Visão geral" subtitle="Como o seu site foi no período, em um só lugar. Cada bloco leva para a tela com mais detalhes."
        guide={<><b>Como ler esta tela:</b> comece pela faixa escura, que mostra o caminho das pessoas, da chegada até o contato. Passe o mouse no <b>ⓘ</b> para entender cada número. As setas comparam com o período anterior: <b>verde é melhora</b> e <b>rosa é piora</b>.</>} />
      <AnalyticsFilters analytics={analytics} />
      <div className="rp">
        <R.Journey period={periodLabel}
          users={Number(t?.users || 0)} usersDelta={R.change(t?.users, p?.users)}
          newUsers={Number(t?.newUsers || 0)} newUsersDelta={R.change(t?.newUsers, p?.newUsers)}
          views={Number(t?.pageViews || 0)} viewsDelta={R.change(t?.pageViews, p?.pageViews)}
          attention={Number(t?.attentionSeconds || 0)} attentionDelta={R.change(t?.attentionSeconds, p?.attentionSeconds)}
          contacts={contacts} contactsDelta={R.change(t?.contacts, p?.contacts)}
          whatsapp={whatsapp} signups={signups} exitRate={exitRate} />

        <div className="rp-grid rp-g5">
          <R.Kpi label="Visualizações de páginas" value={R.fmt(t?.pageViews)} delta={R.change(t?.pageViews, p?.pageViews)} spark={daily.map(d => Number(d.pageViews || 0))}
            desc="Páginas abertas pelos visitantes" help={{ what: 'Total de páginas abertas no período. Se uma pessoa vê 3 páginas, conta 3.', why: 'Mostra o volume de interesse pelo seu conteúdo.' }} />
          <R.Kpi label="Usuários" value={R.fmt(t?.users)} delta={R.change(t?.users, p?.users)} spark={daily.map(d => Number(d.users || 0))}
            desc="Pessoas diferentes no site" help={{ what: 'Pessoas diferentes que visitaram o site. Quem voltou várias vezes conta uma vez.', why: 'É o tamanho real do seu público no período.' }} />
          <R.Kpi label="Novos usuários" value={R.fmt(t?.newUsers)} delta={R.change(t?.newUsers, p?.newUsers)}
            desc={t?.users ? `${Math.round(R.share(Number(t.newUsers || 0), Number(t.users)))}% vieram pela primeira vez` : 'Primeira visita ao site'}
            help={{ what: 'Pessoas que entraram no seu site pela primeira vez.', why: 'Mostra se o site está alcançando gente nova.', tip: 'Se cair, revise anúncios, redes sociais e o Google Meu Negócio.' }} />
          <R.Kpi label="Tempo de atenção" value={R.dur(t?.attentionSeconds)} delta={R.change(t?.attentionSeconds, p?.attentionSeconds)}
            desc="Média por visitante ativo" help={{ what: 'Tempo médio em que o site ficou aberto e visível na tela da pessoa.', why: 'Indica se o conteúdo está sendo lido de verdade.', tip: 'Acima de 1 minuto costuma ser bom para sites de serviços.' }} />
          <R.Kpi label="Contatos iniciados" value={R.fmt(t?.contacts)} delta={R.change(t?.contacts, p?.contacts)} spark={daily.map(d => Number(d.contacts || 0))} sparkColor="#FF3CAC"
            desc="Cliques para falar ou se cadastrar" help={{ what: 'Cliques em WhatsApp, telefone e formulários de cadastro.', why: 'É o número que mais se aproxima de novos clientes.', tip: 'Veja em Resultados quais páginas e botões geram mais contatos.' }} />
        </div>

        <div className="rp-grid rp-g2">
          <R.Card title={view === 'chart' ? `${metricInfo.label} ao longo do período` : (usesMonthlyGranularity ? 'Métricas por período' : 'Métricas dia a dia')}
            subtitle={view === 'chart' ? `Passe o mouse para ver cada ponto. A linha tracejada é a média do período.${usesMonthlyGranularity ? ' Acima de 6 meses, os pontos são mensais.' : ''}` : 'Histórico de acessos, visitantes e contatos, do mais recente para o mais antigo'}
            actions={<R.Tabs label="Forma de exibição" value={view} onChange={(v) => { setView(v); setDailyPage(0); }} options={[{ value: 'chart', label: 'Gráfico' }, { value: 'table', label: 'Tabela' }]} />}
            read={pattern && view === 'chart' ? <>Em média, <b>{R.WEEKDAYS[pattern.best]}</b> é o dia mais forte. {pattern.weekendDiff < -10 ? <>Os fins de semana têm cerca de <b>{Math.abs(pattern.weekendDiff)}% menos</b> acessos.</> : pattern.weekendDiff > 10 ? <>Os fins de semana têm cerca de <b>{pattern.weekendDiff}% mais</b> acessos.</> : <>Os fins de semana têm movimento parecido com os dias úteis.</>}</> : undefined}
            tip={view === 'chart' ? 'Publique novidades e anúncios um dia antes do seu dia mais forte para aproveitar o pico.' : undefined}>
            {view === 'chart' ? (
              <>
                <div style={{ marginBottom: 6 }}>
                  <R.Tabs label="Métrica do gráfico" value={metric} onChange={setMetric} options={[{ value: 'pageViews', label: 'Visualizações' }, { value: 'users', label: 'Usuários' }, { value: 'contacts', label: 'Contatos' }]} />
                </div>
                <R.TrendChart labels={labels} values={series} unit={metricInfo.unit} colors={metricInfo.colors}
                  detail={(i) => `${R.fmt(daily[i].users)} pessoas · ${R.fmt(daily[i].contacts)} contatos`} />
              </>
            ) : (
              <>
                <div style={{ marginBottom: 8 }}>
                  <R.Tabs label="Dias exibidos" value={dailyTab} onChange={(v) => { setDailyTab(v); setDailyPage(0); }} options={[{ value: 'all', label: usesMonthlyGranularity ? 'Todos os períodos' : 'Todos os dias' }, { value: 'conversions', label: `Só ${unitWord}s com contato` }]} />
                </div>
                {visibleDays.length ? (
                  <div className="rp-tw"><table className="rp-t">
                    <thead><tr><th>Data</th><th>Visualizações</th><th className="r">Usuários</th><th className="r">Contatos</th></tr></thead>
                    <tbody>{visibleDays.map(d => (
                      <tr key={d.date}>
                        <td><b>{R.shortDate(d.date)}</b> <small className="m">{R.WEEKDAYS_SHORT[R.weekdayOf(d.date)]}</small></td>
                        <td><R.CellBar value={Number(d.pageViews || 0)} max={maxViews} /></td>
                        <td className="r num">{R.fmt(d.users)}</td>
                        <td className="r"><R.Chip tone={Number(d.contacts || 0) > 0 ? 'good' : 'neutral'}>{R.fmt(d.contacts)}</R.Chip></td>
                      </tr>
                    ))}</tbody>
                  </table></div>
                ) : <R.Empty>{dailyTab === 'conversions' ? 'Nenhum dia com contatos registrado no período.' : 'Ainda não recebemos acessos neste período.'}</R.Empty>}
                <R.Pager page={dailyPage} total={filteredDaily.length} perPage={ITEMS_PER_PAGE} setPage={setDailyPage} />
              </>
            )}
          </R.Card>

          <R.Card title="Horários de maior movimento" subtitle="Dias da semana × horas do dia. Quanto mais forte a cor, mais acessos."
            help={{ what: 'Cada quadrado é uma hora de um dia da semana. A cor mostra quantos acessos aconteceram ali, somando todo o período.', why: 'Ajuda a decidir quando atender, postar e anunciar.' }}
            read={peak ? <>O horário mais movimentado é <b>{R.WEEKDAYS[peak.dayOfWeek]}, entre {peak.hourOfDay}h e {peak.hourOfDay + 1}h</b>.</> : undefined}
            tip={peak ? 'Deixe alguém pronto para responder o WhatsApp nesse horário e programe anúncios para começar um pouco antes.' : undefined}>
            {(analytics?.peakHours ?? []).length ? <R.PeakGrid peakHours={analytics!.peakHours!} /> : <R.Empty>Ainda não há acessos suficientes para montar o mapa de horários.</R.Empty>}
          </R.Card>
        </div>

        <R.Section>Resumo das outras telas</R.Section>
        <div className="rp-grid rp-g4">
          <R.Card title="Como chegaram" actions={<button type="button" className="rp-link" onClick={() => goTo('acquisition', '/aquisicao')} title="Abrir Aquisição & Campanhas">Ver mais <ArrowRight size={14} /></button>} icon={<Compass size={16} />} subtitle="Acessos por canal"
            read={sources[0] ? <><b>{sources[0].name}</b> traz {Math.round(R.share(sources[0].value, srcTotal))}% dos acessos.</> : undefined}>
            <R.HBars rows={sources.slice(0, 4).map(s => ({ key: s.name, label: s.name, value: s.value }))} />
          </R.Card>
          <R.Card title="Quem são" actions={<button type="button" className="rp-link" onClick={() => goTo('audience', '/publico')} title="Abrir Público">Ver mais <ArrowRight size={14} /></button>} icon={<Users size={16} />} subtitle="Aparelho e região"
            read={devices[0] && devTotal ? <><b>{Math.round(R.share(devices[0].sessions, devTotal))}%</b> acessam pelo {devices[0].label.toLowerCase()}.</> : undefined}>
            <R.StackBar segments={devices.map(d => ({ value: d.sessions, color: DEVICE_COLOR[d.key] || '#9CA3AF', label: d.label }))} />
            <ul className="rp-list" style={{ marginTop: 8 }}>
              {devices.slice(0, 3).map(d => <li key={d.key}><i style={{ background: DEVICE_COLOR[d.key] || '#9CA3AF' }} />{d.label}<b>{Math.round(R.share(d.sessions, devTotal))}%</b></li>)}
              {topRegion && <li><i style={{ background: 'var(--rp-primary)' }} />{topRegion[0]}<b>{Math.round(R.share(topRegion[1], regionTotal))}%</b></li>}
            </ul>
          </R.Card>
          <R.Card title="Páginas que mais atraem" actions={<button type="button" className="rp-link" onClick={() => goTo('pages', '/paginas')} title="Abrir Páginas">Ver mais <ArrowRight size={14} /></button>} icon={<FileText size={16} />} subtitle="Visualizações por página">
            <R.HBars tone="blue" rows={topPages.map(pg => ({ key: pg.path, label: pg.title || pg.path, value: Number(pg.views || 0), title: pg.path }))} />
          </R.Card>
          <R.Card title="Contatos" actions={<button type="button" className="rp-link" onClick={() => goTo('results', '/resultados')} title="Abrir Resultados">Ver mais <ArrowRight size={14} /></button>} icon={<Target size={16} />} subtitle="Por onde falaram com você">
            <div className="rp-dn" style={{ gap: 14 }}>
              <R.Donut size={84} center={R.fmt(contacts)} centerLabel="contatos" segments={[{ value: whatsapp, color: '#FF3CAC' }, { value: signups, color: '#FF8A3D' }, { value: otherContacts, color: '#7C5CF0' }]} />
              <ul className="rp-list" style={{ flex: 1, minWidth: 0 }}>
                <li><i style={{ background: '#FF3CAC' }} />WhatsApp<b>{R.fmt(whatsapp)}</b></li>
                <li><i style={{ background: '#FF8A3D' }} />Cadastros<b>{R.fmt(signups)}</b></li>
                {otherContacts > 0 && <li><i style={{ background: '#7C5CF0' }} />Outros<b>{R.fmt(otherContacts)}</b></li>}
                <li><i style={{ background: 'var(--rp-track)' }} />Taxa<b>{t?.sessions ? R.fmtPct(contactRate) : '—'}</b></li>
              </ul>
            </div>
          </R.Card>
        </div>
      </div>
    </>
  );
}
