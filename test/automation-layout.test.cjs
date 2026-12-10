const {test}=require('node:test'),assert=require('node:assert/strict'),load=require('./helpers/load-automation.cjs')

test('side-by-side layout reports fullscreen instead of silently arranging only a subset', () => {
 const arrangement = load('src/main/window/arrangeMirrors.ts')
 let closed = 0
 const layout = load('src/main/window/mirrorLayout.ts', {
   './arrangeMirrors': arrangement,
   './mergedMirrors': { getMergedMirrorWindow() {}, closeMergedMirrors() { closed++ } },
 })
 const area = { x: 0, y: 0, width: 1200, height: 700 }
 const sources = [true, false].map((full, id) => ({ deviceKey: String(id), window: {
   id, isDestroyed: () => false, isFullScreen: () => full, isMaximized: () => false, isMinimized: () => false,
   getBounds: () => area, setMinimumSize() {}, setBounds() { assert.fail('partial arrange') }, show() {},
 } }))
 assert.throws(() => arrangement.arrangeMirrors(sources.map(source => source.window), area), /full screen/i)
 assert.throws(() => layout.applyMirrorLayout({ layout: 'side-by-side' }, () => sources, area), /full screen/i)
 assert.equal(layout.getMirrorLayout(() => sources), 'independent')
 assert.equal(closed, 0)
})
test('shared layout export escapes XML attributes without mutating the captured tree',()=>{
 const {toHierarchyXml}=load('src/main/lib/hdc/layoutXml.ts')
 const tree={attributes:{type:'Text',text:'a & "b" <c>',id:'test'},children:[]};const before=JSON.stringify(tree)
 assert.equal(toHierarchyXml(tree),'<Text text="a &amp; &quot;b&quot; &lt;c&gt;" id="test"></Text>');assert.equal(JSON.stringify(tree),before)
})
test('layout export rejects excessive size and cyclic trees instead of partial XML',()=>{
 const {toHierarchyXml}=load('src/main/lib/hdc/layoutXml.ts');const tree={attributes:{type:'Node'},children:[]};tree.children.push(tree)
 assert.throws(()=>toHierarchyXml(tree),/layout/)
 assert.throws(()=>toHierarchyXml({attributes:{type:'Node',text:'a'.repeat(1024*1024)},children:[]}),/layout/)
})
