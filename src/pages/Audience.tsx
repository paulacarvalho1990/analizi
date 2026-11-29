import * as R from '../components/report/kit'
import { useMemo, useState } from 'react'
import { Monitor, Smartphone, Tablet } from 'lucide-react'
import { normalizeOriginName } from '../lib/origin'
import { BrazilGeoMap } from '../components/BrazilMap'
import { ITEMS_PER_PAGE } from '../components/charts'
import { AnalyticsFilters, PageHeader } from '../components/page-parts'
import { useAnalytics } from '../lib/analytics'
import { DEVICE_COLOR, DEVICE_LABEL, aggregateDevices, deviceKey, formatCountryName, formatDeviceName } from '../lib/format'

export function Audience() {
  const analytics = useAnalytics();
  const [sourcePage, setSourcePage] = useState(0);
  const [sourceTab, setSourceTab] = useState<'all' | 'top'>('all');
  const [devicePage, setDevicePage] = useState(0);
  const [deviceTab, setDeviceTab] = useState<'devices' | 'browsers'>('devices');
  const [locationPage, setLocationPage] = useState(0);
  const [locationTab, setLocationTab] = useState<'cities' | 'regions' | 'countries'>('cities');
  const sourcePages = analytics?.sourcePages ?? [];
  const rawDevices = analytics?.devices ?? [];
  const rawLocations = analytics?.locations ?? [];
  const p = analytics?.previousTotals;
  const filteredSources = sourceTab === 'top' ? sourcePages.slice(0, 10) : sourcePages;
  const visibleSources = filteredSources.slice(sourcePage * ITEMS_PER_PAGE, (sourcePage + 1) * ITEMS_PER_PAGE);
  const topSource = analytics?.sources?.[0];
  const topShare = analytics?.totals?.pageViews && topSource ? `${Math.round((Number(topSource.value) / Number(analytics.totals.pageViews)) * 100)}%` : '—';

  const aggregatedDevices = (() => {
    if (deviceTab === 'devices') {
      const map = new Map<string, { key: string; device: string; browser: string; sessions: number; views: number; users: number; newUsers: number; conversions: number }>();
      for (const d of rawDevices) {
        const devKey = (d.device || 'desktop').toLowerCase();
        const cur = map.get(devKey);
        if (cur) {
          cur.sessions += Number(d.sessions || 0);
          cur.views += Number(d.views || 0);
          cur.users += Number(d.users || 0);
          cur.newUsers += Number(d.newUsers || 0);
          cur.conversions += Number(d.conversions || 0);
        } else {
          map.set(devKey, {
            key: devKey,
            device: formatDeviceName(d.device),
            browser: 'Todos os navegadores',
            sessions: Number(d.sessions || 0),
            views: Number(d.views || 0),
            users: Number(d.users || 0),
            newUsers: Number(d.newUsers || 0),
            conversions: Number(d.conversions || 0)
          });
        }
      }
      return Array.from(map.values()).sort((a, b) => b.views - a.views || b.sessions - a.sessions);
    }
    return rawDevices.map((d, i) => ({
      key: `${d.device}-${d.browser}-${i}`,
      device: formatDeviceName(d.device),
      browser: d.browser || 'Outro',
      sessions: Number(d.sessions || 0),
      views: Number(d.views || 0),
      users: Number(d.users || 0),
      newUsers: Number(d.newUsers || 0),
      conversions: Number(d.conversions || 0)
    }));
  })();

  const totalDeviceViews = aggregatedDevices.reduce((sum, item) => sum + item.views, 0);
  const visibleDevices = aggregatedDevices.slice(devicePage * ITEMS_PER_PAGE, (devicePage + 1) * ITEMS_PER_PAGE);

  const aggregatedLocations = (() => {
    if (locationTab === 'cities') {
      return rawLocations.map((loc) => ({
        key: `${loc.country}-${loc.region}-${loc.city}`,
        city: loc.city || 'Não identificada',
        region: loc.region || 'Não identificado',
        country: formatCountryName(loc.country),
        views: Number(loc.views || 0),
        users: Number(loc.users || 0),
        conversions: Number(loc.conversions || 0)
      }));
    }
    if (locationTab === 'regions') {
      const map = new Map<string, { key: string; city: string; region: string; country: string; views: number; users: number; conversions: number }>();
      for (const loc of rawLocations) {
        const reg = loc.region || 'Não identificado';
        const ctry = formatCountryName(loc.country);
        const k = `${loc.country}-${reg}`;
        const cur = map.get(k);
        if (cur) {
          cur.views += Number(loc.views || 0);
          cur.users += Number(loc.users || 0);
          cur.conversions += Number(loc.conversions || 0);
        } else {
          map.set(k, {
            key: k,
            city: 'Todos os municípios',
            region: reg,
            country: ctry,
            views: Number(loc.views || 0),
            users: Number(loc.users || 0),
            conversions: Number(loc.conversions || 0)
          });
        }
      }
      return Array.from(map.values()).sort((a, b) => b.views - a.views);
    }
    const map = new Map<string, { key: string; city: string; region: string; country: string; views: number; users: number; conversions: number }>();
    for (const loc of rawLocations) {
      const ctry = formatCountryName(loc.country);
      const k = loc.country || 'XX';
      const cur = map.get(k);
      if (cur) {
        cur.views += Number(loc.views || 0);
        cur.users += Number(loc.users || 0);
        cur.conversions += Number(loc.conversions || 0);
      } else {
        map.set(k, {
          key: k,
          city: 'Todas as cidades',
          region: 'Todos os estados',
          country: ctry,
          views: Number(loc.views || 0),
          users: Number(loc.users || 0),
          conversions: Number(loc.conversions || 0)
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.views - a.views);
  })();

  const visibleLocations = aggregatedLocations.slice(locationPage * ITEMS_PER_PAGE, (locationPage + 1) * ITEMS_PER_PAGE);
  const topLocation = rawLocations[0];
  const topLocationLabel = topLocation
    ? topLocation.city && topLocation.city !== 'Não identificada'
      ? topLocation.city
      : topLocation.region && topLocation.region !== 'Não identificado'
      ? topLocation.region
      : formatCountryName(topLocation.country)
    : '—';
  const topLocationSub = topLocation
    ? `${topLocation.region && topLocation.region !== 'Não identificado' ? `${topLocation.region} · ` : ''}${formatCountryName(topLocation.country)}`
    : undefined;

  const totals = analytics?.totals;
  const users = Number(totals?.users || 0), newUsers = Number(totals?.newUsers || 0);
  const returning = Math.max(users - newUsers, 0);
  const devAgg = aggregateDevices(rawDevices);
  const devTotal = devAgg.reduce((a, d) => a + d.sessions, 0);
  const mobile = devAgg.find(d => d.key === 'mobile');
  const sources = (analytics?.sources ?? []).map(s => ({ name: normalizeOriginName(s.name), value: Number(s.value || 0) }));
  const srcTotal = sources.reduce((a, s) => a + s.value, 0);
  const locTotal = rawLocations.reduce((a, l) => a + Number(l.views || 0), 0);
  const regionsAgg = new Map<string, number>();
  rawLocations.forEach(l => { const k = l.region || 'Não identificado'; regionsAgg.set(k, (regionsAgg.get(k) || 0) + Number(l.views || 0)); });
  const topRegionEntry = Array.from(regionsAgg.entries()).sort((a, b) => b[1] - a[1])[0];
  // matriz canal × página (top 4 canais e top 5 páginas)
  const matrix = useMemo(() => {
    const byChannel = new Map<string, number>(), byPage = new Map<string, number>(), cell = new Map<string, number>();
    sourcePages.forEach(item => {
      const ch = normalizeOriginName(item.source); const v = Number(item.views || 0);
      byChannel.set(ch, (byChannel.get(ch) || 0) + v); byPage.set(item.path, (byPage.get(item.path) || 0) + v);
      cell.set(`${ch}|${item.path}`, (cell.get(`${ch}|${item.path}`) || 0) + v);
    });
    const channels = Array.from(byChannel.entries()).sort((a, b) => b[1] - a[1]).slice(0, 4).map(e => e[0]);
    const paths = Array.from(byPage.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5).map(e => e[0]);
    const max = Math.max(...Array.from(cell.values()), 1);
    return { channels, paths, cell, max };
  }, [sourcePages]);
  const pageTitle = (path: string) => analytics?.pages?.find(pg => pg.path === path)?.title || (path === '/' ? 'Página inicial' : path);
  const maxDevSessions = Math.max(...aggregatedDevices.map(d => d.sessions), 1);
  const maxLocViews = Math.max(...aggregatedLocations.map(l => l.views), 1);
  const instagramTop = matrix.channels.includes('Instagram') ? matrix.paths.reduce<{ path: string, v: number } | null>((best, path) => { const v = matrix.cell.get(`Instagram|${path}`) || 0; return !best || v > best.v ? { path, v } : best; }, null) : null;

  return (
    <>
      <PageHeader report title="Seu público" subtitle="Quem são, de onde vêm e como acessam o seu site."
        guide={<><b>Como ler esta tela:</b> <b>sessões</b> são visitas e <b>usuários</b> são pessoas. Uma pessoa que entrou 3 vezes conta 1 usuário e 3 sessões. Use esta tela para saber <b>em qual aparelho testar o site</b> e <b>onde anunciar</b>.</>} />
      <AnalyticsFilters analytics={analytics}/>
      <div className="rp">
        <div className="rp-grid rp-g5">
          <R.Kpi label="Sessões" value={R.fmt(totals?.sessions)} delta={R.change(totals?.sessions, p?.sessions)} desc="Visitas recebidas no período"
            help={{ what: 'Cada vez que alguém abre o site conta uma sessão. A mesma pessoa pode ter várias.', why: 'Mede o movimento total do site.' }} />
          <R.Kpi label="Usuários" value={R.fmt(users)} delta={R.change(users, p?.users)} desc="Pessoas diferentes"
            help={{ what: 'Pessoas diferentes que visitaram o site no período.' }} />
          <R.Kpi label="Novos usuários" value={R.fmt(newUsers)} delta={R.change(newUsers, p?.newUsers)} desc="Primeira visita ao site"
            help={{ what: 'Pessoas que entraram no site pela primeira vez.', tip: 'Se a maioria é nova, foque em fazer o primeiro contato fácil (WhatsApp visível).' }} />
          <R.Kpi label="Origem principal" text value={topSource?.name ? normalizeOriginName(topSource.name) : '—'} desc={topSource ? `${topShare} do tráfego` : 'Sem dados'}
            help={{ what: 'Canal que mais trouxe visitas. Veja detalhes em Aquisição & Campanhas.' }} />
          <R.Kpi label="Localização principal" text value={topLocationLabel} desc={topLocation ? `${topLocationSub ?? ''} · ${R.fmt(topLocation.views)} visualizações` : 'Sem dados'}
            help={{ what: 'Cidade de onde vem a maior parte dos acessos, identificada pela conexão de internet.', why: 'Ajuda a escolher a região dos anúncios.' }} />
        </div>

        <div className="rp-grid rp-g3">
          <R.Card title="Novos × recorrentes" subtitle="Quem veio pela primeira vez e quem voltou"
            help={{ what: 'Recorrentes são pessoas que já tinham visitado o site antes deste período ou dentro dele.', why: 'Quem volta costuma estar mais perto de virar cliente.' }}
            read={users ? <>A cada 10 pessoas, <b>{Math.round(R.share(returning, users) / 10)}</b> já conheciam o site.</> : undefined}
            tip={users && R.share(returning, users) < 20 ? 'Poucos voltam. Ofereça um motivo para retornar: blog, novidades ou um lembrete pelo WhatsApp.' : users ? 'Boa lembrança de marca. Mantenha o site atualizado para quem volta encontrar novidades.' : undefined}>
            {users ? (
              <div className="rp-dn">
                <R.Donut center={R.fmt(users)} centerLabel="pessoas" segments={[{ value: newUsers, color: '#3B82F6' }, { value: returning, color: '#FF3CAC' }]} />
                <ul className="rp-list" style={{ flex: 1, minWidth: 0 }}>
                  <li><i style={{ background: '#3B82F6' }} />Novos<b>{R.fmt(newUsers)}</b><small>{Math.round(R.share(newUsers, users))}% · primeira visita</small></li>
                  <li><i style={{ background: '#FF3CAC' }} />Voltaram<b>{R.fmt(returning)}</b><small>{Math.round(R.share(returning, users))}% · já conheciam</small></li>
                </ul>
              </div>
            ) : <R.Empty>Ainda não há visitantes neste período.</R.Empty>}
          </R.Card>
          <R.Card title="Aparelhos" subtitle="Por onde as pessoas acessam"
            read={mobile && devTotal ? <><b>{Math.round(R.share(mobile.sessions, devTotal))}%</b> das visitas são pelo celular.</> : undefined}
            tip={mobile && R.share(mobile.sessions, devTotal) > 50 ? 'A maioria usa celular. Sempre teste o site no telefone e deixe o botão de WhatsApp fácil de tocar.' : devTotal ? 'Boa parte usa computador. Capriche em fotos e textos mais completos.' : undefined}>
            {devTotal ? (
              <>
                <R.StackBar height={18} segments={devAgg.map(d => ({ value: d.sessions, color: DEVICE_COLOR[d.key] || '#9CA3AF', label: d.label }))} />
                <ul className="rp-list" style={{ marginTop: 10 }}>
                  {devAgg.map(d => <li key={d.key}><i style={{ background: DEVICE_COLOR[d.key] || '#9CA3AF' }} />{d.label}<b>{Math.round(R.share(d.sessions, devTotal))}%</b><small>{R.fmt(d.sessions)} sessões · {R.fmt(d.conversions)} contatos</small></li>)}
                </ul>
              </>
            ) : <R.Empty>Ainda não há dados de aparelhos neste período.</R.Empty>}
          </R.Card>
          <R.Card title="Origens dos acessos" subtitle="Canais de onde seu público chegou"
            read={sources[0] ? <><b>{sources[0].name}</b> traz {Math.round(R.share(sources[0].value, srcTotal))}% dos acessos.</> : undefined}>
            <R.HBars rows={sources.slice(0, 6).map(s => ({ key: s.name, label: s.name, value: s.value }))} />
          </R.Card>
        </div>

        <div className="rp-grid rp-g2e">
          <R.Card title="Onde estão" subtitle="Acessos por estado no mapa e ranking ao lado"
            help={{ what: 'A localização vem da conexão de internet. Pode indicar a cidade da operadora em vez da cidade exata.', why: 'Mostra se você está alcançando a região onde atende.' }}
            read={topRegionEntry && locTotal ? <><b>{Math.round(R.share(topRegionEntry[1], locTotal))}%</b> dos acessos vêm de <b>{topRegionEntry[0]}</b>.</> : undefined}
            tip={topRegionEntry ? 'Se você atende só uma região, limite os anúncios a ela para não pagar por cliques de longe.' : undefined}>
            <BrazilGeoMap locations={analytics?.locations} />
          </R.Card>
          <R.Card title="Ranking de localização" subtitle="Cidades, estados e países com mais acessos"
            actions={<R.Tabs label="Agrupar localização" value={locationTab} onChange={(v) => { setLocationTab(v); setLocationPage(0); }} options={[{ value: 'cities', label: 'Cidades' }, { value: 'regions', label: 'Estados' }, { value: 'countries', label: 'Países' }]} />}>
            {visibleLocations.length ? (
              <div className="rp-tw"><table className="rp-t">
                <thead><tr><th>{locationTab === 'cities' ? 'Cidade' : locationTab === 'regions' ? 'Estado' : 'País'}</th><th>Visualizações</th><th className="r">Usuários</th><th className="r">Contatos</th></tr></thead>
                <tbody>{visibleLocations.map(loc => (
                  <tr key={loc.key}>
                    <td className="pg"><b>{locationTab === 'cities' ? loc.city : locationTab === 'regions' ? loc.region : loc.country}</b><small>{locationTab === 'cities' ? `${loc.region} · ${loc.country}` : locationTab === 'regions' ? loc.country : ''}</small></td>
                    <td><R.CellBar value={loc.views} max={maxLocViews} /></td>
                    <td className="r num">{R.fmt(loc.users)}</td>
                    <td className="r">{loc.conversions > 0 ? <R.Chip tone="good">{R.fmt(loc.conversions)}</R.Chip> : <span className="num">0</span>}</td>
                  </tr>
                ))}</tbody>
              </table></div>
            ) : <R.Empty>Ainda não há dados geográficos neste período. Os novos acessos já são registrados com cidade, estado e país.</R.Empty>}
            <R.Pager page={locationPage} total={aggregatedLocations.length} perPage={ITEMS_PER_PAGE} setPage={setLocationPage} />
          </R.Card>
        </div>

        <div className="rp-grid rp-g2e">
          <R.Card title="Origem por página" subtitle="Por qual página cada canal entra no site. Quanto mais forte a cor, mais visualizações."
            help={{ what: 'Cruza o canal de origem com a primeira página vista (página de entrada).', why: 'Mostra se cada canal está levando as pessoas para a página certa.' }}
            actions={<R.Tabs label="Formato" value={sourceTab} onChange={(v) => { setSourceTab(v); setSourcePage(0); }} options={[{ value: 'top', label: 'Mapa de calor' }, { value: 'all', label: 'Lista completa' }]} />}
            read={instagramTop && instagramTop.v > 0 ? <>Quem vem do <b>Instagram</b> entra mais por <b>{pageTitle(instagramTop.path)}</b>.</> : undefined}
            tip="Nos links de bio, anúncios e posts, aponte direto para a página do serviço anunciado, não só para a página inicial.">
            {sourceTab === 'top' ? (matrix.channels.length ? (
              <div className="rp-tw"><table className="rp-t">
                <thead><tr><th>Canal ↓ · Página →</th>{matrix.paths.map(path => <th key={path} className="r" title={path}>{pageTitle(path).length > 16 ? `${pageTitle(path).slice(0, 15)}…` : pageTitle(path)}</th>)}</tr></thead>
                <tbody>{matrix.channels.map(ch => (
                  <tr key={ch}><td><b>{ch}</b></td>{matrix.paths.map(path => {
                    const v = matrix.cell.get(`${ch}|${path}`) || 0; const f = v / matrix.max;
                    return <td key={path} className="r num heat" style={{ background: R.heatColor(f * 0.9), color: f > 0.5 ? '#fff' : undefined, fontWeight: f > 0.5 ? 700 : undefined }}>{R.fmt(v)}</td>;
                  })}</tr>
                ))}</tbody>
              </table></div>
            ) : <R.Empty>Ainda não recebemos dados de origem por página.</R.Empty>) : (
              <>
                {visibleSources.length ? (
                  <div className="rp-tw"><table className="rp-t">
                    <thead><tr><th>Canal</th><th>Página de entrada</th><th className="r">{analytics?.sourceKind === 'ga4' ? 'Sessões' : 'Visualizações'}</th><th className="r">Usuários</th></tr></thead>
                    <tbody>{visibleSources.map(item => (
                      <tr key={`${item.source}-${item.path}`}><td><b>{normalizeOriginName(item.source)}</b></td><td><code>{item.path}</code>{item.path === '/' && <span className="home-page-badge">Página inicial</span>}</td><td className="r num"><b>{R.fmt(item.views)}</b></td><td className="r num">{R.fmt(item.users)}</td></tr>
                    ))}</tbody>
                  </table></div>
                ) : <R.Empty>Ainda não recebemos dados de origem por página.</R.Empty>}
                <R.Pager page={sourcePage} total={filteredSources.length} perPage={ITEMS_PER_PAGE} setPage={setSourcePage} />
              </>
            )}
          </R.Card>
          <R.Card title="Dispositivos e navegadores" subtitle="Detalhe por aparelho e navegador"
            help={{ what: 'Navegador é o programa usado para abrir o site (Chrome, Safari…).', tip: 'Se um navegador tem muitas visitas e poucos contatos, teste o site nele: pode haver algo quebrado.' }}
            actions={<R.Tabs label="Agrupar aparelhos" value={deviceTab} onChange={(v) => { setDeviceTab(v); setDevicePage(0); }} options={[{ value: 'devices', label: 'Por aparelho' }, { value: 'browsers', label: 'Aparelho + navegador' }]} />}>
            {visibleDevices.length ? (
              <div className="rp-tw"><table className="rp-t">
                <thead><tr><th>Aparelho</th>{deviceTab === 'browsers' && <th>Navegador</th>}<th>Sessões</th><th className="r">Novos</th><th className="r">Participação</th></tr></thead>
                <tbody>{visibleDevices.map(dev => {
                  const isMobile = dev.device.toLowerCase().includes('mobile'); const isTablet = dev.device.toLowerCase().includes('tablet');
                  const DevIcon = isMobile ? Smartphone : isTablet ? Tablet : Monitor;
                  return (
                    <tr key={dev.key}>
                      <td><b style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><DevIcon size={14} style={{ color: 'var(--rp-muted)' }} />{DEVICE_LABEL[deviceKey(dev.key.split('-')[0])] || dev.device}</b></td>
                      {deviceTab === 'browsers' && <td>{dev.browser}</td>}
                      <td><R.CellBar value={dev.sessions} max={maxDevSessions} /></td>
                      <td className="r num">{R.fmt(dev.newUsers)}</td>
                      <td className="r"><b>{totalDeviceViews > 0 ? `${Math.round((dev.views / totalDeviceViews) * 100)}%` : '0%'}</b></td>
                    </tr>
                  );
                })}</tbody>
              </table></div>
            ) : <R.Empty>Ainda não recebemos dados de dispositivos para os filtros selecionados.</R.Empty>}
            <R.Pager page={devicePage} total={aggregatedDevices.length} perPage={ITEMS_PER_PAGE} setPage={setDevicePage} />
          </R.Card>
        </div>
      </div>
    </>
  );
}
