const { test } = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

test('WinUSB root hub frees only initialized descriptors on either allocation failure and on success', t => {
  if (process.platform === 'win32' || spawnSync('cc', ['--version']).status !== 0)
    return t.skip('requires a POSIX host C compiler')
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'winusb-test-'))
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }))
  // Run the shipped rebuild script and capture the patched compilation inputs.
  const compiler = path.join(tmp, 'capture')
  fs.writeFileSync(compiler, `#!/usr/bin/env node
    const fs = require('node:fs')
    for (const name of ['windows_winusb.c', 'windows_winusb.h'])
      fs.copyFileSync('libusb/os/' + name, __dirname + '/' + name)
  `, { mode: 0o755 })
  execFileSync('python3', ['vendor/harmony-host/libusb/rebuild-libusb.py', 'win-x64', tmp, '--cc', compiler])
  function extract(name, signature) {
    const code = fs.readFileSync(path.join(tmp, name), 'utf8')
    const start = code.indexOf(signature), end = code.indexOf('\n}', start)
    assert.ok(start >= 0 && end > start)
    return code.slice(start, end + 2)
  }
  const harness = path.join(tmp, 'check.c'), binary = path.join(tmp, 'check')
  fs.writeFileSync(harness, `
    #include <assert.h>
    #include <stdint.h>
    #include <stdlib.h>
    #include <string.h>
    typedef unsigned long ULONG;
    typedef unsigned char UCHAR, *PUSB_CONFIGURATION_DESCRIPTOR;
    enum { USB_MAXINTERFACES = 1, USB_DESCRIPTOR_REQUEST_SIZE = 8, LIBUSB_ERROR_NO_MEM = -11,
           CONFIG_DESC_WTOTAL_LENGTH_OFFSET = 0, CONFIG_DESC_EP_MAX_PACKET_OFFSET = 1, CONFIG_DESC_EP_BINTERVAL_OFFSET = 2 };
    static const uint8_t root_hub_config_descriptor_template[16] = {0};
    struct winusb_device_priv {
      PUSB_CONFIGURATION_DESCRIPTOR *config_descriptor;
      void *dev_id, *path, *hid;
      int active_config;
      struct { void *path, *endpoint; } usb_interface[USB_MAXINTERFACES];
    };
    struct libusb_device {
      struct { int bNumConfigurations; } device_descriptor;
      struct winusb_device_priv priv;
    };
    #define usbi_get_device_priv(dev) (&(dev)->priv)
    static unsigned attempt, fail_at, freed;
    static void *allocated[2];
    static void *allocate(size_t size, int zero) {
      if (++attempt == fail_at) return NULL;
      void *ptr = malloc(size);
      memset(ptr, zero ? 0 : 0x55, size);
      return allocated[attempt - 1] = ptr;
    }
    static void release(void *ptr) {
      if (!ptr) return;
      int slot = ptr == allocated[0] ? 0 : 1;
      assert(ptr == allocated[slot]);
      allocated[slot] = NULL;
      ++freed;
      free(ptr);
    }
    #define free release
    #define malloc(size) allocate(size, 0)
    #define calloc(count, size) allocate((count) * (size), 1)
    ${extract('windows_winusb.c', 'static int alloc_root_hub_config_desc(')}
    ${extract('windows_winusb.h', 'static inline void winusb_device_priv_release(')}
    int main(void) {
      for (fail_at = 1; fail_at <= 3; ++fail_at) {
        struct libusb_device dev = {0};
        dev.device_descriptor.bNumConfigurations = 1;
        attempt = freed = 0;
        int result = alloc_root_hub_config_desc(&dev, 4, 16, 1);
        assert(result == (fail_at < 3 ? LIBUSB_ERROR_NO_MEM : 0));
        winusb_device_priv_release(&dev);
        assert(freed == fail_at - 1);
      }
    }
  `)
  execFileSync('cc', ['-std=c11', harness, '-o', binary])
  execFileSync(binary)
})
