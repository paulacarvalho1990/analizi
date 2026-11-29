export function isoDate(value: Date) { return value.toISOString().slice(0, 10) }
export function isoDateInTimeZone(value: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(value)
  const values = Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]))
  return `${values.year}-${values.month}-${values.day}`
}
export function shiftDate(value: string, days: number) { const date = new Date(`${value}T00:00:00.000Z`); date.setUTCDate(date.getUTCDate() + days); return isoDate(date) }
export function monthStart(value: string) { return `${value.slice(0, 7)}-01` }
export function shiftMonths(value: string, months: number) {
  const date = new Date(`${monthStart(value)}T00:00:00.000Z`)
  date.setUTCMonth(date.getUTCMonth() + months)
  return isoDate(date)
}
export function validDate(value: string | null) { return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))) }

export const ANALYTICS_TIMEZONE = 'America/Sao_Paulo'
