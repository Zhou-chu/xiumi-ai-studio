import { describe, expect, it } from 'vitest'
import { JSDOM } from 'jsdom'
import { articleToHtmlBlocks, articleToMarkdown, cardContent, contentLayer, detectSource, extractArticle, splitHtmlBlock } from '../../src/core/wxImport'
import { createBlock } from '../../src/core/blocks'
const parse=(s:string)=>new JSDOM(s).window.document
const root=(s:string)=>parse('<body><main>'+s+'</main>').querySelector('main')!
const serialized=(blocks:ReturnType<typeof articleToHtmlBlocks>)=>blocks.map(b=>(b.props as any).html).join('')

describe('article import boundaries',()=>{
  it.each([
    ['<img>','other'],['<div powered-by="unknown"></div>','other'],['<div powered-by="xiumi"></div>','xiumi'],
    ['<img src="https://qlogo.cn/photo">','wechat'],['<section style="background-image:url(https://img.xiumi.us/a.jpg)"></section>','xiumi'],
    ['<img data-src="//img.xiumi.us/a.jpg">','xiumi'],['<div id="js_content"></div>','wechat'],
  ])('detects source from %s',(s,kind)=>expect(detectSource(parse(s))).toBe(kind))
  it('prioritizes metadata, falls back to script title and heading, and sanitizes clones only',()=>{
    const a=extractArticle(parse('<meta property="og:title" content=" Meta "><meta name="author" content="A"><meta property="og:description" content="D"><meta property="og:image" content="http://example.com/a.jpg"><meta property="og:article:author" content="Account"><div class="rich_media_content"><p onclick="evil()">body</p></div>'))
    expect(a).toMatchObject({title:'Meta',author:'A',digest:'D',account:'Account',cover:'https://example.com/a.jpg'});expect(a.root.innerHTML).not.toContain('onclick')
    expect(extractArticle(parse('<script>var msg_title="Script title"</script><h1>Other</h1>')).title).toBe('Script title')
    expect(extractArticle(parse('<h1>Heading</h1>')).title).toBe('Heading')
    expect(extractArticle(parse('<p>body</p>')).title).toBe('')
    expect(extractArticle(parse('<div id="activity-name">Activity</div><div id="js_name">Name</div>'),'https://mp.weixin.qq.com/s/a').source).toMatchObject({kind:'wechat',title:'Activity',account:'Name'})
  })
  it('stops content descent at own text, unsupported or layout elements',()=>{
    for(const s of ['own<section><p>body</p></section>','<article><p>body</p></article>','<section style="display:grid"><p>body</p></section>']){
      const r=root(s);expect(contentLayer(r).layer).toBe(r)
    }
    const r=root('<section style="background:#eee"><div><p>A</p><p>B</p></div></section>');expect(contentLayer(r).wrappers).toHaveLength(1)
  })
  it('escapes loose text, skips comments, groups plain text and retains blank blocks',()=>{
    const r=root(' A &amp; B &lt; C <!--comment--><p></p><p>One</p><p>Two</p><p style="background:#eee">Styled</p><p></p>')
    const blocks=articleToHtmlBlocks(r,1);expect(blocks.length).toBeGreaterThan(2)
    const out=serialized(blocks);expect(out).toContain('A &amp; B &lt; C');expect(out).not.toContain('comment');expect(out).toContain('<p></p>')
    expect(serialized(articleToHtmlBlocks(root('<p></p><p>Text</p>')))).toContain('<p></p>')
  })
  it.each(['transform:rotate(1deg)','display:grid','box-shadow:0 0 2px #000','border-width:1px','height:200px','max-height:200px','background-image:url(https://example.com/a.jpg)','display:flex','display:inline-flex'])('preserves non-splittable shell %s',style=>{
    const b=createBlock('html',{html:`<section style="${style}"><p style="background:#eee">A</p><p style="background:#ddd">B</p></section>`})
    const out=articleToHtmlBlocks(root('<p>Prefix</p>'+b.props.html),6,true);expect(out).toHaveLength(2);expect((out[1].props as any).html).toContain('A');expect((out[1].props as any).html).toContain('B')
  })
  it('preserves rows formed by inline-block columns and non-section shells',()=>{
    for(const s of ['<article style="background:#eee"><p>A</p><p>B</p></article>','<section><div style="display:inline-block;width:40%;background:#eee">A</div><div style="display:inline-block;width:40%;background:#ddd">B</div></section>'])expect(articleToHtmlBlocks(root('<p>Prefix</p>'+s),6,true)).toHaveLength(2)
    expect(splitHtmlBlock(createBlock('html',{html:'<p>A</p>'}),()=>parse('<body>'))).toBeNull()
  })
  it.each(['padding:4px','padding:4px 8px','padding:4px 8px 12px','padding:4px 8px 12px 16px'])('splits repeat backgrounds and carries edge decoration %s',padding=>{
    const b=createBlock('html',{html:`<section style="background-image:url(https://example.com/a.jpg);background-repeat:repeat-y;${padding};margin:10px;border:1px solid #000;border-radius:8px;font-size:16px"><p style="background:#eee">A</p><p style="background:#ddd">B</p><p style="background:#ccc">C</p></section>`,source:{kind:'original',title:'T',url:'',account:''}})
    const parts=splitHtmlBlock(b,parse)!;expect(parts).toHaveLength(3);expect(parts[0].props.source).toEqual(b.props.source)
    expect(parts[1].props.html).toContain('border-top: none');expect(parts[1].props.html).toContain('padding-top: 0');expect(parts[1].props.html).toContain('border-radius: 0 0 0 0')
    expect(cardContent.get(parts[0])).toBeUndefined() // returned clones carry source metadata, not WeakMap identity
  })
  it.each(['margin:10px','margin-top:20px;margin-bottom:10px','margin:1em','margin:-5px','margin:10px;overflow:hidden','margin:10px;padding-top:4px','margin:10px;border-top:1px solid #000','margin:10px;min-height:20px'])('keeps or conservatively skips collapse for %s',style=>{
    const r=root(`<section style="background:#eee"><div style="${style}"><p style="margin:15px">A</p></div><div style="${style}"><p style="margin:5px">B</p></div></section>`)
    const blocks=articleToHtmlBlocks(r,1,true);expect(serialized(blocks)).toContain('A');expect(serialized(blocks)).toContain('B')
  })
  it('retains naked image/decoration labels and inherited styles in forced cards',()=>{
    const r=root('<section style="background:#eee;color:#123456"><div style="border:1px solid #000"><img src="https://example.com/a.jpg"></div><div style="border:1px solid #000"><hr></div><div style="background:#ddd"><p>A</p><p>B</p></div></section>')
    const blocks=articleToHtmlBlocks(r,1,true);expect(blocks.length).toBeGreaterThan(1);expect(serialized(blocks)).toContain('#123456')
  })
  it('converts semantic markdown, inherited size, tables, images and deduplicated headers',()=>{
    const a=extractArticle(parse('<h1>Title</h1><main id="js_content"><h2>Title</h2><p style="font-size:20px">01</p><section style="font-size:20px"><p>Section</p></section><p><strong>Bold heading</strong></p><p>A long sentence with punctuation.</p><blockquote>Quote</blockquote><li>List item</li><table><tr><td>A|B</td><td>C</td></tr><tr><td>D</td><td>E</td></tr></table><table></table><img><img src="https://example.com/a.jpg"><img src="https://example.com/a.jpg"><figure><span><img src="https://example.com/b.jpg"></span></figure><p></p></main>'))
    const result=articleToMarkdown(a);expect(result.images).toEqual(['https://example.com/a.jpg','https://example.com/b.jpg'])
    expect(result.markdown).toContain('## Section');expect(result.markdown).toContain('> Quote');expect(result.markdown).toContain('- List item');expect(result.markdown).toContain('| A/B | C |');expect(result.markdown).not.toContain('## 01');expect(result.markdown).not.toContain('## Title')
    expect(articleToMarkdown(extractArticle(parse('<p>Text</p><p>Other</p>'))).markdown).toContain('Text')
  })
})
it('does not strip a unique top-level unsafe shell before split checks',()=>{
  for(const style of ['height:200px','max-height:200px','box-shadow:0 0 2px #000','background-image:url(https://example.com/a.jpg)','border-width:1px']){
    const b=createBlock('html',{html:`<section style="${style}"><p style="background:#eee">A</p><p style="background:#ddd">B</p></section>`})
    expect(splitHtmlBlock(b,parse)).toBeNull()
    expect(serialized(articleToHtmlBlocks(root(b.props.html)))).toContain(style)
  }
})
it('preserves nested unordered and ordered list semantics in Markdown',()=>{
  const a=extractArticle(parse('<div id="js_content"><ul><li>First<ul><li>Nested</li></ul></li><li>Second</li></ul><ol start="3"><li>Third<ol><li>Inner</li></ol></li><li>Fourth</li></ol></div>'))
  const md=articleToMarkdown(a).markdown
  expect(md).toContain('- First\n  - Nested\n- Second')
  expect(md).toContain('3. Third\n   1. Inner\n4. Fourth')
})
it('keeps safe ordered starts including zero but strips invalid and unrelated start attributes',()=>{
  const a=extractArticle(parse('<div id="js_content"><ol start="0"><li>Zero<img src="https://example.com/a.jpg"></li></ol><ol start="-2"><li>Negative</li></ol><ol start="bad"><li>Default</li></ol><p start="3">Paragraph</p><ul><li>Plain</li></ul></div>'))
  const md=articleToMarkdown(a);expect(md.markdown).toContain('0. Zero');expect(md.markdown).toContain('-2. Negative');expect(md.markdown).toContain('1. Default');expect(md.images).toEqual(['https://example.com/a.jpg'])
  expect(a.root.querySelector('p')?.hasAttribute('start')).toBe(false)
  expect(a.root.querySelectorAll('ol')[2].hasAttribute('start')).toBe(false)
  a.root.querySelector('ol')!.setAttribute('start','bad')
  expect(articleToMarkdown(a).markdown).toContain('1. Zero')
})

it('drops only the repeated article title and preserves shorter section headings', () => {
  const article = extractArticle(parse('<meta property="og:title" content="校园活动回顾"><div id="js_content"><h2>校园活动回顾</h2><h2>校园活动</h2><p>这一节记录校园里的活动。</p><h2>志愿服务</h2><p>另一节保留服务记录。</p></div>'))
  expect(articleToMarkdown(article).markdown.split('\n').filter(line => line.startsWith('#'))).toEqual([
    '# 校园活动回顾',
    '## 校园活动',
    '## 志愿服务',
  ])
})

it.each([
  ['只粘贴了一段普通文字', ['只粘贴了一段普通文字']],
  ['开场说明<h2>活动现场</h2>结束语', ['开场说明', '## 活动现场', '结束语']],
  ['<section>先记录<strong>签到</strong>过程<img src="https://example.com/activity.jpg">再附上照片说明。</section>', ['先记录签到过程', '![](https://example.com/activity.jpg)', '再附上照片说明。']],
  ['引言<!-- no output -->\n\n<p>活动正式开始。</p>尾声', ['引言', '活动正式开始。', '尾声']],
])('does not lose unwrapped article text when converting %s to Markdown', (body, expected) => {
  const article = extractArticle(parse('<meta property="og:title" content="活动回顾"><main id="js_content">' + body + '</main>'))
  expect(articleToMarkdown(article).markdown.split('\n\n')).toEqual(['# 活动回顾', ...expected])
})

describe('copied reader article layouts', () => {
  it('removes reader framing without changing source HTML or article decoration', () => {
    const doc = parse('<section class="tn-board-head"><h2>行前准备</h2></section><main class="tn-article-body"><div style="margin-left:-12.5px;padding-right:12.5px;background:#eee"><section style="margin-right:-9px"><p>出发前清单</p></section></div></main><footer>读者评论</footer>')
    const article = extractArticle(doc)
    expect(article.title).toBe('行前准备')
    expect(article.root.textContent).toBe('出发前清单')
    expect(article.root.querySelector('section')?.getAttribute('style')).toBe('background: #eee')
    expect(article.root.querySelector('section > section')?.hasAttribute('style')).toBe(false)
    expect(doc.querySelector('.tn-article-body div')?.getAttribute('style')).toContain('margin-left:-12.5px')
    expect(articleToMarkdown(article).markdown).toBe('# 行前准备\n\n出发前清单')
  })

  it.each([
    ['<p style="margin-left:-9px">正文</p>', '-9px'],
    ['引言<div style="margin-left:-9px"><p>正文</p></div>', '-9px'],
    ['<div style="margin-left:9px"><p>正文</p></div>', '9px'],
    ['<div style="margin-left:-2em"><p>正文</p></div>', '-2em'],
  ])('keeps intentional margins in %s', (body, margin) => {
    const article = extractArticle(parse('<main class="tn-article-body">' + body + '</main>'))
    expect(article.root.querySelector('[style]')?.getAttribute('style')).toContain(margin)
  })

  it('prefers the WeChat body when both body markers exist and keeps its author metadata', () => {
    const article = extractArticle(parse('<meta property="og:title" content="校园纪实"><meta property="og:description" content="演出记录"><meta property="og:image" content="https://example.com/cover.jpg"><div id="js_name">校园编辑部</div><main class="tn-article-body"><p>错误正文</p></main><div id="js_content"><div style="margin-left:-8px"><p>微信正文</p></div></div>'))
    expect(article).toMatchObject({ source: { kind: 'wechat', account: '校园编辑部' }, title: '校园纪实', digest: '演出记录', cover: 'https://example.com/cover.jpg' })
    expect(article.root.textContent).toBe('微信正文')
    expect(article.root.querySelector('[style]')?.getAttribute('style')).toContain('-8px')
  })

  it('preserves picture order and adjacent text when reflowing list items and figures', () => {
    const article = extractArticle(parse('<main id="js_content"><ul><li>照片清单<img src="https://example.com/checkin.jpg"></li></ul><figure>前言<br><strong>活动照</strong><img src="https://example.com/meeting.jpg">后记</figure><h5 style="font-size:12px">普通小标题</h5></main>'))
    const { markdown, images } = articleToMarkdown(article)
    expect(images).toEqual(['https://example.com/checkin.jpg', 'https://example.com/meeting.jpg'])
    expect(markdown.split('\n\n')).toEqual(['# 未命名推文', '- 照片清单', '![](https://example.com/checkin.jpg)', '前言 活动照', '![](https://example.com/meeting.jpg)', '后记', '普通小标题'])
  })
})

describe('rounded imported card edges', () => {
  it.each([
    ['8px', '8px 8px 0 0', '0 0 8px 8px'],
    ['8px 12%', '8px 12% 0 0', '0 0 8px 12%'],
    ['8px 12px 16px', '8px 12px 0 0', '0 0 16px 12px'],
    ['8px 12px 16px 20px', '8px 12px 0 0', '0 0 16px 20px'],
    ['8px/12%', '8px 8px 0 0 / 12% 12% 0 0', '0 0 8px 8px / 0 0 12% 12%'],
    ['8px 10px / 12px 14px 16px', '8px 10px 0 0 / 12px 14px 0 0', '0 0 8px 10px / 0 0 16px 14px'],
  ])('preserves the physical outer corners for %s', (radius, first, last) => {
    const html = `<section style="background:#eee;border-radius:${radius}"><p style="background:#fff">行前</p><p style="background:#ddd">途中</p><p style="background:#ccc">返程</p></section>`
    const parts = splitHtmlBlock(createBlock('html', { html }), parse)!
    expect(parts).toHaveLength(3)
    const styles = parts.map(part => part.props.html.match(/border-radius:\s*([^;"]+)/)?.[1])
    expect(styles[0]).toBe(first)
    expect(styles[1]).toMatch(/^0 0 0 0(?: \/ 0 0 0 0)?$/)
    expect(styles[2]).toBe(last)
    expect(parts.map(part => root(part.props.html).textContent)).toEqual(['行前', '途中', '返程'])
  })

  it.each(['var(--card-radius)', 'calc(1em + 2px)', 'inherit', '8px / 12px / 16px', '1px 2px 3px 4px 5px'])('keeps a card intact when %s cannot be resolved locally', radius => {
    const html = `<section style="background:#eee;border-radius:${radius}"><p style="background:#fff">行前</p><p style="background:#ddd">途中</p></section>`
    expect(splitHtmlBlock(createBlock('html', { html }), parse)).toBeNull()
    expect(serialized(articleToHtmlBlocks(root(html)))).toContain(radius)
  })
})

it('keeps a card intact when individual corners have cascade overrides', () => {
  const html = '<section style="background:#eee;border-radius:8px;border-bottom-left-radius:20px"><p style="background:#fff">行前</p><p style="background:#ddd">途中</p></section>'
  expect(splitHtmlBlock(createBlock('html', { html }), parse)).toBeNull()
  expect(serialized(articleToHtmlBlocks(root(html)))).toContain('border-bottom-left-radius:20px')
})

describe('table content in Markdown reflow', () => {
  it('keeps a caption, ordered photos, and surrounding prose', () => {
    const article = extractArticle(parse('<main id="js_content"><p>出发前</p><table><caption>走访记录<img src="https://example.com/caption.png"></caption><thead><tr><th>站点</th><th>记录</th></tr></thead><tbody><tr><td>校园<img src="https://example.com/campus.png"></td><td>签到</td></tr><tr><td>图书馆</td><td><img src="https://example.com/library.png"></td></tr></tbody></table><p>活动结束</p></main>'))
    const reflow = articleToMarkdown(article)
    expect(reflow.markdown.split('\n\n')).toEqual([
      '# 未命名推文',
      '出发前',
      '走访记录',
      '| 站点 | 记录 |\n| --- | --- |\n| 校园 | 签到 |\n| 图书馆 |  |',
      '![](https://example.com/caption.png)',
      '![](https://example.com/campus.png)',
      '![](https://example.com/library.png)',
      '活动结束',
    ])
    expect(reflow.images).toEqual(['https://example.com/caption.png', 'https://example.com/campus.png', 'https://example.com/library.png'])
  })

  it('keeps caption-only and empty tables distinct', () => {
    const article = extractArticle(parse('<main id="js_content"><table></table><table><caption>无数据表的说明</caption></table><p>后续内容</p></main>'))
    expect(articleToMarkdown(article)).toEqual({ markdown: '# 未命名推文\n\n无数据表的说明\n\n后续内容', images: [] })
  })

  it('does not flatten nested table rows into a parent table or duplicate pictures', () => {
    const article = extractArticle(parse('<main id="js_content"><table><tr><th>外表</th></tr><tr><td>说明<table><caption>明细</caption><tr><th>内表</th></tr><tr><td>记录<img src="https://example.com/one.png"></td></tr></table></td></tr></table></main>'))
    expect(articleToMarkdown(article)).toEqual({
      markdown: '# 未命名推文\n\n| 外表 |\n| --- |\n| 说明 |\n\n明细\n\n| 内表 |\n| --- |\n| 记录 |\n\n![](https://example.com/one.png)',
      images: ['https://example.com/one.png'],
    })
  })
})
