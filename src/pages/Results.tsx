import * as R from '../components/report/kit'
import { SITE_TYPE_OPTIONS, isSiteType, type SiteType } from '../lib/siteTypes'
import { useMemo, useState } from 'react'
import { normalizeOriginName } from '../lib/origin'
import { useBusiness } from '../lib/business-context'
import { ResultsByType } from '../components/report/ResultsByType'
import { sampleAnalytics } from '../components/report/resultsSample'
import { Help } from '../components/report/kit'
import { ITEMS_PER_PAGE } from '../components/charts'
import { AnalyticsFilters, PageHeader } from '../components/page-parts'
import { AnalyticsData, PROTOTYPE_TYPE, useAnalytics } from '../lib/analytics'
import { conversionTypeLabel, formatMediumName, hasCampaign, isDownloadClick, isLeadClick, isOutboundClick } from '../lib/format'

// allTypes: página de admin "Todos os resultados", com abas para ver o relatório de cada tipo de site.
export function Results({ allTypes = false }: { allTypes?: boolean }) {
  const { currentSite, userProfile } = useBusiness();
  const showTabs = Boolean(PROTOTYPE_TYPE) || (allTypes && userProfile?.plan === 'admin');
  const ownType: SiteType = isSiteType(currentSite?.site_type) ? currentSite.site_type : 'servicos';
  const [viewType, setViewType] = useState<SiteType | null>(PROTOTYPE_TYPE);
  const siteType: SiteType = showTabs ? (viewType ?? ownType) : ownType;
  const liveAnalytics = useAnalytics();
  const analytics = useMemo(() => (PROTOTYPE_TYPE ? sampleAnalytics(siteType) as unknown as AnalyticsData : liveAnalytics), [siteType, liveAnalytics]);
  const prototypeBar = showTabs ? (
    <nav className="rp-proto" aria-label="Tipo de site">
      <span>{PROTOTYPE_TYPE ? 'Protótipo' : 'Ver como'}</span>
      {SITE_TYPE_OPTIONS.map(([type, info]) => <button key={type} type="button" className={type === siteType ? 'on' : ''} onClick={() => { setViewType(type); if (PROTOTYPE_TYPE) window.history.replaceState(null, '', `?prototipo=${type}`) }}>{info.label}{type === ownType && !PROTOTYPE_TYPE ? ' (atual)' : ''}</button>)}
    </nav>
  ) : null;
  const [conversionTab, setConversionTab] = useState<'pages' | 'channels'>('pages');
  const [conversionPage, setConversionPage] = useState(0);
  const [conversionEventPage, setConversionEventPage] = useState(0);
  const [leadClickPage, setLeadClickPage] = useState(0);
  const [leadClickTab, setLeadClickTab] = useState<'all' | 'whatsapp' | 'forms'>('all');
  const [generalClickPage, setGeneralClickPage] = useState(0);
  const [generalClickTab, setGeneralClickTab] = useState<'top' | 'downloads' | 'outbound' | 'all'>('top');
  const [smPage, setSmPage] = useState(0);
  const [smTab, setSmTab] = useState<'all' | 'conversions' | 'campaigns'>('all');

  const t = analytics?.totals;
  const p = analytics?.previousTotals;
  const allClicks = (analytics?.clickDetails ?? []).filter(item => {
    const label = String(item.label || '').trim().toLocaleLowerCase('pt-BR')
    return !/^(?:fechar|feche|close|dismiss|×|x)$/.test(label)
  });
  const leadClicks = allClicks.filter(item => isLeadClick(item));
  const generalClicks = allClicks.filter(item => !isLeadClick(item));
  const rawSmResults = analytics?.sourceMediumResults ?? [];
  const conversionEvents = analytics?.conversionEvents ?? [];
  const contactDetails = analytics?.contactDetails ?? [];
  const formSubmits = analytics?.sourceKind === 'ga4'
    ? contactDetails.filter(item => item.type === 'form_submit').reduce((sum, item) => sum + Number(item.contacts || 0), 0)
    : conversionEvents.filter(item => ['contato', 'agendamento', 'orcamento', 'newsletter'].includes(item.type) && item.stage === 'confirmada').reduce((sum, item) => sum + Number(item.conversions || 0), 0);
  const phoneClicks = conversionEvents.filter(item => item.type === 'telefone').reduce((sum, item) => sum + Number(item.conversions || 0), 0);
  const quoteRequests = conversionEvents.filter(item => item.type === 'orcamento' && item.stage === 'confirmada').reduce((sum, item) => sum + Number(item.conversions || 0), 0);
  const visibleConversionEvents = conversionEvents.slice(conversionEventPage * ITEMS_PER_PAGE, (conversionEventPage + 1) * ITEMS_PER_PAGE);

  const totalDownloads = allClicks.filter(item => isDownloadClick(item)).reduce((sum, item) => sum + Number(item.clicks || 0), 0);
  const totalOutbound = allClicks.filter(item => isOutboundClick(item)).reduce((sum, item) => sum + Number(item.clicks || 0), 0);
  const totalWhatsApp = allClicks.filter(item => /(?:wa\.me|api\.whatsapp\.com|web\.whatsapp\.com|whats)/i.test((item.destination || '') + (item.label || ''))).reduce((sum, item) => sum + Number(item.clicks || 0), 0);

  const formStarts = contactDetails
    .filter(c => c.type === 'form_start')
    .reduce((sum, c) => sum + Number(c.contacts || 0), 0);
  const formAbandons = contactDetails
    .filter(c => c.type === 'form_abandon')
    .reduce((sum, c) => sum + Number(c.contacts || 0), 0);
  const formAbandonRate = formStarts > 0 ? Math.round((formAbandons / formStarts) * 100) : 0;

  const filteredSmResults = smTab === 'conversions'
    ? rawSmResults.filter(item => Number(item.whatsappClicks || 0) > 0 || Number(item.contactClicks || 0) > 0)
    : smTab === 'campaigns'
    ? rawSmResults.filter(item => Boolean(item.campaign && item.campaign.trim().length > 0))
    : rawSmResults;

  const filteredLeadClicks = leadClickTab === 'whatsapp'
    ? leadClicks.filter(item => /(?:wa\.me|api\.whatsapp\.com|web\.whatsapp\.com|whats)/i.test((item.destination || '') + (item.label || '')))
    : leadClickTab === 'forms'
    ? leadClicks.filter(item => !/(?:wa\.me|api\.whatsapp\.com|web\.whatsapp\.com|whats)/i.test((item.destination || '') + (item.label || '')))
    : leadClicks;

  const filteredGeneralClicks = generalClickTab === 'downloads'
    ? generalClicks.filter(item => isDownloadClick(item))
    : generalClickTab === 'outbound'
    ? generalClicks.filter(item => isOutboundClick(item))
    : generalClicks;

  const sortedGeneralClicks = generalClickTab === 'top'
    ? [...filteredGeneralClicks].sort((a, b) => b.clicks - a.clicks)
    : filteredGeneralClicks;

  const pageConversions = useMemo(() => (
    (analytics?.pageConversionResults ?? [])
      .map(item => {
        const sessions = Number(item.sessions || 0);
        const contactSessions = Number(item.contactSessions || 0);
        return {
          path: item.path,
          sessions,
          whatsapp: Number(item.whatsappClicks || 0),
          signups: Number(item.signUps || 0),
          total: contactSessions,
          conversionRate: sessions > 0 ? (contactSessions / sessions) * 100 : 0,
        };
      })
      .filter(item => item.total > 0 || item.sessions > 0)
      .sort((a, b) => b.total - a.total || b.conversionRate - a.conversionRate || b.sessions - a.sessions)
  ), [analytics?.pageConversionResults]);

  const channelConversions = useMemo(() => {
    const map = new Map<string, {
      source: string;
      medium: string;
      sessions: number;
      whatsapp: number;
      others: number;
      total: number;
      conversionRate: number;
    }>();

    (analytics?.sourceMediumResults ?? []).forEach(item => {
      const source = item.source || '(direto)';
      const medium = item.medium || '(nenhum)';
      const key = `${source}|${medium}`;
      const sess = Number(item.sessions || 0);
      const wa = Number(item.whatsappClicks || 0);
      const cont = Number(item.conversions || 0);
      const others = Number(item.signUps || 0);

      const existing = map.get(key) || {
        source,
        medium,
        sessions: 0,
        whatsapp: 0,
        others: 0,
        total: 0,
        conversionRate: 0,
      };
      existing.sessions += sess;
      existing.whatsapp += wa;
      existing.others += others;
      existing.total += cont;
      map.set(key, existing);
    });

    return Array.from(map.values())
      .map(item => ({
        ...item,
        conversionRate: item.sessions > 0 ? (item.total / item.sessions) * 100 : 0
      }))
      .sort((a, b) => b.total - a.total || b.conversionRate - a.conversionRate || b.sessions - a.sessions);
  }, [analytics?.sourceMediumResults]);

  const currentConversionList = conversionTab === 'pages' ? pageConversions : channelConversions;
  const visibleConversions = currentConversionList.slice(conversionPage * ITEMS_PER_PAGE, (conversionPage + 1) * ITEMS_PER_PAGE);

  const visibleLeadClicks = filteredLeadClicks.slice(leadClickPage * ITEMS_PER_PAGE, (leadClickPage + 1) * ITEMS_PER_PAGE);
  const visibleGeneralClicks = sortedGeneralClicks.slice(generalClickPage * ITEMS_PER_PAGE, (generalClickPage + 1) * ITEMS_PER_PAGE);
  const visibleSmResults = filteredSmResults.slice(smPage * ITEMS_PER_PAGE, (smPage + 1) * ITEMS_PER_PAGE);
  const contactRate = t?.sessions ? `${((Number(t.contactSessions || 0) / Number(t.sessions)) * 100).toFixed(1).replace('.', ',')}%` : '—';

  const [leadView, setLeadView] = useState<'buttons' | 'days'>('buttons');
  const contacts = Number(t?.contacts || 0), signups = Number(t?.signUps || 0);
  const whatsapp = analytics?.sourceKind === 'ga4' ? totalWhatsApp : Number(t?.whatsappContacts || 0);
  const otherContacts = Math.max(contacts - whatsapp - signups, 0);
  const contactRateNum = t?.sessions ? (Number(t.contactSessions || 0) / Number(t.sessions)) * 100 : 0;
  const daily = analytics?.daily ?? [];
  const waByDate = new Map<string, number>();
  (analytics?.contactDetails ?? []).filter(c => c.type === 'whatsapp').forEach(c => waByDate.set(c.date, (waByDate.get(c.date) || 0) + Number(c.contacts || 0)));
  const hasWaDetail = waByDate.size > 0;
  const waSeries = daily.map(d => Math.min(waByDate.get(d.date) || 0, Number(d.contacts || 0)));
  const restSeries = daily.map((d, i) => Math.max(Number(d.contacts || 0) - (hasWaDetail ? waSeries[i] : 0), 0));
  const leadButtons = (() => {
    const map = new Map<string, { key: string, label: string, path: string, destination?: string, clicks: number, sessions: number }>();
    filteredLeadClicks.forEach(c => { const k = `${c.label}|${c.path}`; const cur = map.get(k) || { key: k, label: c.label, path: c.path, destination: c.destination, clicks: 0, sessions: 0 }; cur.clicks += Number(c.clicks || 0); cur.sessions += Number(c.sessions || 0); map.set(k, cur); });
    return Array.from(map.values()).sort((a, b) => b.clicks - a.clicks);
  })();
  const leadList = leadView === 'buttons' ? leadButtons : filteredLeadClicks;
  const visibleLead = leadList.slice(leadClickPage * ITEMS_PER_PAGE, (leadClickPage + 1) * ITEMS_PER_PAGE);
  const maxLeadClicks = Math.max(...leadButtons.map(b => b.clicks), 1);
  const maxConvTotal = Math.max(...currentConversionList.map(i => Number(i.total || 0)), 1);
  const maxSmWa = Math.max(...filteredSmResults.map(i => Number(i.whatsappClicks || 0)), 1);
  const bestPage = pageConversions.filter(pc => pc.sessions >= 20).sort((a, b) => b.conversionRate - a.conversionRate)[0];
  const pageTitle = (path: string) => analytics?.pages?.find(pg => pg.path === path)?.title || (path === '/' ? 'Página inicial' : path);
  const shortDest = (d?: string) => (d ? d.replace(/^https?:\/\//, '').replace(/^www\./, '').slice(0, 32) : '—');

  if (siteType !== 'servicos') {
    return <>{prototypeBar}<ResultsByType siteType={siteType} data={analytics}
      header={(title, subtitle, guide) => <PageHeader report title={title} subtitle={subtitle} guide={guide} />}
      filters={<AnalyticsFilters analytics={analytics} />} /></>;
  }

  return (
    <>
      {prototypeBar}
      <PageHeader report title="Resultados" subtitle="Os contatos e oportunidades que o seu site gerou."
        guide={<><b>Como ler esta tela:</b> <b>contato iniciado</b> é quando alguém clica para falar com você (WhatsApp, telefone) ou envia um cadastro. Não quer dizer que virou venda, mas é o melhor sinal de interesse. Use as tabelas para descobrir <b>quais páginas, botões e canais</b> trazem esses contatos.</>} />
      <AnalyticsFilters analytics={analytics} />
      <div className="rp">
        <div className="rp-grid rp-g-main">
          <R.Card title="Contatos iniciados" subtitle="Todas as formas de contato somadas" actions={<R.Delta value={R.change(t?.contacts, p?.contacts)} emptyLabel="sem comparação" />}
            help={{ what: 'Soma dos cliques em WhatsApp e telefone e dos cadastros enviados pelo site.', why: 'É o principal resultado do seu site: pessoas que levantaram a mão.' }}
            read={contacts ? <>De cada 100 visitas, <b>{R.fmtDec(contactRateNum)}</b> terminaram em contato. {whatsapp ? <>O WhatsApp responde por <b>{Math.round(R.share(whatsapp, contacts))}%</b> deles.</> : null}</> : undefined}
            tip={contacts ? (R.share(whatsapp, contacts) > 60 ? 'O WhatsApp é o seu canal principal. Responda rápido: a primeira hora é quando a pessoa está mais interessada.' : 'Os formulários têm peso grande. Confira se os e-mails de cadastro estão chegando e sendo respondidos.') : 'Adicione um botão de WhatsApp visível em todas as páginas para começar a receber contatos.'}>
            <div className="rp-big"><b className="num">{R.fmt(contacts)}</b><span>contatos · <b style={{ color: 'var(--rp-fg)' }}>{contactRate}</b> das visitas <Help title="Taxa de contato" what="Sessões com pelo menos um contato ÷ total de sessões." tip="Entre 2% e 5% é comum em sites de serviços." /></span></div>
            <div style={{ marginTop: 12 }}><R.StackBar height={16} segments={[{ value: whatsapp, color: '#FF3CAC', label: 'WhatsApp' }, { value: signups, color: '#FF8A3D', label: 'Cadastros' }, { value: otherContacts, color: '#7C5CF0', label: 'Outros' }]} /></div>
            <div className="rp-grid rp-g3" style={{ marginTop: 10, gap: 10 }}>
              <div className="rp-mini"><span className="t"><i style={{ width: 8, height: 8, borderRadius: 2, background: '#FF3CAC', display: 'inline-block' }} />WhatsApp</span><b className="num">{R.fmt(whatsapp)}</b><R.Delta value={R.change(whatsapp, p?.whatsappContacts)} /></div>
              <div className="rp-mini"><span className="t"><i style={{ width: 8, height: 8, borderRadius: 2, background: '#FF8A3D', display: 'inline-block' }} />Cadastros</span><b className="num">{R.fmt(signups)}</b><R.Delta value={R.change(t?.signUps, p?.signUps)} /></div>
              <div className="rp-mini"><span className="t">Formulários enviados<Help title="Formulários enviados" what="Envios confirmados de formulários de contato, agendamento, orçamento ou newsletter." /></span><b className={`num ${formSubmits ? '' : 'empty'}`}>{formSubmits ? R.fmt(formSubmits) : '—'}</b><small>{formSubmits ? 'envios confirmados' : 'nenhum envio'}</small></div>
            </div>
          </R.Card>
          <R.Card title="Outras ações no site" subtitle="Sinais de interesse que ainda não são contato">
            <div className="rp-grid rp-g2e" style={{ marginTop: 0, gap: 10 }}>
              <div className="rp-mini"><span className="t">Cliques para ligar<Help title="Cliques para ligar" what="Cliques em números de telefone do site." /></span><b className={phoneClicks ? '' : 'empty'}>{phoneClicks ? R.fmt(phoneClicks) : '—'}</b><small>ligações iniciadas</small></div>
              <div className="rp-mini"><span className="t">Downloads<Help title="Downloads" what="Arquivos baixados no site, como PDFs, cardápios e catálogos." /></span><b className={totalDownloads ? '' : 'empty'}>{totalDownloads ? R.fmt(totalDownloads) : '—'}</b><small>arquivos baixados</small></div>
              <div className="rp-mini"><span className="t">Cliques de saída<Help title="Cliques de saída" what="Cliques em links que levam para outros sites (Google Maps, redes sociais…)." /></span><b className={totalOutbound ? '' : 'empty'}>{totalOutbound ? R.fmt(totalOutbound) : '—'}</b><small>links para outros sites</small></div>
              {formStarts > 0 ? (
                <div className="rp-mini"><span className="t">Abandono de formulário<Help title="Abandono de formulário" what="Pessoas que começaram a preencher um formulário e desistiram." tip="Formulários longos espantam. Peça só o essencial." /></span><b>{formAbandonRate}%</b><small>{formAbandons} desistiram de {formStarts} iniciados</small></div>
              ) : (
                <div className="rp-mini"><span className="t">Pedidos de orçamento<Help title="Pedidos de orçamento" what="Formulários de orçamento, proposta ou cotação enviados." /></span><b className={quoteRequests ? '' : 'empty'}>{quoteRequests ? R.fmt(quoteRequests) : '—'}</b><small>formulários de orçamento</small></div>
              )}
            </div>
            <div style={{ marginTop: 'auto', paddingTop: 12 }}><R.Tip>Se o seu site não tem telefone, downloads ou formulário de orçamento, é normal estes números ficarem zerados.</R.Tip></div>
          </R.Card>
        </div>

        <div className="rp-grid">
          <R.Card title="Contatos ao longo do período" subtitle="Passe o mouse em cada barra para ver os detalhes do dia"
            actions={<div className="rp-legend">{hasWaDetail ? <><span><i style={{ background: '#FF3CAC' }} />WhatsApp</span><span><i style={{ background: '#FF8A3D' }} />Outros contatos</span></> : <span><i style={{ background: '#FF3CAC' }} />Contatos</span>}</div>}
            read={daily.length ? (() => { const mx = Math.max(...daily.map(d => Number(d.contacts || 0))); const d = daily.find(x => Number(x.contacts || 0) === mx); return d && mx ? <>O melhor dia foi <b>{R.shortDate(d.date)} ({R.WEEKDAYS[R.weekdayOf(d.date)]})</b>, com {mx} contatos.</> : undefined; })() : undefined}>
            <R.StackedBars unit="contatos" labels={daily.map(d => R.shortDate(d.date))}
              series={hasWaDetail ? [{ name: 'WhatsApp', color: '#FF3CAC', values: waSeries }, { name: 'outros', color: '#FF8A3D', values: restSeries }] : [{ name: 'contatos', color: '#FF3CAC', values: restSeries }]} />
          </R.Card>
        </div>

        <div className="rp-grid rp-g2e">
          <R.Card title={conversionTab === 'pages' ? 'Páginas que mais convertem' : 'Canais que mais convertem'}
            subtitle={conversionTab === 'pages' ? 'Contatos gerados a partir de cada página' : 'Contatos gerados por canal de origem'}
            help={{ what: 'Taxa de contato = sessões que tiveram contato ÷ sessões que passaram pela página (ou vieram do canal).', tip: 'Divulgue mais as páginas e canais com taxa alta.' }}
            actions={<R.Tabs label="Ver por" value={conversionTab} onChange={(v) => { setConversionTab(v); setConversionPage(0); }} options={[{ value: 'pages', label: 'Por página' }, { value: 'channels', label: 'Por canal' }]} />}
            read={conversionTab === 'pages' && bestPage ? <><b>{pageTitle(bestPage.path)}</b> converte <b>{R.fmtPct(bestPage.conversionRate)}</b> das visitas. É a página que mais vale divulgar.</> : undefined}>
            {visibleConversions.length ? (
              <div className="rp-tw"><table className="rp-t">
                <thead><tr><th>{conversionTab === 'pages' ? 'Página' : 'Canal'}</th><th>Contatos</th><th className="r">WhatsApp</th><th className="r">{conversionTab === 'pages' ? 'Cadastros' : 'Outros'}</th><th className="r">Taxa</th></tr></thead>
                <tbody>{visibleConversions.map((raw, index) => {
                  const isPage = conversionTab === 'pages';
                  const item = raw as (typeof pageConversions)[number] & (typeof channelConversions)[number];
                  const extra = isPage ? (raw as (typeof pageConversions)[number]).signups : (raw as (typeof channelConversions)[number]).others;
                  return (
                    <tr key={index}>
                      <td className="pg">{isPage ? <><b>{pageTitle(item.path)}</b><code>{item.path}</code></> : <><b>{normalizeOriginName(item.source)}</b><small>{formatMediumName(item.medium)}</small></>}</td>
                      <td><R.CellBar tone="pink" value={Number(item.total || 0)} max={maxConvTotal} /></td>
                      <td className="r num">{item.whatsapp ? R.fmt(item.whatsapp) : '—'}</td>
                      <td className="r num">{extra ? R.fmt(extra) : '—'}</td>
                      <td className="r"><R.Chip tone={item.conversionRate >= 5 ? 'good' : item.conversionRate > 0 ? 'neutral' : 'warn'}>{R.fmtPct(item.conversionRate)}</R.Chip></td>
                    </tr>
                  );
                })}</tbody>
              </table></div>
            ) : <R.Empty>Nenhuma página ou canal com sessões neste período.</R.Empty>}
            <R.Pager page={conversionPage} total={currentConversionList.length} perPage={ITEMS_PER_PAGE} setPage={setConversionPage} />
          </R.Card>

          <R.Card title="Botões de contato mais clicados" subtitle="Cliques em WhatsApp, telefone e formulários"
            help={{ what: 'Botões e links identificados como contato: WhatsApp, telefone, e-mail ou textos como "agende", "orçamento" e "fale conosco".', tip: 'Se um botão importante não aparece aqui, confira se o texto dele deixa claro que é para contato.' }}
            actions={<>
              <R.Tabs label="Tipo de contato" value={leadClickTab} onChange={(v) => { setLeadClickTab(v); setLeadClickPage(0); }} options={[{ value: 'all', label: 'Todos' }, { value: 'whatsapp', label: 'WhatsApp' }, { value: 'forms', label: 'Outros' }]} />
              <R.Tabs label="Agrupar" value={leadView} onChange={(v) => { setLeadView(v); setLeadClickPage(0); }} options={[{ value: 'buttons', label: 'Por botão' }, { value: 'days', label: 'Por dia' }]} />
            </>}
            read={leadButtons[0] ? <>O botão <b>“{leadButtons[0].label}”</b> em <b>{pageTitle(leadButtons[0].path)}</b> gera a maior parte dos cliques de contato.</> : undefined}>
            {visibleLead.length ? (
              <div className="rp-tw"><table className="rp-t">
                <thead><tr>{leadView === 'days' && <th>Data</th>}<th>Botão</th><th>{leadView === 'buttons' ? 'Cliques' : 'Página'}</th>{leadView === 'days' && <th className="r">Cliques</th>}</tr></thead>
                <tbody>{leadView === 'buttons'
                  ? (visibleLead as typeof leadButtons).map(b => (
                    <tr key={b.key}><td className="pg"><b>{b.label}</b><small>em <code>{b.path}</code> → {shortDest(b.destination)}</small></td><td><R.CellBar tone="pink" value={b.clicks} max={maxLeadClicks} /></td></tr>
                  ))
                  : (visibleLead as typeof filteredLeadClicks).map((item, index) => (
                    <tr key={`${item.date}-${item.label}-${index}`}><td><b>{R.shortDate(item.date)}</b></td><td className="pg"><b>{item.label}</b><small>{shortDest(item.destination)}</small></td><td><code>{item.path}</code></td><td className="r num"><b>{R.fmt(item.clicks)}</b></td></tr>
                  ))}
                </tbody>
              </table></div>
            ) : <R.Empty>Nenhum clique de contato identificado no período.</R.Empty>}
            <R.Pager page={leadClickPage} total={leadList.length} perPage={ITEMS_PER_PAGE} setPage={setLeadClickPage} />
          </R.Card>
        </div>

        <div className="rp-grid">
          <R.Card title="Origem, mídia e campanha" subtitle="Visitas, cliques e contatos de cada canal de tráfego"
            help={{ what: 'Cliques gerais são todos os cliques em botões e links. Cliques de contato são só os de WhatsApp, telefone e formulários.' }}
            actions={<R.Tabs label="Filtrar canais" value={smTab} onChange={(v) => { setSmTab(v); setSmPage(0); }} options={[{ value: 'all', label: 'Todos os canais' }, { value: 'conversions', label: 'Com contatos' }, { value: 'campaigns', label: 'Só campanhas' }]} />}>
            {visibleSmResults.length ? (
              <div className="rp-tw"><table className="rp-t">
                <thead><tr><th>Canal</th><th>Campanha</th><th className="r">Sessões</th><th className="r">Visualizações</th><th className="r">Usuários</th><th className="r">Cliques gerais</th><th className="r">Cliques de contato</th><th>WhatsApp</th></tr></thead>
                <tbody>{visibleSmResults.map((item, index) => (
                  <tr key={`${item.source}-${item.medium}-${item.campaign}-${index}`}>
                    <td className="pg"><b>{normalizeOriginName(item.source)}</b><small>{formatMediumName(item.medium)}</small></td>
                    <td>{hasCampaign(item.campaign) ? <code>{item.campaign}</code> : <small className="m">sem campanha</small>}</td>
                    <td className="r num">{R.fmt(item.sessions)}</td>
                    <td className="r num">{R.fmt(item.pageViews ?? item.views)}</td>
                    <td className="r num">{R.fmt(item.users)}</td>
                    <td className="r num">{R.fmt(item.generalClicks)}</td>
                    <td className="r num">{R.fmt(item.contactClicks)}</td>
                    <td><R.CellBar tone="pink" value={Number(item.whatsappClicks || 0)} max={maxSmWa} /></td>
                  </tr>
                ))}</tbody>
              </table></div>
            ) : <R.Empty>Nenhum dado de origem e mídia para os filtros selecionados.</R.Empty>}
            <R.Pager page={smPage} total={filteredSmResults.length} perPage={ITEMS_PER_PAGE} setPage={setSmPage} />
          </R.Card>
        </div>

        <div className="rp-grid">
          <R.Card title="Histórico de contatos e intenções" subtitle="Envios confirmados de formulário e ações comerciais iniciadas"
            help={{ what: '"Confirmada" quer dizer que o envio foi concluído. "Iniciada" quer dizer que a pessoa começou, mas não sabemos se terminou.' }}>
            {visibleConversionEvents.length ? (
              <div className="rp-tw"><table className="rp-t">
                <thead><tr><th>Data</th><th>Tipo</th><th>Nome</th><th>Página</th><th>Status</th><th className="r">Total</th></tr></thead>
                <tbody>{visibleConversionEvents.map((item, index) => (
                  <tr key={`${item.date}-${item.type}-${item.name}-${index}`}>
                    <td><b>{R.shortDate(item.date)}</b></td><td>{conversionTypeLabel(item.type)}</td><td>{item.name || '—'}</td><td><code>{item.path}</code></td>
                    <td><R.Chip tone={item.stage === 'confirmada' ? 'good' : 'warn'}>{item.stage === 'confirmada' ? 'Confirmada' : 'Iniciada'}</R.Chip></td>
                    <td className="r num"><b>{R.fmt(item.conversions)}</b></td>
                  </tr>
                ))}</tbody>
              </table></div>
            ) : <R.Empty>Ainda não há contatos ou intenções registrados neste período.</R.Empty>}
            <R.Pager page={conversionEventPage} total={conversionEvents.length} perPage={ITEMS_PER_PAGE} setPage={setConversionEventPage} />
          </R.Card>
        </div>

        <div className="rp-grid">
          <R.Card title="Outros cliques no site" subtitle="Botões e links que não são de contato: navegação, downloads e links externos"
            help={{ what: 'Ajuda a entender o que as pessoas procuram antes de falar com você.', tip: 'Se um botão de navegação é muito clicado, o assunto dele interessa: destaque-o mais.' }}
            actions={<R.Tabs label="Tipo de clique" value={generalClickTab} onChange={(v) => { setGeneralClickTab(v); setGeneralClickPage(0); }} options={[{ value: 'top', label: 'Mais clicados' }, { value: 'downloads', label: `Downloads${totalDownloads ? ` (${totalDownloads})` : ''}` }, { value: 'outbound', label: `Links externos${totalOutbound ? ` (${totalOutbound})` : ''}` }, { value: 'all', label: 'Histórico recente' }]} />}>
            {visibleGeneralClicks.length ? (
              <div className="rp-tw"><table className="rp-t">
                <thead><tr><th>Data</th><th>Texto do botão</th><th>ID do botão</th><th>Destino</th><th className="r">Cliques</th></tr></thead>
                <tbody>{visibleGeneralClicks.map((item, index) => (
                  <tr key={`${item.date}-${item.label}-${index}`}>
                    <td><b>{R.shortDate(item.date)}</b></td>
                    <td><b>{item.label}</b> {isDownloadClick(item) && <R.Chip tone="brand">Download</R.Chip>} {isOutboundClick(item) && <R.Chip tone="neutral">Externo</R.Chip>}</td>
                    <td>{item.buttonId ? <code>#{item.buttonId}</code> : '—'}</td>
                    <td title={item.destination}><small className="m">{shortDest(item.destination)}</small></td>
                    <td className="r num"><b>{R.fmt(item.clicks)}</b></td>
                  </tr>
                ))}</tbody>
              </table></div>
            ) : <R.Empty>Nenhum clique desse tipo foi registrado no período.</R.Empty>}
            <R.Pager page={generalClickPage} total={sortedGeneralClicks.length} perPage={ITEMS_PER_PAGE} setPage={setGeneralClickPage} />
          </R.Card>
        </div>
      </div>
    </>
  );
}
