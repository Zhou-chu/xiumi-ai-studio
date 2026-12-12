// 测量模块里图片的高宽比（浏览器里加载原图）；量到的结果同时记进缓存，识别模块名称时直接使用。
import { rememberRatios } from '../core/imageRatios'
import { extractSlots } from '../core/slots'
import type { Block } from '../core/types'

/** 测量模块里图片的高宽比：新照片按原比例裁切，细长的花边图不会被当成照片位 */
export async function measureRatios(blocks: Block[], known: Record<string, number> = {}): Promise<Record<string, number>> {
  const srcs = new Set<string>()
  for (const b of blocks) if (b.type === 'html') for (const s of extractSlots(b.props.html)) if (s.kind === 'image' && s.src && !(s.src in known)) srcs.add(s.src)
  const out: Record<string, number> = {}
  await Promise.all(
    [...srcs].slice(0, 120).map(
      (src) =>
        new Promise<void>((resolve) => {
          const img = new Image()
          img.referrerPolicy = 'no-referrer'
          let settled = false
          const finish = (loaded = false) => {
            if (settled) return
            settled = true
            clearTimeout(timer)
            img.onload = null
            img.onerror = null
            // 原图很小的是图标：记为 0，不当作照片位
            if (loaded && img.naturalWidth) out[src] = img.naturalWidth < 300 ? 0 : img.naturalHeight / img.naturalWidth
            resolve()
          }
          const timer = setTimeout(finish, 6000)
          img.onload = () => finish(true)
          img.onerror = () => finish()
          img.src = src
        }),
    ),
  )
  rememberRatios(out)
  return out
}
