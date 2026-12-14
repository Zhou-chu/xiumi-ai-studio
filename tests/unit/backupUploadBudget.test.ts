import { expect, it } from 'vitest'
import { backupUploadBudget } from '../../server/backupUploadBudget'

const mib = 1024n ** 2n

it('preserves the existing backup size ceiling when the temporary drive has room', () => {
  expect(backupUploadBudget(40n * 1024n * mib)).toBe(8 * 1024 ** 3)
})

it('reserves space for staging and leaves a free-space margin before accepting an archive', () => {
  expect(backupUploadBudget(320n * mib)).toBe(128 * 1024 ** 2)
})

it.each([0n, -1n, 64n * mib, 64n * mib + 1n])('rejects a restore before opening a file if disk is full: %s', available => {
  expect(backupUploadBudget(available)).toBe(0)
})
