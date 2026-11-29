import * as R from '../components/report/kit'
import { useState } from 'react'
import { Help } from '../components/report/kit'
import { ITEMS_PER_PAGE } from '../components/charts'
import { AnalyticsFilters, PageHeader } from '../components/page-parts'
import { useAnalytics } from '../lib/analytics'

export function Pages() {
  const analytics = useAnalytics();
  const [tablePage, setTablePage] = useState(0);
  const [pageSortTab, setPageSortTab] = useState<'views' | 'attention' | 'exit' | 'speed'>('views');
  const pages = analytics?.pages ?? [];
  const p = analytics?.previousTotals;

  const sortedPages = [...pages].sort((a, b) => {
    if (pageSortTab === 'attention') {
      return Number(b.attentionSeconds || 0) - Number(a.attentionSeconds || 0);
    }
    if (pageSortTab === 'exit') {
      return Number(a.exitRate ?? 100) - Number(b.exitRate ?? 100);
    }
    if (pageSortTab === 'speed') {
      const aSpeed = a.loadTimeMs && a.loadTimeMs > 0 ? a.loadTimeMs : 999999;
      const bSpeed = b.loadTimeMs && b.loadTimeMs > 0 ? b.loadTimeMs : 999999;
      return aSpeed - bSpeed;
    }
    return Number(b.views || 0) - Number(a.views || 0);
  });

  const visiblePages = sortedPages.slice(tablePage * ITEMS_PER_PAGE, (tablePage + 1) * ITEMS_PER_PAGE);
  const duration = (seconds?: number) => seconds ? `${Math.floor(seconds / 60)}min ${seconds % 60}s` : '—';
  const formatSpeed = (ms?: number) => {
    if (!ms || ms <= 0) return '—';
    if (ms < 1000) return `${ms}ms`;
    return `${(ms / 1000).toFixed(1).replace('.', ',')}s`;
  };
  const totalViews = pages.reduce((sum, item) => sum + Number(item.views || 0), 0);
  const pagesWithExit = pages.filter(item => item.exitRate != null && Number(item.views || 0) > 0);
  const totalExitViews = pagesWithExit.reduce((sum, item) => sum + Number(item.views || 0), 0);
  const averageExit = totalExitViews > 0
    ? pagesWithExit.reduce((sum, item) => sum + Number(item.exitRate || 0) * Number(item.views || 0), 0) / totalExitViews
    : 0;

  const pagesWithLoad = pages.filter(item => item.loadTimeMs != null && item.loadTimeMs > 0 && Number(item.views || 0) > 0);
  const totalLoadViews = pagesWithLoad.reduce((sum, item) => sum + Number(item.views || 0), 0);
  const averageLoadMs = totalLoadViews > 0
    ? Math.round(pagesWithLoad.reduce((sum, item) => sum + Number(item.loadTimeMs || 0) * Number(item.views || 0), 0) / totalLoadViews)
    : 0;

  const topPage = [...pages].sort((a, b) => Number(b.views || 0) - Number(a.views || 0))[0];
  const topTitle = topPage ? (topPage.title || topPage.path) : '—';
  const maxViews = Math.max(...pages.map(pg => Number(pg.views || 0)), 1);
  const conv = new Map((analytics?.pageConversionResults ?? []).map(c => [c.path, Number(c.contactSessions || 0)]));
  const avgAttention = (() => {
    const v = pages.filter(pg => Number(pg.attentionSeconds || 0) > 0);
    const w = v.reduce((a, pg) => a + Number(pg.views || 0), 0);
    return w ? v.reduce((a, pg) => a + Number(pg.attentionSeconds || 0) * Number(pg.views || 0), 0) / w : 0;
  })();
  const slowPages = pagesWithLoad.filter(pg => Number(pg.loadTimeMs) > 2500);
  // página que prende a leitura mas perde as pessoas depois
  const leaky = [...pages].filter(pg => Number(pg.views || 0) >= 20 && pg.exitRate != null && Number(pg.attentionSeconds || 0) > avgAttention).sort((a, b) => Number(b.exitRate) - Number(a.exitRate))[0];
  const speedTone = (ms?: number) => (!ms ? 'neutral' : ms <= 1800 ? 'good' : ms <= 2500 ? 'warn' : 'bad') as 'good' | 'warn' | 'bad' | 'neutral';
  const exitTone = (e?: number | null) => (e == null ? 'neutral' : e <= 30 ? 'good' : e <= 55 ? 'neutral' : 'bad') as 'good' | 'bad' | 'neutral';
  const bySpeed = [...pagesWithLoad].sort((a, b) => Number(b.loadTimeMs) - Number(a.loadTimeMs)).slice(0, 8);
  const maxLoad = Math.max(3000, ...bySpeed.map(pg => Number(pg.loadTimeMs || 0)));

  return (
    <>
      <PageHeader report title="Suas páginas" subtitle="Quais páginas atraem, prendem e convertem os visitantes."
        guide={<><b>Como ler esta tela:</b> cada linha é uma página do seu site. Os selos coloridos ajudam a achar problemas rápido: <b>verde está bom</b>, <b>laranja merece atenção</b> e <b>rosa precisa melhorar</b>. Clique nas abas para reordenar a tabela.</>} />
      <AnalyticsFilters analytics={analytics}/>
      <div className="rp">
        <div className="rp-grid rp-g5">
          <R.Kpi label="Páginas acompanhadas" value={R.fmt(pages.length)} desc="Endereços com visitas no período"
            help={{ what: 'Quantas páginas diferentes do seu site receberam visitas.' }} />
          <R.Kpi label="Visualizações de páginas" value={R.fmt(totalViews)} delta={R.change(totalViews, p?.pageViews)} desc="Páginas abertas pelos visitantes"
            help={{ what: 'Total de páginas abertas. Uma pessoa que viu 3 páginas conta 3.' }} />
          <R.Kpi label="Página mais vista" text value={topTitle} desc={topPage ? `${topPage.path} · ${Math.round(R.share(Number(topPage.views || 0), totalViews))}% das visualizações` : 'Sem dados'}
            help={{ what: 'A página com mais visualizações. Geralmente é a porta de entrada do site.', tip: 'Garanta que ela tenha um botão de contato visível logo no início.' }} />
          <R.Kpi label="Velocidade média" value={formatSpeed(averageLoadMs)} desc={averageLoadMs ? (averageLoadMs <= 2500 ? 'Dentro do recomendado (até 2,5s)' : 'Acima do recomendado (2,5s)') : 'Tempo para a página abrir'}
            help={{ what: 'Tempo médio para a página aparecer na tela, ponderado pelas visualizações.', why: 'Páginas lentas fazem as pessoas desistirem antes de ver o conteúdo, principalmente no celular.', tip: 'Até 2,5s é considerado bom pelo Google.' }} />
          <R.Kpi label="Taxa média de saída" value={averageExit ? R.fmtPct(averageExit) : '—'} desc="Visitas que terminaram sem interação"
            help={{ what: 'De cada 100 visitas, quantas duraram menos de 10 segundos, viram só 1 página e não geraram contato (padrão do Google Analytics).', tip: 'Quanto menor, melhor. Abaixo de 30% é ótimo.' }} />
        </div>

        <div className="rp-grid">
          <R.Card title="Desempenho das páginas" subtitle="Volume, atenção, velocidade, saída e contatos de cada página"
            actions={<R.Tabs label="Ordenar por" value={pageSortTab} onChange={(v) => { setPageSortTab(v); setTablePage(0); }} options={[{ value: 'views', label: 'Mais acessadas' }, { value: 'speed', label: 'Mais rápidas' }, { value: 'attention', label: 'Maior atenção' }, { value: 'exit', label: 'Menor saída' }]} />}
            read={leaky ? <><b>{leaky.title || leaky.path}</b> prende a leitura ({duration(leaky.attentionSeconds)}), mas {leaky.exitRate}% das visitas saem sem interagir depois dela.</> : undefined}
            tip={leaky ? 'No fim de páginas com bastante leitura, coloque um convite claro: "Fale com a gente no WhatsApp" ou "Agende sua visita".' : undefined}>
            {visiblePages.length ? (
              <div className="rp-tw"><table className="rp-t">
                <thead><tr>
                  <th>Página</th><th>Visualizações</th>
                  <th className="r">Tempo de atenção <Help title="Tempo de atenção" what="Tempo médio com a página aberta e visível na tela." /></th>
                  <th className="r">Velocidade <Help title="Velocidade" what="Tempo médio para a página carregar." tip="Verde até 1,8s · laranja até 2,5s · rosa acima disso." /></th>
                  <th className="r">Taxa de saída <Help align="right" title="Taxa de saída" what="Visitas que terminaram sem interação nesta página." tip="Verde até 30% · rosa acima de 55%." /></th>
                  <th className="r">Contatos</th>
                </tr></thead>
                <tbody>{visiblePages.map(item => (
                  <tr key={item.path}>
                    <td className="pg"><b>{item.title || item.path}</b><code>{item.path}</code></td>
                    <td><R.CellBar value={Number(item.views || 0)} max={maxViews} /></td>
                    <td className="r num">{duration(item.attentionSeconds)}</td>
                    <td className="r"><R.Chip tone={speedTone(item.loadTimeMs)}>{formatSpeed(item.loadTimeMs)}</R.Chip></td>
                    <td className="r"><R.Chip tone={exitTone(item.exitRate)}>{item.exitRate == null ? '—' : `${item.exitRate}%`}</R.Chip></td>
                    <td className="r num"><b>{conv.has(item.path) ? R.fmt(conv.get(item.path)) : '—'}</b></td>
                  </tr>
                ))}</tbody>
              </table></div>
            ) : <R.Empty>Ainda não recebemos visualizações de páginas neste período.</R.Empty>}
            <R.Pager page={tablePage} total={sortedPages.length} perPage={ITEMS_PER_PAGE} setPage={setTablePage} />
          </R.Card>
        </div>

        <div className="rp-grid rp-g2e">
          <R.Card title="Visualizações por página" subtitle="As páginas que mais atraem visitantes"
            read={topPage && totalViews ? <><b>{topTitle}</b> concentra {Math.round(R.share(Number(topPage.views || 0), totalViews))}% de todas as visualizações.</> : undefined}
            tip="Use as páginas mais vistas como vitrine: coloque nelas seus serviços principais e o botão de contato.">
            <R.HBars tone="blue" rows={[...pages].sort((a, b) => Number(b.views || 0) - Number(a.views || 0)).slice(0, 8).map(pg => ({ key: pg.path, label: pg.title || pg.path, sub: pg.path, value: Number(pg.views || 0) }))} />
          </R.Card>
          <R.Card title="Velocidade de carregamento" subtitle="Das mais lentas para as mais rápidas. O limite recomendado é 2,5s."
            help={{ what: 'Tempo para a página aparecer, medido nos aparelhos dos seus visitantes.', why: 'Cada segundo a mais aumenta a chance de a pessoa desistir.' }}
            read={bySpeed.length ? (slowPages.length ? <><b>{slowPages.length} {slowPages.length === 1 ? 'página está' : 'páginas estão'}</b> acima de 2,5s.</> : <>Todas as páginas abrem dentro do recomendado.</>) : undefined}
            tip={slowPages.length ? 'Comprima as imagens (formato WebP) e evite vídeos que tocam sozinhos no topo. Isso costuma resolver a maior parte da lentidão.' : undefined}>
            {bySpeed.length ? (
              <R.HBars max={maxLoad} rows={bySpeed.map(pg => ({ key: pg.path, label: pg.title || pg.path, value: Number(pg.loadTimeMs || 0), display: <R.Chip tone={speedTone(pg.loadTimeMs)}>{formatSpeed(pg.loadTimeMs)}</R.Chip>, tone: Number(pg.loadTimeMs) > 2500 ? 'pink' : Number(pg.loadTimeMs) > 1800 ? 'orange' : 'green' }))} />
            ) : <R.Empty>Ainda não medimos a velocidade das páginas neste período.</R.Empty>}
          </R.Card>
        </div>
      </div>
    </>
  );
}
