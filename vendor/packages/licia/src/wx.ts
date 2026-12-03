// SPDX-License-Identifier: MIT
/* module
 * env: miniprogram
 * test: manual
 * since: 1.4.6
 */
import arrToMap = require('./arrToMap')
import each = require('./each')
import endWith = require('./endWith')
import extend = require('./extend')
import startWith = require('./startWith')

declare const wx: Record<string, any>

// Historical exclusions from https://github.com/Tencent/wepy
const unwrappedMethods = arrToMap([
    'stopRecord', 'getRecorderManager', 'pauseVoice', 'stopVoice',
    'pauseBackgroundAudio', 'stopBackgroundAudio', 'getBackgroundAudioManager',
    'createAudioContext', 'createInnerAudioContext', 'createVideoContext',
    'createCameraContext', 'createMapContext', 'canIUse', 'startAccelerometer',
    'stopAccelerometer', 'startCompass', 'stopCompass',
    'onBLECharacteristicValueChange', 'onBLEConnectionStateChange',
    'hideToast', 'hideLoading', 'showNavigationBarLoading', 'hideNavigationBarLoading',
    'navigateBack', 'createAnimation', 'pageScrollTo', 'createSelectorQuery',
    'createCanvasContext', 'createContext', 'drawCanvas', 'hideKeyboard',
    'stopPullDownRefresh', 'arrayBufferToBase64', 'base64ToArrayBuffer',
])

const promisedWx: any = {}
each(wx, (method, name) => {
    if (unwrappedMethods[name] || startWith(name, 'on') || endWith(name, 'Sync')) return

    promisedWx[name] = (options: any) => new Promise((resolve, reject) => {
        method.call(wx, extend(options, {
            success: (value: any) => { resolve(value) },
            fail: (reason: any) => { reject(reason) },
        }))
    })
})

export = promisedWx
