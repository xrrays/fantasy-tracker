import { useEffect, useState } from 'react'

export const chatApi = '/api/v1/group-chat'

export type RequestState<T> = { url: string; data?: T; error?: string }

export async function fetchArchive<T>(url: string, signal?: AbortSignal, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...options, signal })
  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    const detail = typeof payload?.detail === 'string' ? payload.detail : 'Could not load the group chat archive.'
    throw new Error(detail)
  }
  return response.json()
}

export function useArchive<T>(url: string | null) {
  const [result, setResult] = useState<RequestState<T>>()
  useEffect(() => {
    if (!url) return
    const controller = new AbortController()
    fetchArchive<T>(url, controller.signal).then(data => {
      if (!controller.signal.aborted) setResult({ url, data })
    }).catch((error: Error) => {
      if (!controller.signal.aborted) setResult({ url, error: error.message })
    })
    return () => controller.abort()
  }, [url])
  return result?.url === url ? result : undefined
}
