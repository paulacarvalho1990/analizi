import { useEffect, useState } from 'react'
import { AppShell, type Page } from './components/AppShell'
import { WeeklyReportPage, WeeklyReportsAdmin } from './components/reports/WeeklyReportPage'
import { BrandLogo } from './components/BrandLogo'
import { AuthFlow, CONSENT_VERSION, type AuthFlowMode } from './components/AuthFlow'
import { LandingPage } from './components/LandingPage'
import { supabase } from './lib/supabase'
import { BusinessProvider } from './lib/business-context'
import { Heatmap } from './components/Heatmap'
import { Report } from './components/page-parts'
import { GA4_ENABLED, PROTOTYPE_TYPE } from './lib/analytics'
import { Acquisition } from './pages/Acquisition'
import { Audience } from './pages/Audience'
import { Dashboard } from './pages/Dashboard'
import { Insights } from './pages/Insights'
import { Pages } from './pages/Pages'
import { Results } from './pages/Results'
import { DataSources, Settings, TeamSettings } from './pages/settings/Settings'
import { GA4ComingSoon, GA4Setup } from './pages/sources/GA4Setup'
import { TrackerSetup } from './pages/sources/TrackerSetup'

export { normalizeOriginName } from './lib/origin';

type AuthPage = 'loading' | 'landing' | 'login' | 'signup' | 'consent' | 'onboarding-business' | 'onboarding-source' | 'app'
function pageFromPath(): Page { const path = window.location.pathname; if (path === '/aquisicao') return 'acquisition'; if (path === '/publico') return 'audience'; if (path === '/paginas') return 'pages'; if (path === '/resultados') return 'results'; if (path === '/heatmap') return 'heatmap'; if (path === '/insights' || path === '/relatorio-semanal') return 'weekly-report'; if (path === '/admin/relatorios') return 'reports-admin'; if (path === '/admin/resultados') return 'results-admin'; if (path === '/relatorios/geral') return 'report-geral'; if (path === '/relatorios/contatos') return 'report-contatos'; if (path === '/relatorios/visitas') return 'report-visitas'; if (path === '/relatorios/regiao') return 'report-regiao'; if (path === '/configuracoes/negocio') return 'team'; if (path === '/configuracoes/fontes-de-dados') return 'data-sources'; if (path === '/configuracoes/rastreador') return 'tracker-setup'; if (path === '/configuracoes/google-analytics') return 'ga4-setup'; if (path.startsWith('/configuracoes')) return 'settings'; if (path === '/painel') return 'dashboard'; return 'weekly-report' }
function Landing({ setMode }: { setMode: (mode: AuthPage) => void }) {
  useEffect(() => {
    if (window.location.pathname !== '/') {
      window.history.pushState({}, '', '/');
    }
  }, []);

  return (
    <LandingPage
      onLogin={() => setMode('login')}
      onStartTrial={() => setMode('signup')}
    />
  );
}

/** Convidado sem negócio: aceita o convite e diz qual é a próxima tela. Chamar só depois dos termos aceitos. */
async function nextScreenAfterConsent(): Promise<AuthPage> {
  if (!supabase) return 'onboarding-business';
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return 'login';
  const client = supabase;
  const accept = () => client.rpc('accept_pending_invitations_for_user', { p_user_id: session.user.id, p_email: session.user.email ?? '' });
  let { error } = await accept();
  if (error) ({ error } = await accept());
  if (error) {
    console.warn('Não foi possível conferir convites pendentes:', error.message);
    return 'onboarding-business';
  }
  const { data: businesses } = await supabase.from('businesses').select('id').limit(1);
  return businesses?.length ? 'app' : 'onboarding-business';
}

export function App() {
  const [mode, setMode] = useState<AuthPage>(() => {
    if (PROTOTYPE_TYPE) return 'app';
    if (window.location.pathname === '/entrar') return 'login';
    // Se há cliente supabase configurado, inicia em 'loading' para verificar a sessão salva sem piscar a Landing
    return supabase ? 'loading' : 'landing';
  });
  const [page, setPage] = useState<Page>(() => (PROTOTYPE_TYPE ? 'results' : pageFromPath()));
  const [theme, setTheme] = useState<'light' | 'dark'>('light');

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('analizi-theme', theme);
  }, [theme]);

  useEffect(() => {
    const onPopState = () => setPage(pageFromPath());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const client = supabase;
    const targetPublicPage: AuthPage = window.location.pathname === '/entrar' ? 'login' : 'landing';
    if (PROTOTYPE_TYPE) return;
    if (!client) {
      setMode(targetPublicPage);
      return;
    }
    const routeAuthenticatedUser = async () => {
      try {
        const { data: { session } } = await client.auth.getSession();
        if (!session) { setMode(targetPublicPage); return; }

        // Valida o usuário com a sessão atual
        const currentUser = session.user;
        if (!currentUser) { setMode(targetPublicPage); return; }

        // Verifica se possui negócio cadastrado
        const { data: businesses, error: bizError } = await client.from('businesses').select('id').limit(1);
        if (!bizError && businesses && businesses.length > 0) {
          // Usuários já cadastrados não devem voltar ao consentimento a cada login.
          setMode('app');
        } else if (!bizError) {
          // Quem ainda não tem negócio aceita os termos antes de se cadastrar ou de entrar por convite.
          const { data: consents, error: consentError } = await client
            .from('user_consents')
            .select('consent_key')
            .eq('version', CONSENT_VERSION)
            .in('consent_key', ['service_terms', 'site_data_processing']);

          if (!consentError && (consents?.length ?? 0) < 2) setMode('consent');
          else setMode(consentError ? 'onboarding-business' : await nextScreenAfterConsent());
        } else {
          // Em caso de erro transitório de rede na consulta, mantém na app se já estava autenticado
          setMode('app');
        }
      } catch (err) {
        console.warn('Erro ao verificar sessão do usuário:', err);
        setMode(targetPublicPage);
      }
    };
    void routeAuthenticatedUser();
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, newSession) => {
      if (newSession) {
        // Os tokens do provedor só existem neste retorno após o redirect OAuth.
        // Mantemos-os apenas até a conexão GA4 ser finalizada nesta aba.
        if (newSession.provider_token) sessionStorage.setItem('analizi-ga4-provider-token', newSession.provider_token);
        if (newSession.provider_refresh_token) sessionStorage.setItem('analizi-ga4-provider-refresh-token', newSession.provider_refresh_token);
        // A autorização GA4 pode usar outra conta Google. Não deixe esse
        // callback substituir o workspace Analizi enquanto restauramos a
        // sessão original preservada pela tela de conexão.
        if (sessionStorage.getItem('analizi-ga4-workspace-access-token')) return;
        void routeAuthenticatedUser();
      } else {
        setMode(window.location.pathname === '/entrar' ? 'login' : 'landing');
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  const toggleTheme = () => setTheme(current => current === 'light' ? 'dark' : 'light');

  if (mode === 'loading') {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--background, #f5f8f7)' }}>
        <BrandLogo />
      </div>
    );
  }
  if (mode === 'landing') return <Landing setMode={setMode} />;
  if (mode === 'login' || mode === 'signup' || mode === 'consent' || mode.startsWith('onboarding')) {
    return (
      <AuthFlow
        mode={(mode === 'signup' ? 'login' : mode) as AuthFlowMode}
        setMode={(next) => {
          if (mode !== 'consent' || next !== 'onboarding-business') { setMode(next); return; }
          setMode('loading');
          nextScreenAfterConsent().then(setMode, () => setMode('onboarding-business'));
        }}
        onSourceCreated={(source) => {
          setMode('app');
          setPage(source === 'ga4' ? 'ga4-setup' : 'tracker-setup');
        }}
      />
    );
  }

  const screens = {
    dashboard: <Dashboard/>,
    acquisition: <Acquisition/>,
    audience: <Audience/>,
    pages: <Pages/>,
    results: <Results/>,
    heatmap: <Heatmap/>,
    insights: <Insights setPage={setPage}/>,
    'weekly-report': <WeeklyReportPage/>,
    'reports-admin': <WeeklyReportsAdmin/>,
    'results-admin': <Results allTypes/>,
    settings: <Settings setPage={setPage}/>,
    team: <TeamSettings setPage={setPage}/>,
    'data-sources': <DataSources setPage={setPage}/>,
    'ga4-setup': GA4_ENABLED ? <GA4Setup setPage={setPage}/> : <GA4ComingSoon setPage={setPage}/>,
    'tracker-setup': <TrackerSetup setPage={setPage}/>,
    'report-geral': <Report kind="geral"/>,
    'report-contatos': <Report kind="contatos"/>,
    'report-visitas': <Report kind="visitas"/>,
    'report-regiao': <Report kind="regiao"/>
  };

  return (
    <BusinessProvider>
      <AppShell
        page={page}
        setPage={setPage}
        onLogout={() => { void supabase?.auth.signOut(); setMode('landing'); }}
        theme={theme}
        onToggleTheme={toggleTheme}
      >
        {screens[page]}
      </AppShell>
    </BusinessProvider>
  );
}
