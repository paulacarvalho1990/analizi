import { useEffect, useState } from 'react'
import { AlertTriangle, RefreshCw, Activity } from 'lucide-react'
import { type Page } from '../../components/AppShell'
import { BrandLogo } from '../../components/BrandLogo'
import { supabase } from '../../lib/supabase'
import { useBusiness } from '../../lib/business-context'
import { GA4_ENABLED } from '../../lib/analytics'
import { relativeTime } from '../../lib/format'
import { useTrackerStatus } from '../../lib/tracker-status'

export function CollectionTab({ setPage, tracker, onToast }: { setPage: (page: Page) => void; tracker: ReturnType<typeof useTrackerStatus>; onToast: (t: string) => void }) {
  const { currentSite, refreshBusinesses } = useBusiness()
  const [ga4Connected, setGa4Connected] = useState(false)
  const [updating, setUpdating] = useState(false)
  const domain = currentSite?.domain || 'seu site'
  const status = tracker.status
  const ok = Boolean(status?.received)

  useEffect(() => {
    if (!supabase || !currentSite) return
    let active = true
    void supabase.from('data_sources').select('kind,status').eq('site_id', currentSite.id).then(({ data }) => {
      if (active) setGa4Connected(Boolean(data?.some((item) => item.kind === 'ga4' && item.status === 'connected')))
    })
    return () => { active = false }
  }, [currentSite?.id])

  const chooseSource = async (source: 'tracker' | 'ga4') => {
    if (!supabase || !currentSite || (source === 'ga4' && (!GA4_ENABLED || !ga4Connected))) return
    if ((currentSite.analytics_source || 'tracker') === source) return
    setUpdating(true)
    const { error } = await supabase.from('sites').update({ analytics_source: source }).eq('id', currentSite.id)
    if (error) onToast(error.message)
    else { await refreshBusinesses(); onToast(`Os relatórios agora usam ${source === 'ga4' ? 'Google Analytics 4' : 'Rastreador Analizi'}.`) }
    setUpdating(false)
  }

  const verify = async () => {
    const next = await tracker.check()
    if (next?.received) {
      onToast(`Tudo certo: último dado recebido ${relativeTime(next.lastEventAt)}`)
      if (supabase && currentSite?.id) {
        const nowIso = new Date().toISOString()
        void supabase.from('data_sources').update({ status: 'connected', connected_at: nowIso, last_synced_at: next.lastEventAt || nowIso }).eq('site_id', currentSite.id).eq('kind', 'tracker')
      }
    } else if (next) onToast(`Ainda não recebemos dados de ${domain}`)
  }

  const usingTracker = currentSite?.analytics_source !== 'ga4'

  return (
    <>
      <div className="z-pane-h"><h2>Coleta de dados</h2><p>Como o Analizi recebe as visitas do seu site.</p></div>
      <div className="z-card">
        {!status ? (
          <div className="z-live-l"><div className="z-skel" style={{ width: '30%' }} /><div className="z-skel" style={{ width: '70%' }} /></div>
        ) : ok ? (
          <>
            <div className="z-status-row">
              <span className="z-sicon ok"><Activity size={24} /></span>
              <div style={{ flex: '1 1 300px' }}>
                <span className="z-pill ok"><span className="z-pulse" />Funcionando</span>
                <h3 className="z-h-lg">O rastreador está recebendo dados</h3>
                <p className="z-sub">Visitas, cliques, mapa de calor e rolagem de {domain} estão sendo registrados.</p>
                <div className="z-acts">
                  <button type="button" className="z-btn sec" onClick={() => void verify()} disabled={tracker.checking}><RefreshCw size={15} />{tracker.checking ? 'Verificando…' : 'Verificar agora'}</button>
                  <button type="button" className="z-btn ghost" onClick={() => setPage('tracker-setup')}>Ver código de instalação</button>
                </div>
              </div>
            </div>
            <div className="z-stat-row">
              <div className="z-stat"><small>Último dado recebido</small><b>{relativeTime(status.lastEventAt)}</b></div>
              <div className="z-stat"><small>Data e hora</small><b className="z-b-sm">{status.lastEventAt ? new Date(status.lastEventAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—'}</b></div>
              <div className="z-stat"><small>Fonte dos relatórios</small><b className="z-b-sm">{usingTracker ? 'Rastreador Analizi' : 'Google Analytics 4'}</b></div>
            </div>
          </>
        ) : (
          <div className="z-status-row">
            <span className="z-sicon warn"><AlertTriangle size={24} /></span>
            <div style={{ flex: '1 1 300px' }}>
              <span className="z-pill warn"><span className="z-d" />Sem dados</span>
              <h3 className="z-h-lg">Instale o rastreador para começar</h3>
              <p className="z-sub">Ainda não recebemos visitas de {domain}. É só colar um código no seu site. Leva uns 5 minutos.</p>
              <div className="z-acts">
                <button type="button" className="z-btn pri" onClick={() => setPage('tracker-setup')}>Instalar rastreador</button>
                <button type="button" className="z-btn sec" onClick={() => void verify()} disabled={tracker.checking}>{tracker.checking ? 'Verificando…' : 'Já instalei, verificar'}</button>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="z-card">
        <div className="z-card-h"><div><h3>De onde vêm os números</h3><p className="z-sub">A fonte usada em todos os relatórios. Mapa de calor e rolagem sempre vêm do rastreador.</p></div></div>
        <div className="z-opts" role="radiogroup" aria-label="Fonte dos números">
          <button type="button" role="radio" aria-checked={usingTracker} className={`z-opt ${usingTracker ? 'on' : ''}`} disabled={updating} onClick={() => void chooseSource('tracker')}>
            <span className="z-oi"><BrandLogo compact /></span>
            <span><b>Rastreador Analizi</b><small>Visitas, origens, cliques e contatos do seu site</small></span>
            <span className="z-radio" />
          </button>
          <button type="button" role="radio" aria-checked={!usingTracker} className={`z-opt ${!usingTracker && GA4_ENABLED ? 'on' : ''}`} disabled={!GA4_ENABLED || updating || !ga4Connected} onClick={() => void chooseSource('ga4')}>
            <span className="z-oi"><img src="/ga4-icon.png" alt="" width={22} height={22} /></span>
            <span><b className="z-row-8">Google Analytics 4 {!GA4_ENABLED && <span className="z-pill mute">Em breve</span>}</b><small>Use os dados que você já tem no Google</small></span>
            <span className="z-radio" />
          </button>
        </div>
      </div>

      <div className="z-card">
        <div className="z-card-h" style={{ marginBottom: 10 }}><div><h3>Detalhes técnicos</h3><p className="z-sub">Útil se o suporte pedir ou se outra pessoa cuidar do seu site.</p></div></div>
        <div className="z-kv">
          <div className="z-kv-r"><span>Código do site</span><span className="z-row-8"><code>{currentSite?.tracker_site_id || '—'}</code>{currentSite?.tracker_site_id && <button type="button" className="z-btn ghost sm" onClick={() => { void navigator.clipboard?.writeText(currentSite.tracker_site_id); onToast('Código do site copiado') }}>Copiar</button>}</span></div>
          <div className="z-kv-r"><span>Endereço monitorado</span><b>{currentSite?.domain || '—'}</b></div>
          <div className="z-kv-r"><span>Tamanho do script</span><b>menos de 2 KB</b></div>
        </div>
      </div>
    </>
  )
}
