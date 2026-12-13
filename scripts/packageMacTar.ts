const BLOCK = 512

function tarText(bytes: Buffer): string {
  const end = bytes.indexOf(0)
  return bytes.toString('utf8', 0, end === -1 ? bytes.length : end)
}

// POSIX PAX records carry their own byte length, including the record terminator.
function paxPath(data: Buffer): string | undefined {
  let path: string | undefined
  for (let offset = 0; offset < data.length;) {
    let split = offset
    let length = 0
    while (split < data.length && data[split] >= 48 && data[split] <= 57) {
      length = length * 10 + data[split++] - 48
      if (length > data.length - offset) throw new Error('tar PAX 记录长度无效')
    }
    const end = offset + length
    if (split === offset || end <= split + 1 || data[split] !== 32 || data[end - 1] !== 10) {
      throw new Error('tar PAX 记录长度无效')
    }
    const value = data.toString('utf8', split + 1, end - 1)
    if (value.startsWith('path=')) path = value.slice(5)
    offset = end
  }
  return path
}

/** Read requested regular files to memory; other entries are not published. */
export function readTar(tar: Buffer, wanted: readonly string[]): Record<string, Buffer> {
  const remaining = new Set(wanted)
  const entries = new Map<string, Buffer>()
  let longName: string | undefined
  for (let at = 0; at + BLOCK <= tar.length;) {
    const header = tar.subarray(at, at + BLOCK)
    if (header.every(b => b === 0)) break
    const size = tarText(header.subarray(124, 136)).trim() || '0'
    if (!/^[0-7]{1,12}$/.test(size)) throw new Error('tar 条目大小无效')
    const length = Number.parseInt(size, 8)
    const bodyStart = at + BLOCK
    if (length > tar.length - bodyStart) throw new Error('tar 条目数据不完整')
    const type = header[156]
    const prefix = tarText(header.subarray(345, 500))
    const shortName = tarText(header.subarray(0, 100))
    const name = longName ?? (prefix ? `${prefix}/${shortName}` : shortName)
    longName = undefined
    const data = tar.subarray(bodyStart, bodyStart + length)
    if (type === 76) longName = tarText(data) // GNU long filename
    else if (type === 120) longName = paxPath(data)
    else if ((type === 0 || type === 48 || type === 55) && remaining.delete(name)) {
      entries.set(name, Buffer.from(data))
    }
    at = bodyStart + Math.ceil(length / BLOCK) * BLOCK
  }
  if (remaining.size) throw new Error(`tar 包里缺少 ${[...remaining].join('、')}`)
  return Object.fromEntries(entries)
}
