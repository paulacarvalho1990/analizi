import { useEffect, useState } from 'react'
import { Check, Info, UserPlus, Search, Minus, UserMinus } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useBusiness } from '../../lib/business-context'

export interface SiteMember {
  user_id: string
  role: 'owner' | 'admin' | 'viewer'
  creator_role?: string | null
  created_at: string
  full_name: string
  email: string
}

export interface SiteInvitation {
  id: string
  email: string
  role: 'admin' | 'viewer'
  status: string
  created_at?: string
  expires_at?: string
}

export const ROLE_DESCRIPTIONS: Record<'owner' | 'admin' | 'viewer', { label: string; badgeClass: string; permissions: string }> = {
  owner: {
    label: 'Proprietário(a)',
    badgeClass: 'owner',
    permissions: 'Acesso total · Gerencia plano, sites, integrações e equipe'
  },
  admin: {
    label: 'Administrador(a)',
    badgeClass: 'admin',
    permissions: 'Acesso total · Visualiza painéis, edita configurações e gerencia equipe'
  },
  viewer: {
    label: 'Visualizador(a)',
    badgeClass: 'viewer',
    permissions: 'Somente leitura · Visualiza relatórios, métricas, páginas e insights'
  }
}

export const ROLE_LABEL: Record<'owner' | 'admin' | 'viewer', string> = { owner: 'Proprietário', admin: 'Administrador', viewer: 'Visualizador' }
export const PERMISSIONS: Array<[string, boolean, boolean, boolean]> = [
  ['Ver relatórios, mapa de calor e insights', true, true, true],
  ['Mudar os dados do site e a coleta', true, true, false],
  ['Convidar e remover pessoas', true, true, false],
  ['Mudar plano e assinatura', true, false, false]
]

export function PeopleTab({ onToast }: { onToast: (t: string) => void }) {
  const { currentBusiness, currentSite } = useBusiness()
  const businessId = currentBusiness?.id || ''
  const siteName = currentSite?.name || currentBusiness?.name || 'este site'
  const [currentUserId, setCurrentUserId] = useState('')
  const [members, setMembers] = useState<SiteMember[]>([])
  const [invites, setInvites] = useState<SiteInvitation[]>([])
  const [loading, setLoading] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [modal, setModal] = useState<null | { kind: 'invite' } | { kind: 'remove-member'; member: SiteMember } | { kind: 'remove-invite'; invite: SiteInvitation }>(null)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<'viewer' | 'admin'>('viewer')
  const [formError, setFormError] = useState('')
  const [sending, setSending] = useState(false)

  const load = async () => {
    if (!supabase || !businessId) return
    setLoading(true)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (user) setCurrentUserId(user.id)
      const { data: memberRows } = await supabase.from('business_members').select('user_id, role, creator_role, created_at').eq('business_id', businessId).order('created_at', { ascending: true })
      if (memberRows && memberRows.length > 0) {
        const { data: profileRows } = await supabase.from('profiles').select('id, full_name, email').in('id', memberRows.map((m) => m.user_id))
        const profileMap = new Map((profileRows || []).map((p) => [p.id, { full_name: p.full_name || '', email: p.email || '' }]))
        setMembers(memberRows.map((m) => {
          const prof = profileMap.get(m.user_id)
          const isSelf = user && m.user_id === user.id
          return {
            user_id: m.user_id,
            role: (m.role as 'owner' | 'admin' | 'viewer') || 'viewer',
            creator_role: m.creator_role,
            created_at: m.created_at,
            full_name: prof?.full_name || (isSelf ? user.user_metadata?.full_name || 'Você' : 'Membro da equipe'),
            email: prof?.email || (isSelf ? user.email || '' : '')
          }
        }))
      } else setMembers([])
      const { data: inviteRows } = await supabase.from('business_invitations').select('id, email, role, status, created_at, expires_at').eq('business_id', businessId).order('created_at', { ascending: false })
      setInvites((inviteRows || []).filter((inv) => inv.status !== 'accepted').map((inv) => ({ id: inv.id, email: inv.email, role: (inv.role as 'admin' | 'viewer') || 'viewer', status: inv.status, created_at: inv.created_at, expires_at: inv.expires_at })))
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { void load() }, [businessId])

  const changeMemberRole = async (member: SiteMember, next: 'owner' | 'admin' | 'viewer') => {
    if (!supabase || !businessId) return
    if (member.role === 'owner' && next !== 'owner' && members.filter((m) => m.role === 'owner').length <= 1) { onToast('O site precisa ter pelo menos um proprietário.'); return }
    setBusyId(member.user_id)
    const { error } = await supabase.from('business_members').update({ role: next }).eq('business_id', businessId).eq('user_id', member.user_id)
    if (error) onToast(error.message || 'Não foi possível mudar o nível de acesso.')
    else { setMembers((prev) => prev.map((m) => m.user_id === member.user_id ? { ...m, role: next } : m)); onToast(`${member.full_name || member.email} agora é ${ROLE_LABEL[next]}`) }
    setBusyId(null)
  }
  const changeInviteRole = async (inv: SiteInvitation, next: 'admin' | 'viewer') => {
    if (!supabase) return
    setBusyId(inv.id)
    const { error } = await supabase.from('business_invitations').update({ role: next }).eq('id', inv.id)
    if (error) onToast(error.message || 'Não foi possível mudar o convite.')
    else { setInvites((prev) => prev.map((i) => i.id === inv.id ? { ...i, role: next } : i)); onToast('Nível de acesso do convite atualizado') }
    setBusyId(null)
  }
  const confirmRemove = async () => {
    if (!supabase || !modal || modal.kind === 'invite') return
    if (modal.kind === 'remove-member') {
      const member = modal.member
      if (member.role === 'owner' && members.filter((m) => m.role === 'owner').length <= 1) { onToast('O site precisa ter pelo menos um proprietário.'); setModal(null); return }
      setBusyId(member.user_id)
      const { error } = await supabase.from('business_members').delete().eq('business_id', businessId).eq('user_id', member.user_id)
      if (error) onToast(error.message || 'Não foi possível remover o acesso.')
      else { setMembers((prev) => prev.filter((m) => m.user_id !== member.user_id)); onToast('Acesso removido') }
    } else {
      const inv = modal.invite
      setBusyId(inv.id)
      const { error } = await supabase.from('business_invitations').delete().eq('id', inv.id)
      if (error) onToast(error.message || 'Não foi possível cancelar o convite.')
      else { setInvites((prev) => prev.filter((i) => i.id !== inv.id)); onToast('Convite cancelado') }
    }
    setBusyId(null)
    setModal(null)
  }
  const sendInvite = async () => {
    setFormError('')
    const address = email.trim().toLowerCase()
    if (!/^\S+@\S+\.\S+$/.test(address)) { setFormError('Digite um e-mail válido, como nome@empresa.com.br.'); return }
    if (!supabase || !businessId) { setFormError('Não foi possível identificar o site selecionado.'); return }
    setSending(true)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      const { data: existingProfile } = await supabase.from('profiles').select('id, full_name, email').eq('email', address).maybeSingle()
      if (existingProfile?.id) {
        const alreadyMember = 'Esta pessoa já tem acesso a este site. Para mudar o nível, use a lista da equipe.'
        const { data: currentMember, error: memberError } = await supabase.from('business_members').select('user_id').eq('business_id', businessId).eq('user_id', existingProfile.id).maybeSingle()
        if (memberError) { setFormError('Não foi possível conferir a equipe agora. Tente de novo.'); return }
        if (currentMember) { setFormError(alreadyMember); return }
        const { error } = await supabase.from('business_members').insert({ business_id: businessId, user_id: existingProfile.id, role })
        if (error) { setFormError(error.code === '23505' ? alreadyMember : error.message); return }
        // O acesso já foi dado: um convite anterior para este e-mail perde a função.
        await supabase.from('business_invitations').delete().eq('business_id', businessId).eq('email', address)
        onToast(`${existingProfile.full_name || address} já usa o Analizi e recebeu acesso na hora`)
        await load()
      } else {
        const { error } = await supabase.from('business_invitations').upsert({ business_id: businessId, email: address, role, invited_by: user?.id, status: 'pending' }, { onConflict: 'business_id,email' })
        if (error) { setFormError(error.message); return }
        onToast(`Convite enviado para ${address}`)
        await load()
      }
      setModal(null)
      setEmail('')
    } finally {
      setSending(false)
    }
  }

  const q = query.trim().toLowerCase()
  const shownMembers = members.filter((m) => !q || `${m.full_name} ${m.email}`.toLowerCase().includes(q))
  const shownInvites = invites.filter((i) => !q || i.email.toLowerCase().includes(q))
  const totalPeople = members.length + invites.length
  const avatarColors = ['c1', 'c2', 'c3']
  const fmtDate = (iso?: string) => iso ? new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(iso)) : '—'

  return (
    <>
      <div className="z-pane-h z-pane-h-row">
        <div><h2>Pessoas com acesso</h2><p>Quem pode ver os dados de {siteName}. Cada pessoa entra com a própria conta Google.</p></div>
        <button type="button" className="z-btn pri" onClick={() => { setModal({ kind: 'invite' }); setFormError(''); setEmail(''); setRole('viewer') }}><UserPlus size={16} />Convidar pessoa</button>
      </div>
      <div className="z-tbl-w">
        <div className="z-tbl-top">
          <b>{totalPeople} {totalPeople === 1 ? 'pessoa' : 'pessoas'}</b>
          <label className="z-search"><Search size={16} /><input aria-label="Buscar pessoa" placeholder="Buscar por nome ou e-mail" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
        </div>
        <table className="z-tbl">
          <thead><tr><th scope="col">Pessoa</th><th scope="col">Nível de acesso</th><th scope="col">Desde</th><th scope="col"><span className="z-sr">Ações</span></th></tr></thead>
          <tbody>
            {loading && !members.length && <tr><td colSpan={4} className="z-muted-sm">Carregando pessoas…</td></tr>}
            {shownMembers.map((m, i) => {
              const isSelf = m.user_id === currentUserId
              const initials = (m.full_name || m.email || 'U').split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase()
              return (
                <tr key={m.user_id}>
                  <td><div className="z-who"><span className={`z-av ${avatarColors[i % 3]}`}>{initials}</span><div><b>{m.full_name || m.email}{isSelf && <span className="z-pill pink">Você</span>}</b><small>{m.email || 'Acesso pela conta Google'}</small></div></div></td>
                  <td>{isSelf
                    ? <span className="z-role-ro">{ROLE_LABEL[m.role]}</span>
                    : <select aria-label={`Nível de acesso de ${m.full_name || m.email}`} value={m.role} disabled={busyId === m.user_id} onChange={(e) => void changeMemberRole(m, e.target.value as 'owner' | 'admin' | 'viewer')}>
                        <option value="owner">Proprietário</option><option value="admin">Administrador</option><option value="viewer">Visualizador</option>
                      </select>}
                  </td>
                  <td className="z-muted-sm z-nowrap">{fmtDate(m.created_at)}</td>
                  <td className="z-right">{!isSelf && <button type="button" className="z-btn ghost sm" disabled={busyId === m.user_id} onClick={() => setModal({ kind: 'remove-member', member: m })}>Remover</button>}</td>
                </tr>
              )
            })}
            {shownInvites.map((inv) => {
              const revoked = inv.status === 'revoked'
              const expired = inv.status === 'expired' || (!!inv.expires_at && new Date(inv.expires_at).getTime() <= Date.now())
              return (
              <tr key={inv.id} className="pend">
                <td><div className="z-who"><span className="z-av inv">@</span><div><b>{inv.email}<span className="z-pill warn">{revoked ? 'Convite cancelado' : expired ? 'Convite vencido' : 'Convite pendente'}</span></b><small>{revoked || expired ? 'Convide de novo para liberar mais 7 dias' : 'Ainda não entrou no Analizi'}</small></div></div></td>
                <td><select aria-label={`Nível de acesso do convite para ${inv.email}`} value={inv.role} disabled={busyId === inv.id} onChange={(e) => void changeInviteRole(inv, e.target.value as 'admin' | 'viewer')}><option value="admin">Administrador</option><option value="viewer">Visualizador</option></select></td>
                <td className="z-muted-sm z-nowrap">{inv.expires_at && !revoked ? `${expired ? 'Venceu' : 'Vence'} em ${fmtDate(inv.expires_at)}` : `Convidado em ${fmtDate(inv.created_at)}`}</td>
                <td className="z-right"><button type="button" className="z-btn ghost sm" disabled={busyId === inv.id} onClick={() => setModal({ kind: 'remove-invite', invite: inv })}>Cancelar convite</button></td>
              </tr>
              )
            })}
            {!loading && !shownMembers.length && !shownInvites.length && <tr><td colSpan={4} className="z-muted-sm">{q ? 'Ninguém encontrado com essa busca.' : 'Nenhuma pessoa encontrada para este site.'}</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="z-card z-flush">
        <div className="z-flush-h"><h3>O que cada nível pode fazer</h3></div>
        <table className="z-tbl z-ltab">
          <thead><tr><th scope="col">Pode…</th><th scope="col">Proprietário</th><th scope="col">Administrador</th><th scope="col">Visualizador</th></tr></thead>
          <tbody>
            {PERMISSIONS.map(([label, ...flags]) => (
              <tr key={label}><td>{label}</td>{flags.map((f, i) => <td key={i}>{f ? <Check size={18} className="z-yes" aria-label="Sim" /> : <Minus size={18} className="z-no" aria-label="Não" />}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>

      {modal?.kind === 'invite' && (
        <div className="z-ov" onClick={(e) => { if (e.target === e.currentTarget) setModal(null) }}>
          <div className="z-modal" role="dialog" aria-modal="true" aria-labelledby="z-inv-t">
            <span className="z-m-ic"><UserPlus size={22} /></span>
            <div><h2 id="z-inv-t">Convidar pessoa</h2><p className="z-mlead">Ela vai ver os dados de {siteName} depois de entrar com a conta Google deste e-mail.</p></div>
            <div className="z-fld"><label htmlFor="z-inv-mail">E-mail</label><input id="z-inv-mail" type="email" autoFocus placeholder="nome@empresa.com.br" value={email} onChange={(e) => { setEmail(e.target.value); setFormError('') }} onKeyDown={(e) => { if (e.key === 'Enter') void sendInvite() }} />{formError && <span className="z-err">{formError}</span>}</div>
            <div className="z-fld">
              <span className="z-lbl" id="z-inv-r">Nível de acesso</span>
              <div className="z-stack-8" role="radiogroup" aria-labelledby="z-inv-r">
                {([['viewer', 'Visualizador', 'Vê relatórios, mapa de calor e insights. Não muda nada.'], ['admin', 'Administrador', 'Também muda os dados do site, a coleta e convida pessoas.']] as const).map(([id, label, hint]) => (
                  <button key={id} type="button" role="radio" aria-checked={role === id} className={`z-opt ${role === id ? 'on' : ''}`} onClick={() => setRole(id)}><span><b>{label}</b><small>{hint}</small></span><span className="z-radio" /></button>
                ))}
              </div>
            </div>
            <div className="z-note"><Info size={16} /><span>Não precisa criar senha. Se a pessoa já usa o Analizi, o acesso é liberado na hora.</span></div>
            <div className="z-mfoot"><button type="button" className="z-btn sec" onClick={() => setModal(null)}>Cancelar</button><button type="button" className="z-btn pri" onClick={() => void sendInvite()} disabled={sending}>{sending ? 'Enviando…' : 'Enviar convite'}</button></div>
          </div>
        </div>
      )}
      {(modal?.kind === 'remove-member' || modal?.kind === 'remove-invite') && (
        <div className="z-ov" onClick={(e) => { if (e.target === e.currentTarget) setModal(null) }}>
          <div className="z-modal narrow" role="alertdialog" aria-modal="true" aria-labelledby="z-rm-t">
            <span className="z-m-ic red"><UserMinus size={22} /></span>
            {modal.kind === 'remove-member'
              ? <div><h2 id="z-rm-t">Remover o acesso de {modal.member.full_name || modal.member.email}?</h2><p className="z-mlead">{modal.member.email ? `${modal.member.email} deixa` : 'Essa pessoa deixa'} de ver os dados de {siteName} na hora. Você pode convidar de novo quando quiser.</p></div>
              : <div><h2 id="z-rm-t">Cancelar o convite?</h2><p className="z-mlead">{modal.invite.email} não vai mais conseguir entrar com este convite. Você pode convidar de novo quando quiser.</p></div>}
            <div className="z-mfoot"><button type="button" className="z-btn sec" onClick={() => setModal(null)}>Voltar</button><button type="button" className="z-btn danger" onClick={() => void confirmRemove()} disabled={!!busyId}>{modal.kind === 'remove-member' ? 'Remover acesso' : 'Cancelar convite'}</button></div>
          </div>
        </div>
      )}
    </>
  )
}
