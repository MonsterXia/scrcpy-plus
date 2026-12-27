// Explicitly simulated devices; real Electron window/IPC/Canvas and production
// automation controller/service/transport. Never opens USB or HDC connections.
import { app, BrowserWindow, ipcMain } from 'electron'
import { readFile, writeFile } from 'node:fs/promises'
import * as path from 'node:path'
import { workspaceArtifact } from '../../../src/main/automation/adapters/workspaceArtifacts'
import { AutomationController } from '../../../src/main/automation/controller'
import { createAutomationService } from '../../../src/main/automation/service'
import { startAutomationServer } from '../../../src/main/automation/server'
import { registerSessionOperations } from '../../../src/main/automation/sessionOperations'
const root = process.env.AUTOMATION_PROBE_ROOT!
app.setPath('userData',path.join(root,'profile'))
app.on('window-all-closed',()=>{})
void app.whenReady().then(async()=>{
  type Simulated={ win: BrowserWindow; observer: ReturnType<AutomationController['attach']>; touches: number[][] }
  const views=new Map<string,Simulated>()
  const target = { key:'simulated:android',name:'SIMULATED Android — no device connected',platform:'android' as const,state:'ready' as const,ohosVersion:'',sdkVersion:'' }
  const second = { ...target, key:'simulated:second', name:'SIMULATED Second' }
  const discover=async()=>({targets:[target,second],errors:[]})
  const controller=new AutomationController({instanceId:'simulated-electron',ipc:ipcMain,discover,
    open:async(t,gui)=>{
      const win=new BrowserWindow({show:false,width:300,height:200,webPreferences:{preload:path.join(root,'preload.cjs'),contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}})
      const observer=controller.attach({target:t,window:win,gui,hasPaintedDisplay:display=>display.geometryEpoch===1,close:async()=>{win.destroy()}})
      views.set(t.key,{ win, observer, touches:[] })
      win.on('close',event=>{if(observer.closeRequested())event.preventDefault()})
      win.on('closed',()=>{observer.closed();views.delete(t.key)})
      await win.loadFile(path.join(root,'index.html'))
    },input:(t)=>{
      const {win,touches}=views.get(t.key)!
      const send=async()=>win.webContents.send('simulatedInput')
      return {touch:async (phase,x,y)=>{if(phase==='up'){touches.push([x,y]);await send()}},text:send,key:send,scroll:send}
    }})
  const service=createAutomationService({instanceId:'simulated-electron',version:'SIMULATED',discover})
  registerSessionOperations(service,controller)
  service.register('layout.dump',async p=>workspaceArtifact('application/xml',
    Buffer.from('<hierarchy rotation="0"><node class="android.widget.Button" clickable="true" bounds="[12,80][384,150]" text="'+
      (views.get(p.device as string)?.touches.length?'Input received':'Waiting for input')+'"/></hierarchy>'),{width:480,height:200}))
  const server=await startAutomationServer({profilePath:path.join(root,'profile'),instanceId:'simulated-electron',dispatch:service.dispatch})
  await writeFile(path.join(root,'ready.json'),JSON.stringify({ready:true,pid:process.pid}))
  let serial='',busy=false
  const poll=setInterval(async()=>{
    if(busy)return;busy=true
    try{
      const command=JSON.parse(await readFile(path.join(root,'command.json'),'utf8'))
      if(command.id===serial)return
      serial=command.id
      const {win,observer,touches}=views.get(target.key)??{}
      if(command.action==='gui-open')observer?.guiOpened()
      if(command.action==='gui-close')win?.close()
      const status={id:serial,touches,second:views.get(second.key)?.touches,visible:win&&!win.isDestroyed()?win.isVisible():false,destroyed:!win||win.isDestroyed(),windows:BrowserWindow.getAllWindows().length}
      await writeFile(path.join(root,'result.json'),JSON.stringify(status))
      if(command.action==='quit'){clearInterval(poll);await server.close();app.exit(0)}
    }catch{/* Parent has not submitted a complete command yet. */}finally{busy=false}
  },25)
})
