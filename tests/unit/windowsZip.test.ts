import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { planWindowsZip, writeWindowsZip } from '../../scripts/windowsZip'

function withStaging<T>(use: (base: string, folder: string) => T | Promise<T>): Promise<T> {
  const base = mkdtempSync(join(tmpdir(), 'xiumi-release-'))
  const folder = join(base, 'release')
  mkdirSync(folder)
  return Promise.resolve().then(() => use(base, folder)).finally(() => rmSync(base, { recursive: true, force: true }))
}

describe('Windows release ZIP', () => {
  it('includes actual staged bytes in a single named directory with portable ZIP separators', () => withStaging(async (base, folder) => {
    mkdirSync(join(folder, 'app'))
    const article = '# 示例文章\n\n出发前的记录。'
    writeFileSync(join(folder, '使用说明.txt'), article)
    writeFileSync(join(folder, 'app', 'server.cjs'), Buffer.from([0, 1, 255]))
    const { entries, longest } = planWindowsZip(folder, 'XIUMI')
    expect(longest.name).toBe('XIUMI/app/server.cjs')
    const destination = join(base, 'release.zip')
    await writeWindowsZip(destination, entries)
    const extracted = unzipSync(readFileSync(destination))
    expect(Object.keys(extracted).sort()).toEqual(['XIUMI/app/server.cjs', 'XIUMI/使用说明.txt'].sort())
    expect(strFromU8(extracted['XIUMI/使用说明.txt']!)).toBe(article)
    expect(Array.from(extracted['XIUMI/app/server.cjs']!)).toEqual([0, 1, 255])
  }))

  it('reports empty staging instead of packaging an empty release', () => withStaging((_base, folder) => {
    mkdirSync(join(folder, 'app'))
    expect(() => planWindowsZip(folder, 'XIUMI')).toThrow('没有可打包的文件')
  }))

  it('allows the exact extraction budget and reports staged names that exceed it', () => withStaging((_base, folder) => {
    const exact = 'a'.repeat(144)
    const tooLong = 'b'.repeat(145)
    writeFileSync(join(folder, exact), '')
    expect(planWindowsZip(folder, 'XIUMI').longest.name).toHaveLength(150)
    writeFileSync(join(folder, tooLong), '')
    expect(() => planWindowsZip(folder, 'XIUMI')).toThrow(`1 个 zip 条目超过 150 字符`)
    expect(() => planWindowsZip(folder, 'XIUMI')).toThrow(`XIUMI/${tooLong}`)
  }))

  it('rejects the write promise if the configured output directory is missing', () => withStaging(async (base, folder) => {
    writeFileSync(join(folder, '使用说明.txt'), '示例')
    const { entries } = planWindowsZip(folder, 'XIUMI')
    await expect(writeWindowsZip(join(base, 'missing', 'release.zip'), entries)).rejects.toMatchObject({ code: 'ENOENT' })
  }))

  it('rejects cleanly if a planned file disappears before writing', () => withStaging(async (base, folder) => {
    const file = join(folder, '使用说明.txt')
    writeFileSync(file, '示例')
    const { entries } = planWindowsZip(folder, 'XIUMI')
    rmSync(file)
    await expect(writeWindowsZip(join(base, 'release.zip'), entries)).rejects.toMatchObject({ code: 'ENOENT' })
  }))
})
