import { type WorkersAI } from '../insights/llm'

export interface D1Statement {
  bind(...values: unknown[]): D1Statement
}

export interface D1Database {
  prepare(query: string): D1Statement
  batch(statements: D1Statement[]): Promise<unknown>
}

export interface AssetFetcher {
  fetch(request: Request): Promise<Response>
}

export interface Env {
  ANALIZI_EVENTS: D1Database
  ASSETS: AssetFetcher
  AI?: WorkersAI
  AI_GATEWAY_ID?: string
  DEEPINFRA_API_KEY?: string
  SUPABASE_URL?: string
  SUPABASE_ANON_KEY?: string
  SUPABASE_SERVICE_ROLE_KEY?: string
  GOOGLE_OAUTH_CLIENT_ID?: string
  GOOGLE_OAUTH_CLIENT_SECRET?: string
  GA4_TOKEN_ENCRYPTION_KEY?: string
}
