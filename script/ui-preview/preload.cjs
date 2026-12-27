const { contextBridge, ipcRenderer } = require('electron')
const listeners = new Map()
const emit = (event, ...args) => (listeners.get(event) || []).forEach(fn => fn(...args))
const scope = { platform: 'harmony', connectionGeneration: 1 }
const target = { ...scope, state: 'ready', key: 'DEMO-DEVICE-001', name: 'Harmony development device', ohosVersion: '6.0', sdkVersion: '20' }
const settings = { theme: process.env.UI_THEME || 'light', language: process.env.UI_LANGUAGE || 'en-US', hdcPath: '', killHdcWhenExit: false, betaUpdate: false }
const values = { panel: process.env.UI_PAGE || 'overview', target: process.env.UI_EMPTY ? null : target, application: {listView: true,sysBundle:false,itemSize:48}, layout:{weights:[35,35,30],attribute:false,border:true} }
let infos = [ ['Notes','com.example.notes','1.2.0',false], ['Browser','com.example.browser','5.0.1',false], ['Photos','com.example.photos','2.4.0',false], ['Development application with a long display name','com.example.long.application.name','1.0.0',false], ['Settings','com.example.settings','6.0.0',true] ].map(([label,bundleName,versionName,system]) => ({label,bundleName,versionName,system,icon:'',apiTargetVersion:20,vendor:'Example vendor',installTime:1793600000000,releaseType:'release',launchEntry:'EntryAbility'}))
if (process.env.UI_MANY) infos = Array.from({length:100}, (_,index)=>({...infos[index%infos.length],label:`Sample application ${String(index+1).padStart(3,'0')}`,bundleName:`com.example.sample${index+1}`,system:false}))
if (process.env.UI_ZERO) infos=[]
if (process.env.UI_LONG_APP && infos[0]) infos[0].label = 'Very long sample application name '.repeat(60)
const image = require('node:fs').readFileSync(require('node:path').join(__dirname,'sample-screen.png')).toString('base64')
const guarded = async value => { if(process.env.UI_ERROR) throw new Error('Simulated read failure'); return value }
let next = 1
let sampleLogs = ['Simulated application log — UI verification only\n']
let annotated, confirmed = false
if (process.env.UI_ANNOTATION) contextBridge.exposeInMainWorld('annotationFixture', {
  confirm: () => { confirmed = true },
  result: () => annotated,
})
function syntheticScreen() {
  const canvas = document.createElement('canvas')
  canvas.width = 360
  canvas.height = 720
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, 360, 720)
  ctx.fillStyle = '#14387b'
  ctx.font = 'bold 24px system-ui'
  ctx.fillText('Private fixture', 76, 128)
  return canvas.toDataURL().split(',')[1]
}
const main = {
  getLanguage: async () => settings.language, getTheme: async () => ipcRenderer.invoke('fixture-theme'),
  getDevices: async () => ({ targets: process.env.UI_EMPTY ? [] : [target], errors: [] }),
  listDeviceFileRecoveries: async () => [],
  getMirrorSessions: async () => [],
  getMirrorLayout: async () => 'independent',
  getHarmonyTargets: async () => process.env.UI_EMPTY ? [] : [target], getMainStore: async key => values[key],
  setMainStore: async (key, value) => { values[key] = value; emit('changeMainStore', key,value) },
  getSettingsStore: async key => settings[key],
  setSettingsStore: async (key,value) => { settings[key]=value; emit('changeSettingsStore',key,value); if(key==='theme') { const resolved=await ipcRenderer.invoke('fixture-theme',value);document.body.classList.toggle('-theme-with-dark-background',resolved==='dark');emit('updateTheme') } },
  getMemStore: async key => key==='targets' ? (process.env.UI_EMPTY?[]:[target]) : null,
  setMemStore: async () => {},
  on: (event, callback) => { if (!listeners.has(event)) listeners.set(event, []); listeners.get(event).push(callback); return () => { listeners.set(event, listeners.get(event).filter(fn => fn !== callback)) } },
  getDeviceOverview: async () => guarded({ name: target.name, brand:'Example vendor',model:'Development model',serialNum:target.key,kernelVersion:'Linux 5.10 (sample)',processor:'Example processor',abi:'arm64',physicalResolution:'360x720',memTotal:12884901888 }),
  getBundles: async (_,system) => guarded({ names: infos.filter(x=>system||!x.system).map(x=>x.bundleName), scope }),
  getBundleInfos: async (_,names) => guarded(process.env.UI_METADATA_EMPTY ? [] : infos.filter(x=>names.includes(x.bundleName) && (!process.env.UI_PARTIAL || x.bundleName !== 'com.example.notes'))),
  startBundle: async () => {},stopBundle:async()=>{},cleanBundleCache:async()=>{},cleanBundleData:async()=>{},uninstallBundle:async()=>{},
  getProcesses: async () => guarded({ rows: [{name:'com.example.notes','%cpu':'0.4','time+':'0:12.14',res:'96M',pid:'1234',user:'u0_a10'},{name:'com.example.browser','%cpu':'1.2','time+':'0:28.21',res:'120M',pid:'1235',user:'u0_a11'}], scope }),
  getTopBundle: async () => guarded({name:'com.example.browser',pid:1235}),
  getWebviews: async () => guarded([{
    id: 'demo-webview',
    title: 'Example documentation',
    url: 'https://example.com/docs/overview',
    type: 'page',
    webSocketDebuggerUrl: 'ws://localhost/devtools/page/demo-webview',
    desktopWebSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/demo-webview',
    faviconUrl: '',
  }]),
  listForwards: async()=>guarded([{local:'tcp:8080',remote:'tcp:8080'}]), listReverses:async()=>guarded([]),forward:async()=>{},reverse:async()=>{},removeForward:async()=>{},removeReverse:async()=>{},inputKey:async()=>{},
  saveIosWdaScreenshot: async (png, id, variant) => {
    if (!process.env.UI_ANNOTATION || variant !== 'annotated' || !id) throw Error('Unexpected screenshot save')
    if (!confirmed) return false
    annotated = png
    return true
  },
  cancelIosWdaSnapshot: async () => {},
  screencap: async()=>guarded(process.env.UI_ANNOTATION ? syntheticScreen() : image), dumpLayout:async()=>guarded('<hierarchy><node bounds="[0,0][360,720]" type="Column" id="root"><node bounds="[20,40][340,100]" type="Text" text="Example screen"/><node bounds="[20,130][340,200]" type="Button" text="Continue" clickable="true"/></node></hierarchy>'),
  createShell: async () => { await guarded(null); return 'shell-' + next++ },
  activateShell: async id => emit('shellData', id, 'Simulated device session\r\n$ '),
  writeShell: async (id, text) => emit('shellData', id, text), killShell: async () => {},
  openDeviceLogs:async()=>{await guarded(null);const id='hilog-'+next++;setTimeout(()=>emit('deviceLogEntry',id,{date:new Date(),pid:1234,tid:1234,level:4,type:0,domain:'0001',tag:'Sample',processName:'com.example.notes:worker',message:'Simulated log entry: renderer preview ready.'}),150);return id},closeDeviceLogs:async()=>{},pauseDeviceLogs:async()=>{},resumeDeviceLogs:async()=>{},
  getLogs: async requestId => {
    const snapshot = sampleLogs.slice()
    if (typeof requestId === 'string') emit('terminalLogBoundary', requestId)
    return snapshot
  },
  clearLogs: async requestId => {
    sampleLogs = []
    if (typeof requestId === 'string') emit('terminalLogBoundary', requestId)
    return 0
  },
  saveApplicationLogs: async () => false,
  getCpuAndMem:async()=>({cpu:1.2,memory:1024*128}),getProcessData:async()=>[{name:process.env.UI_LONG_PROCESS ? 'Very long sample process title '.repeat(100) : 'Main process (sample)',pid:100,memory:128000,cpu:1.2,type:'Browser',webContentsId:0}],
  showOpenDialog:async()=>process.env.UI_INSTALL_PATH
    ? {canceled:false,filePaths:[process.env.UI_INSTALL_PATH]}
    : {canceled:true,filePaths:[]},
  installBundle:async()=>{},isCustomTitlebar:async()=>false,
  showContextMenu:async()=>{},openExternal:async()=>{},openWindow:async()=>{},openDevtools:async()=>{},debugMainProcess:async()=>{},killProcess:async()=>{},
  showScreencast:async()=>{throw new Error('Visual fixture only')},openHdcCli:async()=>{throw new Error('Visual fixture only')},relaunch:async()=>{},
}
contextBridge.exposeInMainWorld('main',main)
contextBridge.exposeInMainWorld('preload',{setTitle:()=>{},getPathForFile:()=>''})
contextBridge.exposeInMainWorld('node',{existsSync:()=>false})
async function syncTheme() {
  const theme = await ipcRenderer.invoke('fixture-theme')
  if (document.body) document.body.classList.toggle('-theme-with-dark-background',theme==='dark')
  emit('updateTheme')
}
ipcRenderer.on('fixture-theme-updated',()=>void syncTheme())
window.addEventListener('DOMContentLoaded',()=>void syncTheme())
