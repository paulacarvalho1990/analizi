import { useEffect, useState } from 'react'
import { ArrowRight, CircleCheck, AlertTriangle, Clock, ExternalLink, ShieldCheck } from 'lucide-react'
import { type Page } from '../../components/AppShell'
import { Button } from '../../components/ui/Button'
import { supabase } from '../../lib/supabase'
import { useBusiness, type SiteItem } from '../../lib/business-context'
import { SourceHeader } from '../../components/page-parts'

export function GA4ComingSoon({ setPage }: { setPage: (page: Page) => void }) {
  return (
    <>
      <SourceHeader eyebrow="CONFIGURAÇÃO GOOGLE" iconImage="/ga4-icon.png" title="Google Analytics 4" subtitle="Integração com o Google Analytics 4." setPage={setPage} />
      <section className="setup-layout">
        <article className="setup-card" style={{ textAlign: 'center', padding: 48 }}>
          <h2>EM BREVE</h2>
          <p>A conexão com o Google Analytics 4 estará disponível em breve. Enquanto isso, use o Rastreador Analizi.</p>
          <Button variant="secondary" onClick={() => setPage('tracker-setup')}>Configurar rastreador <ArrowRight size={17}/></Button>
        </article>
      </section>
    </>
  );
}
export function GA4Setup({ setPage }: { setPage: (page: Page) => void }) {
  const { currentSite } = useBusiness();
  const [properties, setProperties] = useState<Array<{ id: string, name: string, accountName: string, websiteUrl?: string }>>([]);
  const [selectedProperty, setSelectedProperty] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [sessionRestored, setSessionRestored] = useState(false);
  const [workspaceSite, setWorkspaceSite] = useState<SiteItem | null>(null);
  const [connectedProperty, setConnectedProperty] = useState<{ id: string, name: string | null } | null>(null);
  const providerToken = () => sessionStorage.getItem('analizi-ga4-provider-token') || '';
  const providerRefreshToken = () => sessionStorage.getItem('analizi-ga4-provider-refresh-token') || '';

  useEffect(() => {
    const restoreWorkspaceSession = async () => {
      const siteSnapshot = sessionStorage.getItem('analizi-ga4-workspace-site');
      if (siteSnapshot) {
        try { setWorkspaceSite(JSON.parse(siteSnapshot) as SiteItem); } catch { sessionStorage.removeItem('analizi-ga4-workspace-site'); }
      }
      const accessToken = sessionStorage.getItem('analizi-ga4-workspace-access-token');
      const refreshToken = sessionStorage.getItem('analizi-ga4-workspace-refresh-token');
      if (supabase && accessToken && refreshToken) await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
      setSessionRestored(true);
    };
    void restoreWorkspaceSession();
  }, []);

  const authorizationHeaders = async () => {
    const { data: { session } } = await supabase!.auth.getSession();
    if (!session?.access_token) throw new Error('Sua sessão expirou. Entre novamente.');
    return { 'content-type': 'application/json', authorization: `Bearer ${session.access_token}` };
  };

  const loadProperties = async () => {
    const accessToken = providerToken();
    if (!accessToken || !supabase) return;
    setLoading(true); setMessage('');
    try {
      const response = await fetch('https://analizi.carvalhopaula1990.workers.dev/v1/ga4/properties', {
        method: 'POST', headers: await authorizationHeaders(), body: JSON.stringify({ accessToken })
      });
      const payload = await response.json() as { properties?: Array<{ id: string, name: string, accountName: string, websiteUrl?: string }>, error?: string };
      if (!response.ok) throw new Error(payload.error || 'Não foi possível listar suas propriedades.');
      setProperties(payload.properties || []);
      if (payload.properties?.length === 1) setSelectedProperty(payload.properties[0].id);
      if (!payload.properties?.length) setMessage('Nenhuma propriedade GA4 disponível nesta conta Google.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Não foi possível listar suas propriedades.'); }
    finally { setLoading(false); }
  };

  useEffect(() => { if (sessionRestored) void loadProperties(); }, [sessionRestored]);

  useEffect(() => {
    const selectedSite = workspaceSite || currentSite;
    if (!sessionRestored || !selectedSite || !supabase) return;
    let active = true;
    void supabase
      .from('data_sources')
      .select('ga4_property_id, ga4_property_name, status')
      .eq('site_id', selectedSite.id)
      .eq('kind', 'ga4')
      .eq('status', 'connected')
      .maybeSingle()
      .then(({ data }) => {
        if (!active || !data?.ga4_property_id) return;
        setConnectedProperty({ id: data.ga4_property_id, name: data.ga4_property_name });
        setSelectedProperty(data.ga4_property_id);
      });
    return () => { active = false; };
  }, [sessionRestored, workspaceSite, currentSite]);

  const authorize = async () => {
    if (!supabase) return;
    setLoading(true); setMessage('');
    const { data: { session } } = await supabase.auth.getSession();
    if (!session || !currentSite) { setMessage('Sua sessão ou site atual expirou. Recarregue o painel.'); setLoading(false); return; }
    sessionStorage.setItem('analizi-ga4-workspace-access-token', session.access_token);
    sessionStorage.setItem('analizi-ga4-workspace-refresh-token', session.refresh_token);
    sessionStorage.setItem('analizi-ga4-workspace-site', JSON.stringify(currentSite));
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/configuracoes/google-analytics`,
        scopes: 'https://www.googleapis.com/auth/analytics.readonly',
        queryParams: { access_type: 'offline', prompt: 'consent' }
      }
    });
    if (error) { setMessage('Não foi possível abrir a autorização do Google.'); setLoading(false); }
  };

  const connect = async () => {
    const selectedSite = workspaceSite || currentSite;
    if (!selectedSite || !selectedProperty || !supabase) return;
    const refreshToken = providerRefreshToken();
    if (!refreshToken) { setMessage('Autorize novamente para conceder acesso contínuo ao GA4.'); return; }
    setLoading(true); setMessage('');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch('https://analizi.carvalhopaula1990.workers.dev/v1/ga4/connect', {
        method: 'POST', headers: await authorizationHeaders(), body: JSON.stringify({
          siteId: selectedSite.id, trackerSiteId: selectedSite.tracker_site_id, businessId: selectedSite.business_id, propertyId: selectedProperty, refreshToken, googleUserId: session?.user.id
        })
      });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(payload.error || 'Não foi possível concluir a conexão.');
      const property = properties.find(item => item.id === selectedProperty);
      const { error } = await supabase.from('data_sources').upsert({
        site_id: selectedSite.id, kind: 'ga4', status: 'connected', ga4_property_id: selectedProperty,
        ga4_property_name: property?.name || null, ga4_connected_google_email: session?.user.email || null,
        connected_at: new Date().toISOString(), last_synced_at: null, last_error: null
      }, { onConflict: 'site_id,kind' });
      if (error) throw new Error(error.message);
      // Mantém a autorização apenas nesta aba para que "Alterar propriedade"
      // possa voltar direto ao seletor; o token duradouro fica cifrado no Worker.
      sessionStorage.removeItem('analizi-ga4-workspace-access-token');
      sessionStorage.removeItem('analizi-ga4-workspace-refresh-token');
      sessionStorage.removeItem('analizi-ga4-workspace-site');
      setConnectedProperty({ id: selectedProperty, name: property?.name || null });
      setMessage('');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Não foi possível concluir a conexão.'); }
    finally { setLoading(false); }
  };

  const selectedPropertyInfo = properties.find(item => item.id === selectedProperty);
  const normalizedHost = (value?: string) => {
    if (!value) return '';
    try { return new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`).hostname.replace(/^www\./i, '').toLowerCase(); }
    catch { return ''; }
  };
  const propertyHost = normalizedHost(selectedPropertyInfo?.websiteUrl);
  const currentHost = normalizedHost((workspaceSite || currentSite)?.domain);
  const propertyMismatch = Boolean(propertyHost && currentHost && propertyHost !== currentHost);
  const changeProperty = () => {
    setConnectedProperty(null);
    setMessage('');
    if (properties.length) return;
    if (providerToken()) void loadProperties();
    else void authorize();
  };

  return (
    <>
      <SourceHeader
        eyebrow="CONFIGURAÇÃO GOOGLE"
        iconImage="/ga4-icon.png"
        title="Conectar Google Analytics"
        subtitle="Em poucos passos, vamos encontrar os dados do seu site."
        setPage={setPage}
      />
      <section className="setup-layout">
        <article className="setup-card">
          {connectedProperty ? (
            <div className="ga4-connected-state">
              <div className="step-label">PASSO 3 DE 3</div>
              <div className="ga4-connected-icon">
                <span className="source-icon ga large"><img className="ga4-logo" src="/ga4-icon.png" alt="Google Analytics 4" /></span>
                <CircleCheck aria-label="Conectado" />
              </div>
              <h2>Propriedade conectada</h2>
              <p><b>{connectedProperty.name || 'Sua propriedade GA4'}</b> foi configurada para este site.</p>
              <div className="ga4-sync-note">
                <Clock size={19}/>
                <span>A conexão foi testada com sucesso. Nenhum relatório é carregado agora: o próximo cron capturará D-1, D-2 e D-3, e os dados estarão disponíveis para consulta no dia seguinte.</span>
              </div>
              <Button className="full" variant="secondary" onClick={changeProperty} disabled={loading}>Alterar propriedade</Button>
            </div>
          ) : <>
            <div className="step-label">{properties.length ? 'PASSO 2 DE 3' : 'PASSO 1 DE 3'}</div>
            <span className="source-icon ga large"><img className="ga4-logo" src="/ga4-icon.png" alt="Google Analytics 4" /></span>
            <h2>{properties.length ? 'Escolha sua propriedade GA4' : 'Conecte sua conta Google'}</h2>
            <p>{properties.length ? 'Selecione qual propriedade deve fornecer os dados para este site.' : <>Você será levado ao Google para autorizar o Analizi a <b>somente visualizar</b> os dados do Analytics.</>}</p>
            <div className="permission-box">
              <ShieldCheck size={19}/>
              <span>Não teremos acesso para editar sua conta, criar campanhas ou fazer alterações.</span>
            </div>
            {!properties.length ? (
            <Button className="full" onClick={() => void authorize()} disabled={loading}>Conectar conta Google <ExternalLink size={16}/></Button>
          ) : (
            <>
              <label style={{ display: 'grid', gap: 7, marginTop: 18, textAlign: 'left', fontSize: 13, fontWeight: 700 }}>
                Escolha a propriedade
                <select value={selectedProperty} onChange={event => setSelectedProperty(event.target.value)} style={{ padding: 11, borderRadius: 8, border: '1px solid #d5dfdb' }}>
                  <option value="">Selecione uma propriedade</option>
                  {properties.map(property => <option key={property.id} value={property.id}>{property.name} — {property.accountName}</option>)}
                </select>
              </label>
              <Button className="full" onClick={() => void connect()} disabled={loading || !selectedProperty || propertyMismatch} style={{ marginTop: 16 }}>Conectar propriedade</Button>
              {propertyMismatch && (
                <div className="permission-box" style={{ marginTop: 14, color: '#9a3412', background: '#fff7ed' }}>
                  <AlertTriangle size={19}/>
                  <span>Esta propriedade usa <b>{propertyHost}</b>, mas o site selecionado é <b>{currentHost}</b>. Troque o site no seletor do topo antes de conectar.</span>
                </div>
              )}
            </>
          )}
          </>}
          {message && <p className="setup-help" style={{ color: message.includes('sucesso') ? '#087f5b' : undefined }}>{message}</p>}
        </article>
        <aside className="setup-sidebar">
          <span className="eyebrow">O QUE VEM DEPOIS</span>
          <ol>
            <li className={!connectedProperty && !properties.length ? 'current' : ''}><i>1</i><span><b>Conectar sua conta</b><small>Autorize a leitura dos dados</small></span></li>
            <li className={!connectedProperty && properties.length ? 'current' : ''}><i>2</i><span><b>Escolher a propriedade</b><small>Encontre o seu site na lista</small></span></li>
            <li className={connectedProperty ? 'current' : ''}><i>3</i><span><b>Conexão confirmada</b><small>Seus dados estão a caminho</small></span></li>
          </ol>
        </aside>
      </section>
      <section className="faq-card">
        <h3>Não sabe se usa Google Analytics?</h3>
        <p>Entre em <b>analytics.google.com</b>. Se você vê dados do seu site por lá, pode usar esta opção.</p>
      </section>
    </>
  );
}
