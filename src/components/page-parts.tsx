import { useEffect, useState } from 'react'
import { ArrowLeft, BookOpen, SlidersHorizontal, BarChart3, Calendar, ChevronDown, Compass, FileText, Flame, Lightbulb, Info, Link2, Settings as SettingsIcon, Target, Users } from 'lucide-react'
import { type Page } from './AppShell'
import { normalizeOriginName } from '../lib/origin'
import { WeeklyReport, type ReportKind, type ReportData } from './reports/WeeklyReport'
import { authHeaders, supabase } from '../lib/supabase'
import { useBusiness } from '../lib/business-context'
import { Help } from './report/kit'
import { AnalyticsData, AnalyticsFilter, GA4_ENABLED, dateString, readAnalyticsFilter, shiftDays, shiftMonths, useAnalytics } from '../lib/analytics'
import { formatDeviceName, formatMediumName } from '../lib/format'

// Relatórios semanais one-page (ainda fora do menu): /relatorios/geral|contatos|visitas|regiao
export function Report({ kind }: { kind: ReportKind }) {
  const analytics = useAnalytics();
  const filter = readAnalyticsFilter();
  return <WeeklyReport kind={kind} data={analytics as unknown as ReportData | null} start={filter.start} end={filter.end} normalizeSource={normalizeOriginName} />;
}

export function AnalyticsFilters({ analytics }: { analytics: AnalyticsData | null }) {
  const [filter, setFilter] = useState<AnalyticsFilter>(readAnalyticsFilter);
  const maxAvailableDate = shiftDays(dateString(new Date()), -1);

  useEffect(() => {
    const onPop = () => setFilter(readAnalyticsFilter());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const apply = (next: AnalyticsFilter) => {
    const safeEnd = next.end > maxAvailableDate ? maxAvailableDate : next.end;
    let safeStart = next.start > safeEnd ? safeEnd : next.start;
    if (safeStart < shiftDays(safeEnd, -729)) safeStart = shiftDays(safeEnd, -729);
    const historicalCutoff = shiftMonths(maxAvailableDate, -5);
    const safeGroup = safeStart < historicalCutoff && (next.group === 'day' || next.group === 'week') ? 'month' : next.group;

    const url = new URL(window.location.href);
    url.searchParams.set('start', safeStart);
    url.searchParams.set('end', safeEnd);
    url.searchParams.set('group', safeGroup);
    if (next.page) url.searchParams.set('page', next.page);
    else url.searchParams.delete('page');
    if (next.source) url.searchParams.set('source', next.source);
    else url.searchParams.delete('source');
    if (next.medium) url.searchParams.set('medium', next.medium);
    else url.searchParams.delete('medium');
    if (next.campaign) url.searchParams.set('campaign', next.campaign);
    else url.searchParams.delete('campaign');
    if (next.device) url.searchParams.set('device', next.device);
    else url.searchParams.delete('device');
    if (next.browser) url.searchParams.set('browser', next.browser);
    else url.searchParams.delete('browser');

    window.history.pushState({}, '', url);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  const preset = (days: number) => {
    const end = maxAvailableDate;
    apply({ ...filter, start: shiftDays(end, -days + 1), end });
  };

  const currentDays = Math.floor((Date.parse(`${filter.end}T00:00:00Z`) - Date.parse(`${filter.start}T00:00:00Z`)) / 86_400_000) + 1;
  const historicalRange = filter.start < shiftMonths(maxAvailableDate, -5);

  const uniqueSources = Array.from(new Set((analytics?.filterSources ?? []).map(item => normalizeOriginName(item.source))));
  const uniqueMediums = Array.from(new Set((analytics?.filterMediums ?? []).map(item => item.medium).filter(Boolean)));
  const uniqueCampaigns = Array.from(new Set((analytics?.filterCampaigns ?? []).map(item => item.campaign).filter(Boolean)));
  const uniqueDevices = Array.from(new Set((analytics?.filterDevices ?? []).map(item => item.device).filter(Boolean)));
  const uniqueBrowsers = Array.from(new Set((analytics?.filterBrowsers ?? []).map(item => item.browser).filter(Boolean)));

  const [open, setOpen] = useState(false);
  const activeFilters: Array<{ key: keyof AnalyticsFilter, label: string }> = [
    filter.page ? { key: 'page' as const, label: `Página: ${filter.page === '/' ? 'Página inicial' : filter.page}` } : null,
    filter.device ? { key: 'device' as const, label: `Aparelho: ${formatDeviceName(filter.device)}` } : null,
    filter.browser ? { key: 'browser' as const, label: `Navegador: ${filter.browser}` } : null,
    filter.source ? { key: 'source' as const, label: `Origem: ${filter.source}` } : null,
    filter.medium ? { key: 'medium' as const, label: `Mídia: ${formatMediumName(filter.medium)}` } : null,
    filter.campaign ? { key: 'campaign' as const, label: `Campanha: ${filter.campaign}` } : null,
  ].filter(Boolean) as Array<{ key: keyof AnalyticsFilter, label: string }>;
  const groupLabel: Record<AnalyticsFilter['group'], string> = { day: 'dia', week: 'semana', month: 'mês', quarter: 'trimestre', semester: 'semestre', year: 'ano' };
  const presets: Array<[number, string]> = [[7, '7D'], [14, '14D'], [30, '30D'], [90, '90D'], [365, '1A']];

  return (
    <div className="rp rp-filters">
      <div className="rp-fbar">
        <div className="rp-seg" role="group" aria-label="Período rápido">
          {presets.map(([days, label]) => (
            <button key={label} type="button" className={(days === 365 ? currentDays >= 360 : currentDays === days) ? 'on' : ''} onClick={() => preset(days)} title={`Últimos ${days === 365 ? '12 meses' : `${days} dias`}`}>{label}</button>
          ))}
        </div>
        <div className="rp-range">
          <Calendar size={14} />
          <input type="date" aria-label="Data inicial" value={filter.start} max={filter.end} min={shiftDays(filter.end, -729)} onChange={(event) => apply({ ...filter, start: event.target.value })} />
          <span>–</span>
          <input type="date" aria-label="Data final" value={filter.end} max={maxAvailableDate} min={filter.start} onChange={(event) => apply({ ...filter, end: event.target.value })} />
        </div>
        <button type="button" className="rp-fbtn" aria-expanded={open} onClick={() => setOpen(!open)}>
          <SlidersHorizontal size={14} />Filtros {activeFilters.length > 0 && <em>{activeFilters.length}</em>}
          <ChevronDown size={14} style={{ transform: open ? 'rotate(180deg)' : undefined }} />
        </button>
        <span className="rp-cmp">
          {currentDays} {currentDays === 1 ? 'dia' : 'dias'}, agrupado por {groupLabel[filter.group]} · comparado aos {currentDays} dias anteriores{' '}
          <Help align="right" title="Comparação" what="As setas verdes e rosas comparam este período com o mesmo número de dias logo antes dele." tip="Use 30D para ver tendências. Períodos curtos variam mais." />
        </span>
      </div>
      {activeFilters.length > 0 && !open && (
        <div className="rp-active-filters">
          {activeFilters.map(f => (
            <button key={f.key} type="button" title="Remover este filtro" onClick={() => apply({ ...filter, [f.key]: '' })}>{f.label} ×</button>
          ))}
        </div>
      )}
      {open && (
        <div className="rp-adv">
          <label>Agrupar por
            <select value={filter.group} onChange={(event) => apply({ ...filter, group: event.target.value as AnalyticsFilter['group'] })}>
              <option value="day" disabled={historicalRange}>Dia</option><option value="week" disabled={historicalRange}>Semana</option><option value="month">Mês</option>
              <option value="quarter">Trimestre</option><option value="semester">Semestre</option><option value="year">Ano</option>
            </select>
          </label>
          <label>Página
            <select value={filter.page} onChange={(event) => apply({ ...filter, page: event.target.value })}>
              <option value="">Todas as páginas</option>
              {(analytics?.filterPages ?? []).map(item => <option key={item.path} value={item.path}>{item.path === '/' ? '/ (Página inicial)' : item.path}</option>)}
            </select>
          </label>
          <label>Aparelho
            <select value={filter.device || ''} onChange={(event) => apply({ ...filter, device: event.target.value })}>
              <option value="">Todos</option>
              {uniqueDevices.map(dev => <option key={dev} value={dev}>{formatDeviceName(dev)}</option>)}
            </select>
          </label>
          <label>Navegador
            <select value={filter.browser || ''} onChange={(event) => apply({ ...filter, browser: event.target.value })}>
              <option value="">Todos</option>
              {uniqueBrowsers.map(b => <option key={b} value={b}>{b}</option>)}
            </select>
          </label>
          <label>Origem
            <select value={filter.source} onChange={(event) => apply({ ...filter, source: event.target.value })}>
              <option value="">Todas</option>
              {uniqueSources.map(sourceName => <option key={sourceName} value={sourceName}>{sourceName}</option>)}
            </select>
          </label>
          <label>Mídia
            <select value={filter.medium || ''} onChange={(event) => apply({ ...filter, medium: event.target.value })}>
              <option value="">Todas</option>
              {uniqueMediums.map(m => <option key={m} value={m}>{formatMediumName(m)}</option>)}
            </select>
          </label>
          <label>Campanha
            <select value={filter.campaign || ''} onChange={(event) => apply({ ...filter, campaign: event.target.value })}>
              <option value="">Todas</option>
              {uniqueCampaigns.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <div className="rp-adv-foot">
            <span>Os filtros valem para todas as telas de relatório. Origem é de onde a pessoa veio (Google, Instagram…). Mídia é o tipo de tráfego (orgânico, pago, social).</span>
            {activeFilters.length > 0 && <button type="button" className="rp-link" onClick={() => apply({ ...filter, page: '', device: '', browser: '', source: '', medium: '', campaign: '' })}>Limpar filtros</button>}
          </div>
        </div>
      )}
      {analytics?.sourceKind === 'ga4' && analytics.granularity && analytics.granularity !== 'daily' && (
        <div className="rp-guide" role="note" style={{ marginTop: 8 }}>
          <Info size={16} />
          <span><b>{analytics.granularity === 'monthly' ? 'Histórico mensal.' : 'Histórico com granularidade mista.'}</b> Acima de 6 meses, o GA4 é apresentado por mês. Usuários nesse período representam usuários-dia somados, não pessoas únicas no mês.</span>
        </div>
      )}
      {historicalRange && (
        <div className="rp-guide" role="note" style={{ marginTop: 8 }}>
          <Info size={16} />
          <span>Períodos acima de seis meses usam dados mensais. As opções <b>Dia</b> e <b>Semana</b> ficam bloqueadas porque essa granularidade não está disponível.</span>
        </div>
      )}
    </div>
  );
}

export function ConnectionStatus({ compact = false }: { compact?: boolean }) {
  const { currentSite, loading: businessLoading } = useBusiness();
  const [state, setState] = useState<'loading' | 'none' | 'configured' | 'pending' | 'warning_24h' | 'inactive_24h' | 'ready'>('loading');
  const [updatedAt, setUpdatedAt] = useState('');
  const [ga4SyncIssue, setGa4SyncIssue] = useState(false);

  useEffect(() => {
    let isMounted = true;
    setState('loading');
    const load = async () => {
      if (businessLoading) return;
      if (!currentSite?.id) {
        if (isMounted) { setState('none'); setGa4SyncIssue(false); }
        return;
      }
      if (!supabase) {
        if (isMounted) { setState('ready'); setGa4SyncIssue(false); }
        return;
      }

      try {
        const source = await supabase
          .from('data_sources')
          .select('id,kind,status,connected_at,last_synced_at,last_error,created_at')
          .eq('site_id', currentSite.id)
          .order('created_at', { ascending: false });

        const ga4Mode = GA4_ENABLED && currentSite.analytics_source === 'ga4';
        const item = ga4Mode
          ? (source?.data ?? []).find(item => item.kind === 'ga4')
          : (source?.data ?? []).find(item => item.kind === 'tracker') || source?.data?.[0];
        // Sites criados antes da tabela de fontes existir podem não ter ainda
        // um registro em data_sources, embora já tenham um rastreador válido.
        // Nesse caso, o status do tracker é a fonte de verdade.
        const trackerConfigured = Boolean(currentSite.tracker_site_id);
        if (!item && !trackerConfigured) {
          // O site já foi selecionado, mas sua fonte ainda pode estar sendo
          // provisionada ou o registro pode estar incompleto. Não apresente
          // isso como “sem conexão”, que orienta o usuário para uma ação
          // incorreta e bloqueia a leitura do estado real do onboarding.
          if (isMounted) setState('configured');
          return;
        }
        const isLegacyTracker = !item && trackerConfigured;

        if (ga4Mode) {
          if (!item) {
            if (isMounted) { setState('none'); setGa4SyncIssue(false); }
            return;
          }
          let lastSync: string | null = item.last_synced_at || null;
          let syncError: string | null = item.last_error || null;
          try {
            const { data: { session } } = await supabase.auth.getSession();
            const response = await fetch(`https://analizi.carvalhopaula1990.workers.dev/v1/ga4/analytics?siteId=${encodeURIComponent(currentSite.id)}&start=${shiftDays(dateString(new Date()), -1)}&end=${shiftDays(dateString(new Date()), -1)}`, {
              headers: session?.access_token ? { authorization: `Bearer ${session.access_token}` } : undefined
            });
            if (response.ok) {
              const payload = await response.json() as { lastSyncedAt?: string | null; lastSyncError?: string | null };
              lastSync = payload.lastSyncedAt || null;
              syncError = payload.lastSyncError || null;
            }
          } catch {
            // o estado salvo no Supabase continua sendo um fallback visual
          }
          const connectedAt = item.connected_at ? new Date(item.connected_at).getTime() : Date.now();
          const hoursSinceConnection = (Date.now() - connectedAt) / (1000 * 60 * 60);
          const hoursSinceLastSync = lastSync ? (Date.now() - new Date(lastSync).getTime()) / (1000 * 60 * 60) : Infinity;
          const hasStaleSync = Boolean(lastSync && hoursSinceLastSync >= 48);
          if (syncError || hasStaleSync) {
            if (isMounted) {
              if (lastSync) setUpdatedAt(new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(lastSync)));
              setGa4SyncIssue(true);
              setState('warning_24h');
            }
            return;
          }
          if (lastSync && hoursSinceConnection >= 24) {
            if (isMounted) {
              setUpdatedAt(new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(lastSync)));
              setGa4SyncIssue(false);
              setState('ready');
            }
            return;
          }
          if (isMounted) { setGa4SyncIssue(false); setState(hoursSinceConnection >= 24 ? 'warning_24h' : 'pending'); }
          return;
        }

        // A fonte estar conectada apenas confirma a configuração. Dados só existem
        // depois de uma sincronização ou de um evento recebido pelo tracker.
        let hasEvents = Boolean(item?.last_synced_at);
        let lastEventAt: string | null = item?.last_synced_at || null;

        if (currentSite.tracker_site_id) {
          try {
            const check = await fetch(`https://analizi.carvalhopaula1990.workers.dev/v1/tracker-sites/${currentSite.tracker_site_id}/status`, { headers: await authHeaders() });
            if (check.ok) {
              const checkData = await check.json() as { configured?: boolean; received?: boolean; lastEventAt?: string | null };
              if (checkData.received) {
                hasEvents = true;
                if (checkData.lastEventAt) lastEventAt = checkData.lastEventAt;
              }
            }
          } catch {
            // falha de rede silenciosa
          }
        }

        if (hasEvents && lastEventAt) {
          const lastEventTime = new Date(lastEventAt).getTime();
          const hoursSinceLastEvent = (Date.now() - lastEventTime) / (1000 * 60 * 60);

          if (item?.status === 'pending') {
            const nowIso = new Date().toISOString();
            void supabase
              .from('data_sources')
              .update({
                status: 'connected',
                connected_at: item.connected_at || nowIso,
                last_synced_at: lastEventAt
              })
              .eq('id', item.id);
          }

          if (isMounted) {
            setUpdatedAt(new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(lastEventAt)));
            if (hoursSinceLastEvent >= 24) {
              setState('inactive_24h');
            } else {
              setState('ready');
            }
          }
          return;
        }

        if (hasEvents && !lastEventAt) {
          if (isMounted) setState('ready');
          return;
        }

        if (isLegacyTracker) {
          if (isMounted) setState('configured');
          return;
        }

        const createdAt = item?.created_at ? new Date(item.created_at).getTime() : Date.now();
        const hoursSinceCreation = (Date.now() - createdAt) / (1000 * 60 * 60);

        if (isMounted) {
          if (hoursSinceCreation >= 24) {
            setState('warning_24h');
          } else {
            setState('pending');
          }
        }
      } catch {
        if (isMounted) { setState('none'); setGa4SyncIssue(false); }
      }
    };

    void load();
    return () => { isMounted = false; };
  }, [currentSite, businessLoading]);

  if (compact && state === 'loading') {
    return <span className="rp-status" aria-busy="true"><i style={{ background: '#9CA3AF', boxShadow: 'none' }} />Verificando a conexão do seu site…</span>;
  }
  if (compact && state === 'ready') {
    const ga4 = GA4_ENABLED && currentSite?.analytics_source === 'ga4';
    return (
      <span className="rp-status" title={updatedAt ? `Última sincronização: ${updatedAt}` : undefined}>
        <i />{ga4 ? <>GA4 conectado · dados até <b>ontem</b></> : <>Conectado · dados até <b>ontem</b>, atualizados à meia-noite</>}
        <Help align="left" title="De quando são os dados" what={ga4 ? 'Os dados do Google Analytics 4 são importados uma vez por dia, então os relatórios vão até ontem.' : 'O rastreador do Analizi consolida as visitas uma vez por dia, à meia-noite (horário de Brasília). Os relatórios mostram os dados até ontem.'} tip={updatedAt ? `Última sincronização: ${updatedAt}.` : undefined} />
      </span>
    );
  }
  if (state === 'loading') {
    return (
      <article className="connection-status loading" aria-busy="true">
        <b>CARREGANDO SEUS DADOS...</b>
        <p>Estamos verificando a conexão do seu site. Isso leva só alguns segundos.</p>
      </article>
    );
  }
  if (state === 'none') {
    return (
      <article className="connection-status danger">
        <b>SUA CONEXÃO NÃO ESTÁ CONFIGURADA.</b>
        <p>Escolha uma fonte de dados em Configurações para começar a acompanhar seu site.</p>
      </article>
    );
  }
  if (state === 'warning_24h') {
    return (
      <article className="connection-status danger">
        <b>{(GA4_ENABLED && currentSite?.analytics_source === 'ga4') ? (ga4SyncIssue ? 'A SINCRONIZAÇÃO DO GA4 PRECISA DE ATENÇÃO.' : 'DADOS DO GA4 AINDA NÃO CAPTURADOS.') : 'NENHUM EVENTO DETECTADO APÓS 24 HORAS.'}</b>
        <p>{currentSite?.analytics_source === 'ga4'
          ? (ga4SyncIssue ? `A última sincronização ${updatedAt ? `registrada em ${updatedAt} ` : ''}falhou ou está desatualizada. Verifique o erro do cron antes de considerar os dados atuais.` : 'A conexão foi autorizada, mas o cron ainda não confirmou dados persistidos. A primeira captura ocorre no próximo ciclo diário e a consulta fica disponível no dia seguinte.')
          : 'Seu site foi configurado há mais de 24 horas, mas ainda não recebemos visitas. Verifique se o código do rastreador foi publicado corretamente.'}</p>
      </article>
    );
  }
  if (state === 'inactive_24h') {
    return (
      <article className="connection-status warning">
        <b>SEM DADOS RECEBIDOS NAS ÚLTIMAS 24 HORAS.</b>
        <p>{updatedAt ? `A última atividade registrada foi em ${updatedAt}.` : 'Nenhuma atividade recente detectada.'} Verifique se o seu site continua no ar e com a tag do Analizi instalada.</p>
      </article>
    );
  }
  if (state === 'pending') {
    return (
      <article className="connection-status">
        <b>{(GA4_ENABLED && currentSite?.analytics_source === 'ga4') ? 'Google Analytics 4 conectado.' : 'Você acabou de conectar seu site.'}</b>
        <p>{(GA4_ENABLED && currentSite?.analytics_source === 'ga4') ? 'A conexão foi testada com sucesso. O próximo cron capturará os dados, que estarão disponíveis para consulta no dia seguinte.' : 'Seus dados serão coletados em até 24 horas.'}</p>
      </article>
    );
  }
  if (state === 'configured') {
    return (
      <article className="connection-status">
        <b>SEU RASTREADOR JÁ ESTÁ CONFIGURADO.</b>
        <p>Aguardamos novos eventos para confirmar a atividade mais recente deste site.</p>
      </article>
    );
  }

  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayFormatted = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(yesterday);

  return (
    <article className="connection-status success">
      <b>{(GA4_ENABLED && currentSite?.analytics_source === 'ga4') ? `DADOS DO GA4 CAPTURADOS ATÉ ${yesterdayFormatted}.` : 'DADOS DE HOJE ATUALIZADOS A CADA 30 MINUTOS.'}</b>
      <p>{updatedAt ? `Última sincronização: ${updatedAt}.` : 'A próxima atualização será exibida aqui.'}</p>
    </article>
  );
}

export function SourceHeader({
  title,
  subtitle,
  setPage,
  eyebrow,
  icon: Icon,
  iconColor,
  iconImage
}: {
  title: string;
  subtitle: string;
  setPage: (page: Page) => void;
  eyebrow?: string;
  icon?: React.ComponentType<{ size?: number; style?: React.CSSProperties; className?: string }>;
  iconColor?: string;
  iconImage?: string;
}) {
  return (
    <header className="source-header" style={{ marginBottom: 24 }}>
      <button className="back-link" onClick={() => setPage('settings')} style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6, marginBottom: 12 }}>
        <ArrowLeft size={16}/> Voltar para Configurações
      </button>
      <div>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h1 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {iconImage ? <img className="ga4-logo source-header-icon" src={iconImage} alt="Google Analytics 4" /> : Icon && <Icon size={26} style={iconColor ? { color: iconColor } : undefined} />}
          {title}
        </h1>
        <p className="subtitle">{subtitle}</p>
      </div>
    </header>
  );
}

export function ReportGuide({ id, children }: { id: string, children: React.ReactNode }) {
  const key = `analizi-guide-hidden:${id}`;
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(key) === '1'; } catch { return false; } });
  if (hidden) return null;
  return (
    <div className="rp-guide" role="note">
      <BookOpen size={16} />
      <span>{children}</span>
      <button type="button" aria-label="Esconder esta explicação" title="Esconder esta explicação" onClick={() => { try { localStorage.setItem(key, '1'); } catch { /* sem armazenamento */ } setHidden(true); }}>×</button>
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  eyebrow,
  icon: Icon,
  iconColor,
  report = false,
  guide
}: {
  title: string;
  subtitle: string;
  eyebrow?: string;
  icon?: React.ComponentType<{ size?: number; style?: React.CSSProperties; className?: string }>;
  iconColor?: string;
  report?: boolean;
  guide?: React.ReactNode;
}) {
  const { currentBusiness, currentSite } = useBusiness();
  const [name, setName] = useState('Sua conta');
  useEffect(() => {
    const load = async () => {
      const { data: { user } } = await supabase?.auth.getUser() ?? { data: { user: null } };
      if (!user) return;
      const { data } = await supabase?.from('profiles').select('full_name').eq('id', user.id).maybeSingle() ?? {};
      setName(data?.full_name || user.user_metadata?.full_name || user.email || 'Sua conta');
    };
    void load();
  }, []);
  const initials = name.split(' ').filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  const hasDataStatus = !['Configurações', 'Fontes de dados', 'Acesso ao negócio'].includes(title);
  const contextHint = currentBusiness ? `${currentBusiness.name}${currentSite?.domain ? ` · ${currentSite.domain}` : ''}` : '';

  // Metadados padrão caso não sejam passados explicitamente
  const defaultMeta: Record<string, { eyebrow: string; icon: React.ComponentType<{ size?: number; style?: React.CSSProperties; className?: string }>; iconColor: string }> = {
    'Visão geral': { eyebrow: 'RESUMO DE DESEMPENHO', icon: BarChart3, iconColor: '#ff3cac' },
    'Aquisição & Campanhas': { eyebrow: 'CANAL E CRIATIVOS', icon: Compass, iconColor: '#3b82f6' },
    'Seu público': { eyebrow: 'ORIGEM E PERFIL', icon: Users, iconColor: '#3b82f6' },
    'Suas páginas': { eyebrow: 'CONTEÚDO E ENGAJAMENTO', icon: FileText, iconColor: '#ff8a3d' },
    'Resultados': { eyebrow: 'CONVERSÃO E LEADS', icon: Target, iconColor: '#10b981' },
    'Insights & Recomendações': { eyebrow: 'INTELIGÊNCIA ARTIFICIAL', icon: Lightbulb, iconColor: '#eab308' },
    'INSIGHTS (IA)': { eyebrow: 'INTELIGÊNCIA ARTIFICIAL', icon: Lightbulb, iconColor: '#eab308' },
    'Insights': { eyebrow: 'INTELIGÊNCIA ARTIFICIAL', icon: Lightbulb, iconColor: '#eab308' },
    'Configurações': { eyebrow: 'PREFERÊNCIAS DO SISTEMA', icon: SettingsIcon, iconColor: '#8b5cf6' },
    'Fontes de dados': { eyebrow: 'INTEGRAÇÕES E CONEXÕES', icon: Link2, iconColor: '#3b82f6' },
    'Heatmap & Comportamento': { eyebrow: 'COMPORTAMENTO VISUAL', icon: Flame, iconColor: '#f97316' },
    'Heatmap e Rolagem': { eyebrow: 'COMPORTAMENTO VISUAL', icon: Flame, iconColor: '#f97316' },
  };

  const meta = defaultMeta[title];
  const resolvedEyebrow = eyebrow ?? meta?.eyebrow;
  const ResolvedIcon = Icon ?? meta?.icon;
  const resolvedIconColor = iconColor ?? meta?.iconColor;

  if (report) {
    return (
      <div className="rp">
        <header className="rp-head">
          <div>
            <h1>{ResolvedIcon && <ResolvedIcon size={24} />}{title}</h1>
            <p>{subtitle}</p>
          </div>
          <div className="rp-head-right">
            <button className="profile" title={`Perfil: ${name}`}>
              <span>{initials}</span>
              <b>{name}</b>
              <ChevronDown size={16}/>
            </button>
          </div>
        </header>
        <div style={{ marginTop: 10 }}><ConnectionStatus compact /></div>
        {guide && <ReportGuide id={title}>{guide}</ReportGuide>}
      </div>
    );
  }

  return <>
    <header className="page-header">
      <div>
        {resolvedEyebrow && <span className="eyebrow">{resolvedEyebrow}</span>}
        <h1 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {ResolvedIcon && <ResolvedIcon size={26} style={resolvedIconColor ? { color: resolvedIconColor } : undefined} />}
          {title}
        </h1>
        <p className="subtitle">{subtitle} {contextHint ? `(${contextHint})` : ''}</p>
      </div>
      <button className="profile" title={`Perfil: ${name}`}>
        <span>{initials}</span>
        <b>{name}</b>
        <ChevronDown size={16}/>
      </button>
    </header>
    {hasDataStatus && <ConnectionStatus/>}
  </>;
}
