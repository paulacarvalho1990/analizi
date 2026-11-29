import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useBusiness } from '../../lib/business-context'
import { normalizeOriginName } from '../../lib/origin'
import type { ReportData, ReportKind } from '../../reports/derive'
import type { ReportInsight } from '../../reports/insights'
import { WeeklyReport } from './WeeklyReport'

const API = 'https://analizi.carvalhopaula1990.workers.dev'

export const REPORT_GOALS: Array<{ kind: ReportKind, title: string, text: string }> = [
  { kind: 'geral', title: 'Visão geral', text: 'Um pouco de tudo: visitas, contatos e o que mais funcionou na semana.' },
  { kind: 'contatos', title: 'Mais contatos', text: 'Foco em quem pediu contato pelo site e no que fazer para receber mais.' },
  { kind: 'visitas', title: 'Mais visitas', text: 'Foco em quantas pessoas chegam ao site e por onde elas vêm.' },
  { kind: 'regiao', title: 'Público da região', text: 'Foco nas cidades de onde vêm seus visitantes e clientes.' },
]
const goalTitle = (k?: ReportKind | null) => REPORT_GOALS.find(g => g.kind === k)?.title ?? ''

type Settings = { report_kind: ReportKind, next_report_kind: ReportKind | null }
type Generated = { weekStart: string, weekEnd: string, data: ReportData, insights: ReportInsight[] }

function GoalPicker({ initial, onSave, onCancel, saving, first }: { initial?: ReportKind, onSave: (k: ReportKind) => void, onCancel?: () => void, saving: boolean, first: boolean }) {
  const [choice, setChoice] = useState<ReportKind | undefined>(initial)
  return (
    <div className="wr-setup">
      <span className="wr-izi">IZI INTELLIGENCE</span>
      <h1>{first ? 'Qual é o seu objetivo com o site?' : 'Mudar o objetivo do relatório'}</h1>
      <p>Toda segunda-feira sai um relatório da semana, com dicas criadas com IA para esse objetivo. O objetivo vale para toda a equipe do site. {first ? 'Dá para mudar depois.' : 'A mudança vale a partir do próximo relatório.'}</p>
      <div className="wr-goals" role="radiogroup" aria-label="Objetivo do relatório">
        {REPORT_GOALS.map(g => (
          <button key={g.kind} type="button" role="radio" aria-checked={choice === g.kind} className={`wr-goal${choice === g.kind ? ' on' : ''}`} onClick={() => setChoice(g.kind)}>
            <strong>{g.title}</strong><span>{g.text}</span>
          </button>
        ))}
      </div>
      <div className="wr-setup-actions">
        {onCancel && <button type="button" className="wr-btn ghost" onClick={onCancel}>Cancelar</button>}
        <button type="button" className="wr-btn" disabled={!choice || saving || (!first && choice === initial)} onClick={() => choice && onSave(choice)}>
          {saving ? 'Salvando…' : first ? 'Salvar e ver relatório' : 'Salvar objetivo'}
        </button>
      </div>
    </div>
  )
}

export function WeeklyReportPage() {
  const { currentSite } = useBusiness()
  const [canManage, setCanManage] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [settings, setSettings] = useState<Settings | null | undefined>(undefined)
  const [report, setReport] = useState<Generated | null>(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    if (!supabase || !currentSite) return
    let alive = true
    // Outro site: nada do anterior (objetivo, edição, aviso, permissão) fica na tela.
    setSettings(undefined); setEditing(false); setNotice(''); setCanManage(false); setLoadError(false)
    void (async () => {
      const { data: { user } } = await supabase!.auth.getUser()
      if (!alive || !user) return
      // O objetivo é do site; só proprietário e administrador escolhem ou mudam.
      const [{ data: site, error: siteError }, { data: member, error: memberError }] = await Promise.all([
        supabase!.from('sites').select('report_kind, next_report_kind').eq('id', currentSite.id).maybeSingle(),
        supabase!.from('business_members').select('role').eq('business_id', currentSite.business_id).eq('user_id', user.id).maybeSingle()
      ])
      if (!alive) return
      if (siteError || memberError) { setLoadError(true); return }
      setLoadError(false)
      const manager = member?.role === 'owner' || member?.role === 'admin'
      const current = (site as { report_kind: ReportKind | null, next_report_kind: ReportKind | null } | null)
      setCanManage(manager)
      // Sem objetivo definido: quem gerencia escolhe; os demais veem a Visão geral.
      setSettings(current?.report_kind ? { report_kind: current.report_kind, next_report_kind: current.next_report_kind } : manager ? null : { report_kind: 'geral', next_report_kind: null })
    })()
    return () => { alive = false }
  }, [currentSite?.id])

  const kind = settings?.report_kind
  useEffect(() => {
    if (!kind || !currentSite || !supabase) return
    let alive = true
    setReport(null); setError('')
    void (async () => {
      const { data: { session } } = await supabase!.auth.getSession()
      const q = new URLSearchParams({ siteId: currentSite.id, trackerSiteId: currentSite.tracker_site_id || '', kind })
      const res = await fetch(`${API}/v1/weekly-report?${q}`, { headers: session?.access_token ? { authorization: `Bearer ${session.access_token}` } : undefined })
      if (!alive) return
      if (res.ok) setReport(await res.json() as Generated)
      else setError(res.status === 404 ? 'Seu primeiro relatório fica pronto na próxima segunda-feira.' : 'Não foi possível carregar o relatório agora. Tente de novo em alguns minutos.')
    })()
    return () => { alive = false }
  }, [kind, currentSite?.id])

  const save = async (k: ReportKind) => {
    if (!supabase || !currentSite || !canManage) return
    setSaving(true)
    const first = !settings
    const row = first
      ? { report_kind: k, next_report_kind: null }
      : { report_kind: settings!.report_kind, next_report_kind: k === settings!.report_kind ? null : k }
    // Depois da primeira escolha, só agenda a troca: report_kind é aplicado pelo cron de segunda.
    const change = first ? row : { next_report_kind: row.next_report_kind }
    let update = supabase.from('sites').update(change).eq('id', currentSite.id)
    // Primeira escolha só vale se ninguém da equipe escolheu nesse meio-tempo.
    if (first) update = update.is('report_kind', null)
    const { data: saved, error: err } = await update.select('id')
    setSaving(false)
    if (err) { setNotice('Não foi possível salvar. Tente de novo.'); return }
    if (!saved?.length) {
      if (!first) { setNotice('Não foi possível salvar. Tente de novo.'); return }
      const { data: latest } = await supabase.from('sites').select('report_kind, next_report_kind').eq('id', currentSite.id).maybeSingle()
      const current = latest as { report_kind: ReportKind | null, next_report_kind: ReportKind | null } | null
      if (!current?.report_kind) { setNotice('Não foi possível salvar. Tente de novo.'); return }
      setSettings({ report_kind: current.report_kind, next_report_kind: current.next_report_kind })
      setNotice(`Outra pessoa da equipe já escolheu “${goalTitle(current.report_kind)}”. Use Configurar para mudar.`)
      return
    }
    setSettings({ report_kind: row.report_kind, next_report_kind: row.next_report_kind })
    setEditing(false)
    if (!first) setNotice(`Objetivo salvo. O próximo relatório, na segunda-feira, já vai considerar “${goalTitle(k)}”.`)
  }

  if (!currentSite) return <div className="wr"><div className="wr-empty">Cadastre um site para ver o relatório semanal.</div></div>
  if (loadError) return <div className="wr"><div className="wr-empty">Não foi possível carregar o relatório agora. Recarregue a página em alguns minutos.</div></div>
  if (settings === undefined) return <div className="wr"><div className="wr-empty">Carregando…</div></div>
  if (settings === null || (editing && canManage)) {
    return <div className="wr"><GoalPicker first={settings === null} initial={settings?.next_report_kind ?? settings?.report_kind} saving={saving} onSave={save} onCancel={settings ? () => setEditing(false) : undefined} /></div>
  }

  const pending = settings.next_report_kind
  return (
    <div className="wr-page">
      <div className="wr wr-banner">
        <span className="wr-izi">IZI INTELLIGENCE</span>
        <span>Relatório semanal criado com IA, toda segunda-feira. Objetivo: <b>{goalTitle(settings.report_kind)}</b>.</span>
      </div>
      {(notice || pending) && <div className="wr wr-notice" role="status">{notice || `O próximo relatório, na segunda-feira, já vai considerar “${goalTitle(pending)}”.`}</div>}
      {error ? <div className="wr"><div className="wr-empty">{error}</div></div> : (
        <WeeklyReport
          kind={settings.report_kind}
          data={report?.data ?? null}
          start={report?.weekStart ?? ''}
          end={report?.weekEnd ?? ''}
          insights={report?.insights}
          normalizeSource={normalizeOriginName}
          loading={!report}
          actions={canManage ? <button type="button" className="wr-btn ghost" onClick={() => { setNotice(''); setEditing(true) }}>Configurar</button> : undefined}
        />
      )}
    </div>
  )
}

/** Só para admin: mostra os 4 relatórios gerados para o site atual, para testar. */
export function WeeklyReportsAdmin() {
  const { currentSite, userProfile } = useBusiness()
  const [kind, setKind] = useState<ReportKind>('geral')
  const [report, setReport] = useState<Generated | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [tick, setTick] = useState(0)
  const [refresh, setRefresh] = useState(false)

  useEffect(() => {
    if (!currentSite || !supabase || userProfile?.plan !== 'admin') return
    let alive = true
    setReport(null); setError(''); setLoading(true)
    void (async () => {
      const { data: { session } } = await supabase!.auth.getSession()
      const q = new URLSearchParams({ siteId: currentSite.id, trackerSiteId: currentSite.tracker_site_id || '', kind })
      if (refresh) q.set('refresh', '1')
      const res = await fetch(`${API}/v1/weekly-report?${q}`, { headers: session?.access_token ? { authorization: `Bearer ${session.access_token}` } : undefined })
      if (!alive) return
      setLoading(false); setRefresh(false)
      if (res.ok) setReport(await res.json() as Generated)
      else setError(`Não foi possível carregar (${res.status}).`)
    })()
    return () => { alive = false }
  }, [kind, tick, currentSite?.id, userProfile?.plan])

  if (userProfile?.plan !== 'admin') return <div className="wr"><div className="wr-empty">Página disponível só para administradores.</div></div>
  return (
    <div className="wr-page">
      <div className="wr wr-admin">
        <div className="wr-admin-tabs" role="tablist" aria-label="Tipo de relatório">
          {REPORT_GOALS.map(g => <button key={g.kind} role="tab" aria-selected={kind === g.kind} className={kind === g.kind ? 'on' : ''} onClick={() => setKind(g.kind)}>{g.title}</button>)}
        </div>
        <div className="wr-regen">
          <span>Consome IA a cada clique</span>
          <button type="button" className="wr-btn danger" disabled={loading} onClick={() => {
            if (!window.confirm('Gerar este relatório de novo? Isso consome créditos de IA e substitui os insights atuais desta semana.')) return
            setRefresh(true); setTick(t => t + 1)
          }}>{loading ? 'Gerando…' : 'Gerar de novo'}</button>
        </div>
      </div>
      {error ? <div className="wr"><div className="wr-empty">{error}</div></div> : (
        <WeeklyReport kind={kind} data={report?.data ?? null} start={report?.weekStart ?? ''} end={report?.weekEnd ?? ''} insights={report?.insights} normalizeSource={normalizeOriginName} />
      )}
    </div>
  )
}
