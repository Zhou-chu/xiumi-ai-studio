// @vitest-environment jsdom
import {act} from 'react'
import {createRoot,type Root} from 'react-dom/client'
import {beforeEach,afterEach,it,expect,vi} from 'vitest'
import {ImportWizard} from '../../src/editor/ImportWizard'
import {useStore,emptyDoc,saveBeforeLeave} from '../../src/editor/store'
import {api} from '../../src/editor/api'
import {createBlock} from '../../src/core/blocks'
vi.mock('../../src/editor/store',async original=>({...await original<typeof import('../../src/editor/store')>(),saveBeforeLeave:vi.fn().mockResolvedValue(true)}))
vi.mock('../../src/editor/api',async original=>({...await original<typeof import('../../src/editor/api')>(),api:{updateTemplate:vi.fn(),roleMemory:vi.fn().mockResolvedValue({}),aiStatus:vi.fn(),templates:vi.fn(),aiOutline:vi.fn(),aiDesign:vi.fn(),aiEnrichCopy:vi.fn(),aiCopywrite:vi.fn(),aiPlacePhotos:vi.fn(),importFile:vi.fn(),uploadAssets:vi.fn(),loadSample:vi.fn(),saveProject:vi.fn(),project:vi.fn()}}))
vi.mock('../../src/editor/KitPicker',async original=>({...await original<typeof import('../../src/editor/KitPicker')>(),useComponents:()=>[],KitPicker:({templates,picked,setPicked}:any)=><button data-testid="toggle-kit" onClick={()=>setPicked(picked.length?[]:templates.map((t:any)=>t.id))}>kit</button>}))
vi.mock('../../src/editor/PhotoPlanner',()=>({PhotoPlanner:({images,setNotes,setGroups,setAnchors,setImages}:any)=><div><button data-testid="photo-note" onClick={()=>setNotes(Object.fromEntries(images.map((a:any)=>[a.id,'A real photo description'])))}>note</button><button data-testid="photo-group" onClick={()=>{setGroups([{id:'group',photos:images.map((a:any)=>a.id),layout:'singles'}]);setAnchors({group:'Body text'})}}>group</button><button data-testid="remove-photo" onClick={()=>setImages([])}>remove</button></div>}))
vi.mock('../../src/editor/Copywriter',()=>({Copywriter:({onImport,onClose}:any)=><div data-testid="copywriter"><button onClick={()=>onImport('# Written copy\nBody text')}>import-copy</button><button onClick={onClose}>close-copy</button></div>}))
vi.mock('../../src/editor/PlanIssues',()=>({PlanIssues:({onFlatten,onAiFlatten,onClearAnchor,onContinue,onCancel,setCrowd,setSinglesFor}:any)=><div data-testid="plan-issues"><button data-testid="flatten" onClick={onFlatten}>flatten</button><button data-testid="ai-flatten" onClick={onAiFlatten}>ai flatten</button><button data-testid="clear-anchor" onClick={()=>onClearAnchor('one')}>clear</button><button data-testid="crowd-singles" onClick={()=>setCrowd({one:{mode:'singles'}})}>singles</button><button data-testid="crowd-group" onClick={()=>setCrowd({one:{mode:'group',layout:'img2lr'}})}>group</button><button data-testid="crowd-ai" onClick={()=>setCrowd({one:{mode:'ai',request:'pair'}})}>ai</button><button data-testid="singles" onClick={()=>setSinglesFor(new Set(['group']))}>singles</button><button data-testid="plan-continue" onClick={()=>onContinue({skipEnrich:true})}>continue</button><button data-testid="plan-cancel" onClick={onCancel}>cancel</button></div>}))
const initial=useStore.getState(),close=vi.fn();let host:HTMLDivElement,root:Root
const text='# Fixture title\n## First section\nBody text. A complete paragraph.'
const asset={id:'one',file:'one.jpg',name:'One',width:800,height:600,size:32,createdAt:1}
async function flush(){await act(async()=>{await new Promise(r=>setTimeout(r,0))})}
async function render(props:any={}){await act(async()=>root.render(<ImportWizard onClose={close} {...props}/>));await flush()}
async function click(selector:string){const el=host.querySelector<HTMLElement>(selector)!;expect(el).toBeTruthy();await act(async()=>el.click());await flush()}
async function input(selector:string,value:string){const el=host.querySelector<HTMLInputElement|HTMLTextAreaElement>(selector)!;await act(async()=>{Object.getOwnPropertyDescriptor(el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value')!.set!.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}))})}
async function fillMissingFromBuiltins(){
 const missing=[...host.querySelectorAll<HTMLElement>('tr.missing [data-testid^="need-builtin-"]')].map(el=>el.getAttribute('data-testid'))
 expect(missing.length).toBeGreaterThan(0)
 for(const id of missing) await click(`[data-testid="${id}"]`)
}
beforeEach(()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;vi.resetAllMocks();vi.mocked(api.updateTemplate).mockImplementation(async (id,patch)=>({id,name:"Fixture",blocks:[],createdAt:1,...patch,memory:patch.memory??undefined}));vi.mocked(api.roleMemory).mockResolvedValue({});useStore.setState({...initial,doc:emptyDoc()},true);vi.mocked(saveBeforeLeave).mockResolvedValue(true);vi.mocked(api.aiStatus).mockResolvedValue({enabled:false} as any);vi.mocked(api.templates).mockResolvedValue([]);vi.mocked(api.saveProject).mockResolvedValue({revision:'saved',updatedAt:1});vi.mocked(api.aiOutline).mockResolvedValue({} as any);vi.mocked(api.aiDesign).mockResolvedValue({designs:[{name:'AI concept',concept:'Real design'}]} as any)
 host=document.createElement('div');document.body.append(host);root=createRoot(host)
})
afterEach(async()=>{await act(async()=>root.unmount());host.remove()})
it('requires content, imports sample, generates real builtins and saves selected draft',async()=>{
 const original=useStore.getState().doc;await render();expect(host.querySelector('[data-testid="generate"]')?.hasAttribute('disabled')).toBe(true);vi.mocked(api.loadSample).mockResolvedValue({text,assets:[]} as any);await click('[data-testid="load-sample"]');await click('[data-testid="generate"]');expect(host.querySelectorAll('.variant')).toHaveLength(3);expect(useStore.getState().doc).toBe(original)
 const select=host.querySelector('select')!;await act(async()=>{select.value=useStore.getState().themes[1].id;select.dispatchEvent(new Event('change',{bubbles:true}))});await click('[data-testid^="choose-"]');expect(api.saveProject).toHaveBeenCalledOnce();expect(close).toHaveBeenCalledOnce();expect(useStore.getState().doc.title).toBe('Fixture title')
})
it('failed save leaves original intact and retry can save all variants',async()=>{
 const original=useStore.getState().doc;await render({initialText:text});await click('[data-testid="generate"]');vi.mocked(api.saveProject).mockRejectedValueOnce(new Error('disk failed'));await click('[data-testid^="choose-"]');expect(host.querySelector('[role="alert"]')?.textContent).toContain('disk failed');expect(useStore.getState().doc).toBe(original);await click('[data-testid="save-all-variants"]');expect(close).toHaveBeenCalled();expect(vi.mocked(api.saveProject).mock.calls.length).toBeGreaterThan(3)
})
it('cancelled selection save and edited-current-draft reject late response',async()=>{
 await render({initialText:text});await click('[data-testid="generate"]');let finish!:(value:any)=>void;vi.mocked(api.saveProject).mockReturnValue(new Promise(r=>{finish=r}));await click('[data-testid^="choose-"]');const later=emptyDoc();await act(async()=>useStore.setState({doc:later}));await act(async()=>finish({revision:'later'}));await flush();expect(useStore.getState().doc).toBe(later);expect(host.querySelector('[role="alert"]')?.textContent).toContain('已变化');expect(close).not.toHaveBeenCalled()
})
it('unmounted wizard cannot load late saved variant and pre-save refusal starts no variant write',async()=>{
 const original=useStore.getState().doc;await render({initialText:text});await click('[data-testid="generate"]');vi.mocked(saveBeforeLeave).mockResolvedValueOnce(false);await click('[data-testid^="choose-"]');expect(api.saveProject).not.toHaveBeenCalled()
 let finish!:(value:any)=>void;vi.mocked(api.saveProject).mockReturnValue(new Promise(r=>{finish=r}));await click('[data-testid^="choose-"]');await act(async()=>root.render(null));await act(async()=>finish({revision:'late'}));expect(useStore.getState().doc).toBe(original);expect(close).not.toHaveBeenCalled()
})
it('file and image uploads report errors, append assets and can clear them',async()=>{
 await render();vi.mocked(api.importFile).mockResolvedValue({text,assets:[asset]} as any);const file=host.querySelector('[data-testid="import-file"]')!;Object.defineProperty(file,'files',{configurable:true,value:[new File(['source'],'source.md')]});await act(async()=>file.dispatchEvent(new Event('change',{bubbles:true})));expect((host.querySelector('textarea') as HTMLTextAreaElement).value).toBe(text)
 vi.mocked(api.uploadAssets).mockResolvedValue([asset] as any);const images=host.querySelector('[data-testid="import-images"]')!;Object.defineProperty(images,'files',{configurable:true,value:[new File(['image'],'photo.png')]});await act(async()=>images.dispatchEvent(new Event('change',{bubbles:true})));expect(host.textContent).toContain('图片 2 张')
 await click('[data-testid="remove-photo"]');vi.mocked(api.loadSample).mockRejectedValue(new Error('sample failed'));await click('[data-testid="load-sample"]');expect(useStore.getState().toast?.text).toContain('sample failed')
})
it('AI outline/design failures fall back to builtins without changing draft',async()=>{
 vi.mocked(api.aiStatus).mockResolvedValue({enabled:true,name:'Fixture AI',model:'test'} as any);vi.mocked(api.aiOutline).mockRejectedValue(new Error('outline unavailable'));vi.mocked(api.aiDesign).mockRejectedValue(new Error('design unavailable'));await render({initialText:text});await input('[data-testid="design-hint"]','monochrome');await click('.chip');await click('[data-testid="generate"]');expect(host.querySelectorAll('.variant')).toHaveLength(3);expect(useStore.getState().toast?.text).toContain('design unavailable')
 vi.mocked(api.aiDesign).mockResolvedValue({designs:[{name:'Recovered design'}]} as any);await click('[data-testid="redesign"]');expect(host.querySelectorAll('.variant')).toHaveLength(4)
})
it('AI success, copywriter transfer, redesign and edit-back work with live state',async()=>{
 vi.mocked(api.aiStatus).mockResolvedValue({enabled:true,name:'Fixture AI',model:'test'} as any);await render({initialText:text});await click('[data-testid="open-copywriter"]');await click('[data-testid="copywriter"] button');expect((host.querySelector('textarea') as HTMLTextAreaElement).value).toContain('Written copy');await click('[data-testid="copywriter"] button:last-child');await click('[data-testid="generate"]');expect(host.querySelectorAll('.variant')).toHaveLength(4);await click('.variants > .hint button');expect(host.querySelector('[data-testid="import-text"]')).toBeTruthy()
 await click('[data-testid="use-ai"]');await click('[data-testid="generate"]');expect(api.aiDesign).toHaveBeenCalledTimes(1)
})
it('photo descriptions prompt explicit enrich choice and undo preserves original copy',async()=>{
 vi.mocked(api.aiStatus).mockResolvedValue({enabled:true,name:'Fixture AI',model:'test'} as any);await render({initialText:text,initialImages:[asset]});await click('[data-testid="photo-note"]');await click('[data-testid="generate"]');expect(host.querySelector('[data-testid="enrich-ask"]')).toBeTruthy()
 vi.mocked(api.aiEnrichCopy).mockResolvedValue({markdown:'# Changed title\nExpanded body with details.',changes:['Added photo detail']} as any);await click('[data-testid="enrich-yes"]');expect(host.querySelector('[data-testid="enrich-result"]')?.textContent).toContain('Added photo detail');await click('[data-testid="enrich-undo"]');expect((host.querySelector('textarea') as HTMLTextAreaElement).value).toBe(text)
 await click('[data-testid="generate"]');expect(host.querySelectorAll('.variant')).toHaveLength(4)
})
it('enrich empty response is an error and skipping enrich still generates safely',async()=>{
 vi.mocked(api.aiStatus).mockResolvedValue({enabled:true,name:'Fixture AI'} as any);await render({initialText:text,initialImages:[asset]});await click('[data-testid="photo-note"]');await click('[data-testid="generate"]');vi.mocked(api.aiEnrichCopy).mockResolvedValue({} as any);await click('[data-testid="enrich-yes"]');expect(useStore.getState().toast?.text).toContain('没有返回文案');await click('[data-testid="enrich-no"]');expect(host.querySelectorAll('.variant')).toHaveLength(4)
})
it('initial template selections use actual kit assembly and refill',async()=>{
 vi.mocked(api.templates).mockResolvedValue([{id:'tpl',name:'Template',blocks:[createBlock('heading'),createBlock('paragraph')],themeId:'minimal-magazine'}] as any);await render({initialText:text,initialTemplates:['tpl']});await click('[data-testid="generate"]');expect(host.querySelector('[data-testid="refill"]')).toBeNull();await fillMissingFromBuiltins();await click('[data-testid="plan-continue"]');expect(host.querySelector('[data-testid="refill"]')).toBeTruthy();expect(host.querySelector('[data-testid^="variant-kit-"]')).toBeTruthy();await click('[data-testid="refill"]')
})

it('template hierarchy issues support flatten, AI rewrite, anchor reset, cancel and continue',async()=>{
 vi.mocked(api.aiStatus).mockResolvedValue({enabled:true,name:'Fixture AI'} as any);const heading=createBlock('heading'),body=createBlock('paragraph');vi.mocked(api.templates).mockResolvedValue([{id:'tpl',name:'One level',blocks:[heading,body],roles:{[heading.id]:'h1',[body.id]:'body'}}] as any)
 await render({initialText:'# Title\n## Level one\n### Level two\n#### Level three\nBody text',initialTemplates:['tpl']});await click('[data-testid="generate"]');expect(host.querySelector('[data-testid="plan-issues"]')).toBeTruthy()
 vi.mocked(api.aiCopywrite).mockResolvedValueOnce({} as any);await click('[data-testid="ai-flatten"]');expect(useStore.getState().toast?.text).toContain('没有返回文案')
 vi.mocked(api.aiCopywrite).mockResolvedValueOnce({markdown:'# Title\n## Level one\n### Level two\n#### Level three\nBody text'} as any);await click('[data-testid="ai-flatten"]');expect(useStore.getState().toast?.text).toContain('级标题')
 await click('[data-testid="clear-anchor"]');await click('[data-testid="crowd-singles"]');await click('[data-testid="crowd-group"]');await click('[data-testid="crowd-ai"]');await click('[data-testid="singles"]');await click('[data-testid="plan-cancel"]');await click('[data-testid="generate"]');await click('[data-testid="flatten"]');await fillMissingFromBuiltins();await click('[data-testid="plan-continue"]');expect(host.querySelector('[data-testid="refill"]')).toBeTruthy()
})
it('template image measurement and AI placement use described photos and fall back on placement errors',async()=>{
 vi.mocked(api.aiStatus).mockResolvedValue({enabled:true,name:'Fixture AI'} as any)
 const image=createBlock('html',{html:'<img src="https://example.com/wide.jpg"><img src="https://example.com/icon.jpg"><img src="https://example.com/error.jpg">'}),body=createBlock('paragraph');vi.mocked(api.templates).mockResolvedValue([{id:'tpl',name:'Image template',blocks:[image,body],roles:{[image.id]:'img1',[body.id]:'body'}}] as any)
 vi.stubGlobal('Image',class{referrerPolicy='';naturalWidth=800;naturalHeight=600;onload:(()=>void)|null=null;onerror:(()=>void)|null=null;set src(value:string){if(value.includes('icon'))this.naturalWidth=100;queueMicrotask(()=>value.includes('error')?this.onerror?.():this.onload?.())}})
 vi.mocked(api.aiPlacePhotos).mockRejectedValueOnce(new Error('placement unavailable'));await render({initialText:'# Title\nBody text',initialImages:[asset],initialTemplates:['tpl']});await click('[data-testid="photo-note"]');await click('[data-testid="generate"]');await click('[data-testid="enrich-no"]');expect(api.aiPlacePhotos).not.toHaveBeenCalled();await fillMissingFromBuiltins();await click('[data-testid="plan-continue"]');expect(api.aiPlacePhotos).toHaveBeenCalled();expect(host.querySelector('[data-testid="refill"]')).toBeTruthy();expect(useStore.getState().toast?.text).toContain('placement unavailable')
 vi.mocked(api.aiPlacePhotos).mockResolvedValue({placements:[]} as any);await click('[data-testid="refill"]');expect(api.aiPlacePhotos).toHaveBeenCalledTimes(2);vi.unstubAllGlobals()
})
it('photo group metadata, clear-image action, model settings and failed AI status remain usable',async()=>{
 vi.mocked(api.aiStatus).mockRejectedValue(new Error('status unavailable'));vi.mocked(api.templates).mockRejectedValue(new Error('templates unavailable'));await render({initialText:text,initialImages:[asset,{...asset,id:'two'}]});await click('[data-testid="photo-group"]');const settings=vi.fn();window.addEventListener('open-ai-settings',settings);await click('.ai-box button');expect(settings).toHaveBeenCalled();window.removeEventListener('open-ai-settings',settings)
 const clear=[...host.querySelectorAll('button')].find(b=>b.textContent==='清空图片')!;await act(async()=>clear.click());expect(host.textContent).toContain('图片 0 张');await input('[data-testid="import-text"]','Changed input');expect((host.querySelector('textarea') as HTMLTextAreaElement).value).toBe('Changed input');await click('[data-testid="toggle-kit"]')
})
it('enrichment continuation and design empty response report real fallback state',async()=>{
 vi.mocked(api.aiStatus).mockResolvedValue({enabled:true} as any);await render({initialText:text,initialImages:[asset]});await click('[data-testid="photo-note"]');await click('[data-testid="photo-group"]');await click('[data-testid="generate"]');vi.mocked(api.aiEnrichCopy).mockResolvedValue({markdown:'# New heading\nA much longer paragraph about the photo and the event details.',changes:['Improved']} as any);await click('[data-testid="enrich-yes"]');vi.mocked(api.aiDesign).mockResolvedValue({designs:[]} as any);await click('[data-testid="enrich-continue"]');expect(useStore.getState().toast?.text).toContain('没有返回设计方案');expect(host.querySelectorAll('.variant')).toHaveLength(3)
 const hint=host.querySelector('.hint-input')!;await input('.hint-input','new direction');expect((hint as HTMLInputElement).value).toBe('new direction')
})

it('malformed design object falls back safely and empty file input is a no-op',async()=>{
 vi.mocked(api.aiStatus).mockResolvedValue({enabled:true} as any);vi.mocked(api.aiDesign).mockResolvedValue({} as any);await render({initialText:text});await act(async()=>host.querySelector('[data-testid="import-file"]')!.dispatchEvent(new Event('change',{bubbles:true})));expect(api.importFile).not.toHaveBeenCalled();await click('[data-testid="generate"]');expect(useStore.getState().toast?.text).toContain('没有返回设计方案')
})
it('late prerequisite save after unmount starts no variant write, and string rejection stays visible',async()=>{
 await render({initialText:text});await click('[data-testid="generate"]');vi.mocked(api.saveProject).mockRejectedValueOnce('storage unavailable');await click('[data-testid^="choose-"]');expect(host.querySelector('[role="alert"]')?.textContent).toContain('storage unavailable');vi.mocked(api.saveProject).mockClear()
 let finish!:(value:boolean)=>void;vi.mocked(saveBeforeLeave).mockReturnValue(new Promise(r=>{finish=r}));await click('[data-testid^="choose-"]');await act(async()=>root.render(null));await act(async()=>finish(true));expect(api.saveProject).not.toHaveBeenCalled()
})

function fileDrag(target: HTMLElement, type: string, files: File[], types = ['Files']) {
 const event = new Event(type, { bubbles: true, cancelable: true })
 Object.defineProperty(event, 'dataTransfer', { value: { files, types } })
 target.dispatchEvent(event)
 return event
}

it('preserves draft text and imports dropped photos even if the Word document fails', async () => {
 const doc = new File(['broken fixture'], '活动纪要.docx')
 const photo = new File(['fixture'], '活动照.png', { type: 'image/png' })
 vi.mocked(api.importFile).mockRejectedValue(new Error('Word 文稿无法读取'))
 vi.mocked(api.uploadAssets).mockResolvedValue([asset])
 await render({ initialText: text })
 const field = host.querySelector<HTMLTextAreaElement>('[data-testid="import-text"]')!
 await act(async () => { fileDrag(field, 'dragover', [doc, photo]) })
 expect(field.classList.contains('dragging')).toBe(true)
 await act(async () => { fileDrag(field, 'drop', [doc, photo]) })
 await flush()
 expect(field.classList.contains('dragging')).toBe(false)
 expect(field.value).toBe(text)
 expect(api.importFile).toHaveBeenCalledExactlyOnceWith(doc)
 expect(api.uploadAssets).toHaveBeenCalledExactlyOnceWith([photo])
 expect(host.textContent).toContain('图片 1 张')
 expect(useStore.getState().toast?.text).toContain('Word 文稿无法读取')
})

it('does not refresh the asset library for an unsupported-only drop', async () => {
 await render({ initialText: text })
 const changed = vi.fn()
 window.addEventListener('assets-changed', changed)
 try {
  const field = host.querySelector<HTMLTextAreaElement>('[data-testid="import-text"]')!
  await act(async () => { fileDrag(field, 'dragover', [], ['text/plain']) })
  expect(field.classList.contains('dragging')).toBe(false)
  await act(async () => { fileDrag(field, 'dragover', []) })
  await act(async () => { fileDrag(field, 'dragleave', []) })
  expect(field.classList.contains('dragging')).toBe(false)
  await act(async () => { fileDrag(field, 'drop', []) })
  await act(async () => { fileDrag(field, 'drop', [new File(['fixture'], '活动清单.csv')]) })
  await flush()
  expect(field.value).toBe(text)
  expect(api.importFile).not.toHaveBeenCalled()
  expect(api.uploadAssets).not.toHaveBeenCalled()
  expect(changed).not.toHaveBeenCalled()
  expect(useStore.getState().toast?.text).toContain('活动清单.csv')
 } finally { window.removeEventListener('assets-changed', changed) }
})

it('keeps the first document and its embedded images when the separate photo upload fails', async () => {
 const first = new File(['fixture'], '活动纪要.md')
 const second = new File(['fixture'], '备用.txt')
 const photo = new File(['fixture'], '活动照.png', { type: 'image/png' })
 const changed = vi.fn()
 window.addEventListener('assets-changed', changed)
 try {
  vi.mocked(api.importFile).mockResolvedValue({ text: '# 导入的纪要', assets: [asset] } as Awaited<ReturnType<typeof api.importFile>>)
  vi.mocked(api.uploadAssets).mockRejectedValue(new Error('照片上传失败'))
  await render({ initialText: text })
  const field = host.querySelector<HTMLTextAreaElement>('[data-testid="import-text"]')!
  await act(async () => { fileDrag(field, 'drop', [first, second, photo]) })
  await flush()
  expect(api.importFile).toHaveBeenCalledExactlyOnceWith(first)
  expect(field.value).toBe('# 导入的纪要')
  expect(host.textContent).toContain('图片 1 张')
  expect(changed).toHaveBeenCalledOnce()
  expect(useStore.getState().toast?.text).toContain('照片上传失败')
 } finally { window.removeEventListener('assets-changed', changed) }
})

it.each([
 ['https://example.invalid/article', ''],
 ['活动地点', '<section data-tools="fixture"><p>活动地点</p></section>'],
])('inserts the text-only fallback at the original selection: %s', async (plain, rich) => {
 await render({ initialText: '开头「待替换」结尾' })
 const field = host.querySelector<HTMLTextAreaElement>('[data-testid="import-text"]')!
 field.setSelectionRange(3, 6)
 const event = new Event('paste', { bubbles: true, cancelable: true })
 Object.defineProperty(event, 'clipboardData', {
  value: { getData: (format: string) => format === 'text/plain' ? plain : rich },
 })
 await act(async () => { field.dispatchEvent(event) })
 expect(event.defaultPrevented).toBe(true)
 expect(field.value).toBe('开头「待替换」结尾')
 await click('[data-testid="intake-text"]')
 expect(field.value).toBe(`开头「${plain}」结尾`)
 expect(host.querySelector('[data-testid="intake"]')).toBeNull()
})

it.each(['drop', 'picker'] as const)('keeps manual edits typed while a %s document is loading', async (source) => {
 const doc = new File(['fixture'], '活动纪要.docx')
 let resolve!: (value: Awaited<ReturnType<typeof api.importFile>>) => void
 vi.mocked(api.importFile).mockImplementationOnce(() => new Promise(done => { resolve = done }))
 await render({ initialText: text })
 const field = host.querySelector<HTMLTextAreaElement>('[data-testid="import-text"]')!
 if (source === 'drop') {
  await act(async () => { fileDrag(field, 'drop', [doc]) })
 } else {
  const picker = host.querySelector<HTMLInputElement>('[data-testid="import-file"]')!
  Object.defineProperty(picker, 'files', { value: [doc], configurable: true })
  await act(async () => picker.dispatchEvent(new Event('change', { bubbles: true })))
 }
 expect(api.importFile).toHaveBeenCalledExactlyOnceWith(doc)
 const edited = '# 活动计划\n现场新记下的事项'
 await input('[data-testid="import-text"]', edited)
 expect(field.value).toBe(edited)
 await act(async () => resolve({ text: '从 Word 导入的纪要', assets: [] } as Awaited<ReturnType<typeof api.importFile>>))
 expect(field.value).toBe(edited + '\n\n从 Word 导入的纪要')
})

it.each([
 ['picker', ''],
 ['drop', '  \n '],
] as const)('keeps an existing draft when %s imports a document with photos but no text', async (source, importedText) => {
 const doc = new File(['synthetic image-only document'], '活动照片.docx')
 vi.mocked(api.importFile).mockResolvedValue({ text: importedText, assets: [asset] } as Awaited<ReturnType<typeof api.importFile>>)
 await render({ initialText: text })
 const field = host.querySelector<HTMLTextAreaElement>('[data-testid="import-text"]')!
 if (source === 'drop') {
  await act(async () => { fileDrag(field, 'drop', [doc]) })
 } else {
  const picker = host.querySelector<HTMLInputElement>('[data-testid="import-file"]')!
  Object.defineProperty(picker, 'files', { value: [doc], configurable: true })
  await act(async () => picker.dispatchEvent(new Event('change', { bubbles: true })))
 }
 await flush()
 expect(api.importFile).toHaveBeenCalledExactlyOnceWith(doc)
 expect(field.value).toBe(text)
 expect(host.textContent).toContain('图片 1 张')
 expect(host.querySelector('[data-testid="generate"]')?.hasAttribute('disabled')).toBe(false)
})

it.each([
 ['后来记下的正文', '后来记下的正文\nhttps://example.invalid/article'],
 ['', 'https://example.invalid/article'],
])('does not reapply a stale clipboard selection after editing the draft (%j)', async (edited, expected) => {
 await render({ initialText: '原稿正文' })
 const field = host.querySelector<HTMLTextAreaElement>('[data-testid="import-text"]')!
 field.setSelectionRange(0, 2)
 const event = new Event('paste', { bubbles: true, cancelable: true })
 Object.defineProperty(event, 'clipboardData', {
  value: { getData: (format: string) => format === 'text/plain' ? 'https://example.invalid/article' : '' },
 })
 await act(async () => { field.dispatchEvent(event) })
 expect(event.defaultPrevented).toBe(true)
 await input('[data-testid="import-text"]', edited)
 await click('[data-testid="intake-text"]')
 expect(field.value).toBe(expected)
 expect(host.querySelector('[data-testid="intake"]')).toBeNull()
 expect(api.importFile).not.toHaveBeenCalled()
})

it('adds a supported dropped photo without treating an unsupported file as a document', async () => {
 const photo = new File(['synthetic photo'], '纪实照片.png', { type: 'image/png' })
 const unsupported = new File(['synthetic list'], '名单.csv')
 vi.mocked(api.uploadAssets).mockResolvedValue([asset])
 await render({ initialText: text })
 const field = host.querySelector<HTMLTextAreaElement>('[data-testid="import-text"]')!
 await act(async () => { expect(fileDrag(field, 'drop', [unsupported, photo]).defaultPrevented).toBe(true) })
 await flush()
 expect(field.value).toBe(text)
 expect(api.importFile).not.toHaveBeenCalled()
 expect(api.uploadAssets).toHaveBeenCalledExactlyOnceWith([photo])
 expect(host.textContent).toContain('图片 1 张')
 expect(useStore.getState().toast?.text).toContain('名单.csv')
})

it('retains pending draft and existing photos when the asset service rejects a photo-only drop', async () => {
 vi.mocked(api.uploadAssets).mockRejectedValueOnce('素材暂不可用')
 await render({ initialText: text, initialImages: [asset] })
 const field = host.querySelector<HTMLTextAreaElement>('[data-testid="import-text"]')!
 const changed = vi.fn()
 window.addEventListener('assets-changed', changed)
 try {
  await act(async () => { fileDrag(field, 'drop', [new File(['synthetic photo'], '场地.png', { type: 'image/png' })]) })
  await flush()
  expect(field.value).toBe(text)
  expect(host.textContent).toContain('图片 1 张')
  expect(changed).not.toHaveBeenCalled()
  expect(useStore.getState().toast?.text).toContain('素材暂不可用')
 } finally { window.removeEventListener('assets-changed', changed) }
})

async function renderTemplateVariants(templates: Awaited<ReturnType<typeof api.templates>>) {
 vi.mocked(api.templates).mockResolvedValue(templates)
 await render({ initialText: '# 活动纪要\n## 开场\n第一段正文。\n## 总结\n第二段正文。', initialTemplates: templates.map(t => t.id) })
 await click('[data-testid="generate"]')
 if (host.querySelector('tr.missing')) {
   await fillMissingFromBuiltins()
   await click('[data-testid="plan-continue"]')
 }
 await click('[data-testid="tune-open"]')
}
const templateWithBody = (id: string, name: string) => {
 const heading = createBlock('heading')
 const body = createBlock('paragraph')
 return { id, name, createdAt: 1, blocks: [heading, body], roles: { [heading.id]: 'h1', [body.id]: 'body' } as const }
}
const tuningModules = () => [...host.querySelectorAll<HTMLSelectElement>('[data-testid="tune-module"]')]
const tuningRowsFor = (value: string) => tuningModules().filter(select => select.value === value)
const nextButton = (select: HTMLSelectElement) => select.closest('li')!.querySelector<HTMLButtonElement>('[data-testid="tune-next"]')!

it('replaces repeated roles together, preserves locked modules on shuffle, then resumes after unlock', async () => {
 await renderTemplateVariants([templateWithBody('a', '简明模板'), templateWithBody('b', '报道模板')])
 const repeated = tuningModules().find(select => tuningRowsFor(select.value).length > 1 && !nextButton(select).disabled)!
 expect(repeated).toBeTruthy()
 const before = repeated.value
 const sameRole = tuningRowsFor(before)
 const rowIndexes = sameRole.map(select => tuningModules().indexOf(select))
 await act(async () => nextButton(repeated).click())
 await flush()
 const values = () => rowIndexes.map(index => tuningModules()[index].value)
 const selected = values()[0]
 expect(selected).not.toBe(before)
 expect(values()).toEqual(rowIndexes.map(() => selected))
 const lock = () => tuningModules()[rowIndexes[0]].closest('li')!.querySelector<HTMLButtonElement>('[data-testid="tune-lock"]')!
 await act(async () => lock().click())
 expect(lock().getAttribute('aria-pressed')).toBe('true')
 expect(rowIndexes.every(index => tuningModules()[index].disabled)).toBe(true)
 await click('[data-testid="tune-shuffle"]')
 expect(values()).toEqual(rowIndexes.map(() => selected))
 await act(async () => lock().click())
 expect(lock().getAttribute('aria-pressed')).toBe('false')
 await click('[data-testid="tune-shuffle"]')
 expect(values().every(value => value !== selected)).toBe(true)
})

it('allows switching a role to a built-in and handles a shuffle with nothing changeable', async () => {
 await renderTemplateVariants([templateWithBody('a', '简明模板')])
 await click('[data-testid="tune-shuffle"]')
 expect(useStore.getState().toast?.text).toContain('没有可换的模块')
 const select = tuningModules().find(select => [...select.options].some(option => option.value === 'builtin'))!
 expect(select).toBeTruthy()
 const prior = select.value
 const slot = tuningModules().indexOf(select)
 await act(async () => {
   select.value = 'builtin'
   select.dispatchEvent(new Event('change', { bubbles: true }))
 })
 await flush()
 expect(tuningModules()[slot].value).toMatch(/^b:/)
 expect(tuningModules()[slot].value).not.toBe(prior)
 await click('[data-testid="tune-open"]')
 expect(host.querySelector('[data-testid="block-tuner"]')).toBeNull()
})

it.each([false, true])('persists the latest module choice after a pending save settles (rejection=%s)', async (rejectFirst) => {
 await renderTemplateVariants([templateWithBody('a', '简明模板'), templateWithBody('b', '报道模板')])
 const row = tuningModules().findIndex(select => ['a', 'b'].every(id => [...select.options].some(option => option.value.includes(`:${id}:`))))
 expect(row).toBeGreaterThanOrEqual(0)
 const choose = async (id: string) => {
   const select = tuningModules()[row]
   const desired = [...select.options].find(option => option.value.includes(`:${id}:`))!.value
   await act(async () => {
     select.value = desired
     select.dispatchEvent(new Event('change', { bubbles: true }))
   })
   await flush()
   expect(tuningModules()[row].value).toBe(desired)
 }
 const update = vi.mocked(api.updateTemplate)
 update.mockClear()
 let settle = () => {}
 const original = update.getMockImplementation()!
 update.mockImplementation((id, patch) => id === 'a' && update.mock.calls.filter(([key]) => key === 'a').length === 1
   ? new Promise((resolve, reject) => { settle = () => { if (rejectFirst) reject(new Error('保存暂不可用')); else void original(id, patch).then(resolve, reject) } })
   : original(id, patch))
 await choose('a')
 const writes = () => update.mock.calls.filter(([id]) => id === 'a')
 expect(writes()).toHaveLength(1)
 const first = writes()[0][1].memory
 await choose('b')
 expect(writes()).toHaveLength(1)
 await act(async () => settle())
 await flush()
 expect(writes()).toHaveLength(2)
 expect(writes()[1][1].memory).not.toEqual(first)
})

it.each(['import-file', 'import-images'] as const)('clears the %s picker immediately so the same selection can be retried after a failure', async (id) => {
 const documentPicker = id === 'import-file'
 const endpoint = documentPicker ? vi.mocked(api.importFile) : vi.mocked(api.uploadAssets)
 endpoint.mockRejectedValueOnce(new Error('第一次导入失败'))
 vi.mocked(api.importFile).mockResolvedValue({ text: '# 重试成功', assets: [] } as Awaited<ReturnType<typeof api.importFile>>)
 vi.mocked(api.uploadAssets).mockResolvedValue([asset])
 await render({ initialText: text })
 const picker = host.querySelector<HTMLInputElement>(`[data-testid="${id}"]`)!
 const file = new File(['synthetic'], documentPicker ? '纪要.md' : '活动.png', { type: documentPicker ? 'text/markdown' : 'image/png' })
 // A browser suppresses change when a re-picked file leaves the input value unchanged.
 let selectedPath = ''
 let files: File[] = []
 Object.defineProperties(picker, {
   value: { configurable: true, get: () => selectedPath, set: (v: string) => { selectedPath = v; if (!v) files = [] } },
   files: { configurable: true, get: () => files },
 })
 const selectSame = async () => {
   if (selectedPath) return
   selectedPath = '/synthetic/' + file.name
   files = [file]
   await act(async () => picker.dispatchEvent(new Event('change', { bubbles: true })))
   await flush()
 }
 await selectSame()
 expect(useStore.getState().toast?.text).toContain('第一次导入失败')
 expect(picker.value).toBe('')
 await selectSame()
 expect(endpoint).toHaveBeenCalledTimes(2)
 if (documentPicker) {
   expect(api.importFile).toHaveBeenLastCalledWith(file)
   expect(host.querySelector<HTMLTextAreaElement>('[data-testid="import-text"]')?.value).toContain('重试成功')
 } else {
   expect(api.uploadAssets).toHaveBeenLastCalledWith([file])
   expect(host.textContent).toContain('图片 1 张')
 }
})
