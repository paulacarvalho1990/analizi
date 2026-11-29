// Abas de Configurações como sub-páginas com URL própria (#93).
export type SettingsTab = 'coleta' | 'site' | 'pessoas' | 'plano' | 'avisos'

export const SETTINGS_TAB_PATHS: Record<SettingsTab, string> = {
  coleta: '/configuracoes/coleta-de-dados',
  site: '/configuracoes/dados-do-site',
  pessoas: '/configuracoes/pessoas',
  plano: '/configuracoes/plano',
  avisos: '/configuracoes/emails-e-alertas'
}

export const SETTINGS_TAB_TITLES: Record<SettingsTab, string> = {
  coleta: 'Coleta de dados',
  site: 'Dados do site',
  pessoas: 'Pessoas com acesso',
  plano: 'Plano e assinatura',
  avisos: 'E-mails e alertas'
}

// Endereços antigos que continuam funcionando e são trocados pelo novo sem criar entrada no histórico.
export const SETTINGS_LEGACY_PATHS: Record<string, SettingsTab> = {
  '/configuracoes': 'coleta',
  '/configuracoes/fontes-de-dados': 'coleta',
  '/configuracoes/negocio': 'pessoas'
}

const normalize = (path: string) => (path.length > 1 ? path.replace(/\/+$/, '') : path)

export function settingsTabFromPath(path: string): SettingsTab | null {
  const p = normalize(path)
  const found = (Object.keys(SETTINGS_TAB_PATHS) as SettingsTab[]).find((t) => SETTINGS_TAB_PATHS[t] === p)
  return found ?? SETTINGS_LEGACY_PATHS[p] ?? null
}

export function isSettingsTabPath(path: string): boolean {
  const p = normalize(path)
  return Object.values(SETTINGS_TAB_PATHS).includes(p)
}

export function isSettingsLegacyPath(path: string): boolean {
  return normalize(path) in SETTINGS_LEGACY_PATHS
}
