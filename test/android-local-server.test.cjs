const { test } = require('node:test')
const assert = require('node:assert/strict')
const net = require('node:net')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { buildSync } = require('esbuild')
const temp = fs.mkdtempSync(path.join(os.tmpdir(),'plus-local-adb-test-'))
buildSync({entryPoints:['src/main/lib/devices/androidServer.ts'],bundle:true,platform:'node',format:'cjs',outfile:path.join(temp,'server.cjs')})
const {watchEmulator,connectLocalAdb,discoverLocalAdb,LocalAdbConnector}=require(path.join(temp,'server.cjs'))
process.on('exit',()=>fs.rmSync(temp,{recursive:true,force:true}))
async function server(t,devices='phone device model:Phone transport_id:7\nother device transport_id:9\n',brand='Google') {
 const calls=[], sockets=new Set();let mirrorConnections=0
 const string=s=>s.length.toString(16).padStart(4,'0')+s
 const listener=net.createServer(socket=>{
  sockets.add(socket);socket.on('close',()=>sockets.delete(socket));socket.on('error',()=>{})
  let buffered=Buffer.alloc(0)
  socket.on('data',chunk=>{
   buffered=Buffer.concat([buffered,chunk])
   while(buffered.length>=4){const size=parseInt(buffered.subarray(0,4).toString(),16);if(buffered.length<size+4)return
    const command=buffered.subarray(4,size+4).toString();buffered=buffered.subarray(size+4);calls.push(command)
    if(command==='host:devices-l'||command==='host:track-devices-l'){if(devices!==null)socket.write('OKAY'+string(typeof devices==='function'?devices():devices))}
    else if(command==='host:transport-id:7')socket.write('OKAY')
    else if(command==='shell:getprop ro.product.brand'){
      socket.write('OKAY')
      if(brand!==null)socket.end(brand+'\r\n')
    }
    else if(command==='host:features')socket.write('OKAY'+string(''))
    else if(command==='host:version')socket.write('OKAY'+string('0029'))
    else if(command==='host-transport-id:7:wait-for-any-disconnect')socket.write('OKAY')
    else if(command==='localabstract:scrcpy_00000001'){socket.write('OKAY');if(mirrorConnections++===0)socket.write(Buffer.from([0]))}
    else if(command==='shell:echo test'){socket.write('OKAYtest');socket.end()}
    else socket.end('FAIL'+string('unexpected request'))
   }
  })
 })
 await new Promise(r=>listener.listen(0,'127.0.0.1',r))
 t.after(async()=>{for(const s of sockets)s.destroy();await new Promise(r=>listener.close(r))})
 const connect=()=>new LocalAdbConnector(listener.address().port)
 return {calls,sockets,connector:connect(),connect,setDevices:next=>{devices=next}}
}
test('local ADB binds the exact transport and closes only its own sockets',async t=>{
 const f=await server(t), adb=await connectLocalAdb('phone',f.connector)
 assert.equal(adb.serial,'phone')
 const socket=await adb.createSocket('shell:echo test'),reader=socket.readable.getReader();let output=''
 for(;;){const chunk=await reader.read();if(chunk.done)break;output+=Buffer.from(chunk.value).toString()}
 assert.equal(output,'test');reader.releaseLock();await adb.close()
 await new Promise(setImmediate)
 assert.ok(f.calls.includes('host:transport-id:7'))
 assert.ok(f.calls.every(c=>!c.includes('kill')&&!c.includes('reconnect')&&!c.includes('transport-id:9')))
 await assert.rejects(f.connector.connect(),/closed/)
})
for(const devices of ['other device transport_id:9\n','phone unauthorized transport_id:7\n','phone device transport_id:7\nphone device transport_id:9\n'])test('local ADB rejects absent, unauthorized or ambiguous serial: '+devices.trim().replaceAll('\n',';'),async t=>{
 const f=await server(t,devices);await assert.rejects(connectLocalAdb('phone',f.connector),/unavailable/)
 assert.deepEqual(f.calls,['host:devices-l']);await assert.rejects(f.connector.connect(),/closed/)
})
test('local ADB rejects serial command injection before connecting',async t=>{
 const f=await server(t);await assert.rejects(connectLocalAdb('phone:kill',f.connector),/Invalid/);assert.deepEqual(f.calls,[])
})

test('a selected ADB attachment cannot open a different transport on the inner enumeration', async t => {
  const f = await server(t)
  const selected = await connectLocalAdb('phone', f.connector, 7n)
  assert.equal(selected.transport.transportId, 7n)
  await selected.close()
  for (const inventory of [
    'phone device transport_id:9\n',
    'phone device transport_id:7\nphone offline transport_id:9\n',
    'phone device transport_id:7\nother device transport_id:7\n',
  ]) {
    f.setDevices(inventory)
    const connector = f.connect()
    const before = f.calls.length
    await assert.rejects(connectLocalAdb('phone', connector, 7n), /unavailable|changed/)
    assert.deepEqual(f.calls.slice(before).filter(call => call.startsWith('host:transport-id:')), [])
    await assert.rejects(connector.connect(), /closed/)
  }
})

test('USB selection rejects reused transport and changed descriptors at either ADB enumeration', async t => {
  const original = 'phone device model:Phone product:Old transport_id:7\n'
  const other = 'phone device model:Phone product:Other transport_id:7\n'
  const f = await server(t, other)
  const expected = { model: 'Phone', product: 'Old' }
  await assert.rejects(connectLocalAdb('phone', f.connector, 7n, undefined, expected), /changed/)
  assert.deepEqual(f.calls, ['host:devices-l'])
  let reads = 0
  f.setDevices(() => ++reads === 1 ? original : other)
  await assert.rejects(connectLocalAdb('phone', f.connect(), 7n, undefined, expected), /changed/)
  assert.equal(reads, 2)
  assert.ok(!f.calls.some(call => call.startsWith('shell:')))
})

test('local server discovery preserves authorization states and closes read-only sockets', async t => {
 const f=await server(t,'phone device model:Phone transport_id:7\nlocked unauthorized transport_id:8\ngone offline transport_id:9\n192.168.1.2:5555 device transport_id:10\nadb-phone._adb-tls-connect._tcp device transport_id:11\nemulator-5554 device transport_id:12\n')
 const devices=await discoverLocalAdb(f.connector)
 assert.deepEqual(devices.filter(d=>!d.wireless&&!d.emulator).map(d=>[d.serial,d.state]),[['phone','device'],['locked','unauthorized'],['gone','offline']])
 assert.deepEqual(devices.filter(d=>d.wireless).map(d=>d.serial),['192.168.1.2:5555','adb-phone._adb-tls-connect._tcp'])
 assert.deepEqual(devices.map(d=>d.brand),['Google',undefined,undefined,undefined,undefined,undefined])
 assert.deepEqual(f.calls,['host:devices-l','host:transport-id:7','shell:getprop ro.product.brand'])
 assert.equal((await discoverLocalAdb(f.connect()))[0].brand,'Google')
 assert.equal(f.calls.filter(c=>c.startsWith('shell:')).length,1)
 f.setDevices('phone device model:Phone transport_id:7\nphone device model:Other transport_id:8\n')
 assert.ok((await discoverLocalAdb(f.connect())).every(d=>!d.brand))
 assert.equal(f.calls.filter(c=>c.startsWith('shell:')).length,1)
 f.setDevices('phone device model:Phone transport_id:7\n')
 assert.equal((await discoverLocalAdb(f.connect()))[0].brand,'Google')
 assert.equal(f.calls.filter(c=>c.startsWith('shell:')).length,2)
 await assertSocketsClosed(f)
 await assert.rejects(f.connector.connect(),/closed/)
})

test('only explicit emulator rows are eligible, bound by transport, and watched across server restarts', async t => {
  const serial = 'emulator-5554', row = serial + ' device model:Phone transport_id:7\n'
  const f = await server(t, row + '127.0.0.1:5555 device transport_id:8\n' +
    'emulator-5556 device usb:2-1 transport_id:9\nemulator-0 device transport_id:10\n')
  const devices = await discoverLocalAdb(f.connector)
  assert.deepEqual(devices.map(d => [d.serial, d.emulator, d.wireless]), [[serial, true, undefined]])
  assert.deepEqual(f.calls, ['host:devices-l'])
  for (const args of [[], [7n, {}], [7n, undefined, undefined, true], [0n, {}, undefined, true]])
    await assert.rejects(connectLocalAdb(serial, f.connect(), ...args), /Invalid/)
  const adb = await connectLocalAdb(serial, f.connect(), 7n, { model: 'Phone' }, undefined, true)
  await adb.close()
  await assertSocketsClosed(f)
  for (const change of ['server', 'transport', 'conflict']) {
    const lost = Promise.withResolvers()
    const stop = await watchEmulator(serial, 7n, { model: 'Phone' }, lost.resolve, f.connect())
    const [socket] = f.sockets
    if (change === 'server') socket.destroy()
    else {
      const data = change === 'transport' ? row.replace(':7', ':8') : row + 'hidden recovery transport_id:7\n'
      socket.write(data.length.toString(16).padStart(4, '0') + data)
    }
    await lost.promise
    stop()
    await assertSocketsClosed(f)
  }
  assert.ok(!f.calls.some(c => /shell:|host:connect|host:kill|host:disconnect/.test(c)))
})

test('wireless Android recognizes only explicit endpoints in an existing server without probing any of them', async t => {
  const valid = ['192.0.2.10:5555', '[2001:db8::10]:65535', 'adb-Serial01-a0_B._adb-tls-connect._tcp.local.']
  const invalid = [
    '192.0.2.010:5555', '256.0.2.10:5555', '192.0.2.10:0', '192.0.2.10:01', '192.0.2.10:65536',
    '127.0.0.1:5555', '0.0.0.0:1', '224.0.0.1:1', 'localhost:5555', 'emulator-65536', 'phone.local:5555',
    '[::1]:5555', '[::]:5555', '[ff02::1]:5555', '[::ffff:7f00:1]:5555', '[fe80::1%3]:5555', '2001:db8::10:5555',
    'adb-other._adb-tls-pairing._tcp', 'adb-x._adb-tls-connect._tcp.evil', 'other._adb-tls-connect._tcp',
    '192.0.2.10:5555:kill', '192.0.2.10:5555\0', 'host:connect:192.0.2.10:5555',
  ]
  const rows = [...valid, ...invalid].map((serial, i) => serial + ' device model:Phone transport_id:' + (7 + i))
  rows.push('192.0.2.14:5555 device usb:2-1 transport_id:81', '192.0.2.15:5555 offline transport_id:0',
    '192.0.2.16:5555 device transport_id:-1', '192.0.2.17:5555 device transport_id:18446744073709551616',
    '192.0.2.18:5555 device transport_id:83 transport_id:84', '192.0.2.19:5555 device transport_id:01')
  const f = await server(t, rows.join('\n') + '\n')
  const devices = await discoverLocalAdb(f.connector)
  assert.deepEqual(devices.map(device => device.serial), valid)
  assert.ok(devices.every(device => device.wireless && !device.ambiguous && !device.brand))
  for (const serial of invalid) await assert.rejects(connectLocalAdb(serial, f.connect(), 7n, {}), /Invalid/)
  for (const serial of valid) {
    await assert.rejects(connectLocalAdb(serial, f.connect(), 7n), /Invalid/)
    await assert.rejects(connectLocalAdb(serial, f.connect(), undefined, {}), /Invalid/)
    await assert.rejects(connectLocalAdb(serial, f.connect(), 0n, {}), /Invalid/)
  }
  assert.deepEqual(f.calls, ['host:devices-l'])
  await assertSocketsClosed(f)
})

test('wireless Android counts hidden conflicts and rechecks authorization during Tango setup', async t => {
  const serial = '192.0.2.10:5555'
  const original = serial + ' device transport_id:7\n'
  const f = await server(t, original)
  for (const conflict of [
    'emulator-5554 device transport_id:7', 'other recovery transport_id:7', 'other offline transport_id:7',
    'adb-other._adb-tls-pairing._tcp device transport_id:7', 'other device transport_id:7 transport_id:8',
    serial + ' offline transport_id:8', serial + ' device usb:2-1 transport_id:9', serial + ' unauthorized',
  ]) {
    f.setDevices(original + conflict + '\n')
    assert.equal((await discoverLocalAdb(f.connect()))[0].ambiguous, true)
    await assert.rejects(connectLocalAdb(serial, f.connect(), 7n, {}), /unavailable/)
  }
  for (const [serial, alias] of [
    ['[2001:db8::1]:5555', '[2001:0DB8:0::1]:5555'],
    ['adb-AB._adb-tls-connect._tcp', 'adb-ab._adb-tls-connect._tcp.local.'],
  ]) {
    f.setDevices(serial + ' device transport_id:7\n' + alias + ' offline transport_id:8\n')
    assert.ok((await discoverLocalAdb(f.connect())).every(row => row.ambiguous))
    await assert.rejects(connectLocalAdb(serial, f.connect(), 7n, {}), /unavailable/)
  }
  f.setDevices(serial + ' device model:Previous transport_id:7\n')
  await assert.rejects(connectLocalAdb(serial, f.connect(), 7n, { model: 'Phone' }), /changed/)
  assert.ok(f.calls.every(command => command === 'host:devices-l'))
  for (const replacement of [
    serial + ' unauthorized transport_id:7\n', serial + ' device transport_id:8\n',
    serial + ' device model:Replacement transport_id:7\n',
    original + 'other offline transport_id:7\n', serial + ' device usb:2-1 transport_id:7\n',
  ]) {
    let reads = 0
    f.setDevices(() => ++reads === 1 ? original : replacement)
    await assert.rejects(connectLocalAdb(serial, f.connect(), 7n, {}), /changed/)
    assert.equal(reads, 2)
  }
  assert.ok(f.calls.every(command => ['host:devices-l', 'host:transport-id:7', 'host:features'].includes(command)))
  await assertSocketsClosed(f)
})

for (const [label, value] of [['silent',null],['oversize','X'.repeat(257)],['invalid','Error: failed'],['generic','Android']]) {
 test('local discovery preserves the device and closes the brand lookup: '+label, { timeout: 3000 }, async t=>{
  const f=await server(t,label+' device model:Code transport_id:7\n',value)
  const [device]=await discoverLocalAdb(f.connector)
  assert.equal(device.model,'Code')
  assert.equal(device.brand,undefined)
  await assertSocketsClosed(f)
 })
}

test('local discovery stops a server that accepts sockets without replying', {timeout:6000}, async t => {
 const started=performance.now()
 const f=await server(t,null)
 await assert.rejects(discoverLocalAdb(f.connector))
 assert.ok(performance.now()-started<4500,'discovery must stay within its 3s deadline plus CI scheduling tolerance')
 await assert.rejects(f.connector.connect(),/closed/)
 assert.deepEqual(f.calls,['host:devices-l'])
 await assertSocketsClosed(f)
})

async function assertSocketsClosed(f) {
 await Promise.all([...f.sockets].map(socket=>new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('owned discovery socket stayed open')),1000)
  socket.once('close',()=>{clearTimeout(timer);resolve()})
 })))
 assert.equal(f.sockets.size,0)
}
for (const wireless of [false, true]) test((wireless ? 'wireless Android' : 'USB') +
 ' real Tango forward tunnel opens video and control through reused ADB without reverse support', async t => {
 const {AdbScrcpyOptions3_3_3}=await import('@yume-chan/adb-scrcpy')
 const serial=wireless?'adb-phone._adb-tls-connect._tcp':'phone'
 const f=await server(t,serial+' device model:Phone transport_id:7\nother device transport_id:9\n')
 const adb=await connectLocalAdb(serial,f.connector,7n,wireless?{model:'Phone'}:undefined)
 const connection=new AdbScrcpyOptions3_3_3({scid:1,video:true,audio:false,control:true,tunnelForward:true}).createConnection(adb)
 await connection.initialize()
 const streams=await connection.getStreams()
 assert.ok(streams.video);assert.ok(streams.control)
 assert.equal(f.calls.filter(command=>command==='localabstract:scrcpy_00000001').length,2)
 assert.ok(f.calls.every(command=>!command.includes('reverse')&&!command.includes(serial)&&!command.includes('transport-id:9')))
 connection.dispose();await adb.close();await assertSocketsClosed(f)
})
