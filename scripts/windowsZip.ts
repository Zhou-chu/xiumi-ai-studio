import { createWriteStream, readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { finished } from 'node:stream/promises'
import { Zip, ZipDeflate } from 'fflate'

type ZipEntry = { file: string; name: string }
const MAX_ENTRY = 150

function listFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap(entry => entry.isDirectory() ? listFiles(join(dir, entry.name)) : [join(dir, entry.name)])
}

/** Reserve 110 characters of the Windows native extraction path budget for the destination. */
export function planWindowsZip(root: string, name: string) {
  const entries = listFiles(root).map(file => ({ file, name: `${name}/${relative(root, file).split(sep).join('/')}` }))
  const [first] = entries
  if (!first) throw new Error('没有可打包的文件')
  const tooLong = entries.filter(entry => entry.name.length > MAX_ENTRY)
  if (tooLong.length) {
    const examples = tooLong.slice(0, 10).map(entry => `  ${entry.name.length}  ${entry.name}`).join('\n')
    throw new Error(`${tooLong.length} 个 zip 条目超过 ${MAX_ENTRY} 字符，Windows 自带解压会失败：\n${examples}`)
  }
  const longest = entries.reduce((current, entry) => entry.name.length > current.name.length ? entry : current, first)
  return { entries, longest }
}

/** Wait for the output stream, not just the ZIP encoder, to finish. */
export async function writeWindowsZip(destination: string, entries: readonly ZipEntry[]) {
  const output = createWriteStream(destination)
  const completion = finished(output, { cleanup: true })
  try {
    const zip = new Zip((error, chunk, final) => {
      if (error) output.destroy(error)
      else if (final) output.end(chunk)
      else output.write(chunk)
    })
    for (const { file, name } of entries) {
      const zipFile = new ZipDeflate(name, { level: 6 })
      zip.add(zipFile)
      zipFile.push(readFileSync(file), true)
    }
    zip.end()
  } catch (error) {
    output.destroy(error instanceof Error ? error : new Error(String(error)))
  }
  await completion
}
