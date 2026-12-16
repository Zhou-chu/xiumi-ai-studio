import { useColorMode } from './ColorModeControl'
import { parseUiAccent, parseUiFont, uiFontStack, UI_ACCENTS, UI_FONTS } from './uiTheme'

export function UiThemeControl() {
  const theme = useColorMode()
  if (!theme) return null
  return (
    <div className="ui-look">
      <div className="field" role="group" aria-labelledby="ui-accent-label">
        <span id="ui-accent-label">界面配色</span>
        <div className="accent-swatches">
          {UI_ACCENTS.map(a => (
            <button
              key={a.id}
              type="button"
              className={`accent-swatch${theme.accent === a.id ? ' selected' : ''}`}
              style={{ background: a.light.brand, ['--swatch' as string]: a.light.brand }}
              aria-pressed={theme.accent === a.id}
              aria-label={a.name}
              title={a.name}
              data-testid={`ui-accent-${a.id}`}
              onClick={() => theme.setAccent(parseUiAccent(a.id))}
            />
          ))}
        </div>
        <span className="hint" data-testid="ui-accent-name">当前：{UI_ACCENTS.find(a => a.id === theme.accent)?.name}</span>
      </div>
      <label className="field">
        <span>界面字体</span>
        <select value={theme.font} data-testid="ui-font-select" onChange={event => theme.setFont(parseUiFont(event.target.value))}>
          {UI_FONTS.map(f => <option key={f.id} value={f.id} style={{ fontFamily: f.stack }}>{f.name}</option>)}
        </select>
        <span className="hint ui-font-sample" style={{ fontFamily: uiFontStack(theme.font) }}>样例：学境 公众号排版 Aa 123</span>
      </label>
      <span className="hint">仅更改软件界面的字体和配色，不改变文章样式及导出内容。楷体、圆体依赖本机已装字体，没有时自动换成备选字体。</span>
    </div>
  )
}
