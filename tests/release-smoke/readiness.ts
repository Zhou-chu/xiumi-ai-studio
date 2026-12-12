import { realpath } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

interface Expected {
  port: number
  dataDir: string
  version: string
  signal: AbortSignal
}

export async function awaitPortableReadiness({ port, dataDir, version, signal }: Expected) {
  const origin = `http://127.0.0.1:${port}`
  const localPath = (path: string) => process.platform === 'win32' ? path.toLowerCase() : path
  while (!signal.aborted) {
    const response = await fetch(origin + '/api/app/info', {
      redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(400)]),
    }).catch(() => null)
    if (response?.ok) {
      const info = await response.json().catch(() => null)
      if (info?.app !== 'xiumi-ai-studio' || info.port !== port || info.version !== version ||
          typeof info.dataDir !== 'string' || !Number.isSafeInteger(info.pid) || info.pid < 1 ||
          localPath(resolve(info.dataDir)) !== localPath(resolve(dataDir)) ||
          localPath(await realpath(info.dataDir)) !== localPath(await realpath(dataDir))) {
        throw new Error('Loopback listener does not identify the unpacked app, version and isolated data directory')
      }
      signal.throwIfAborted()
      return
    }
    // A different or not-yet-ready listener is not evidence of readiness.
    await delay(100, undefined, { signal }).catch(() => signal.throwIfAborted())
  }
  signal.throwIfAborted()
}
