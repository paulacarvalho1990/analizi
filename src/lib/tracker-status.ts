import { useEffect, useState } from 'react'
import { authHeaders } from './supabase'

export interface TrackerStatus { received: boolean; lastEventAt: string | null }

export function useTrackerStatus(trackerSiteId?: string) {
  const [status, setStatus] = useState<TrackerStatus | null>(null)
  const [checking, setChecking] = useState(false)
  const check = async () => {
    if (!trackerSiteId) { setStatus({ received: false, lastEventAt: null }); return null }
    setChecking(true)
    try {
      const response = await fetch(`https://analizi.carvalhopaula1990.workers.dev/v1/tracker-sites/${trackerSiteId}/status`, { headers: await authHeaders() })
      const data = response.ok ? await response.json() as { received?: boolean; lastEventAt?: string | null } : null
      const next = { received: Boolean(data?.received), lastEventAt: data?.lastEventAt || null }
      setStatus(next)
      return next
    } catch {
      setStatus((current) => current ?? { received: false, lastEventAt: null })
      return null
    } finally {
      setChecking(false)
    }
  }
  useEffect(() => { setStatus(null); void check() }, [trackerSiteId])
  return { status, checking, check }
}
