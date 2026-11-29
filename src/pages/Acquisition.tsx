import * as R from '../components/report/kit'
import { useMemo, useState } from 'react'
import { normalizeOriginName } from '../lib/origin'
import { Help } from '../components/report/kit'
import { ITEMS_PER_PAGE } from '../components/charts'
import { AnalyticsFilters, PageHeader } from '../components/page-parts'
import { useAnalytics } from '../lib/analytics'
import { formatMediumName, isPaidTraffic } from '../lib/format'

export function Acquisition() {
  const analytics = useAnalytics();
  const [acqTab, setAcqTab] = useState<'source' | 'campaign' | 'content' | 'term'>('source');
  const [acqPage, setAcqPage] = useState(0);

  const rawSm = analytics?.sourceMediumResults ?? [];
  const topSource = analytics?.sources?.[0];

  const { organic, paid, bestAd } = useMemo(() => {
    let orgSessions = 0;
    let orgContacts = 0;
    let paidSessions = 0;
    let paidContacts = 0;
    let topAd: { name: string; channel: string; contacts: number; convRate: number } | null = null;

    rawSm.forEach(item => {
      const isPaid = /cpc|ppc|paid|ads|adwords|meta|sponsored/i.test((item.medium || '') + (item.source || '')) || Boolean(item.campaign && item.campaign.trim().length > 0);
      const sess = Number(item.sessions || 0);
      const cont = Number(item.whatsappClicks || item.contactClicks || 0);

      if (isPaid) {
        paidSessions += sess;
        paidContacts += cont;
      } else {
        orgSessions += sess;
        orgContacts += cont;
      }

      if (item.campaign && cont > (topAd?.contacts || 0)) {
        topAd = {
          name: item.campaign,
          channel: `${item.source} / ${item.medium}`,
          contacts: cont,
          convRate: sess > 0 ? (cont / sess) * 100 : 0
        };
      }
    });

    const total = orgSessions + paidSessions;
    const orgShare = total > 0 ? `${Math.round((orgSessions / total) * 100)}%` : '—';
    const paidShare = total > 0 ? `${Math.round((paidSessions / total) * 100)}%` : '—';
    const orgConvRate = orgSessions > 0 ? `${((orgContacts / orgSessions) * 100).toFixed(1).replace('.', ',')}%` : '—';
    const paidConvRate = paidSessions > 0 ? `${((paidContacts / paidSessions) * 100).toFixed(1).replace('.', ',')}%` : '—';

    return {
      organic: { sessions: orgSessions, share: orgShare, contacts: orgContacts, convRate: orgConvRate },
      paid: { sessions: paidSessions, share: paidShare, contacts: paidContacts, convRate: paidConvRate },
      bestAd: topAd || (rawSm[0]?.campaign ? {
        name: rawSm[0].campaign,
        channel: `${rawSm[0].source} / ${rawSm[0].medium}`,
        contacts: Number(rawSm[0].whatsappClicks || 0),
        convRate: Number(rawSm[0].sessions || 0) > 0 ? (Number(rawSm[0].whatsappClicks || 0) / Number(rawSm[0].sessions)) * 100 : 0
      } : null)
    };
  }, [rawSm]);

  const tableItems = useMemo(() => {
    if (acqTab === 'source') {
      const map = new Map<string, { key: string; label: string; sub?: string; sessions: number; views: number; users: number; contacts: number }>();
      rawSm.forEach(item => {
        const k = `${item.source || '(direto)'} / ${item.medium || '(nenhum)'}`;
        const cur = map.get(k) || { key: k, label: k, sessions: 0, views: 0, users: 0, contacts: 0 };
        cur.sessions += Number(item.sessions || 0);
        cur.views += Number(item.views || item.pageViews || 0);
        cur.users += Number(item.users || 0);
        cur.contacts += Number(item.whatsappClicks || item.contactClicks || 0);
        map.set(k, cur);
      });
      return Array.from(map.values()).sort((a, b) => b.sessions - a.sessions || b.contacts - a.contacts);
    }
    if (acqTab === 'campaign') {
      const map = new Map<string, { key: string; label: string; sub?: string; sessions: number; views: number; users: number; contacts: number }>();
      rawSm.filter(item => Boolean(item.campaign && item.campaign.trim().length > 0)).forEach(item => {
        const k = item.campaign;
        const cur = map.get(k) || { key: k, label: k, sub: `${item.source} / ${item.medium}`, sessions: 0, views: 0, users: 0, contacts: 0 };
        cur.sessions += Number(item.sessions || 0);
        cur.views += Number(item.views || item.pageViews || 0);
        cur.users += Number(item.users || 0);
        cur.contacts += Number(item.whatsappClicks || item.contactClicks || 0);
        map.set(k, cur);
      });
      return Array.from(map.values()).sort((a, b) => b.contacts - a.contacts || b.sessions - a.sessions);
    }
    return rawSm.map(item => ({
      key: `${item.source}-${item.medium}-${item.campaign}`,
      label: item.campaign || `${item.source} / ${item.medium}`,
      sub: `${item.source} / ${item.medium}`,
      sessions: Number(item.sessions || 0),
      views: Number(item.views || item.pageViews || 0),
      users: Number(item.users || 0),
      contacts: Number(item.whatsappClicks || item.contactClicks || 0)
    })).sort((a, b) => b.contacts - a.contacts || b.sessions - a.sessions);
  }, [rawSm, acqTab]);

  const visibleItems = tableItems.slice(acqPage * ITEMS_PER_PAGE, (acqPage + 1) * ITEMS_PER_PAGE);
  const maxSessions = Math.max(...tableItems.map(i => i.sessions), 1);
  const sources = (analytics?.sources ?? []).map(s => ({ name: normalizeOriginName(s.name), value: Number(s.value || 0) }));
  const srcTotal = sources.reduce((a, s) => a + s.value, 0);
  const totalSessions = organic.sessions + paid.sessions;
  const orgRate = organic.sessions ? (organic.contacts / organic.sessions) * 100 : 0;
  const paidRate = paid.sessions ? (paid.contacts / paid.sessions) * 100 : 0;
  const channelRates = useMemo(() => {
    const map = new Map<string, { key: string, label: string, sub: string, paid: boolean, sessions: number, contacts: number }>();
    rawSm.forEach(item => {
      const k = `${item.source || '(direto)'}|${item.medium || '(nenhum)'}`;
      const cur = map.get(k) || { key: k, label: normalizeOriginName(item.source), sub: formatMediumName(item.medium), paid: isPaidTraffic(item), sessions: 0, contacts: 0 };
      cur.sessions += Number(item.sessions || 0);
      cur.contacts += Number(item.whatsappClicks || item.contactClicks || 0);
      map.set(k, cur);
    });
    return Array.from(map.values()).filter(c => c.sessions >= 10).map(c => ({ ...c, rate: (c.contacts / c.sessions) * 100 })).sort((a, b) => b.rate - a.rate).slice(0, 7);
  }, [rawSm]);
  const avgRate = totalSessions ? ((organic.contacts + paid.contacts) / totalSessions) * 100 : 0;
  const bestChannel = channelRates[0];
  const tabHelp: Record<typeof acqTab, string> = {
    source: 'Cada linha é uma combinação de origem (de onde veio) e mídia (tipo de tráfego).',
    campaign: 'Só o tráfego que veio com nome de campanha no link (parâmetro utm_campaign).',
    content: 'Variações de anúncio ou criativo, quando o link tem o parâmetro utm_content.',
    term: 'Palavras-chave das campanhas, quando o link tem o parâmetro utm_term.',
  };

  return (
    <>
      <PageHeader report title="Aquisição & Campanhas" subtitle="Como as pessoas encontram o seu site e quais canais, anúncios e criativos trazem mais contatos."
        guide={<><b>Como ler esta tela:</b> <b>espontâneo</b> é quem chegou sozinho (pesquisa no Google, redes sociais sem anúncio, quem digitou o endereço). <b>Pago</b> é quem veio de anúncios. O que importa não é só o volume, mas <b>quantos viram contato</b>.</>} />
      <AnalyticsFilters analytics={analytics} />
      <div className="rp">
        <div className="rp-grid rp-g2">
          <R.Card title="Tráfego espontâneo × pago" subtitle="Visitas que chegaram sozinhas comparadas às que vieram de anúncios"
            help={{ what: 'Separa as visitas que vieram de anúncios (Google Ads, Meta Ads, links com campanha) das que chegaram de forma natural.', why: 'Mostra quanto o seu site depende de anúncio para ter movimento.' }}
            read={totalSessions ? (paid.sessions && organic.sessions
              ? <>Os anúncios trazem <b>{Math.round(R.share(paid.sessions, totalSessions))}%</b> das visitas e convertem <b>{R.fmtPct(paidRate)}</b>, contra <b>{R.fmtPct(orgRate)}</b> do tráfego espontâneo.</>
              : paid.sessions ? <>Todo o tráfego do período veio de anúncios.</> : <>Nenhuma visita veio de anúncios neste período. Todo o movimento foi espontâneo.</>) : undefined}
            tip={paid.sessions && organic.sessions ? (paidRate > orgRate * 1.2 ? 'Os anúncios trazem gente mais decidida. Vale manter as campanhas que mais convertem e pausar as que só trazem visitas.' : 'O tráfego espontâneo converte tão bem quanto o pago. Invista em conteúdo e no seu perfil do Google para crescer sem depender de anúncio.') : 'Para medir anúncios, use links com parâmetros UTM (utm_source, utm_medium e utm_campaign).'}>
            {totalSessions ? (
              <>
                <div className="rp-split">
                  {organic.sessions > 0 && <div style={{ width: `${R.share(organic.sessions, totalSessions)}%`, background: 'linear-gradient(100deg,#3B82F6,#7C5CF0)' }}>Espontâneo {Math.round(R.share(organic.sessions, totalSessions))}%</div>}
                  {paid.sessions > 0 && <div style={{ flex: 1, background: 'linear-gradient(100deg,#FF3CAC,#FF8A3D)' }}>Pago {Math.round(R.share(paid.sessions, totalSessions))}%</div>}
                </div>
                <div className="rp-grid rp-g2e" style={{ marginTop: 12, gap: 12 }}>
                  <div className="rp-mini"><span className="t">Espontâneo</span><b className="num">{R.fmt(organic.sessions)} visitas</b><small>{R.fmt(organic.contacts)} contatos · taxa de contato {organic.convRate}</small></div>
                  <div className="rp-mini"><span className="t">Pago (anúncios)</span><b className="num">{R.fmt(paid.sessions)} visitas</b><small>{R.fmt(paid.contacts)} contatos · taxa de contato {paid.convRate}</small></div>
                </div>
              </>
            ) : <R.Empty>Ainda não há visitas neste período.</R.Empty>}
          </R.Card>
          <div className="rp-grid rp-g2e" style={{ marginTop: 0 }}>
            <R.Kpi label="Origem principal" text value={topSource?.name ? normalizeOriginName(topSource.name) : '—'}
              desc={topSource && srcTotal ? `${Math.round(R.share(Number(topSource.value), srcTotal))}% dos acessos · ${R.fmt(topSource.value)} acessos` : 'Sem dados no período'}
              help={{ what: 'O canal que mais trouxe visitas no período.', tip: 'Se um único canal traz quase tudo, vale diversificar para não depender dele.' }} />
            <R.Kpi label="Melhor campanha" text value={bestAd?.name || '—'}
              desc={bestAd ? `${bestAd.channel} · ${bestAd.contacts} contatos (${R.fmtPct(bestAd.convRate)})` : 'Nenhuma campanha com UTM no período'}
              help={{ what: 'A campanha (utm_campaign) que mais gerou contatos.', why: 'Mostra onde o dinheiro de anúncio está rendendo mais.' }} />
            <R.Kpi label="Canais ativos" value={R.fmt(channelRates.length || new Set(rawSm.map(i => `${i.source}|${i.medium}`)).size)} desc="Combinações de origem e mídia com visitas"
              help={{ what: 'Quantas fontes diferentes (Google, Instagram, anúncios…) trouxeram visitas.' }} />
            <R.Kpi label="Contatos de anúncios" value={R.fmt(paid.contacts)}
              desc={organic.contacts + paid.contacts ? `${Math.round(R.share(paid.contacts, organic.contacts + paid.contacts))}% de todos os contatos` : 'Sem contatos no período'}
              help={{ what: 'Contatos (WhatsApp e formulários) de quem chegou por anúncio.' }} />
          </div>
        </div>

        <div className="rp-grid rp-g2e">
          <R.Card title="Origens dos acessos" subtitle="Quantos acessos vieram de cada canal"
            help={{ what: '"Direto" é quem digitou o endereço, usou um favorito ou abriu o link por um aplicativo que não informa a origem (como o WhatsApp).' }}
            read={sources[0] ? <><b>{sources[0].name}</b> responde por {Math.round(R.share(sources[0].value, srcTotal))}% dos acessos{sources[1] ? <>, seguido por <b>{sources[1].name}</b> ({Math.round(R.share(sources[1].value, srcTotal))}%)</> : null}.</> : undefined}>
            <R.HBars rows={sources.map(s => ({ key: s.name, label: s.name, value: s.value, display: <>{R.fmt(s.value)} <small style={{ color: 'var(--rp-muted)', fontWeight: 400 }}>{Math.round(R.share(s.value, srcTotal))}%</small></> }))} />
          </R.Card>
          <R.Card title="Qual canal converte melhor" subtitle="De cada 100 visitas de cada canal, quantas viraram contato"
            help={{ what: 'Taxa de conversão = contatos ÷ visitas de cada canal. Só mostramos canais com pelo menos 10 visitas, para evitar números enganosos.', why: 'Um canal com poucas visitas e muita conversão pode valer mais que um canal grande que não converte.' }}
            read={bestChannel ? <><b>{bestChannel.label}</b> ({bestChannel.sub}) converte <b>{R.fmtPct(bestChannel.rate)}</b>. A média do site é {R.fmtPct(avgRate)}.</> : undefined}
            tip={bestChannel ? 'Coloque mais energia nos canais do topo desta lista. São eles que trazem gente pronta para falar com você.' : undefined}>
            {channelRates.length ? (
              <R.HBars max={Math.max(...channelRates.map(c => c.rate), 0.1)} rows={channelRates.map(c => ({
                key: c.key, tone: c.paid ? 'pink' : 'blue', value: c.rate, display: R.fmtPct(c.rate),
                label: <>{c.label} <R.Chip tone={c.paid ? 'brand' : 'neutral'}>{c.paid ? 'anúncio' : 'espontâneo'}</R.Chip></>,
                sub: `${R.fmt(c.sessions)} visitas`,
              }))} />
            ) : <R.Empty>Ainda não há canais com visitas suficientes para comparar.</R.Empty>}
          </R.Card>
        </div>

        <div className="rp-grid">
          <R.Card title="Desempenho por canal e criativo" subtitle={tabHelp[acqTab]}
            help={{ what: 'UTM são etiquetas que você coloca no final dos links dos anúncios e posts (ex.: ?utm_source=instagram&utm_campaign=promo). Com elas, o Analizi sabe exatamente de onde veio cada visita.', tip: 'Use o mesmo padrão de nomes em todas as campanhas para comparar com facilidade.' }}
            actions={<R.Tabs label="Agrupar tabela" value={acqTab} onChange={(v) => { setAcqTab(v); setAcqPage(0); }} options={[{ value: 'source', label: 'Origem / Mídia' }, { value: 'campaign', label: 'Campanhas' }, { value: 'content', label: 'Criativos' }, { value: 'term', label: 'Termos' }]} />}>
            {visibleItems.length ? (
              <div className="rp-tw"><table className="rp-t">
                <thead><tr><th>Canal / campanha</th><th>Sessões</th><th className="r">Usuários</th><th className="r">Contatos</th><th className="r">Taxa de contato <Help align="right" title="Taxa de contato" what="Contatos ÷ sessões do canal." tip="Verde: acima de 3%. Laranja: abaixo de 1%." /></th></tr></thead>
                <tbody>{visibleItems.map(item => {
                  const conv = item.sessions > 0 ? (item.contacts / item.sessions) * 100 : 0;
                  return (
                    <tr key={item.key}>
                      <td className="pg"><b>{item.label}</b>{item.sub && <small>{item.sub}</small>}</td>
                      <td><R.CellBar value={item.sessions} max={maxSessions} /></td>
                      <td className="r num">{R.fmt(item.users)}</td>
                      <td className="r num"><b>{R.fmt(item.contacts)}</b></td>
                      <td className="r"><R.Chip tone={conv >= 3 ? 'good' : conv >= 1 ? 'neutral' : 'warn'}>{R.fmtPct(conv)}</R.Chip></td>
                    </tr>
                  );
                })}</tbody>
              </table></div>
            ) : <R.Empty>{acqTab === 'campaign' ? 'Nenhuma campanha com UTM no período. Adicione utm_campaign nos links dos seus anúncios para vê-las aqui.' : 'Nenhum dado de aquisição para os filtros e a aba selecionados.'}</R.Empty>}
            <R.Pager page={acqPage} total={tableItems.length} perPage={ITEMS_PER_PAGE} setPage={setAcqPage} />
          </R.Card>
        </div>
      </div>
    </>
  );
}
