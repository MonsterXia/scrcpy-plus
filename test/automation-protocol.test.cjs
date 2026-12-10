const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const request = (patch = {}) => ({ apiVersion: 1, requestId: 'test-1', clientId: 'cli-test', operation: 'devices.list', params: {}, ...patch })

test('protocol rejects unknown fields, operations and invalid deadlines before dispatch', () => {
  const { parseRequest } = load('src/common/automation/protocol.ts')
  for (const patch of [{ operation: 'invoke' }, { params: { target: 'implicit' } }, { timeoutMs: NaN }, { timeoutMs: 0 }, { timeoutMs: 600001 }, { timeoutMs: 1.5 }, { extra: true }, { clientId: '' }, { params: null }]) {
    assert.throws(() => parseRequest(request(patch)), { code: 'INVALID_ARGUMENT' })
  }
  assert.throws(() => parseRequest(request({ apiVersion: 2 })), { code: 'VERSION_MISMATCH' })
  assert.equal(parseRequest(request()).timeoutMs, 30000)
  assert.equal(parseRequest(request({ timeoutMs: 1 })).timeoutMs, 1)
})

test('capabilities distinguish platform support, implemented actions and authorization', () => {
  const { deviceCapabilities } = load('src/common/automation/capabilities.ts')
  const enabled = new Set(['input.tap', 'screen.capture'])
  const ios = deviceCapabilities({ key: 'ios:airplay-receiver', platform: 'ios', state: 'waiting' }, enabled)
  assert.equal(ios['input.tap'].supported, false)
  assert.equal(ios['screen.capture'].supported, false)
  assert.equal(ios['screen.capture'].available, false)
  const harmony = deviceCapabilities({ key: 'h1', platform: 'harmony', state: 'unauthorized' }, enabled)
  assert.equal(harmony['input.tap'].supported, true)
  assert.equal(harmony['input.tap'].available, false)
  const missing = deviceCapabilities({ key: 'a1', platform: 'android', state: 'ready' }, new Set())
  assert.equal(missing['input.tap'].supported, false)
  assert.equal(missing['input.tap'].reason, 'not-implemented')
})

test('service preserves devices from successful providers and exposes structured provider errors', async () => {
  const { createAutomationService } = load('src/main/automation/service.ts')
  const service = createAutomationService({ instanceId: 'instance-test', version: 'test', discover: async () => ({ targets: [{ key: 'a1', name: 'Android', platform: 'android', state: 'ready' }], errors: ['harmony'] }) })
  const context = { clientId: 'cli-test', deadline: Date.now() + 1000, signal: new AbortController().signal }
  const result = await service.dispatch(request(), context)
  assert.equal(result.ok, true)
  assert.equal(result.data.devices[0].key, 'a1')
  assert.deepEqual(result.data.errors, [{ platform: 'harmony', code: 'DISCOVERY_FAILED' }])
  assert.equal('error' in result, false)
  const missing = await service.dispatch(request({ operation: 'devices.capabilities', params: { device: 'absent' } }), context)
  assert.equal(missing.error.code, 'UNAVAILABLE')
  const empty = createAutomationService({ instanceId: 'empty', version: 'test', discover: async () => ({ targets: [], errors: [] }) })
  const absent = await empty.dispatch(request({ operation: 'devices.capabilities', params: { device: 'absent' } }), context)
  assert.equal(absent.error.code, 'NOT_FOUND')
  assert.equal('data' in missing, false)
})

test('unexpected backend errors are sanitized and error exit codes remain machine-readable', async () => {
  const { createAutomationService } = load('src/main/automation/service.ts')
  const { exitCode } = load('src/common/automation/protocol.ts')
  const service = createAutomationService({ instanceId: 'test', version: 'test', discover: async () => { throw Error('private-device-secret') } })
  const result = await service.dispatch(request(), { clientId: 'cli-test', deadline: Date.now() + 1000, signal: new AbortController().signal })
  assert.equal(result.ok, false)
  assert.equal(JSON.stringify(result).includes('private-device-secret'), false)
  for (const [code, expected] of [['INVALID_ARGUMENT',2], ['VERSION_MISMATCH',2], ['UNSUPPORTED',3], ['NOT_FOUND',4], ['UNAVAILABLE',4], ['BUSY',4], ['UNAUTHORIZED',5], ['TIMEOUT',6], ['OUTCOME_UNKNOWN',7], ['INTERNAL',7], ['CANCELLED',130]]) assert.equal(exitCode({ ok: false, error: { code } }), expected)
})
test('session and observation contracts require explicit identities and bounded gestures',()=>{
 const {parseRequest,publicSchema}=load('src/common/automation/protocol.ts')
 assert.ok(publicSchema().operations['sessions.start'])
 for(const [operation,params] of [['sessions.stop',{session:'s'}],['input.tap',{session:'s',x:1,y:2}],['input.swipe',{session:'s',frame:'f',x:1,y:2,toX:3,toY:4,durationMs:10001}],['screen.capture',{session:'s',maxAgeMs:-1}]])assert.throws(()=>parseRequest(request({operation,params})),{code:'INVALID_ARGUMENT'})
 assert.equal(parseRequest(request({operation:'input.tap',params:{session:'s',frame:'f',x:1,y:2}})).params.frame,'f')
})

test('USB iOS input capabilities are available only in a running device session', () => {
 const { deviceCapabilities } = load('src/common/automation/capabilities.ts')
 const target = {key:'ios:01234567',platform:'ios',transport:'usb',state:'ready'}
 const operations = new Set(['input.tap','input.swipe','input.text','input.key'])
 assert.equal(deviceCapabilities(target,operations,false)['input.tap'].supported,true)
 assert.equal(deviceCapabilities(target,operations,false)['input.tap'].available,false)
 assert.equal(deviceCapabilities(target,operations,true)['input.tap'].available,true)
})

test('new workspace commands advertise USB capabilities, port directions and AirPlay boundaries', () => {
  const {operations,parseRequest} = load('src/common/automation/protocol.ts')
  const {deviceCapabilities} = load('src/common/automation/capabilities.ts')
  const enabled = new Set(Object.keys(operations))
  const cap = (platform,transport) => deviceCapabilities({key: platform === 'ios' && transport === 'receiver' ? 'ios:airplay-receiver' : 'device',platform,transport,state:'ready'},enabled)
  for (const platform of ['android','harmony','ios']) {
    const tools = cap(platform,'usb')
    for (const op of ['webviews.list','webviews.dom','files.list','layout.dump','apps.top','screen.snapshot'])
      assert.equal(tools[op].available,true,platform+' '+op)
    assert.deepEqual(tools['ports.add'].directions,platform === 'ios' ? ['forward'] : ['forward','reverse'])
  }
  const phone = cap('ios','usb')
  assert.equal(phone['processes.stop'].available,true)
  for (const op of ['shell.run','apps.clear-data','apps.clear-cache']) assert.equal(phone[op].supported,false)
  assert.deepEqual(Object.keys(cap('ios','receiver')).filter(key=>cap('ios','receiver')[key].supported).sort(),[])
  assert.deepEqual(parseRequest(request({operation:'apps.start',params:{device:'ios:phone',bundle:'com.example.app'}})).params,{device:'ios:phone',bundle:'com.example.app'})
  for (const [op,params] of [['webviews.dom',{device:'h'}],['processes.stop',{device:'ios:phone',pid:1,bundle:'app'}]])
    assert.throws(()=>parseRequest(request({operation:op,params})),{code:'INVALID_ARGUMENT'})
})

test('a completed action keeps its acknowledgement when its deadline has just elapsed', async () => {
  const { createAutomationService } = load('src/main/automation/service.ts')
  const service = createAutomationService({ instanceId: 'local', version: 'test' })
  const context = { clientId: 'cli-test', deadline: Date.now() + 1000, signal: new AbortController().signal }
  service.register('mirrors.arrange', async () => {
    context.deadline = Date.now() - 1
    return { arranged: true }
  })
  const result = await service.dispatch(request({ operation: 'mirrors.arrange', params: { layout: 'independent' } }), context)
  assert.equal(result.ok, true, JSON.stringify(result))
})

test('each published operation accepts its required shape and rejects explicit null, missing or unknown parameters', () => {
  const { operations, parseRequest } = load('src/common/automation/protocol.ts')
  for (const [operation, schema] of Object.entries(operations)) {
    const params = Object.fromEntries(schema.required.map(name => {
      const rule = schema.parameters[name]
      const value = rule.enum?.[0] ?? (rule.type === 'string' ? 'x' : rule.type === 'boolean' ? false : rule.minimum ?? 0)
      return [name, value]
    }))
    const valid = request({ operation, params })
    assert.equal(parseRequest(valid).operation, operation)
    assert.throws(() => parseRequest({ ...valid, timeoutMs: null }), { code: 'INVALID_ARGUMENT' })
    assert.throws(() => parseRequest({ ...valid, params: { ...params, unused: true } }), { code: 'INVALID_ARGUMENT' })
    for (const key of schema.required) {
      const incomplete = { ...params }
      delete incomplete[key]
      assert.throws(() => parseRequest({ ...valid, params: incomplete }), { code: 'INVALID_ARGUMENT' })
    }
  }
})
