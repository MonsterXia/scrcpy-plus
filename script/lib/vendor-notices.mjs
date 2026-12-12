import fs from 'node:fs/promises'
import path from 'node:path'

export async function vendorNotices(root) {
  const manifest = JSON.parse(await fs.readFile(path.join(root, 'vendor/manifest.json'), 'utf8'))
  const sections = ['Scrcpy Harmony — third-party source notices\n\nLocal modifications do not replace upstream authorship or licenses.']
  sections.push('Scrcpy Plus is based on Echo by surunzi (AGPL-3.0).\n' +
    'Upstream commit: https://github.com/liriliri/echo/commit/2b1439ff9c97f7ae5e51b26fadac2ff7bfd7512b\n' +
    'The desktop WebView panel was reimplemented against its existing interface and behavior. The desktop distribution remains under AGPL-3.0 and retains the above historical attribution.')
  sections.push('The desktop includes contributions by Zzzzzzzjk (MonsterXia/scrcpy-plus #87 and #109) under AGPL-3.0. See LICENSE.\n' +
    'The MIT grant applies to original work that Scrcpy Plus has the rights to license. Third-party materials retain their own terms.')
  sections.push('Scrcpy Plus shared Electron preload, window manager, locale, logging, platform and appearance preferences\n' +
    'Scrcpy Plus shared startup and main utilities (src/share/main/index.ts, src/share/main/lib/util.ts)\n' +
    'Scrcpy Plus application updates and window resize handling (src/share/main/lib/updater.ts, src/share/renderer/lib/hooks.ts)\n' +
    'Scrcpy Plus shared window runtime (src/share/renderer/main.ts, src/share/renderer/lib/util.ts, src/share/renderer/store/BaseStore.ts)\n' +
    'Scrcpy Plus shared window styles (src/share/renderer/main.scss, src/share/renderer/luna.scss)\n' +
    'Scrcpy Plus Licia-compatible event and readiness modules (Emitter, Readiness, Dispatcher, State)\n' +
    'Scrcpy Plus Licia-compatible platform modules (detectOs, isBrowser, isMac, isNode, isWindows, objToStr)\n' +
    'Scrcpy Plus Licia-compatible string and path modules (endWith, isStrBlank, normalizePath, startWith, trim)\n' +
    'Scrcpy Plus Licia-compatible plain object predicate (isPlainObj)\n' +
    'Scrcpy Plus Licia-compatible array access and slicing modules (chunk, idxOf, isArrLike, last, reverse, slice)\n' +
    'Scrcpy Plus Licia-compatible type predicates (isArgs, isArrBuffer, isAsyncFn, isBool, isDate, isErr, isFn, isGeneratorFn, isMap, isNil, isNull, isNum, isObj, isPrimitive, isRegExp, isSet, isStr, isSymbol, isUndef, isWeakMap, isWeakSet)\n' +
    'Scrcpy Plus Licia-compatible character and byte codecs (char, hex, strToBytes, bytesToStr, bytesToWords, wordsToBytes)\n' +
    'Scrcpy Plus Licia-compatible data URL and URI codecs (dataUrl, isDataUrl, decodeUriComponent)\n' +
    'Scrcpy Plus Licia-compatible screenshot byte codecs (base64, convertBin)\n' +
    'Scrcpy Plus Licia-compatible renderer DOM utilities (copy, createUrl, download, h, isHidden, loadImg, pointerEvent, toEl, xpath)\n' +
    'Scrcpy Plus Licia-compatible browser DOM modules ($insert, $offset, $property, $remove, $safeEls, $show)\n' +
    'Scrcpy Plus Licia-compatible timers (debounce, delay, sleep, throttle)\n' +
    'Scrcpy Plus Licia-compatible in-flight promise wrapper (singleton)\n' +
    'Scrcpy Plus Licia-compatible function wrappers (once, memoize)\n' +
    'Scrcpy Plus Licia-compatible value utilities (className, escape, fileSize, toNum)\n' +
    'Scrcpy Plus Licia-compatible collection and key utilities (isArr, has, keys, allKeys, values, each, map, filter, find, findKey, findIdx, isEmpty, contain)\n' +
    'Scrcpy Plus Licia-compatible callback, matching and assignment utilities (identity, noop, optimizeCb, safeCb, matcher, isMatch, createAssigner, defaults, extend, extendOwn)\n' +
    'Scrcpy Plus Licia-compatible property path and string utilities (property, safeGet, castPath, toStr, strTpl, rpad, repeat)\n' +
    'Scrcpy Plus Licia-compatible date and text utilities (dateFormat, lpad, splitCase, upperFirst, lowerCase, camelCase, kebabCase)\n' +
    'Scrcpy Plus Licia-compatible collection and callback helpers (toArr, toBool, findLastIdx, unique, restArgs, mergeArr)\n' +
    'Scrcpy Plus Licia-compatible prototype, host and serialization helpers (getProto, create, inherits, clone, invert, freeze, isNaN, isBuffer, type, isBlob, isFile, isEl, root, isMiniProgram, uniqId, stringify)\n' +
    'Scrcpy Plus Licia-compatible storage, event and log modules (Class, Store, FileStore, Enum, Logger, SingleEmitter)\n' +
    'Scrcpy Plus Licia-compatible URL, input, browser capability and runtime utilities (Url, getUrlParam, hotkey, keyCode, Select, delegate, fullscreen, ResizeSensor, prefix, Blob, uuid, randomBytes, random, getPort, types, utf8, ucs2, some)\n' +
    'Scrcpy Plus Licia-compatible query, collection and translation utilities (query, isAbsoluteUrl, isUrl, sameOrigin, fileUrl, extractUrls, linkify, isEmail, compact, concat, difference, intersect, union, flatten, every, reject, reduce, reduceRight, mapObj, pluck, size, I18n, fuzzySearch, levenshtein)\n' +
    'Scrcpy Plus Licia-compatible numerical helpers (average, max, min, sum, precision, toInt, clamp, isClose, isEven, isOdd, isInt, isFinite, isNumeric, isPrime, fibonacci, gcd, isLeapYear, ordinal, range)\n' +
    'Scrcpy Plus Licia-compatible text helpers (capitalize, upperCase, ltrim, rtrim, centerAlign, pad, dotCase, spaceCase, snakeCase, pascalCase, indent, stripIndent, stripBom, stripNum, escapeRegExp, escapeJsStr, replaceAll)\n' +
    'Scrcpy Plus Licia-compatible sorting helpers (binarySearch, bubbleSort, heapSort, insertionSort, mergeSort, naturalSort, quickSort, selectionSort, shellSort, sortBy, sortKeys, isSorted, swap)\n' +
    'Scrcpy Plus Licia-compatible browser capabilities and DOM (cssPriority, cssSupports, dpr, isDarkMode, isRetina, isShadowRoot, loadCss, loadJs, meta, orientation, prefetch, container, css, Delegator, detectBrowser, emulateTouch, evalCss, html, isMobile, MediaQuery, morphDom, MutationObserver, scrollTo, selector, trigger)\n' +
    'Scrcpy Plus Licia-compatible async and byte helpers (atob, btoa, convertBase, crc1, crc16, crc32, crc8, fnv1a, strHash, vlq, after, before, callbackify, compose, curry, hookFn, negate, parallel, partial, pipe, promisify, through, times, toAsync, tryIt, universalify, use, waitUntil, waterfall, wrap)\n' +
    'Scrcpy Plus Licia-compatible object and data structure helpers (arrToMap, combine, defined, fill, intersectRange, isJson, isPromise, isStream, isTypedArr, methods, omit, pairs, pick, remove, BloomFilter, Caseless, HashTable, Heap, LinkedList, Lru, PriorityQueue, PseudoMap, Queue, QuickLru, Stack, Trie, Wrr, cloneDeep, extendDeep, freezeDeep, isCyclic, isEqual, jsonClone, invariant, safeDel, safeSet, topoSort)\n' +
    'Scrcpy Plus Licia-compatible additional text, time and Node I/O (abbrev, deburr, durationFormat, format, fraction, highlight, isFullWidth, longest, ms, normalizePhone, slugify, stripAnsi, stripCmt, stripColor, stripHtmlTag, strWidth, tildify, truncate, unescape, wordWrap, isDir, isDocker, isPortFree, isRelative, isRunning, mkdir, rmdir, shebang, cmpVersion, nextTick, now, perfNow, raf, ric, timeAgo, timeTaken)\n' +
    'Scrcpy Plus Licia-compatible platform, storage and network helpers (ajax, fetch, jsonp, normalizeHeader, Socket, isIp, FileBlobStore, LocalStore, SessionStore, ReduceStore, safeStorage, memStorage, cookie, rmCookie, JsonTransformer, cgroup, fs, isNative, kill, lazyImport, lazyRequire, cacheRequire, delRequireCache, open, openFile, uncaught)\n' +
    'Scrcpy Plus Licia-compatible formats, CLI and resource codecs (unzip, zip, md5, sha1, rc4, dataView, compressImg, mime, fileType, morse, cliHelp, parseArgs, ini, sizeof, splitPath, table, template, moment, toDate, Validator, Color, hslToRgb, rgbToHsl, randomColor, ansiColor, Tween, easing, theme, notify, parseHtml)\n' +
    'Scrcpy Plus Licia-compatible infrastructure, reflection and runtimes (Benchmark, Channel, HeapSnapshot, Promise, Semaphore, Trace, Tracing, bind, debug, define, defineProp, deprecate, detectMocha, evalJs, extractBlockCmts, fnArgs, fnParams, golangify, stackTrace, stringifyAll, toSrc, randomId, randomItem, sample, seedRandom, shuffle, workerize, wx)\n' +
    'Scrcpy Plus Licia-compatible browser DOM interfaces ($, $attr, $class, $css, $data, $event, ready, viewportScale)\n' +
    'Scrcpy Plus desktop distribution manifest and staging utilities (script/lib/desktop-distribution.mjs)\n' +
    'Scrcpy Plus shared dialogs (src/share/renderer/dialog/)\n' +
    'Scrcpy Plus notification implementation and stylesheet (vendor/packages/luna-notification/src/notification/)\n' +
    'Scrcpy Plus application icon list, React adapter and stylesheet (vendor/packages/luna-icon-list/src/icon-list/)\n' +
    'Scrcpy Plus drag selection, widget events and stylesheet (vendor/packages/luna-drag-selector/src/drag-selector/)\n' +
    'Scrcpy Plus native context menu IPC handler (src/share/main/lib/contextMenu.ts)\n' +
    'Scrcpy Plus logcat and virtual list implementations, React logcat adapter, styles and per-package Component adapters (vendor/packages/luna-logcat/src/, vendor/packages/luna-virtual-list/src/)\n' +
    'Scrcpy Plus mirror toolbar button (src/share/renderer/components/ToolbarIcon.tsx)\n' +
    'Scrcpy Plus auxiliary tool window frame (src/share/renderer/tool-window/ToolWindow.tsx and ToolWindow.module.scss)\n' +
    'Scrcpy Plus desktop installer configuration and dispatch (script/pack.mjs)\n' +
    'Scrcpy Plus desktop preload entry and IPC bridges (src/preload/index.ts, src/preload/main.ts, src/preload/deviceTools.ts)\n' +
    'Scrcpy Plus Electron process manager (src/share/main/window/process.ts and src/share/renderer/process/)\n' +
    'Scrcpy Plus performance monitor, React adapter, stylesheet and per-package Component adapter (vendor/packages/luna-performance-monitor/src/)\n' +
    'Scrcpy Plus About window (src/share/main/window/about.ts and src/share/renderer/about/)\n' +
    'Scrcpy Plus file and video preview (src/share/main/window/video.ts, src/share/renderer/video/, src/share/renderer/components/FilePreview.tsx and FilePreview.module.scss)\n' +
    'Scrcpy Plus image viewer, DOM viewer and split panes, including their framework bindings, scoped styles and package-local helpers (vendor/packages/luna-{image-viewer,dom-viewer,split-pane}/src/)\n' +
    'Scrcpy Plus application log terminal (src/share/main/window/terminal.ts and src/share/renderer/terminal/)\n' +
    'Scrcpy Plus layout screenshot preview (src/renderer/main/components/layout/LayoutPreview.tsx and LayoutPreview.module.scss)\n' +
    'Scrcpy Plus layout tree and properties (src/renderer/main/components/layout/Tree.tsx, Tree.module.scss, Detail.tsx and Detail.module.scss)\n' +
    'Scrcpy Plus layout canvas regions (src/renderer/main/lib/layoutRegions.ts)\n' +
    'Scrcpy Plus layout hierarchy preparation (src/renderer/main/lib/layoutHierarchy.ts)\n' +
    'Scrcpy Plus desktop port input formatting (src/renderer/main/lib/portEndpoint.ts)\n' +
    'Scrcpy Plus standalone screenshot panel (src/renderer/main/components/screenshot/Screenshot.tsx and Screenshot.module.scss)\n' +
    'Scrcpy Plus desktop port mapping dialog (src/renderer/main/components/overview/PortMappingModal.tsx and PortMappingModal.module.scss)\n' +
    'Scrcpy Plus screenshot PNG conversion (src/renderer/main/lib/screenshotPng.ts)\n' +
    'Scrcpy Plus Harmony mirror page and session state (src/renderer/screencast/App.tsx, src/renderer/screencast/store.ts)\n' +
    'Scrcpy Plus screencast frame image loader (src/renderer/screencast/lib/util.ts)\n' +
    'Scrcpy Plus Harmony mirror pointer coordinates (src/renderer/screencast/lib/pointerPosition.ts)\n' +
    'Scrcpy Plus Harmony bundle name listing and filtering (src/main/lib/hdc/bundleList.ts)\n' +
    'Scrcpy Plus Harmony foreground application record parser (src/main/lib/hdc/foregroundBundle.ts)\n' +
    'Scrcpy Plus HarmonyOS process list (src/main/lib/hdc/processList.ts)\n' +
    'Scrcpy Plus data grid, React binding and styles (vendor/packages/luna-data-grid/src/data-grid/)\n' +
    'Scrcpy Plus menu and Electron renderer presenter (vendor/packages/luna-menu/src/menu/ and src/share/renderer/lib/contextMenu.ts)\n' +
    'Scrcpy Plus hdckit target discovery (vendor/packages/hdckit/src/hdc/targetList.ts, Tracker.ts and ListTargetsCommand in command/targets.ts)\n' +
    'Scrcpy Plus hdckit host channel (vendor/packages/hdckit/src/hdc/ChannelHandShake.ts, Connection.ts and Command.ts)\n' +
    'Scrcpy Plus hdckit client entry points and server lifecycle (src/{Hdc,index,types}, hdc/{Client,serverPid} and tracker startup in vendor/packages/hdckit)\n' +
    'Scrcpy Plus hdckit target readiness and shell (transport, shell and getParameters in hdc/Target, command/ShellCommand and command/GetParametersCommand)\n' +
    'Scrcpy Plus hdckit port mappings (hdc/portMapping, util, command/{forward,reverse} and six Target port methods)\n' +
    'Scrcpy Plus hdckit native command client (hdc/ExecCommand, command/{file,install} and Target file and package methods)\n' +
    'Scrcpy Plus hdckit streaming log reader (hdc/Hilog, command/HilogCommand and Target.openHilog)\n' +
    'Scrcpy Plus hdckit UITest command replies and daemon PID inventory (hdc/deviceCommand, hdc/daemonInventory and UiDriver integration)\n' +
    'Scrcpy Plus hdckit UiDriver factory, constructor and control port allocation (Target.createUiDriver, hdc/UiDriver and hdc/controlPort)\n' +
    'Scrcpy Plus hdckit UITest daemon startup preparation and staged, verified agent replacement (hdc/daemonPreparation, hdc/agentInstall and UiDriver integration)\n' +
    'Scrcpy Plus hdckit explicit UITest daemon stop (hdc/daemonStop and UiDriver.stop)\n' +
    'Scrcpy Plus hdckit UITest agent compatibility inspection (hdc/agentCompatibility and UiDriver.shouldUpdateSdk)\n' +
    'Scrcpy Plus hdckit UiDriver control connection bootstrap, close and reconnect (hdc/UiDriver)\n' +
    'Scrcpy Plus hdckit UiDriver layout, display, gesture, text and command envelopes (hdc/UiDriver)\n' +
    'Scrcpy Plus hdckit JPEG capture commands and listener lifecycle (hdc/ScreenCapture and capture method wiring in hdc/UiDriver)\n' +
    'Scrcpy Plus hdckit UITest host RPC transport and frame codec (hdc/UiTestConnection and hdc/uiTestFrames)\n' +
    'Scrcpy Plus HarmonyOS interactive HiLog sessions (src/main/lib/hdc/hilogSessions.ts)\n' +
    'Scrcpy Plus HarmonyOS interactive shell sessions and framed terminal output (src/main/lib/hdc/shell.ts)\n' +
    'Scrcpy Plus desktop application menu (src/main/lib/menu.ts)\n' +
    'Scrcpy Plus Harmony remote control dialog (src/renderer/main/components/overview/RemoteControllerModal.tsx and RemoteControllerModal.module.scss)\n' +
    'Scrcpy Plus workspace panel preferences (src/renderer/main/store/application.ts, src/renderer/main/store/layout.ts, src/renderer/main/store/process.ts, src/renderer/main/store/panelPreferences.ts)\n' +
    'Scrcpy Plus renderer Settings preference store (src/renderer/main/store/settings.ts)\n' +
    'Scrcpy Plus tab, setting and command palette controls, React wrappers and styles (vendor/luna-controls/, vendor/packages/luna-{tab,setting,command-palette}/src/ and src/renderer/_lunaControls.scss)\n' +
    'Scrcpy Plus desktop profile store registry (src/main/lib/store.ts)\n' +
    'Scrcpy Plus Harmony screencast window and geometry (src/main/window/screencast.ts and screencastBounds.ts)\n' +
    'Scrcpy Plus desktop workspace window (src/main/window/main.ts)\n' +
    'Scrcpy Plus desktop startup and shutdown wiring (src/main/index.ts)\n' +
    'Scrcpy Plus device package installation and safe desktop settings bridge (src/renderer/lib/util.ts)\n' +
    await fs.readFile(path.join(root, 'LICENSES/MIT.txt'), 'utf8'))
  sections.push('custom-electron-titlebar\n' +
    await fs.readFile(path.join(root, 'node_modules/custom-electron-titlebar/LICENSE'), 'utf8'))
  sections.push('cross-spawn\n' +
    await fs.readFile(path.join(root, 'node_modules/cross-spawn/LICENSE'), 'utf8'))
  const rendererPackages = [
    'react', 'react-dom', 'scheduler', 'mobx', 'mobx-react-lite', 'use-sync-external-store',
    '@xterm/xterm', '@xterm/addon-fit', '@xterm/addon-unicode11', '@xterm/addon-webgl', '@xterm/addon-canvas',
  ]
  for (const name of rendererPackages) {
    const license = await fs.readFile(path.join(root, 'node_modules', name, 'LICENSE'), 'utf8')
    sections.push(name + '\n' + license)
  }
  const stylesheet = '@xterm/xterm/css/xterm.css'
  const css = await fs.readFile(path.join(root, 'node_modules', stylesheet), 'utf8')
  const cssNotice = css.match(/^\/\*\*[\s\S]*?\*\//)?.[0]
  if (!cssNotice?.includes('@license')) throw new Error('Missing xterm stylesheet license header')
  sections.push(stylesheet + '\n' + cssNotice)
  for (const pkg of manifest.packages) {
    const license = await fs.readFile(path.join(root, 'vendor/packages', pkg.name, 'LICENSE'), 'utf8')
    sections.push(`${pkg.name} ${pkg.version}\n${pkg.repository}\nSource commit: ${pkg.gitHead}\n\n${license}`)
  }
  for (const source of manifest.sharedSources) {
    const prefix = source.scope === 'historical' ? 'Historical attribution for retired material: ' : ''
    sections.push(`${prefix}${source.path}\n${source.repository}\nSource commit: ${source.commit}\n${source.license}`)
  }
  const hostUsb = path.join(root, 'vendor/harmony-host')
  sections.push('HDC host USB library (hdc/libusb_shared.dll or hdc/libusb_shared.dylib)\n' +
    'libusb 1.0.26 — LGPL-2.1-or-later\n' +
    'Windows packages and macOS packages built with --adhoc-sign or --release include corresponding source and rebuild instructions in hdc/. Other macOS builds retain the original SDK pair.\n' +
    'OpenHarmony reference sources and build files: https://github.com/openharmony/third_party_libusb/tree/db68b08abad0202c528766dc9eb9b8881d74e221\n\n' +
    await fs.readFile(path.join(hostUsb, 'libusb-AUTHORS'), 'utf8') + '\n' +
    await fs.readFile(path.join(hostUsb, 'libusb-COPYING'), 'utf8'))
  // The bundled Android server always ships with both upstream source notices.
  for (const file of ['vendor/scrcpy-server/LICENSE', 'vendor/scrcpy-server/ATTRIBUTION.txt']) {
    sections.push(`${file}\n\n` + await fs.readFile(path.join(root, file), 'utf8'))
  }
  const sourceNotices = [
    'src/renderer/icon/LICENSE',
    'node_modules/node-addon-api/LICENSE.md',
    'node_modules/usb/LICENSE', 'node_modules/usb/libusb/COPYING', 'node_modules/ws/LICENSE',
  ]
  const tango = path.join(root, 'vendor/tango/SOURCE.json')
  try {
    const source = JSON.parse(await fs.readFile(tango, 'utf8'))
    for (const pkg of source.packages) {
      const name = pkg.name.split('/').at(-1)
      sections.push(`${pkg.name} ${pkg.version}\nVendored original TypeScript source from npm\n` + await fs.readFile(path.join(root, 'vendor/tango', name, 'LICENSE'), 'utf8'))
    }
  } catch (error) { if (error.code !== 'ENOENT') throw error }
  for (const file of sourceNotices) {
    try { sections.push(`${file}\n\n` + await fs.readFile(path.join(root, file), 'utf8')) }
    catch (error) { if (error.code !== 'ENOENT') throw error }
  }
  return sections.join('\n\n' + '='.repeat(72) + '\n\n') + '\n'
}
