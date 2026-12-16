import { mkdir, statfs } from 'node:fs/promises'
import type { RequestHandler } from 'express'
import multer from 'multer'

const archiveCeiling = 8n * 1024n ** 3n
const diskMargin = 64n * 1024n ** 2n

/** Preserve the archive limit on roomy drives; reserve space before accepting bytes. */
export function backupUploadBudget(available: bigint): number {
  if (available <= diskMargin) return 0
  const usable = (available - diskMargin) / 2n
  return Number(usable > archiveCeiling ? archiveCeiling : usable)
}

const noSpace = () => Object.assign(new Error('备份恢复需要更多临时磁盘空间，请释放空间后重试。'), { status: 507 })

export function createBackupUpload(tempRoot: string): RequestHandler {
  return (req, res, next) => {
    void (async () => {
      const fs = await mkdir(tempRoot, { recursive: true }).then(() => statfs(tempRoot, { bigint: true })).catch(() => {
        throw noSpace()
      })
      const fileSize = backupUploadBudget(fs.bavail * fs.bsize)
      if (!fileSize) throw noSpace()
      if (req.aborted || res.destroyed) return
      const upload = multer({ dest: tempRoot, limits: { fileSize, files: 1, fields: 0, parts: 2 } })
      upload.single('file')(req, res, (error: unknown) => {
        if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
          next(Object.assign(new Error('备份文件超出当前可用的上传容量，请检查临时磁盘剩余空间。'), { status: 413 }))
        } else next(error)
      })
    })().catch(next)
  }
}
