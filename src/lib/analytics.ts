import { isSiteType, type SiteType } from './siteTypes'
import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { useBusiness } from './business-context'

// Protótipo da página Resultados por tipo de site: só em desenvolvimento, com ?prototipo=<tipo>.
export const PROTOTYPE_TYPE: SiteType | null = (() => { if (!import.meta.env.DEV) return null; const v = new URLSearchParams(window.location.search).get('prototipo'); return isSiteType(v) ? v : null })()
export interface AnalyticsTotals { pageViews?: number, users?: number, newUsers?: number, sessions?: number, contacts?: number, whatsappContacts?: number, signUps?: number, formSubmits?: number, logins?: number, attentionSeconds?: number, contactSessions?: number }
export interface LocationRow { country: string, region: string, city: string, views: number, users: number, sessions: number, conversions: number }
export interface DeviceRow { device: string, browser: string, sessions: number, users: number, newUsers: number, views: number, conversions: number }
export interface SourceMediumResultRow {
  source: string,
  medium: string,
  campaign: string,
  device?: string,
  browser?: string,
  page?: string,
  sessions: number,
  pageViews?: number,
  views?: number,
  users: number,
  newUsers?: number,
  generalClicks: number,
  contactClicks: number,
  whatsappClicks: number,
  conversions?: number,
  signUps?: number,
  logins?: number,
}
export interface AnalyticsData {
  totals: AnalyticsTotals,
  previousTotals?: AnalyticsTotals,
  sources: Array<{ name: string, value: string | number }>,
  pages: Array<{ path: string, views: string | number, title?: string, attentionSeconds?: number, exitRate?: number, loadTimeMs?: number }>,
  daily: Array<{ date: string, pageViews: number, users: number, contacts: number, sessions?: number }>,
  sourcePages?: Array<{ source: string, path: string, views: number, users: number }>,
  locations?: LocationRow[],
  devices?: DeviceRow[],
  sourceMediumResults?: SourceMediumResultRow[],
  pageConversionResults?: Array<{ path: string, sessions: number, whatsappClicks: number, signUps: number, contactSessions: number }>,
  conversionEvents?: Array<{ date: string, type: string, name: string, stage: 'confirmada' | 'intencao', path: string, conversions: number, sessions: number }>,
  contactDetails?: Array<{ date: string, type: string, path: string, contacts: number }>,
  clickDetails?: Array<{ date: string, path: string, label: string, buttonId?: string, destination?: string, intent?: string, isContactLead?: number, clicks: number, sessions: number }>,
  filterPages?: Array<{ path: string }>,
  filterSources?: Array<{ source: string }>,
  filterMediums?: Array<{ medium: string }>,
  filterCampaigns?: Array<{ campaign: string }>,
  filterDevices?: Array<{ device: string }>,
  filterBrowsers?: Array<{ browser: string }>,
  peakHours?: Array<{ dayOfWeek: number, hourOfDay: number, sessions: number, views: number, contacts: number }>,
  periodDays?: number,
  sourceKind?: string,
  dataSource?: 'd1' | 'ga4' | string,
  granularity?: 'daily' | 'monthly' | 'mixed' | string,
  lastSyncedAt?: string | null,
  syncStatus?: string | null,
  lastSyncError?: string | null
}
export interface AnalyticsFilter {
  start: string,
  end: string,
  group: 'day' | 'week' | 'month' | 'quarter' | 'semester' | 'year',
  page: string,
  source: string,
  medium?: string,
  campaign?: string,
  device?: string,
  browser?: string
}

export function dateString(date: Date) { return date.toISOString().slice(0, 10) }
export function shiftDays(base: string, offset: number) { const d = new Date(`${base}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + offset); return dateString(d) }
export function shiftMonths(base: string, offset: number) { const d = new Date(`${base.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + offset); return dateString(d) }
export function comparison(current?: number, previous?: number) { const now = Number(current || 0); const before = Number(previous || 0); if (!before) return { variation: now ? 'novo no período' : 'sem dados', good: true }; const percent = Math.round(Math.abs(((now - before) / before) * 100)); return { variation: `${percent}%`, good: now >= before } }
export function readAnalyticsFilter(): AnalyticsFilter {
  const params = new URLSearchParams(window.location.search);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const valid = (value: string | null) => Boolean(value && value.length === 10 && value[4] === '-' && value[7] === '-' && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)));
  // Os relatórios vão até ontem (D-1): os dados são consolidados uma vez por dia, à meia-noite.
  const yesterday = shiftDays(today, -1);
  let end = valid(params.get('end')) ? params.get('end')! : yesterday;
  if (end > yesterday) end = yesterday;
  let start = valid(params.get('start')) ? params.get('start')! : shiftDays(end, -6);
  if (start > end) start = end;
  if (start < shiftDays(end, -729)) start = shiftDays(end, -729);
  const requestedGroup = params.get('group');
  const group = requestedGroup === 'week' || requestedGroup === 'month' || requestedGroup === 'quarter' || requestedGroup === 'semester' || requestedGroup === 'year' ? requestedGroup : 'day';
  const effectiveGroup = start < shiftMonths(today, -5) && (group === 'day' || group === 'week') ? 'month' : group;
  return {
    start,
    end,
    group: effectiveGroup,
    page: params.get('page') || '',
    source: params.get('source') || '',
    medium: params.get('medium') || '',
    campaign: params.get('campaign') || '',
    device: params.get('device') || '',
    browser: params.get('browser') || ''
  };
}
export function selectedDays() { const filter = readAnalyticsFilter(); return Math.floor((Date.parse(`${filter.end}T00:00:00Z`) - Date.parse(`${filter.start}T00:00:00Z`)) / 86_400_000) + 1 }

export function useAnalytics() {
  const { currentSite } = useBusiness();
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [filter, setFilter] = useState<AnalyticsFilter>(readAnalyticsFilter);
  useEffect(() => {
    const onPop = () => setFilter(readAnalyticsFilter());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  useEffect(() => {
    const load = async () => {
      if (!currentSite) {
        setData(null);
        return;
      }
      const source = supabase ? await supabase.from('data_sources').select('kind,status').eq('site_id', currentSite.id) : null;
      const ga4Connected = GA4_ENABLED && currentSite.analytics_source === 'ga4' && (source?.data?.some(item => item.kind === 'ga4' && item.status === 'connected') || false);
      const activeSource = ga4Connected ? 'ga4' : 'tracker';

      // Um site conectado somente ao GA4 não precisa, nem deve depender, de
      // um identificador do Rastreador Analizi para abrir os painéis.
      if (activeSource === 'tracker' && !currentSite.tracker_site_id) {
        setData(null);
        return;
      }
      const query = new URLSearchParams({ start: filter.start, end: filter.end, group: filter.group });
      if (filter.page) query.set('page', filter.page);
      if (filter.source) query.set('source', filter.source);
      if (filter.medium) query.set('medium', filter.medium);
      if (filter.campaign) query.set('campaign', filter.campaign);
      if (filter.device) query.set('device', filter.device);
      if (filter.browser) query.set('browser', filter.browser);
      try {
        if (ga4Connected) query.set('siteId', currentSite.id);
        const { data: { session } } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
        const response = await fetch(ga4Connected
          ? `https://analizi.carvalhopaula1990.workers.dev/v1/ga4/analytics?${query}`
          : `https://analizi.carvalhopaula1990.workers.dev/v1/analytics/${currentSite.tracker_site_id}?${query}`, {
          headers: session?.access_token ? { authorization: `Bearer ${session.access_token}` } : undefined
        });
        if (response.ok) {
          const payload = await response.json() as AnalyticsData;
          // Não use a primeira fonte retornada pelo banco: quando as duas
          // conexões existem, sua ordem não é garantida. O selo e todos os
          // painéis devem refletir a fonte que o usuário selecionou.
          setData({ ...payload, sourceKind: activeSource });
          if (activeSource === 'tracker' && supabase && currentSite.id && payload?.totals && (Number(payload.totals.pageViews || 0) > 0 || Number(payload.totals.users || 0) > 0)) {
            void supabase.from('data_sources').update({
              status: 'connected',
              last_synced_at: new Date().toISOString()
            }).eq('site_id', currentSite.id).eq('status', 'pending');
          }
        } else {
          setData(null);
        }
      } catch {
        setData(null);
      }
    };
    void load();
  }, [filter, currentSite]);
  return data;
}

// Integração GA4 temporariamente desativada (EM BREVE).
export const GA4_ENABLED = false;
