import * as R from '../components/report/kit'
import { AnalyticsData, DeviceRow } from './analytics'

/* ---------- utilitários compartilhados pelas telas de relatório ---------- */
export function weightedExitRate(pages: AnalyticsData['pages'] = []): number | null {
  const valid = pages.filter(item => item.exitRate != null && Number(item.views || 0) > 0);
  const total = valid.reduce((sum, item) => sum + Number(item.views || 0), 0);
  if (!total) return null;
  return valid.reduce((sum, item) => sum + Number(item.exitRate || 0) * Number(item.views || 0), 0) / total;
}
export const DEVICE_LABEL: Record<string, string> = { mobile: 'Celular', desktop: 'Computador', tablet: 'Tablet' };
export const DEVICE_COLOR: Record<string, string> = { mobile: '#3B82F6', desktop: '#7C5CF0', tablet: '#FF8A3D' };
export function deviceKey(raw?: string) { const s = (raw || 'desktop').toLowerCase(); return s === 'mobile' || s === 'tablet' ? s : s === 'desktop' ? 'desktop' : s; }
export function aggregateDevices(devices: DeviceRow[] = []) {
  const map = new Map<string, { key: string, label: string, sessions: number, views: number, users: number, newUsers: number, conversions: number }>();
  devices.forEach(d => {
    const k = deviceKey(d.device);
    const cur = map.get(k) || { key: k, label: DEVICE_LABEL[k] || formatDeviceName(d.device), sessions: 0, views: 0, users: 0, newUsers: 0, conversions: 0 };
    cur.sessions += Number(d.sessions || 0); cur.views += Number(d.views || 0); cur.users += Number(d.users || 0);
    cur.newUsers += Number(d.newUsers || 0); cur.conversions += Number(d.conversions || 0);
    map.set(k, cur);
  });
  return Array.from(map.values()).sort((a, b) => b.sessions - a.sessions);
}
export function bestPeakCell(peakHours: R.PeakCell[] = []) {
  if (!peakHours.length) return null;
  return [...peakHours].sort((a, b) => Number(b.views || b.sessions || 0) - Number(a.views || a.sessions || 0))[0];
}
/** média de visualizações por dia da semana (só faz sentido agrupando por dia) */
export function weekdayPattern(daily: AnalyticsData['daily'] = []) {
  if (daily.length < 7) return null;
  const sums = Array(7).fill(0), counts = Array(7).fill(0);
  daily.forEach(d => { const w = R.weekdayOf(d.date); sums[w] += Number(d.pageViews || 0); counts[w] += 1; });
  const avg = sums.map((s, i) => (counts[i] ? s / counts[i] : 0));
  const best = avg.indexOf(Math.max(...avg));
  const weekdays = (avg[1] + avg[2] + avg[3] + avg[4] + avg[5]) / 5;
  const weekend = (avg[0] + avg[6]) / 2;
  return { best, weekendDiff: weekdays > 0 ? Math.round(((weekend - weekdays) / weekdays) * 100) : 0 };
}
export function isSearchSource(name: string) { return /google|bing|yahoo|duckduckgo/i.test(name); }

/** campanha válida: ignora vazio e os marcadores "(not set)" / "(none)" do GA4 */
export function hasCampaign(campaign?: string) {
  const c = (campaign || '').trim().toLowerCase();
  return c.length > 0 && c !== '(not set)' && c !== '(none)' && c !== 'not set';
}
/** tráfego pago: mídia de anúncio ou link com campanha UTM */
export function isPaidTraffic(item: { source?: string, medium?: string, campaign?: string }) {
  return /cpc|ppc|paid|ads|adwords|sponsored/i.test(item.medium || '') || /ads$|adwords/i.test(item.source || '') || hasCampaign(item.campaign);
}

export const COUNTRY_NAMES: Record<string, string> = {
  BR: 'Brasil',
  US: 'Estados Unidos',
  PT: 'Portugal',
  AR: 'Argentina',
  UY: 'Uruguai',
  PY: 'Paraguai',
  CL: 'Chile',
  CO: 'Colômbia',
  MX: 'México',
  PE: 'Peru',
  ES: 'Espanha',
  FR: 'França',
  DE: 'Alemanha',
  IT: 'Itália',
  GB: 'Reino Unido',
  CA: 'Canadá',
  JP: 'Japão',
  AU: 'Austrália',
  AO: 'Angola',
  MZ: 'Moçambique',
  CH: 'Suíça',
  NL: 'Países Baixos',
  IE: 'Irlanda'
}

export function formatCountryName(code?: string): string {
  if (!code) return 'Não identificado'
  const clean = code.trim().toUpperCase()
  if (COUNTRY_NAMES[clean]) return `${COUNTRY_NAMES[clean]} (${clean})`
  return clean
}

export function formatDeviceName(raw?: string): string {
  if (!raw) return 'Desktop'
  const s = raw.trim().toLowerCase()
  if (s === 'mobile') return 'Mobile (Celular)'
  if (s === 'tablet') return 'Tablet'
  if (s === 'desktop') return 'Desktop (Computador)'
  return raw.charAt(0).toUpperCase() + raw.slice(1)
}

export function formatMediumName(raw?: string): string {
  if (!raw) return 'direto'
  const s = raw.trim().toLowerCase()
  if (s === '' || s === 'none' || s === '(none)' || s === 'null') return 'direto'
  return s
}

export function isLeadClick(item: { intent?: string, isContactLead?: number, label: string, destination?: string }): boolean {
  if (item.isContactLead === 1) return true;
  if (item.intent && item.intent !== 'geral' && item.intent !== 'outro' && item.intent !== 'download' && item.intent !== 'link_externo') return true;
  const href = item.destination || '';
  if (/(?:wa\.me|api\.whatsapp\.com|web\.whatsapp\.com|^tel:|^mailto:)/i.test(href)) return true;
  const label = item.label || '';
  return /\b(fale\s*(com|conosco)|entre\s*em\s*contato|contato|whats(?:app)?|agend[ea]|marc[ae]\s*(uma\s*)?(consulta|reuni[aã]o)|solicite|pedir|pe[cç]a\s*(um\s*)?or[cç]amento|or[cç]amento|quero\s*(saber|agendar|falar|receber)|ligue|telefone|enviar\s*(mensagem|formul[aá]rio)|tirar\s*d[uú]vidas|falar\s*com\s*(um\s*)?(especialista|consultor)|come[cç]ar\s*agora|teste\s*(gr[aá]tis)?|cadastre-se|inscreva-se)\b/i.test(label);
}

export function isDownloadClick(item: { intent?: string, destination?: string }): boolean {
  return item.intent === 'download' || /\.(pdf|xlsx?|docx?|pptx?|csv|zip|rar|tar|gz|mp3|mp4|dmg|exe|apk)(\?.*)?$/i.test(item.destination || '');
}

export function isOutboundClick(item: { intent?: string }): boolean {
  return item.intent === 'link_externo';
}

export function conversionTypeLabel(type: string): string {
  const labels: Record<string, string> = {
    whatsapp: 'WhatsApp',
    cadastro: 'Cadastro',
    contato: 'Formulário de contato',
    agendamento: 'Agendamento',
    orcamento: 'Orçamento',
    newsletter: 'Newsletter',
    download: 'Download',
    checkout: 'Finalizar compra',
    pagamento: 'Pagamento',
    assinatura: 'Assinatura',
    compra: 'Compra',
    telefone: 'Ligação',
    carrinho: 'Adição ao carrinho',
    carrinho_visita: 'Visita ao carrinho',
    reserva: 'Reserva',
  };
  return labels[type] || 'Outro contato ou intenção';
}

export function formatExpirationDate(iso?: string | null, planId?: string): string {
  if (planId === 'admin') {
    if (!iso || iso.startsWith('2099')) return 'Vitalício · Sem expiração (Plano Admin)'
  }
  if (!iso) return 'Renovação automática mensal'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return 'Renovação automática mensal'
  if (d.getUTCFullYear() >= 2090) return 'Vitalício · Sem expiração (Plano Admin)'
  return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(d)
}

export function formatSubscriptionStatus(status?: string): { label: string; badgeClass: string } {
  switch (status) {
    case 'trialing':
      return { label: 'Período de teste', badgeClass: 'trial' }
    case 'past_due':
      return { label: 'Pagamento pendente', badgeClass: 'warning' }
    case 'canceled':
      return { label: 'Cancelada', badgeClass: 'danger' }
    default:
      return { label: 'Ativa', badgeClass: 'active' }
  }
}

export function relativeTime(iso?: string | null) {
  if (!iso) return '—'
  const diff = Date.now() - new Date(iso).getTime()
  if (Number.isNaN(diff)) return '—'
  const min = Math.round(diff / 60000)
  if (min < 1) return 'agora'
  if (min < 60) return `há ${min} min`
  const h = Math.round(min / 60)
  if (h < 24) return `há ${h} h`
  const d = Math.round(h / 24)
  return `há ${d} ${d === 1 ? 'dia' : 'dias'}`
}
