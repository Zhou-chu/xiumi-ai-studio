import { portableApiUrl } from './packageVerificationReport'

export async function portableApiRequest(url: string, path: string, init: RequestInit & { json?: unknown } = {}) {
  const { json, signal, ...request } = init
  const target = portableApiUrl(url, path)
  const headers = new Headers(request.headers)
  if (!headers.has('origin')) headers.set('origin', url)
  let body = request.body
  if (json !== undefined) {
    headers.set('content-type', 'application/json')
    body = JSON.stringify(json)
  }
  // A wedged packaged process must not leave the release check waiting forever.
  const deadline = AbortSignal.timeout(20_000)
  const r = await fetch(target, { ...request, headers, body, redirect: 'error', signal: signal ? AbortSignal.any([signal, deadline]) : deadline })
  const text = await r.text()
  let data: any = text
  try {
    data = JSON.parse(text)
  } catch {
    /* 非 JSON */
  }
  return { status: r.status, data, type: r.headers.get('content-type') ?? '' }
}
export const uploadPortableFixture = (url: string, path: string, field: string, name: string, data: Buffer | string, type: string) => {
  const fd = new FormData()
  fd.append(field, new Blob([typeof data === 'string' ? data : new Uint8Array(data)], { type }), name)
  return portableApiRequest(url, path, { method: 'POST', body: fd })
}
