import { useEffect, useState } from 'react'
import { ArrowLeft, Check, CircleCheck, AlertTriangle, Copy, Users, X } from 'lucide-react'
import { type Page } from '../../components/AppShell'
import { authHeaders, supabase } from '../../lib/supabase'
import { useBusiness } from '../../lib/business-context'
import { relativeTime } from '../../lib/format'
import { useTrackerStatus } from '../../lib/tracker-status'

export const TRACKER_GUIDES = {
    wordpress: ['WordPress', 'WP', ['Instale um plugin de código no cabeçalho, como o WPCode.', 'Abra a área “Cabeçalho” (Header) do plugin.', 'Cole o código e clique em Salvar.']],
    wix: ['Wix', 'Wx', ['Abra Configurações › Avançado › Código personalizado.', 'Escolha “Cabeçalho” e “Todas as páginas”.', 'Cole o código, salve e publique o site.']],
    shopify: ['Shopify', 'Sh', ['Abra Loja virtual › Temas › Editar código.', 'Abra o arquivo layout/theme.liquid.', 'Cole o código logo antes de </head> e salve.']],
    squarespace: ['Squarespace', 'Sq', ['Abra Configurações › Avançado › Injeção de código.', 'Cole o código no campo “Header”.', 'Salve as alterações.']],
    html: ['HTML próprio', '</>', ['Abra o arquivo que contém a tag <head> do site.', 'Cole o código logo antes de </head>.', 'Publique a alteração no servidor.']],
    other: ['Outra plataforma', '?', ['Procure por “código personalizado”, “cabeçalho” ou “scripts”.', 'Cole o código no cabeçalho de todas as páginas.', 'Se não encontrar, peça ajuda ao suporte da plataforma.']]
  } as const;

export function TrackerSetup({ setPage }: { setPage: (page: Page) => void }) {
  const { currentSite } = useBusiness();
  const siteId = currentSite?.tracker_site_id || '';
  const domain = currentSite?.domain || '';
  const [platform, setPlatform] = useState<keyof typeof TRACKER_GUIDES>('wordpress');
  const [copied, setCopied] = useState(false);
  const [verify, setVerify] = useState<'idle' | 'wait' | 'ok' | 'fail' | 'error'>('idle');
  const [toast, setToast] = useState<string | null>(null);
  const tracker = useTrackerStatus(siteId);
  const alreadyInstalled = Boolean(tracker.status?.received);

  useEffect(() => {
    if (!siteId || !domain || !currentSite?.id) return;
    void (async () => fetch('https://analizi.carvalhopaula1990.workers.dev/v1/tracker-sites', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...await authHeaders() },
      body: JSON.stringify({ trackerSiteId: siteId, supabaseSiteId: currentSite.id })
    }))().catch(() => {});
  }, [siteId, domain, currentSite?.id]);

  const testInstallation = async () => {
    if (!siteId) return;
    setVerify('wait');
    const status = await tracker.check();
    if (!status) { setVerify('error'); return; }
    if (status.received) {
      setVerify('ok');
      if (supabase && currentSite?.id) {
        const nowIso = new Date().toISOString();
        void supabase.from('data_sources').update({ status: 'connected', connected_at: nowIso, last_synced_at: status.lastEventAt || nowIso }).eq('site_id', currentSite.id);
      }
    } else setVerify('fail');
  };

  const snippet = siteId ? `<script async src="https://analizi.carvalhopaula1990.workers.dev/izi.js" data-site="${siteId}"></script>` : '';
  const guides = TRACKER_GUIDES;

  const copyCode = () => {
    if (!snippet) return;
    void navigator.clipboard?.writeText(snippet);
    setCopied(true);
  };
  const copyInstructions = () => {
    const [name, , steps] = guides[platform];
    const text = `Instalar o Analizi no site ${domain || ''} (${name}):\n\n${steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}\n\nCódigo para colar no cabeçalho de todas as páginas:\n${snippet}`;
    void navigator.clipboard?.writeText(text);
    setToast('Instruções copiadas. Cole no e-mail ou WhatsApp para quem cuida do site.');
  };
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const isOk = verify === 'ok';
  const step1 = copied || isOk ? 'ok' : 'cur';
  const step2 = isOk ? 'ok' : copied ? 'cur' : '';
  const step3 = isOk ? 'ok' : verify !== 'idle' ? 'cur' : '';

  return (
    <div className="z-install">
      <header className="z-ph">
        <div>
          <button type="button" className="z-lnk" onClick={() => setPage('settings')}><ArrowLeft size={15} />Voltar para Coleta de dados</button>
          <h1>Instalar o rastreador</h1>
          <p>Leva uns 5 minutos. Você só precisa colar um código no seu site e confirmar aqui.</p>
        </div>
      </header>

      {alreadyInstalled && verify === 'idle' && (
        <div className="z-res ok" role="status" style={{ marginTop: 0, marginBottom: 18 }}>
          <CircleCheck size={20} />
          <div><b>O rastreador já está funcionando em {domain || 'seu site'}.</b><div className="z-res-sub">Último dado recebido {relativeTime(tracker.status?.lastEventAt)}. Use esta página só se precisar reinstalar o código.</div></div>
        </div>
      )}

      <div className="z-stepper" aria-label="Etapas da instalação">
        <div className={`z-stp ${step1}`}><span className="z-n">{step1 === 'ok' ? <Check size={15} /> : 1}</span>Copiar o código</div><span className={`z-stp-l ${copied || isOk ? 'ok' : ''}`} />
        <div className={`z-stp ${step2}`}><span className="z-n">{step2 === 'ok' ? <Check size={15} /> : 2}</span>Colar no site</div><span className={`z-stp-l ${isOk ? 'ok' : ''}`} />
        <div className={`z-stp ${step3}`}><span className="z-n">{step3 === 'ok' ? <Check size={15} /> : 3}</span>Confirmar</div>
      </div>

      <div className="z-inst">
        <div className="z-steps">
          <div className="z-card">
            <div className="z-sh"><span className={`z-n ${copied ? 'ok' : ''}`}>1</span><div><h3>Copie o código</h3><p className="z-sub">Este código é só do seu site{domain ? `, ${domain}` : ''}.</p></div></div>
            <div className="z-editor">
              <div className="z-ed-top"><span className="z-dots"><i /><i /><i /></span><span>cabeçalho do site</span><button type="button" className="z-btn sm" onClick={copyCode} disabled={!snippet}><Copy size={14} />{copied ? 'Copiado' : 'Copiar código'}</button></div>
              {snippet ? (
                <div className="z-ed-code"><span className="z-ln">1<br />2<br />3</span><code><span className="tk-t">&lt;script</span> <span className="tk-a">async</span>{'\n  '}<span className="tk-a">src</span>=<span className="tk-s">"https://analizi.carvalhopaula1990.workers.dev/izi.js"</span>{'\n  '}<span className="tk-a">data-site</span>=<span className="tk-s">"{siteId}"</span><span className="tk-t">&gt;&lt;/script&gt;</span></code></div>
              ) : <div className="z-ed-code"><code>Carregando o código do seu site…</code></div>}
            </div>
          </div>

          <div className="z-card">
            <div className="z-sh"><span className="z-n">2</span><div><h3>Cole no seu site</h3><p className="z-sub">Onde o seu site foi feito? Mostramos o caminho exato.</p></div></div>
            <div className="z-plats" role="tablist" aria-label="Plataforma do site">
              {(Object.keys(guides) as Array<keyof typeof guides>).map((key) => (
                <button key={key} type="button" role="tab" aria-selected={platform === key} className={`z-plat ${platform === key ? 'on' : ''}`} onClick={() => setPlatform(key)}><span className="z-mono">{guides[key][1]}</span>{guides[key][0]}</button>
              ))}
            </div>
            <ol className="z-olist">{guides[platform][2].map((step) => <li key={step}>{step}</li>)}</ol>
            <div className="z-note pink" style={{ marginTop: 14 }}><Users size={16} /><span>Outra pessoa cuida do seu site? <button type="button" className="z-lnk inline" onClick={copyInstructions} disabled={!snippet}>Copiar instruções para enviar a ela</button></span></div>
          </div>

          <div className="z-card">
            <div className="z-sh"><span className={`z-n ${isOk ? 'ok' : ''}`}>3</span><div><h3>Confirme a instalação</h3><p className="z-sub">Depois de publicar o código, abra o seu site em outra aba e clique em verificar.</p></div></div>
            <button type="button" className="z-btn pri" onClick={() => void testInstallation()} disabled={!siteId || verify === 'wait'}>{verify === 'wait' ? 'Verificando…' : verify === 'fail' || verify === 'error' ? 'Verificar de novo' : 'Verificar instalação'}</button>
            {verify === 'wait' && <div className="z-res wait" role="status"><span className="z-pulse pink" />Procurando dados de {domain || 'seu site'}…</div>}
            {verify === 'ok' && (
              <div className="z-res ok" role="status"><CircleCheck size={20} /><div><b>Pronto, recebemos dados do seu site.</b><div className="z-res-sub">Os relatórios começam a aparecer nos próximos minutos.</div><div style={{ marginTop: 10 }} className="z-row-8"><button type="button" className="z-btn sec sm" onClick={() => setPage('dashboard')}>Ir para a Visão Geral</button><button type="button" className="z-btn ghost sm" onClick={() => setPage('heatmap')}>Ver heatmap e rolagem</button></div></div></div>
            )}
            {verify === 'fail' && (
              <div className="z-res fail" role="status"><AlertTriangle size={20} /><div><b>Ainda não recebemos dados de {domain || 'seu site'}.</b> Confira:<ul><li>se o código foi salvo e o site publicado;</li><li>se você abriu o site depois de publicar;</li><li>se algum bloqueador de anúncios está ligado no seu navegador.</li></ul></div></div>
            )}
            {verify === 'error' && <div className="z-res fail" role="status"><AlertTriangle size={20} /><div><b>Não foi possível verificar agora.</b> Tente de novo em alguns instantes.</div></div>}
          </div>
        </div>

        <aside className="z-aside">
          <div className="z-card">
            <h3>O que o rastreador coleta</h3>
            <ul className="z-chk">
              <li><Check size={16} className="z-yes" />Páginas visitadas e de onde a visita veio</li>
              <li><Check size={16} className="z-yes" />Cliques em botões, como WhatsApp</li>
              <li><Check size={16} className="z-yes" />Até onde a pessoa rolou a página</li>
            </ul>
            <h3 style={{ marginTop: 18 }}>O que ele nunca coleta</h3>
            <ul className="z-chk">
              <li><X size={16} className="z-x" />O que é digitado em formulários</li>
              <li><X size={16} className="z-x" />Nomes, e-mails ou senhas</li>
            </ul>
            <p className="z-sub" style={{ marginTop: 14 }}>Funciona de acordo com a LGPD.</p>
          </div>
          <div className="z-card">
            <h3>Precisa de ajuda?</h3>
            <p className="z-sub" style={{ marginBottom: 10 }}>Mande o endereço do seu site e a plataforma que você usa.</p>
            <a href="mailto:suporte@analizi.com.br" className="z-strong-link">suporte@analizi.com.br</a>
          </div>
          <button type="button" className="z-btn ghost" onClick={() => setPage('dashboard')}>Continuar e instalar depois</button>
        </aside>
      </div>
      {toast && <div className="z-toast" role="status"><CircleCheck size={16} />{toast}</div>}
    </div>
  );
}
