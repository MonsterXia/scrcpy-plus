const assert = require('node:assert/strict')
const { load: loadRenderer } = require('./helpers/workspace-renderer.cjs')
const { test } = require('node:test')
const { JSDOM } = require('jsdom')
const { transformSync } = require('esbuild')
const fs = require('node:fs'), vm = require('node:vm')
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/?page=update' })
global.window=dom.window;global.document=dom.window.document;global.IS_REACT_ACT_ENVIRONMENT=true
const React=require('react'),{act}=React,{createRoot}=require('react-dom/client')

test('an open update window translates its actions, title and body in place without losing focus', async t => {
  const language = require('./helpers/load-automation.cjs')('src/common/util.ts', { mobx: require('mobx') })
  const main = {
    getUpdateState: async () => ({ status: 'available', productName: 'Scrcpy Plus', latestVersion: '2.0.0', canDownload: true }),
  }
  const Update = loadRenderer('src/renderer/update/App.tsx', { 'common/util': language }, {
    main, PRODUCT_NAME: 'Scrcpy Plus', VERSION: '1.0.0',
  }).default
  const root = createRoot(document.getElementById('root'))
  t.after(async () => { await act(async () => root.unmount()) })
  await act(async () => root.render(React.createElement(Update)))
  const button = document.querySelector('button[data-tone=primary]')
  button.focus()
  for (const locale of ['en-US', 'zh-CN', 'en-US']) {
    await act(async () => language.i18n.locale(locale))
    assert.equal(document.querySelector('h1').textContent, language.t('updateFoundTitle'))
    assert.equal(document.querySelector('p').textContent, language.t('updateFoundDescription', { name: 'Scrcpy Plus', version: '2.0.0' }))
    assert.equal(button.textContent, language.t('updateDownload'))
    assert.equal(document.activeElement, button)
  }
})

test('update view ignores stale initial state, supports keyboard action and unsubscribes on unmount',async()=>{
  let receive, initial, unsubscribed=0
  const actions=[]
  const module={exports:{}}
  vm.runInNewContext(transformSync(fs.readFileSync('src/renderer/update/App.tsx','utf8'),{loader:'tsx',jsx:'automatic',format:'cjs'}).code,{
    module,exports:module.exports,PRODUCT_NAME:'Scrcpy Harmony',VERSION:'1.0.4-dev.0',
    main:{on:(_event,cb)=>{receive=cb;return()=>unsubscribed++},getUpdateState:()=>new Promise(resolve=>initial=resolve),updateAction:async value=>actions.push(value)},
    require(id) {
      if (id.startsWith('share/renderer/dialog/')) {
        return loadRenderer('src/' + id + '.tsx')
      }
      if(id==='common/util')return{t:(key,values)=>key==='updateSpeed'?values.speed+'/s':key}
      if(id.endsWith('.scss'))return {panel:'panel',checking:'checking',result:'result',determinate:'determinate'}
      return require(id)
    },
  })
  const root=createRoot(document.getElementById('root'))
  await act(async()=>root.render(React.createElement(module.exports.default)))
  assert.ok(document.querySelector('[role=progressbar]'))
  await act(async()=>receive({status:'available',productName:'Scrcpy Harmony',currentVersion:'1.0.4-dev.0',latestVersion:'2.0.0'}))
  await act(async()=>initial({status:'checking',productName:'Scrcpy Harmony',currentVersion:'1.0.4-dev.0'}))
  assert.equal(document.querySelector('h1').textContent,'updateFoundTitle')
  await act(async()=>document.querySelector('[role=dialog]').dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',bubbles:true})))
  assert.deepEqual(actions,['openRelease'])
  const available = {status:'available',productName:'Scrcpy Plus',currentVersion:'1.0.5',latestVersion:'2.0.0',canDownload:true}
  const press = key => document.querySelector('[role=dialog]').dispatchEvent(new window.KeyboardEvent('keydown',{key,bubbles:true}))
  await act(async()=>receive(available))
  await act(async()=>press('Enter'))
  assert.equal(actions.at(-1),'download')
  await act(async()=>receive({...available,status:'downloading'}))
  const fill = document.querySelector('.determinate')
  await act(async()=>receive({...available,status:'downloading',progress:42}))
  assert.equal(document.querySelector('[role=progressbar]').getAttribute('aria-valuenow'),'42')
  assert.strictEqual(document.querySelector('.determinate'),fill,'keep the fill mounted across progress updates')
  assert.equal(fill.style.transform,'scaleX(0.42)')
  for (const [phase, title] of Object.entries({downloading:'updateDownloading',waiting:'updateWaiting',retrying:'updateRetrying',verifying:'updateVerifying'})) {
    await act(async()=>receive({...available,status:'downloading',progress:42,download:{phase,transferred:4200000,total:10000000,bytesPerSecond:125000}}))
    assert.equal(document.querySelector('h1').textContent,title)
    assert.match(document.body.textContent,/4.20 MB \/ 10.00 MB/)
    if (phase === 'downloading') assert.match(document.body.textContent,/125 KB\/s/)
  }
  await act(async()=>press('Escape'))
  assert.equal(actions.at(-1),'cancel')
  await act(async()=>receive({...available,status:'ready'}))
  const actionsBeforeEnter = actions.slice()
  await act(async()=>press('Enter'))
  assert.deepEqual(actions,actionsBeforeEnter,'restart must activate the explicit install button')
  await act(async()=>document.querySelector('button[data-tone=primary]').click())
  assert.equal(actions.at(-1),'install')
  await act(async()=>root.unmount())
  assert.equal(unsubscribed,1)
})
