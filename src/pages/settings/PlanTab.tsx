import { Check, Plus } from 'lucide-react'
import { useBusiness, PLAN_DEFINITIONS, type PlanMetadata } from '../../lib/business-context'
import { formatExpirationDate, formatSubscriptionStatus } from '../../lib/format'

export function PlanTab() {
  const { effectivePlan, subscriptionStatus, subscriptionExpiresAt, totalSitesCount, setNewSiteModalOpen, canAddMoreSites } = useBusiness()
  const sub = formatSubscriptionStatus(subscriptionStatus)
  const exp = formatExpirationDate(subscriptionExpiresAt, effectivePlan.id)
  const unlimited = effectivePlan.id === 'admin'
  const usage = unlimited ? 12 : Math.min(100, Math.round((totalSitesCount / Math.max(1, effectivePlan.maxSites)) * 100))
  const [price, per] = effectivePlan.priceLabel.split('/')
  const pillClass = sub.badgeClass === 'active' ? 'ok' : sub.badgeClass === 'trial' ? 'blue' : 'warn'
  const compare: PlanMetadata[] = [PLAN_DEFINITIONS.essential, PLAN_DEFINITIONS.growth]

  return (
    <>
      <div className="z-pane-h"><h2>Plano e assinatura</h2><p>Seu plano, quanto dele você está usando e as opções para crescer.</p></div>
      <div className="z-plan-hero">
        <div className="z-plan-in">
          <div className="z-plan-l">
            <div className="z-row-8"><span className="z-pill pink">Seu plano</span><span className={`z-pill ${pillClass}`}><span className="z-d" />{sub.label}</span></div>
            <h3 className="z-plan-name">{effectivePlan.name}</h3>
            <div className="z-price">{price}{per && <small> /{per}</small>}</div>
            <p className="z-sub">{exp.includes('/') ? `Próxima renovação em ${exp}.` : exp}</p>
            <div className="z-acts">
              <button type="button" className="z-btn pri" onClick={() => setNewSiteModalOpen(true)}><Plus size={16} />Adicionar site</button>
              <a className="z-btn sec" href="mailto:suporte@analizi.com.br?subject=Mudan%C3%A7a%20de%20plano">Falar sobre mudança de plano</a>
            </div>
          </div>
          <div className="z-meters">
            <div className="z-meter">
              <div className="z-ml"><b>Sites</b><span>{totalSitesCount} de {unlimited ? 'ilimitados' : effectivePlan.maxSites}</span></div>
              <div className="z-bar"><i style={{ width: `${usage}%` }} /></div>
              <p className="z-sub" style={{ marginTop: 6 }}>{unlimited ? 'Seu plano não tem limite de sites.' : canAddMoreSites ? `Você ainda pode adicionar ${effectivePlan.maxSites - totalSitesCount} ${effectivePlan.maxSites - totalSitesCount === 1 ? 'site' : 'sites'}.` : 'Você está usando todos os sites do plano.'}</p>
            </div>
            <div className="z-meter">
              <div className="z-ml"><b>Recursos</b><span>{effectivePlan.allFeaturesUnlocked ? 'Todos liberados' : 'Essenciais'}</span></div>
              <div className="z-bar"><i className="green" style={{ width: effectivePlan.allFeaturesUnlocked ? '100%' : '70%' }} /></div>
            </div>
          </div>
        </div>
      </div>
      {!unlimited && (
        <div className="z-compare">
          {compare.map((plan) => {
            const current = plan.id === effectivePlan.id
            const [pp, pper] = plan.priceLabel.split('/')
            return (
              <div key={plan.id} className={`z-pcard ${current ? 'cur' : ''}`}>
                <div className="z-row-between"><b>{plan.name}</b>{current && <span className="z-pill pink">Atual</span>}</div>
                <div className="z-pp">{pp}{pper && <small> /{pper}</small>}</div>
                <ul className="z-feat">{plan.features.map((f) => <li key={f}><Check size={15} />{f}</li>)}</ul>
                {!current && <a className="z-btn sec sm" style={{ alignSelf: 'flex-start', marginTop: 6 }} href={`mailto:suporte@analizi.com.br?subject=${encodeURIComponent(`Quero mudar para o ${plan.name}`)}`}>Quero este plano</a>}
              </div>
            )
          })}
        </div>
      )}
      {unlimited && (
        <div className="z-card">
          <h3>Incluído no seu plano</h3>
          <ul className="z-feat">{effectivePlan.features.map((f) => <li key={f}><Check size={15} />{f}</li>)}</ul>
        </div>
      )}
    </>
  )
}
