// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { createHash, generateKeyPairSync, verify } = require('node:crypto')
const { test } = require('node:test')

test('Tango modular inverse agrees with exhaustive search for small moduli', async () => {
  const { modInverse } = await import('@yume-chan/adb')
  for (let m = 2; m <= 64; m++) {
    for (let a = -2 * m; a <= 2 * m; a++) {
      let expected = NaN
      for (let x = 1; x < m; x++) {
        if (((a * x) % m + m) % m === 1) {
          expected = x
          break
        }
      }
      assert.equal(modInverse(a, m), expected, `a=${a}, m=${m}`)
    }
  }
})

test('Tango modular inverse handles 32-bit words and the safe integer boundary exactly', async () => {
  const { modInverse } = await import('@yume-chan/adb')
  const word = 2 ** 32
  const max = Number.MAX_SAFE_INTEGER
  for (const [a, m] of [
    [1, word], [3, word], [65537, word], [2 ** 31 + 1, word], [word - 1, word],
    [-max, word], [max - 2, max], [5527939700884757, 8944394323791464],
  ]) {
    const x = modInverse(a, m)
    assert.ok(Number.isSafeInteger(x) && x >= 1 && x < m)
    assert.equal((BigInt(a) * BigInt(x) - 1n) % BigInt(m), 0n)
  }
  for (const a of [0, 2, word - 2, word]) assert.ok(Number.isNaN(modInverse(a, word)))
  for (const invalid of [NaN, Infinity, -Infinity, 1.5, max + 1, -max - 1]) {
    assert.ok(Number.isNaN(modInverse(invalid, 3)))
    assert.ok(Number.isNaN(modInverse(1, invalid)))
  }
  for (const m of [-3, 0, 1]) assert.ok(Number.isNaN(modInverse(1, m)))
})

test('Tango encodes the negative inverse in an ADB public key and preserves RSA signing', async () => {
  const { adbGeneratePublicKey, adbGetPublicKeySize, rsaSign } = await import('@yume-chan/adb')
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const der = privateKey.export({ format: 'der', type: 'pkcs8' })
  const modulus = Buffer.from(publicKey.export({ format: 'jwk' }).n, 'base64url')
  const encoded = Buffer.from(adbGeneratePublicKey(der))
  assert.equal(encoded.length, 524)
  assert.equal(adbGetPublicKeySize(), encoded.length)
  assert.equal(encoded.readUInt32LE(0), 64)
  const lowWord = modulus.readUInt32BE(modulus.length - 4)
  assert.equal(BigInt.asUintN(32, BigInt(lowWord) * BigInt(encoded.readUInt32LE(4))), 0xffffffffn)
  assert.deepEqual(encoded.subarray(8, 264), modulus.reverse())
  assert.equal(encoded.readUInt32LE(520), 65537)
  const output = Buffer.alloc(encoded.length + 1)
  assert.equal(adbGeneratePublicKey(der, output.subarray(1)), encoded.length)
  assert.deepEqual(output.subarray(1), encoded)
  const message = Buffer.from('local Tango regression')
  const signature = rsaSign(der, createHash('sha1').update(message).digest())
  assert.ok(verify('sha1', message, publicKey, signature))
})
