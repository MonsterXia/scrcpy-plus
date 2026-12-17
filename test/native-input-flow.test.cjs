const {test}=require('node:test')
const assert=require('node:assert/strict')
const load=require('./helpers/load-ios.cjs')
const tick=()=>new Promise(setImmediate)
function fixture(){
  const {NativeInputFlow}=load('src/renderer/native-mirror/NativeInputFlow.ts')
  const calls=[],errors=[];let finish
  const flow=new NativeInputFlow(input=>{calls.push(input);return new Promise((resolve,reject)=>{finish={resolve,reject}})},e=>errors.push(e))
  return {flow,calls,errors,get finish(){return finish}}
}
test('a wheel burst keeps one in-flight action and one combined pending action',async()=>{
  const f=fixture();for(let i=0;i<200;i++)f.flow.send({type:'scroll',x:.5,y:.5,dx:0,dy:.05})
  assert.equal(f.calls.length,1);f.finish.resolve();await tick()
  assert.equal(f.calls.length,2);assert.equal(f.calls[1].dy,1)
  f.finish.resolve();await tick();assert.equal(f.calls.length,2);assert.equal(f.errors.length,0)
})
test('pending wheel deltas do not carry over to a new painted iPhone display',async()=>{
  const f=fixture()
  const wheel=(geometryEpoch,dx,dy)=>f.flow.send({type:'scroll',x:.5,y:.5,dx,dy,
    display:{width:390,height:844,rotation:0,geometryEpoch}})
  wheel(1,0,.1);wheel(1,.5,.75)
  // A turn and return can give the next display the same size and direction.
  wheel(4,-.25,-.25);wheel(4,0,-.25)
  f.finish.resolve();await tick()
  assert.equal(f.calls[1].display.geometryEpoch,4)
  assert.equal(f.calls[1].dx,-.25);assert.equal(f.calls[1].dy,-.5)
  f.finish.resolve();await tick();assert.equal(f.calls.length,2)
})
test('moves coalesce and release stays ordered with a following short swipe',async()=>{
  const f=fixture();assert.equal(f.flow.send({type:'touch',action:'down',x:.1,y:.5}),true)
  for(let i=1;i<=200;i++)f.flow.send({type:'touch',action:'move',x:i/200,y:.5})
  f.flow.send({type:'touch',action:'up',x:1,y:.5})
  assert.equal(f.flow.send({type:'touch',action:'down',x:.8,y:.5}),true)
  f.flow.send({type:'touch',action:'up',x:.2,y:.5})
  f.finish.resolve();await tick();assert.equal(f.calls[1].action,'move');assert.equal(f.calls[1].x,1)
  f.finish.resolve();await tick();assert.equal(f.calls[2].action,'up')
  f.finish.resolve();await tick();assert.equal(f.calls[3].action,'down');assert.equal(f.calls[3].x,.8)
  f.finish.resolve();await tick();assert.equal(f.calls[4].action,'up');assert.equal(f.calls[4].x,.2)
  f.finish.resolve();await tick();assert.equal(f.errors.length,0)
})

test('a deferred swipe never follows a tap on an unseen page',async()=>{
  const f=fixture();f.flow.send({type:'touch',action:'down',x:.3,y:.6});f.finish.resolve();await tick()
  f.flow.send({type:'touch',action:'up',x:.3,y:.6})
  assert.equal(f.flow.send({type:'touch',action:'down',x:.8,y:.5}),false)
  f.finish.resolve();await tick()
  assert.deepEqual(f.calls.map(input=>input.action),['down','up'])
})

test('a navigation-edge gesture cannot be chained with a deferred swipe',async()=>{
  const f=fixture();f.flow.send({type:'touch',action:'down',x:.01,y:.5});f.finish.resolve();await tick()
  f.flow.send({type:'touch',action:'up',x:.8,y:.5})
  assert.equal(f.flow.send({type:'touch',action:'down',x:.8,y:.5}),false)
  f.finish.resolve();await tick()
  assert.deepEqual(f.calls.map(input=>input.action),['down','up'])
})

test('a tap made while a swipe is finishing is not replayed on the next page',async()=>{
  const f=fixture();f.flow.send({type:'touch',action:'down',x:.8,y:.5});f.finish.resolve();await tick()
  f.flow.send({type:'touch',action:'up',x:.2,y:.5})
  assert.equal(f.flow.send({type:'touch',action:'down',x:.3,y:.6}),true)
  f.flow.send({type:'touch',action:'up',x:.3,y:.6})
  f.finish.resolve();await tick()
  assert.deepEqual(f.calls.map(input=>input.action),['down','up'])
})

test('a promoted swipe cancels before writing its release when it loses focus or expires',async()=>{
  for (const loseFocus of [true, false]) {
    const f=fixture();f.flow.send({type:'touch',action:'down',x:.8,y:.5});f.finish.resolve();await tick()
    f.flow.send({type:'touch',action:'up',x:.2,y:.5})
    f.flow.send({type:'touch',action:'down',x:.8,y:.5});f.flow.send({type:'touch',action:'up',x:.2,y:.5})
    f.finish.resolve();await tick()
    assert.deepEqual(f.calls.map(input=>input.action),['down','up','down'])
    if (loseFocus) f.flow.clearDeferredSwipe()
    else await new Promise(resolve=>setTimeout(resolve,425))
    f.finish.resolve();await tick()
    assert.deepEqual(f.calls.map(input=>input.action),['down','up','down','cancel'])
    f.finish.resolve();await tick()
  }
})

test('an acknowledged release does not dispatch an expired or cancelled follow-up swipe',async()=>{
  const f=fixture();f.flow.send({type:'touch',action:'down',x:.8,y:.5});f.finish.resolve();await tick()
  f.flow.send({type:'touch',action:'up',x:.2,y:.5})
  f.flow.send({type:'touch',action:'down',x:.8,y:.5});f.flow.send({type:'touch',action:'up',x:.2,y:.5})
  await new Promise(resolve=>setTimeout(resolve,425))
  f.finish.resolve();await tick()
  assert.deepEqual(f.calls.map(input=>input.action),['down','up'])

  f.flow.send({type:'touch',action:'down',x:.2,y:.5});f.finish.resolve();await tick()
  f.flow.send({type:'touch',action:'up',x:.8,y:.5})
  f.flow.send({type:'touch',action:'down',x:.8,y:.5});f.flow.send({type:'touch',action:'up',x:.2,y:.5})
  f.flow.clearDeferredSwipe()
  f.finish.resolve();await tick()
  assert.deepEqual(f.calls.map(input=>input.action),['down','up','down','up'])
})
test('failed input drops queued writes and does not replay them after reset',async()=>{
  const f=fixture();f.flow.send({type:'scroll',x:.5,y:.5,dx:0,dy:.5});f.flow.send({type:'scroll',x:.5,y:.5,dx:0,dy:.5})
  f.finish.reject(Error('unknown outcome'));await tick()
  assert.equal(f.calls.length,1);assert.equal(f.errors.length,1)
  assert.equal(f.flow.send({type:'key',keyCode:3}),false)
  f.flow.reset();assert.equal(f.flow.send({type:'key',keyCode:3}),true)
  f.finish.resolve();await tick();assert.equal(f.calls.length,2)
})

test('failed gesture cancels its reservation without resending the action',async()=>{
  const f=fixture();f.flow.send({type:'touch',action:'down',x:.2,y:.3});f.finish.resolve();await tick()
  f.flow.send({type:'touch',action:'up',x:.8,y:.3})
  assert.equal(f.flow.send({type:'touch',action:'down',x:.8,y:.5}),true)
  f.flow.send({type:'touch',action:'up',x:.2,y:.5})
  f.finish.reject(Error('unknown outcome'));await tick()
  assert.deepEqual(f.calls.map(i=>i.action),['down','up','cancel'])
  f.finish.resolve();await tick();assert.equal(f.errors.length,1)
  assert.equal(f.flow.send({type:'touch',action:'down',x:.2,y:.3}),false)
})
test('disposing during a gesture discards moves and releases it after the pending IPC',async()=>{
  const f=fixture();f.flow.send({type:'touch',action:'down',x:.2,y:.3})
  f.flow.send({type:'touch',action:'move',x:.4,y:.5});f.flow.dispose()
  f.finish.resolve();await tick();assert.deepEqual(f.calls.map(i=>i.action),['down','cancel'])
  f.finish.resolve();await tick();assert.equal(f.flow.send({type:'key',keyCode:3}),false)
})
