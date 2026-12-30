const {test}=require('node:test')
const assert=require('node:assert/strict')
const load=require('./helpers/load-automation.cjs')
function fixture(){
 const {AutomationFrameSource}=load('src/renderer/lib/AutomationFrameSource.ts');let listener;const states=[],replies=[]
 const port={on:(_name,cb)=>{listener=cb;return()=>{listener=undefined}},automationFrameState:async v=>states.push(v),automationFrameResult:async(id,v)=>replies.push([id,v])}
 const canvas={width:2,height:3,toBlob:cb=>cb(new Blob(['png']))}
 let now=1000;const source=new AutomationFrameSource(port,()=>canvas,()=>now)
 return {source,canvas,states,replies,request:v=>listener(v),tick:()=>{now++}}
}
test('source never reports an unpresented canvas and records actual presentation time',async()=>{
 const f=fixture();await f.request({requestId:'a',method:'capture'})
 assert.equal(f.replies[0][1].ok,false)
 f.source.presented();f.tick();await f.request({requestId:'b',method:'metadata'})
 assert.deepEqual(f.replies[1][1].metadata,{sequence:1,capturedAt:1000,width:2,height:3,generation:1,rotation:0})
 f.source.presented();assert.equal(f.states.length,1)
 f.canvas.width=3;f.source.presented();assert.equal(f.states.length,2)
})
for (const [method, width, height, expected] of [
  ['video', 360, 640, [[0, 0, 360, 640], [0, 218.75, 360, 202.5]]],
  ['camera', 640, 360, [[218.75, 0, 202.5, 360], [0, 0, 640, 360]]],
]) test(method + ' scales only presented pixels after rotation and rejects a stale canvas', async t => {
  const original = global.OffscreenCanvas
  t.after(() => { if (!original) delete global.OffscreenCanvas; else global.OffscreenCanvas = original })
  const drawn = [], f = fixture()
  global.OffscreenCanvas = class {
    constructor(w, h) { assert.deepEqual([w, h], [width, height]) }
    getContext() {
      return {
        drawImage: (source, ...bounds) => { assert.equal(source, f.canvas); drawn.push(bounds) },
        getImageData: () => ({ data: new Uint8ClampedArray(360 * 640 * 4) }),
      }
    }
  }
  const read = async () => { await f.request({ method, requestId: 'test' }); return f.replies.at(-1)[1] }
  assert.equal((await read()).ok, false)
  Object.assign(f.canvas, { width: 720, height: 1280 })
  f.source.presented()
  assert.equal((await read()).rgba.byteLength, 360 * 640 * 4)
  Object.assign(f.canvas, { width: 1280, height: 720 })
  assert.equal((await read()).ok, false)
  f.source.presented({ rotation: 90 })
  assert.equal((await read()).metadata.rotation, 90)
  assert.deepEqual(drawn, expected)
  f.source.reset('disconnected')
  assert.equal((await read()).ok, false)
})

test('async PNG encoding retains the metadata of the bitmap at request time',async()=>{
 const f=fixture();f.source.presented();let encode
 f.canvas.toBlob=cb=>{encode=cb}
 const task=f.request({requestId:'a',method:'capture'});f.tick();f.source.presented()
 await f.request({requestId:'b',method:'metadata'})
 assert.equal(f.replies[0][1].metadata?.sequence,2)
 encode(new Blob(['bytes']));await task
 assert.equal(f.replies[1][1].metadata.sequence,1)
 assert.equal(Buffer.from(f.replies[1][1].png).toString(),'bytes')
})
test('automation can encode the next frame during an outstanding comparison', async () => {
  const f = fixture(), encoders = []
  f.canvas.toBlob = callback => encoders.push(callback)
  f.source.presented()
  const comparison = f.request({ requestId: 'a', method: 'capture', comparison: true })
  f.tick()
  f.source.presented()
  const workflow = f.request({ requestId: 'b', method: 'capture' })
  assert.equal(encoders.length, 2)
  encoders[1](new Blob(['step']))
  await workflow
  encoders[0](new Blob(['comparison']))
  await comparison
  assert.deepEqual(f.replies.map(([id, value]) => [id, value.metadata.sequence, Buffer.from(value.png).toString()]),
    [['b', 2, 'step'], ['a', 1, 'comparison']])
})

test('reset/disconnect drops stale frames and invalidates captures still encoding',async()=>{
 const f=fixture();f.source.presented();let encode
 f.canvas.toBlob=cb=>{encode=cb};const task=f.request({requestId:'a',method:'capture'})
 f.source.reset('disconnected');encode(new Blob(['old']));await task
 assert.equal(f.replies[0][1].ok,false)
 f.source.presented();await f.request({requestId:'b',method:'metadata'})
 assert.equal(f.replies[1][1].metadata.generation,2)
 f.source.dispose();assert.equal(f.states.at(-1).state,'disconnected')
})

test('a displayed WDA PNG can be captured without scheduling another canvas encode', async () => {
  const f = fixture()
  let encoded = 0
  f.canvas.toBlob = cb => { encoded++; cb(new Blob(['video'])) }
  const png = new Blob(['phone'], { type: 'image/png' })
  const display = { width: 2, height: 3, rotation: 270 }
  f.source.presented(display, png)
  const first = f.request({ requestId: 'phone', method: 'capture' })
  f.tick()
  f.source.presented(display)
  await first
  const frame = f.replies[0][1]
  assert.equal(encoded, 0)
  assert.equal(Buffer.from(frame.png).toString(), 'phone')
  assert.equal(frame.metadata.sequence, 1)
  assert.equal(frame.metadata.rotation, 270)
  await f.request({ requestId: 'video', method: 'capture' })
  assert.equal(encoded, 1)
  assert.equal(Buffer.from(f.replies[1][1].png).toString(), 'video')
  assert.equal(f.replies[1][1].metadata.sequence, 2)
})

test('reset discards an in-flight WDA PNG and its cached bytes', async () => {
  const f = fixture()
  f.source.presented({ width: 2, height: 3, rotation: 90 }, new Blob(['previous'], { type: 'image/png' }))
  const pending = f.request({ requestId: 'old', method: 'capture' })
  f.source.reset()
  await pending
  assert.equal(f.replies[0][1].ok, false)
  f.source.presented()
  await f.request({ requestId: 'new', method: 'capture' })
  assert.equal(Buffer.from(f.replies[1][1].png).toString(), 'png')
  assert.equal(f.replies[1][1].metadata.generation, 2)
})

test('a same-size native geometry change is published and cancels an older PNG still encoding', async () => {
  const f = fixture(), display = { width: 2, height: 3, rotation: 0, geometryEpoch: 5 }
  f.source.presented(display)
  let encode
  f.canvas.toBlob = done => { encode = done }
  const pending = f.request({ requestId: 'old', method: 'capture' })
  f.source.presented({ ...display, geometryEpoch: 6 })
  encode(new Blob(['old']))
  await pending
  assert.equal(f.replies[0][1].ok, false)
  assert.deepEqual(f.states.map(s => s.metadata.geometryEpoch), [5, 6])
})
