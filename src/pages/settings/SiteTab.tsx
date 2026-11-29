import { SITE_TYPE_OPTIONS, isSiteType, type SiteType } from '../../lib/siteTypes'
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useBusiness, type BusinessItem, type SiteItem } from '../../lib/business-context'

export const SEGMENT_OPTIONS: Record<'products' | 'services' | 'health', string[]> = {
  products: ['Moda e acessórios', 'Beleza e cosméticos', 'Alimentos e bebidas', 'Casa e decoração', 'Eletrônicos', 'Saúde e bem-estar', 'Pet shop', 'Autopeças e acessórios', 'Livros e papelaria', 'Produtos infantis', 'Outros'],
  services: ['Advocacia', 'Contabilidade', 'Arquitetura e engenharia', 'Construção e reformas', 'Tecnologia', 'Educação', 'Consultoria', 'Fotografia e eventos', 'Beleza e estética', 'Serviços automotivos', 'Outros'],
  health: ['Clínica médica', 'Odontologia', 'Psicologia', 'Fisioterapia', 'Nutrição', 'Dermatologia', 'Exames e diagnóstico', 'Bem-estar e terapias', 'Outros']
}
export const normalizeSegment = (value?: string | null): 'products' | 'services' | 'health' => {
  if (value === 'products' || value === 'Produtos') return 'products'
  if (value === 'health' || value === 'Saúde') return 'health'
  return 'services'
}

export function SiteTab({ onToast }: { onToast: (t: string) => void }) {
  const { currentBusiness, currentSite, refreshBusinesses } = useBusiness()
  const initial = () => ({
    name: currentSite?.name || currentBusiness?.name || '',
    domain: currentSite?.domain || currentBusiness?.website_url || '',
    segment: normalizeSegment(currentBusiness?.segment),
    subsegment: currentBusiness?.subsegment || '',
    detail: currentBusiness?.segment_detail || '',
    siteType: (isSiteType(currentSite?.site_type) ? currentSite.site_type : 'servicos') as SiteType
  })
  const [form, setForm] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { setForm(initial()); setError(null) }, [currentSite?.id, currentBusiness?.id])
  const base = initial()
  const dirty = JSON.stringify(form) !== JSON.stringify(base)
  const update = (patch: Partial<typeof form>) => { setForm({ ...form, ...patch }); setError(null) }

  const save = async () => {
    if (!currentSite || !currentBusiness) return
    if (form.name.trim().length < 2) { setError('Digite o nome do site.'); return }
    if (form.domain.trim().length < 4) { setError('Digite o endereço do site, como meusite.com.br.'); return }
    if (!form.subsegment) { setError('Escolha a área de atuação.'); return }
    if (form.subsegment === 'Outros' && form.detail.trim().length < 2) { setError('Descreva o seu negócio em uma frase.'); return }
    setSaving(true)
    try {
      const domain = form.domain.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '')
      if (supabase) {
        const [{ error: businessError }, { error: siteError }] = await Promise.all([
          supabase.from('businesses').update({ name: form.name.trim(), website_url: domain, segment: form.segment, subsegment: form.subsegment, segment_detail: form.detail.trim() || null }).eq('id', currentBusiness.id),
          supabase.from('sites').update({ name: form.name.trim(), domain, site_type: form.siteType }).eq('id', currentSite.id)
        ])
        if (businessError || siteError) throw new Error(businessError?.message || siteError?.message)
      }
      currentSite.name = form.name.trim()
      currentSite.domain = domain
      currentSite.site_type = form.siteType
      currentBusiness.name = form.name.trim()
      currentBusiness.website_url = domain
      currentBusiness.segment = form.segment
      currentBusiness.subsegment = form.subsegment
      currentBusiness.segment_detail = form.detail.trim() || null
      try {
        const prevB = JSON.parse(localStorage.getItem('analizi-custom-businesses') || '[]') as BusinessItem[]
        localStorage.setItem('analizi-custom-businesses', JSON.stringify(prevB.map((b) => b.id === currentBusiness.id ? { ...b, name: form.name.trim(), website_url: domain, segment: form.segment, subsegment: form.subsegment, segment_detail: form.detail.trim() || null } : b)))
        const prevS = JSON.parse(localStorage.getItem('analizi-custom-sites') || '[]') as SiteItem[]
        localStorage.setItem('analizi-custom-sites', JSON.stringify(prevS.map((s) => s.id === currentSite.id ? { ...s, name: form.name.trim(), domain, site_type: form.siteType } : s)))
      } catch { /* armazenamento indisponível */ }
      await refreshBusinesses()
      setForm({ ...form, domain })
      onToast('Alterações salvas')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar. Tente de novo.')
    } finally {
      setSaving(false)
    }
  }

  const segments: Array<{ id: 'services' | 'products' | 'health'; label: string; hint: string }> = [
    { id: 'services', label: 'Serviços', hint: 'Advocacia, consultoria, estética…' },
    { id: 'products', label: 'Produtos', hint: 'Loja virtual ou catálogo' },
    { id: 'health', label: 'Saúde', hint: 'Clínicas e consultórios' }
  ]

  return (
    <>
      <div className="z-pane-h"><h2>Dados do site</h2><p>Essas informações aparecem nos relatórios e deixam os insights mais específicos para o seu negócio.</p></div>
      <div className="z-stack">
        <div className="z-card">
          <div className="z-card-h"><div><h3>Identificação</h3><p className="z-sub">Como o site aparece no menu, nos relatórios e nos e-mails.</p></div></div>
          <div className="z-fields">
            <div className="z-fld"><label htmlFor="z-f-name">Nome do site</label><input id="z-f-name" value={form.name} onChange={(e) => update({ name: e.target.value })} placeholder="Ex.: Minha Loja" /></div>
            <div className="z-fld"><label htmlFor="z-f-url">Endereço do site</label><div className="z-pref"><span>https://</span><input id="z-f-url" value={form.domain} onChange={(e) => update({ domain: e.target.value })} placeholder="meusite.com.br" /></div></div>
          </div>
        </div>
        <div className="z-card">
          <div className="z-card-h"><div><h3>Seu negócio</h3><p className="z-sub">Usamos isso para comparar seus números com o que é comum no seu segmento.</p></div></div>
          <div className="z-fld" style={{ marginBottom: 18 }}>
            <span className="z-lbl" id="z-seg-l">O que o seu site oferece?</span>
            <div className="z-opts narrow" role="radiogroup" aria-labelledby="z-seg-l">
              {segments.map((s) => (
                <button key={s.id} type="button" role="radio" aria-checked={form.segment === s.id} className={`z-opt ${form.segment === s.id ? 'on' : ''}`} onClick={() => update({ segment: s.id, subsegment: '', detail: '' })}>
                  <span><b>{s.label}</b><small>{s.hint}</small></span><span className="z-radio" />
                </button>
              ))}
            </div>
          </div>
          <div className="z-fields">
            <div className="z-fld"><label htmlFor="z-f-area">Área de atuação</label>
              <select id="z-f-area" value={form.subsegment} onChange={(e) => update({ subsegment: e.target.value })}>
                <option value="" disabled>Escolha uma opção</option>
                {SEGMENT_OPTIONS[form.segment].map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            </div>
            <div className="z-fld"><span className="z-lbl">Fuso horário</span><div className="z-readonly">Horário de Brasília (São Paulo)</div></div>
            <div className="z-fld full"><label htmlFor="z-f-desc">Descreva seu negócio em uma frase <span className="z-opt-t">{form.subsegment === 'Outros' ? '(obrigatório)' : '(opcional)'}</span></label><textarea id="z-f-desc" value={form.detail} onChange={(e) => update({ detail: e.target.value })} placeholder="Ex.: Clínica odontológica especializada em implantes" /><span className="z-hint">Quanto mais específico, melhores as recomendações dos insights.</span></div>
          </div>
        </div>
        <div className="z-card">
          <div className="z-card-h"><div><h3>O que o seu site gera</h3><p className="z-sub">Define quais resultados aparecem na página Resultados. Todos os dados continuam sendo coletados, então você pode mudar quando quiser.</p></div></div>
          <div className="z-opts narrow" role="radiogroup" aria-label="O que o seu site gera">
            {SITE_TYPE_OPTIONS.map(([id, info]) => (
              <button key={id} type="button" role="radio" aria-checked={form.siteType === id} className={`z-opt ${form.siteType === id ? 'on' : ''}`} onClick={() => update({ siteType: id })}>
                <span><b>{info.label}</b><small>{info.hint}</small></span><span className="z-radio" />
              </button>
            ))}
          </div>
        </div>
      </div>
      {error && <p className="z-err" role="alert">{error}</p>}
      {dirty && (
        <div className="z-savebar"><span>Você tem alterações não salvas.</span><span className="z-row-6"><button type="button" className="z-btn ghost sm" onClick={() => { setForm(base); setError(null) }}>Descartar</button><button type="button" className="z-btn pri sm" onClick={() => void save()} disabled={saving}>{saving ? 'Salvando…' : 'Salvar alterações'}</button></span></div>
      )}
    </>
  )
}
