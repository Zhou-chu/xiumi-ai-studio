import { describe, expect, it } from 'vitest'
import { readTar } from '../../scripts/packageMacTar'

function entry(name: string, content: string, type = '0', prefix = ''): Buffer {
  const body = Buffer.from(content)
  const header = Buffer.alloc(512)
  header.write(name, 0, 100)
  header.write(body.length.toString(8).padStart(11, '0'), 124, 11, 'ascii')
  header.write(type, 156, 1, 'ascii')
  header.write(prefix, 345, 155)
  return Buffer.concat([header, body, Buffer.alloc((512 - body.length % 512) % 512)])
}

function pax(key: string, value: string): string {
  const field = ` ${key}=${value}\n`
  let size = Buffer.byteLength(field)
  while (size !== Buffer.byteLength(field) + String(size).length) {
    size = Buffer.byteLength(field) + String(size).length
  }
  return String(size) + field
}

describe('macOS package tar runtime entries', () => {
  it('extracts only requested regular files with the ustar prefix or compatibility type', () => {
    const tar = Buffer.concat([
      entry('bin', '', '5', 'runtime'),
      entry('node', 'node binary', '0', 'runtime/bin'),
      entry('LICENSE', 'terms', '7', 'runtime'),
      entry('notes', 'not requested', '0', 'runtime'),
      Buffer.alloc(1024),
    ])
    const files = readTar(tar, ['runtime/bin/node', 'runtime/LICENSE'])
    expect(Object.keys(files)).toEqual(['runtime/bin/node', 'runtime/LICENSE'])
    expect(files['runtime/bin/node']).toEqual(Buffer.from('node binary'))
    expect(files['runtime/LICENSE']).toEqual(Buffer.from('terms'))
  })

  it('uses GNU and UTF-8 PAX names only for their following entries', () => {
    const tar = Buffer.concat([
      entry('long', 'runtime/docs/long license\0', 'L'),
      entry('short', 'license'),
      entry('pax', pax('comment', '来源') + pax('path', 'runtime/许可\n版本.txt'), 'x'),
      entry('short', 'local license'),
      entry('README', 'notes', '0', 'runtime'),
    ])
    const files = readTar(tar, ['runtime/docs/long license', 'runtime/许可\n版本.txt', 'runtime/README'])
    expect(files['runtime/许可\n版本.txt']).toEqual(Buffer.from('local license'))
    expect(files['runtime/docs/long license']).toEqual(Buffer.from('license'))
    expect(files['runtime/README']).toEqual(Buffer.from('notes'))
  })

  it('lists every missing runtime entry so the whole package can be diagnosed at once', () => {
    const tar = entry('README', 'generic docs')
    expect(() => readTar(tar, ['node', 'LICENSE', 'node'])).toThrow('tar 包里缺少 node、LICENSE')
  })

  it('reports an absent or incomplete required file instead of returning a partial runtime', () => {
    expect(() => readTar(entry('LICENSE', 'terms'), ['node'])).toThrow('tar 包里缺少 node')
    expect(() => readTar(entry('node', 'node binary').subarray(0, 516), ['node'])).toThrow('tar 条目数据不完整')
  })
})
