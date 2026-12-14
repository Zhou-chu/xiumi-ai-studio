const fixtureRoutes = new Set([
  '/api/app/info', '/api/app/quit',
  '/api/ai/status', '/api/settings/ai', '/api/settings/ai/test',
  '/api/import', '/api/templates', '/api/themes', '/api/assets', '/api/samples/load',
  '/api/projects/verify-project', '/api/projects/verify-project/versions', '/api/projects/legacy-1', '/api/projects/verify-reused',
  '/api/wechat/draft', '/api/data/backup', '/api/data/restore', '/api/data/migrate/preview', '/api/data/migrate/apply',
])

/** The portable verifier talks only to its own loopback fixture on known routes. */
export function portableApiUrl(origin: string, path: string): URL {
  const match = /^http:\/\/127\.0\.0\.1:(\d{1,5})$/.exec(origin)
  if (!match || match[0] !== origin) throw new Error('验证服务不是预期的回环地址')
  const port = Number(match[1])
  if (port < 1 || port > 65535) throw new Error('验证服务端口无效')
  const known = fixtureRoutes.has(path)
    || /^\/api\/assets\/[\w-]{1,64}\/crop$/.exec(path)?.[0] === path
    || /^\/api\/data\/restore\/[\w-]{1,64}\/apply$/.exec(path)?.[0] === path
  if (!known) throw new Error('未知的打包验证路由')
  const url = new URL('http://127.0.0.1')
  url.port = String(port)
  url.pathname = path
  return url
}

export interface VerificationResult {
  name: string
  ok: boolean
  detail?: string
}

function plainDiagnostic(value: string): string {
  // Preserve the diagnostic as literal text on a single Markdown list line.
  return Array.from(value, character => {
    const code = character.codePointAt(0) ?? 0
    return code < 32 || (code >= 127 && code <= 159) || code === 0x2028 || code === 0x2029 ? ' ' : character
  }).join('').replace(/ +/g, ' ').trim().replace(/[\\<>&`*_[\]]/g, '\\$&')
}

export function verificationReportEntry(result: VerificationResult): string {
  const detail = result.detail ? plainDiagnostic(result.detail) : ''
  return `- ${result.ok ? '✅' : '❌'} ${plainDiagnostic(result.name)}${detail ? `：${detail}` : ''}`
}
