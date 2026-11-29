import { useEffect, useState } from 'react'
import { CircleCheck, Globe, Users, Activity, CreditCard, Mail } from 'lucide-react'
import { type Page } from '../../components/AppShell'
import { useBusiness } from '../../lib/business-context'
import { SETTINGS_TAB_PATHS, SETTINGS_TAB_TITLES, isSettingsLegacyPath, settingsTabFromPath, type SettingsTab } from '../../lib/settingsRoutes'
import { useTrackerStatus } from '../../lib/tracker-status'
import { AlertsTab } from './AlertsTab'
import { CollectionTab } from './CollectionTab'
import { PeopleTab } from './PeopleTab'
import { PlanTab } from './PlanTab'
import { SiteTab } from './SiteTab'

export function SettingsToast({ text, onClose }: { text: string | null; onClose: () => void }) {
  useEffect(() => {
    if (!text) return
    const timer = window.setTimeout(onClose, 3500)
    return () => window.clearTimeout(timer)
  }, [text])
  if (!text) return null
  return <div className="z-toast" role="status"><CircleCheck size={16} />{text}</div>
}

export function TeamSettings({ setPage }: { setPage: (page: Page) => void }) {
  return <Settings setPage={setPage} initialTab="pessoas" />
}

export function DataSources({ setPage }: { setPage: (page: Page) => void }) {
  return <Settings setPage={setPage} initialTab="coleta" />
}

export function Settings({ setPage, initialTab = 'coleta' }: { setPage: (page: Page) => void; initialTab?: SettingsTab }) {
  const { currentBusiness, currentSite, effectivePlan } = useBusiness()
  const [tab, setTab] = useState<SettingsTab>(() => settingsTabFromPath(window.location.pathname) ?? initialTab)
  const [toast, setToast] = useState<string | null>(null)
  // Cada aba tem URL própria (#93): voltar/avançar do navegador troca de aba.
  useEffect(() => {
    const onPop = () => {
      const path = window.location.pathname
      const fromPath = settingsTabFromPath(path)
      if (!fromPath) return
      if (isSettingsLegacyPath(path)) window.history.replaceState({}, '', `${SETTINGS_TAB_PATHS[fromPath]}${window.location.search}`)
      setTab(fromPath)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  // Mantém a URL igual à aba aberta; endereço antigo é trocado sem criar entrada no histórico.
  // O título vem antes da troca de URL, porque o rastreador lê o título no momento do page_view.
  useEffect(() => {
    document.title = `${SETTINGS_TAB_TITLES[tab]} | Configurações | Analizi`
    const path = window.location.pathname
    const target = SETTINGS_TAB_PATHS[tab]
    if (path === target) return
    const url = `${target}${window.location.search}`
    if (isSettingsLegacyPath(path) || settingsTabFromPath(path) === tab) window.history.replaceState({}, '', url)
    else window.history.pushState({}, '', url)
  }, [tab])
  const tracker = useTrackerStatus(currentSite?.tracker_site_id)
  const siteName = currentSite?.name || currentBusiness?.name || 'Meu site'
  const siteDomain = currentSite?.domain || currentBusiness?.website_url || ''
  const initials = siteName.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || 'S'
  const trackerOk = Boolean(tracker.status?.received)

  const tabs: Array<{ id: SettingsTab; label: string; icon: React.ComponentType<{ size?: number }>; group?: string; dot?: 'ok' | 'warn' }> = [
    { id: 'coleta', label: 'Coleta de dados', icon: Activity, group: 'Site', dot: tracker.status ? (trackerOk ? 'ok' : 'warn') : undefined },
    { id: 'site', label: 'Dados do site', icon: Globe },
    { id: 'pessoas', label: 'Pessoas com acesso', icon: Users, group: 'Conta' },
    { id: 'plano', label: 'Plano e assinatura', icon: CreditCard },
    { id: 'avisos', label: 'E-mails e alertas', icon: Mail }
  ]

  return (
    <div className="z-settings">
      <header className="z-sitebar">
        <span className="z-sav">{initials}</span>
        <div>
          <span className="z-eyebrow">Configurações</span>
          <h1>{siteName}</h1>
          <div className="z-sd">
            {siteDomain && <span>{siteDomain}</span>}
            <span className="z-pill pink">{effectivePlan.name}</span>
            {tracker.status && (trackerOk
              ? <span className="z-pill ok"><span className="z-d" />Coletando dados</span>
              : <span className="z-pill warn"><span className="z-d" />Rastreador sem dados</span>)}
          </div>
        </div>
      </header>

      <div className="z-set">
        <nav className="z-tabs" aria-label="Seções das configurações">
          {tabs.map(({ id, label, icon: Icon, group, dot }) => (
            <div key={id} style={{ display: 'contents' }}>
              {group && <span className="z-grp">{group}</span>}
              <button type="button" className={`z-tab ${tab === id ? 'on' : ''}`} aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
                <Icon size={18} />{label}{dot && <span className={`z-st ${dot}`} />}
              </button>
            </div>
          ))}
        </nav>
        <section className="z-pane">
          {tab === 'coleta' && <CollectionTab setPage={setPage} tracker={tracker} onToast={setToast} />}
          {tab === 'site' && <SiteTab onToast={setToast} />}
          {tab === 'pessoas' && <PeopleTab onToast={setToast} />}
          {tab === 'plano' && <PlanTab />}
          {tab === 'avisos' && <AlertsTab onToast={setToast} />}
        </section>
      </div>
      <SettingsToast text={toast} onClose={() => setToast(null)} />
    </div>
  )
}
