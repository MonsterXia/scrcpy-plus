// SPDX-License-Identifier: MIT
const load = require('./load-automation.cjs')

// Keep the real lease manager. Only the ADB server and its shell are simulated.
module.exports = function androidSelection() {
  const key = 'android:same-key'
  const lost = Promise.withResolvers()
  const writes = [], opens = [], closes = []
  let device = 'A', user = '0'
  const shell = {
    async readAndroidShell(adb, command) {
      const cmd = command.split(';')[0]
      if (!command.includes('SCRCPY_EXIT')) {
        if (!command.includes('SCRCPY_FILES')) return 'f\0demo.txt\0END'
        writes.push([adb.id, 'file'])
        return 'SCRCPY_FILES:ok'
      }
      let value = ''
      if (cmd === 'am get-current-user') value = user
      else if (cmd.startsWith('ps -A')) value = 'PID UID USER PCPU TIME RSS NAME\n123 10000 u0_a0 0.0 00:00 500 com.sample.app'
      else if (cmd.startsWith('pm list packages -U')) value = 'package:com.sample.app uid:10000'
      else if (cmd.startsWith('pm list')) value = 'package:com.sample.app'
      else if (cmd === 'pm help') value = 'clear [--user USER_ID] [--cache-only] PACKAGE'
      else {
        writes.push([adb.id, cmd.split(' ')[1]])
        if (cmd.startsWith('pm ')) value = 'Success'
        if (cmd.startsWith('am start')) value = 'Starting: Intent'
      }
      return value + '\nSCRCPY_EXIT:0\n'
    },
  }
  const android = load('src/main/lib/devices/android.ts', {
    './androidSelection': {},
    './androidShell': {
      ...load('src/main/lib/devices/androidShell.ts'),
      async readAndroidShellOutput(adb, command) {
        if (command === 'am get-current-user') return Buffer.from(user)
        writes.push([adb.id, command])
        throw Error('Unexpected APK command')
      },
    },
    '@yume-chan/adb': { Adb: class {} }, '@yume-chan/adb-daemon-webusb': {}, '@yume-chan/adb-scrcpy': {},
    '@yume-chan/stream-extra': {}, 'share/main/lib/util': {}, './androidOverview': {},
    './androidServer': { async connectLocalAdb() {
      const id = device
      opens.push(id)
      return { id, disconnected: id === 'A' ? lost.promise : new Promise(() => {}),
        close: async () => { closes.push(id) } }
    } },
  })
  return {
    android, key, shell, opens, closes, writes,
    switchUser(id) { user = id },
    async replace() {
      device = 'B'
      lost.resolve()
      await new Promise(setImmediate)
    },
  }
}
