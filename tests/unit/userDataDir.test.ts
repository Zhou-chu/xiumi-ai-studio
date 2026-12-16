// 打包版的默认数据目录：Windows 在 %LOCALAPPDATA%，macOS 在 ~/Library/Application Support（应用包只读）
import { join } from 'node:path'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { expect, it } from 'vitest'
import { defaultUserDataDir } from '../../server/paths'

const none = () => false

it('Windows：%LOCALAPPDATA%\\Xiora AI Studio', () => {
  expect(defaultUserDataDir({ LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' }, 'win32', none)).toBe(join('C:\\Users\\u\\AppData\\Local', 'Xiora AI Studio'))
})

it('macOS：~/Library/Application Support/Xiora AI Studio', () => {
  expect(defaultUserDataDir({ HOME: '/Users/u' }, 'darwin', none)).toBe(join('/Users/u', 'Library', 'Application Support', 'Xiora AI Studio'))
})

it('从改名前的版本升级：只有旧文件夹时沿用 XIUMI AI Studio', () => {
  const local = 'C:\\Users\\u\\AppData\\Local'
  const legacy = join(local, 'XIUMI AI Studio')
  expect(defaultUserDataDir({ LOCALAPPDATA: local }, 'win32', (p) => p === legacy)).toBe(legacy)
  // 新旧都有时用新的
  expect(defaultUserDataDir({ LOCALAPPDATA: local }, 'win32', () => true)).toBe(join(local, 'Xiora AI Studio'))
  const macLegacy = join('/Users/u', 'Library', 'Application Support', 'XIUMI AI Studio')
  expect(defaultUserDataDir({ HOME: '/Users/u' }, 'darwin', (p) => p === macLegacy)).toBe(macLegacy)
})


it('reads existing projects from an actual old data directory without moving them', () => {
  const local = mkdtempSync(join(tmpdir(), 'xiora-upgrade-'))
  try {
    const old = join(local, 'XIUMI AI Studio')
    mkdirSync(join(old, 'projects'), { recursive: true })
    const project = JSON.stringify({ title: '行前交流' })
    writeFileSync(join(old, 'projects', 'article.json'), project)
    const active = defaultUserDataDir({ LOCALAPPDATA: local }, 'win32')
    expect(active).toBe(old)
    expect(readFileSync(join(active, 'projects', 'article.json'), 'utf8')).toBe(project)
    expect(readFileSync(join(old, 'projects', 'article.json'), 'utf8')).toBe(project)
  } finally {
    rmSync(local, { recursive: true, force: true })
  }
})
