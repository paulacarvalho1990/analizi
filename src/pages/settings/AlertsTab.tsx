import { useEffect, useState } from 'react'
import { Info, Activity, Mail, TrendingDown } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useBusiness } from '../../lib/business-context'

export function AlertsTab({ onToast }: { onToast: (t: string) => void }) {
  const { currentSite } = useBusiness()
  const storageKey = `analizi-alert-prefs-${currentSite?.id || 'site'}`
  const read = () => {
    try { return { weekly: true, stopped: true, drop: false, mailTo: '', ...JSON.parse(localStorage.getItem(storageKey) || '{}') } as { weekly: boolean; stopped: boolean; drop: boolean; mailTo: string } }
    catch { return { weekly: true, stopped: true, drop: false, mailTo: '' } }
  }
  const [saved, setSaved] = useState(read)
  const [prefs, setPrefs] = useState(read)
  useEffect(() => {
    const load = async () => {
      const base = read()
      if (!base.mailTo && supabase) {
        const { data: { user } } = await supabase.auth.getUser()
        if (user?.email) base.mailTo = user.email
      }
      setSaved(base); setPrefs(base)
    }
    void load()
  }, [storageKey])
  const dirty = JSON.stringify(prefs) !== JSON.stringify(saved)
  const save = () => {
    try { localStorage.setItem(storageKey, JSON.stringify(prefs)) } catch { /* armazenamento indisponível */ }
    setSaved(prefs)
    onToast('Preferências salvas')
  }
  const rows: Array<{ k: 'weekly' | 'stopped' | 'drop'; title: string; text: string; icon: React.ComponentType<{ size?: number }> }> = [
    { k: 'weekly', title: 'Resumo semanal', text: 'Toda segunda às 8h: visitas, contatos e os insights da semana.', icon: Mail },
    { k: 'stopped', title: 'Aviso se o rastreador parar', text: 'Se o site ficar 24 horas sem enviar dados, avisamos para você conferir a instalação.', icon: Activity },
    { k: 'drop', title: 'Aviso de queda nas visitas', text: 'Quando as visitas de um dia ficarem 30% abaixo da média das últimas 4 semanas.', icon: TrendingDown }
  ]

  return (
    <>
      <div className="z-pane-h"><h2>E-mails e alertas</h2><p>O que o Analizi envia para você sem precisar abrir o painel.</p></div>
      <div className="z-note"><Info size={16} /><span>Os envios por e-mail estão chegando em breve. Suas escolhas ficam salvas e passam a valer assim que forem liberados.</span></div>
      <div className="z-stack">
        <div className="z-card">
          {rows.map(({ k, title, text, icon: Icon }) => (
            <div className="z-sw-row" key={k}>
              <span className="z-swi"><Icon size={18} /></span>
              <div className="z-swt"><b id={`z-sw-${k}`}>{title}</b><small>{text}</small></div>
              <button type="button" role="switch" aria-checked={prefs[k]} aria-labelledby={`z-sw-${k}`} className={`z-sw ${prefs[k] ? 'on' : ''}`} onClick={() => setPrefs({ ...prefs, [k]: !prefs[k] })} />
            </div>
          ))}
        </div>
        <div className="z-card">
          <div className="z-fld"><label htmlFor="z-f-mail">Enviar para</label><input id="z-f-mail" value={prefs.mailTo} onChange={(e) => setPrefs({ ...prefs, mailTo: e.target.value })} placeholder="nome@empresa.com.br" /><span className="z-hint">Para mais de um e-mail, separe com vírgula.</span></div>
        </div>
      </div>
      {dirty && (
        <div className="z-savebar"><span>Você tem alterações não salvas.</span><span className="z-row-6"><button type="button" className="z-btn ghost sm" onClick={() => setPrefs(saved)}>Descartar</button><button type="button" className="z-btn pri sm" onClick={save}>Salvar preferências</button></span></div>
      )}
    </>
  )
}
