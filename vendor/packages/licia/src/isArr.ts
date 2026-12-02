// SPDX-License-Identifier: MIT
import { BuildMode } from 'licia:build-mode'
import objToStr = require('./objToStr')

const isArr: (val: any) => val is any[] = (Array as Partial<ArrayConstructor>).isArray && !BuildMode.Fallback
  ? Array.isArray
  : (val): val is any[] => objToStr(val) === '[object Array]'

export = isArr
