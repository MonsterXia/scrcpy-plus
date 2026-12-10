const {test}=require('node:test'),assert=require('node:assert/strict')
const load=require('./helpers/load-automation.cjs')
test('binary frame envelope roundtrips raw bytes without JSON/base64 inflation',()=>{
 const {encodeResult,decodeResult}=load('src/common/automation/wire.ts')
 const value={apiVersion:1,requestId:'a',ok:true,data:{frame:{width:2,height:3},bytes:Uint8Array.from([0,255,13])}}
 const encoded=encodeResult(value);assert.equal(encoded.type,'application/vnd.scrcpy-plus.frame')
 const decoded=decodeResult(encoded.body,encoded.type);assert.deepEqual(decoded.data.frame,value.data.frame);assert.deepEqual([...decoded.data.bytes],[0,255,13])
})
test('malformed and oversized binary payloads fail before returning a frame',()=>{
 const {encodeResult,decodeResult}=load('src/common/automation/wire.ts')
 assert.throws(()=>decodeResult(Buffer.alloc(3),'application/vnd.scrcpy-plus.frame'))
 assert.throws(()=>decodeResult(Buffer.from([0,0,255,255]),'application/vnd.scrcpy-plus.frame'))
 assert.throws(()=>encodeResult({ok:true,data:{frame:{},bytes:new Uint8Array(32*1024*1024+1)}}),{code:'INTERNAL'})
 assert.throws(()=>decodeResult(Buffer.from('{}'),'text/plain'),{code:'INTERNAL'})
})

test('device image artifacts have a distinct size limit and must contain bytes', () => {
  const { encodeResult, decodeResult } = load('src/common/automation/wire.ts')
  const bytes = Buffer.alloc(1024 * 1024 + 1)
  const encode = (mimeType, bytes) => encodeResult({ ok: true, data: { artifact: { artifactId: 'sample', mimeType, byteLength: bytes.length }, bytes } })
  for (const type of ['image/jpeg', 'image/png']) {
    assert.throws(() => encode(type, Buffer.alloc(0)), { code: 'INTERNAL' })
    const encoded = encode(type, bytes)
    assert.equal(decodeResult(encoded.body, encoded.type).data.bytes.length, bytes.length)
  }
  assert.throws(() => encode('text/plain', bytes), { code: 'INTERNAL' })
})

test('reader separates JSON and binary media types and preserves the payload view', () => {
  const wire = load('src/common/automation/wire.ts')
  assert.deepEqual(wire.decodeResult(Buffer.from('["恢复"]'), 'application/json; charset=utf-8'), ['恢复'])
  const encoded = wire.encodeResult({ok: true, data: {
    artifact: {artifactId: 'sample', byteLength: 2, mimeType: 'text/plain'}, label: '记录', bytes: Buffer.from([0, 255]),
  }})
  const { data } = wire.decodeResult(encoded.body, wire.BLOB_CONTENT_TYPE)
  assert.equal(data.label, '记录')
  assert.deepEqual([...data.bytes], [0, 255])
  data.bytes[0] = 1
  assert.equal(encoded.body.at(-2), 1)
  assert.throws(() => wire.decodeResult(encoded.body, wire.BLOB_CONTENT_TYPE + '; charset=utf-8'), {code: 'INTERNAL'})
})

test('reader rejects an envelope supplying bytes or a mismatched artifact length', () => {
  const { decodeResult, BLOB_CONTENT_TYPE } = load('src/common/automation/wire.ts')
  function body(data) {
    const json = Buffer.from(JSON.stringify({ok: true, data}))
    const header = Buffer.alloc(4)
    header.writeUInt32BE(json.length)
    return Buffer.concat([header, json])
  }
  const artifact = {artifactId: 'sample', byteLength: 0, mimeType: 'text/plain'}
  assert.equal(decodeResult(body({artifact}), BLOB_CONTENT_TYPE).data.bytes.length, 0)
  for (const data of [{artifact, bytes: null}, {artifact: {...artifact, byteLength: 1}}]) {
    assert.throws(() => decodeResult(body(data), BLOB_CONTENT_TYPE), {code: 'INTERNAL'})
  }
})

test('artifact payloads require a usable MIME type and artifact identity', () => {
  const { validArtifact } = load('src/common/automation/wireReader.ts')
  const valid = { mimeType: 'text/plain', artifactId: 'result-1', byteLength: 0 }
  assert.equal(validArtifact(valid, 0), true)
  assert.equal(validArtifact({ ...valid, artifactId: '' }, 0), false)
  assert.equal(validArtifact({ ...valid, mimeType: undefined }, 0), false)
})
