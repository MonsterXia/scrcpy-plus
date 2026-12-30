const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path')
const {execFileSync}=require('node:child_process'),load=require('./helpers/load-automation.cjs')
const {Client}=require('@modelcontextprotocol/client'),{StdioClientTransport}=require('@modelcontextprotocol/client/stdio')
let root,entry
before(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'plus-mcp-'))
  entry = path.join(root, 'mcp.cjs')
  execFileSync(process.execPath, ['script/build-cli.mjs', '--out', root])
})
after(async()=>{if(root)await fs.rm(root,{recursive:true,force:true})})
async function fixture(t,dispatch,protocolVersion){
 const profilePath=await fs.mkdtemp(path.join(os.tmpdir(),'plus-mcp-profile-'));t.after(()=>fs.rm(profilePath,{recursive:true,force:true}))
 const server=await load('src/main/automation/server.ts').startAutomationServer({profilePath,dispatch});t.after(()=>server.close())
 const transport=new StdioClientTransport({command:process.execPath,args:[entry,'--profile',profilePath,'--client','mcp-test'],stderr:'pipe'})
 let stderr='';transport.stderr?.on('data',data=>stderr+=data)
 const client=new Client({name:'automation-test',version:'1'},{versionNegotiation:{mode:protocolVersion==='2025-11-25'?'legacy':{pin:'2026-07-28'}}});await client.connect(transport);t.after(()=>client.close())
 return {client,profilePath,stderr:()=>stderr}
}
const ok=(r,data)=>({apiVersion:1,requestId:r.requestId,ok:true,data})
test('stdio keeps a denied input request separate from the declared purpose and grants', async t => {
  const { trackAutomation } = load('src/main/automation/phoneClients.ts')
  const service = trackAutomation(async r => ({
    apiVersion: 1, requestId: r.requestId, ok: false,
    error: { code: 'UNAUTHORIZED', outcome: 'not-started', retryable: false, message: 'private-reason' },
  }), {
    leases: () => [], get: sessionId => ({ sessionId, platform: 'android', deviceKey: 'private-device' }),
  })
  const { client } = await fixture(t, service.dispatch)
  const result = await client.callTool({
    name: 'input_text', arguments: { session: 'private-session', text: 'private-input' },
    _meta: { 'scrcpy-plus/purpose': 'enter', description: 'private-explanation' },
  })
  assert.equal(result.structuredContent.error.code, 'UNAUTHORIZED')
  assert.equal(service.activity.length, 1)
  const [row] = service.activity
  assert.equal(row.receipt, 'denied')
  assert.equal(row.basis, undefined)
  assert.equal(row.required, 'input')
  assert.equal(row.claim.mode, 'full')
  assert.equal(row.claim.tool, 'input.text')
  assert.equal(row.claim.purpose, 'enter')
  assert.ok(row.claim.allow.includes('input'))
  assert.match(row.device, /^[0-9a-f]{12}$/)
  assert.doesNotMatch(JSON.stringify(row), /private|mcp-test/)
})
test('real SDK stdio lists shared schemas, validates before dispatch and preserves structured errors',async t=>{
 let calls=0;const f=await fixture(t,async r=>{calls++;return r.operation==='input.key'?{apiVersion:1,requestId:r.requestId,ok:false,error:{code:'UNSUPPORTED',message:'view only',retryable:false,outcome:'not-started'}}:ok(r,{devices:[]})})
 const {tools}=await f.client.listTools();const schema=load('src/common/automation/protocol.ts').operations
 assert.equal(tools.length,Object.keys(schema).length)
 const hidden = ['phone_draft','workflow_draft','phone_review','workflow_review','phone_analyze_failure','workflow_analysis','phone_explore','workflow_explore']
 assert.ok(!tools.some(({name})=>hidden.includes(name)))
 const {operations}=load('src/common/automation/protocol.ts').publicSchema()
 for(const operation of ['workflow.draft','workflow.review','workflow.analysis','workflow.explore']) assert.equal(Object.hasOwn(operations,operation),false)
 for(const name of hidden) assert.equal((await f.client.callTool({name,arguments:{}})).isError,true)
 const tap=tools.find(t=>t.name==='input_tap');assert.equal(tap.inputSchema.additionalProperties,false);assert.equal(tap.annotations.readOnlyHint,false);assert.equal(tap.annotations.destructiveHint,true)
 assert.equal(tools.find(t=>t.name==='screen_capture').annotations.readOnlyHint,true)
 const invalid=await f.client.callTool({name:'input_tap',arguments:{session:'s',frame:'f',x:-1,y:1}});assert.equal(invalid.isError,true);assert.equal(calls,0)
 const devices=await f.client.callTool({name:'devices_list',arguments:{}});assert.equal(devices.structuredContent.ok,true);assert.equal(calls,1)
 const unsupported=await f.client.callTool({name:'input_key',arguments:{session:'ios',key:'home'}});assert.equal(unsupported.isError,true);assert.equal(unsupported.structuredContent.error.code,'UNSUPPORTED')
 assert.equal(f.stderr(),'')
})
test('MCP returns native image and embedded file bytes with metadata, including empty logs, on legacy clients',async t=>{
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aS6kAAAAASUVORK5CYII=','base64')
 const f=await fixture(t,async r=>ok(r,r.operation==='screen.capture'?{frame:{frameId:'f',mimeType:'image/png'},bytes:png}:{artifact:{artifactId:'00000000-0000-4000-8000-000000000000',mimeType:'text/plain',byteLength:0},bytes:Buffer.alloc(0)}),'2025-11-25')
 const frame=await f.client.callTool({name:'screen_capture',arguments:{session:'s'}});assert.deepEqual(Buffer.from(frame.content.find(c=>c.type==='image').data,'base64'),png);assert.equal(frame.structuredContent.data.frame.frameId,'f');assert.equal(frame.structuredContent.data.bytes,undefined)
 const log=await f.client.callTool({name:'logs_capture',arguments:{device:'h'}});assert.equal(log.content.find(c=>c.type==='resource').resource.blob,'');assert.equal(log.structuredContent.data.artifact.byteLength,0)
})
test('stdio cancellation reaches HTTP work without retries; connection remains usable',async t=>{
 let start,cancel,calls=0;const started=new Promise(r=>start=r),cancelled=new Promise(r=>cancel=r)
 const f=await fixture(t,async(r,c)=>{calls++;if(r.operation==='shell.run'){start();c.signal.addEventListener('abort',cancel,{once:true});return new Promise(()=>{})}return ok(r,{ready:true})})
 const abort=new AbortController();const pending=f.client.callTool({name:'shell_run',arguments:{device:'h',command:'wait'}},{signal:abort.signal});await started;abort.abort();await assert.rejects(pending)
 await Promise.race([cancelled,new Promise((_,reject)=>{const timer=setTimeout(()=>reject(Error('cancellation not forwarded')),2000);timer.unref()})])
 const status=await f.client.callTool({name:'service_status',arguments:{}});assert.equal(status.structuredContent.ok,true);assert.equal(calls,2)
})

test('standalone Harmony snapshots return native JPEG content and artifact metadata', async t => {
  const bytes = Buffer.from([255, 216, 255, 217])
  const f = await fixture(t, async request => ok(request, {
    artifact: { artifactId: 'fixture', mimeType: 'image/jpeg', byteLength: bytes.length }, bytes,
  }))
  const snapshot = await f.client.callTool({ name: 'screen_snapshot', arguments: { device: 'h' } })
  const image = snapshot.content.find(item => item.type === 'image')
  assert.equal(image.mimeType, 'image/jpeg')
  assert.deepEqual(Buffer.from(image.data, 'base64'), bytes)
  assert.equal(snapshot.structuredContent.data.frame, undefined)
})

test('MCP stdio reports an in-flight snapshot deadline as non-retryable unknown', { timeout: 10000 }, async t => {
  const calls = []
  const f = await fixture(t, async (request, context) => {
    calls.push(request.operation)
    if (request.operation === 'service.status') return ok(request, { ready: true })
    context.reportSnapshotTransfer(true)
    return new Promise(() => {})
  })
  const snapshot = await f.client.callTool({
    name: 'screen_snapshot', arguments: { device: 'fixture', timeoutMs: process.platform === 'win32' ? 3000 : 150 },
  })
  assert.equal(snapshot.isError, true)
  const { code, outcome, retryable } = snapshot.structuredContent.error
  assert.deepEqual({ code, outcome, retryable }, { code: 'OUTCOME_UNKNOWN', outcome: 'unknown', retryable: false })
  const status = await f.client.callTool({ name: 'service_status', arguments: {} })
  assert.equal(status.structuredContent.ok, true)
  assert.deepEqual(calls, ['screen.snapshot', 'service.status'])
})

test('merged capture returns the PNG inline without device or session arguments', async t => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aS6kAAAAASUVORK5CYII=', 'base64')
  const f = await fixture(t, async request => {
    assert.equal(request.operation, 'mirrors.capture')
    assert.deepEqual(request.params, {})
    return ok(request, { artifact: {artifactId: 'window', mimeType: 'image/png', byteLength: png.length, width: 1, height: 1}, bytes: png })
  })
  const result = await f.client.callTool({name: 'mirrors_capture', arguments: {}})
  const image = result.content.find(item => item.type === 'image')
  assert.equal(image.mimeType, 'image/png')
  assert.deepEqual(Buffer.from(image.data, 'base64'), png)
  assert.equal(result.structuredContent.data.artifact.width, 1)
})

test('WebView DOM returns bounded HTML as an embedded resource with its truncation flag', async t => {
  const bytes = Buffer.from('<html lang="zh">设备</html>')
  const f = await fixture(t, async request => {
    assert.equal(request.operation, 'webviews.dom')
    assert.deepEqual(request.params, { device: 'selected', targetId: 'page' })
    return ok(request, { artifact: { artifactId: 'page', mimeType: 'text/html', byteLength: bytes.length, truncated: true }, bytes })
  })
  const result = await f.client.callTool({ name: 'webviews_dom', arguments: { device: 'selected', targetId: 'page' } })
  const { resource } = result.content.find(item => item.type === 'resource')
  assert.equal(resource.mimeType, 'text/html')
  assert.deepEqual(Buffer.from(resource.blob, 'base64'), bytes)
  assert.equal(result.structuredContent.data.artifact.truncated, true)
})
