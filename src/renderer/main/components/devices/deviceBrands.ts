// SPDX-License-Identifier: MIT
import type { ITarget } from 'common/types'
import {
  siAcer, siApple, siAsus, siBlackberry, siFairphone, siFujitsu, siGoogle,
  siHonor, siHtc, siHuawei, siKyocera, siLenovo, siLg, siMeizu, siMotorola,
  siNokia, siOneplus, siOppo, siPanasonic, siRazer, siSamsung, siSony,
  siVivo, siXiaomi, type SimpleIcon,
} from 'simple-icons'

export type DeviceIdentity = Pick<ITarget, 'platform' | 'brand' | 'model' | 'name' | 'connectionId'> & { key?: string }

function brand(name: string, pattern: RegExp, icon?: SimpleIcon, wide = false) {
  return { name, pattern, icon, wide }
}

// Keep imports static so the renderer only ships the marks used here. A missing
// logo uses the brand's own name, never a similarly named project's artwork.
export const deviceBrands = {
  apple: brand('Apple', /^apple\b|^苹果/, siApple),
  huawei: brand('HUAWEI', /^huawei(?:\b|\d)|^华为/, siHuawei),
  honor: brand('HONOR', /^honor(?:\b|\d)|^荣耀/, siHonor, true),
  xiaomi: brand('Xiaomi', /^xiaomi(?:\b|\d)|^mi$|^小米/, siXiaomi),
  redmi: brand('Redmi', /^redmi(?:\b|\d)|^红米/),
  poco: brand('POCO', /^poco(?:phone)?(?:\b|\d)/),
  blackshark: brand('Black Shark', /^black ?shark(?:\b|\d)|^黑鲨/),
  samsung: brand('Samsung', /^samsung\b|^三星/, siSamsung, true),
  google: brand('Google', /^google\b|^谷歌/, siGoogle),
  oneplus: brand('OnePlus', /^one ?plus(?:\b|\d)|^一加/, siOneplus),
  oppo: brand('OPPO', /^(?:guangdong )?oppo(?:\b|\d)|^欧珀/, siOppo, true),
  realme: brand('realme', /^realme(?:\b|\d)|^真我/),
  vivo: brand('vivo', /^vivo(?:\b|\d)|^维沃/, siVivo, true),
  iqoo: brand('iQOO', /^iqoo(?:\b|\d)/),
  motorola: brand('Motorola', /^(?:motorola|moto)\b|^摩托罗拉/, siMotorola),
  lenovo: brand('Lenovo', /^lenovo\b|^联想/, siLenovo, true),
  sony: brand('Sony', /^sony\b|^索尼/, siSony, true),
  asus: brand('ASUS', /^asus(?:tek)?(?:\b|[ai]\d)|^华硕/, siAsus, true),
  meizu: brand('Meizu', /^(?:zhuhai )?meizu(?:\b|\d)|^魅[族蓝]/, siMeizu),
  zte: brand('ZTE', /^zte\b|^中兴/),
  nubia: brand('nubia', /^nubia(?:\b|\d)|^努比亚/),
  redmagic: brand('REDMAGIC', /^red ?magic(?:\b|\d)|^红魔/),
  nokia: brand('Nokia', /^nokia(?:\b|\d)|^诺基亚/, siNokia, true),
  hmd: brand('HMD', /^hmd\b/),
  nothing: brand('Nothing', /^nothing(?:$| phone\b| technology\b| os\b)/),
  cmf: brand('CMF', /^cmf\b/),
  lg: brand('LG', /^lge?\b|^乐金/, siLg, true),
  htc: brand('HTC', /^htc\b|^宏达电/, siHtc, true),
  blackberry: brand('BlackBerry', /^blackberry\b|^黑莓/, siBlackberry),
  fairphone: brand('Fairphone', /^fairphone(?:\b|\d)/, siFairphone, true),
  razer: brand('Razer', /^razer\b|^雷蛇/, siRazer),
  acer: brand('Acer', /^acer\b|^宏[碁基]/, siAcer, true),
  panasonic: brand('Panasonic', /^panasonic\b|^松下/, siPanasonic, true),
  fujitsu: brand('Fujitsu', /^fujitsu\b|^富士通/, siFujitsu),
  kyocera: brand('Kyocera', /^kyocera\b|^京瓷/, siKyocera),
  sharp: brand('SHARP', /^sharp\b|^夏普/),
  tcl: brand('TCL', /^tcl\b/),
  alcatel: brand('Alcatel', /^alcatel\b|^阿尔卡特/),
  infinix: brand('Infinix', /^infinix\b/),
  tecno: brand('TECNO', /^tecno\b/),
  itel: brand('itel', /^itel\b/),
  smartisan: brand('Smartisan', /^smartisan\b|^(?:锤子|坚果)/),
  coolpad: brand('Coolpad', /^coolpad\b|^酷派/),
  leeco: brand('LeEco', /^(?:leeco|letv)\b|^乐视/),
  gionee: brand('Gionee', /^gionee\b|^金立/),
  hisense: brand('Hisense', /^hisense\b|^海信/),
  ulefone: brand('Ulefone', /^ulefone\b/),
  blackview: brand('Blackview', /^blackview\b/),
  unihertz: brand('Unihertz', /^unihertz\b/),
  doogee: brand('DOOGEE', /^doogee\b/),
  oukitel: brand('OUKITEL', /^oukitel\b/),
}

type Brand = keyof typeof deviceBrands
const brands = Object.keys(deviceBrands) as Brand[]
const models: [Brand, RegExp][] = [
  ['xiaomi', /^mi\s*(?:\d|mix\b|max\b|note\b|pad\b)/],
  ['samsung', /^sm [a-z]\d{3}|^galaxy\s*(?:[a-z]\s*\d|note\b|tab\b|(?:z\s*)?(?:fold|flip)(?:\d|\b))/],
  ['google', /^pixel\s*(?:$|\d|xl\b|fold\b|tablet\b)/],
  ['huawei', /^(?:mate(?: ?pad| ?x)?|nova|pura)\s*\d/],
  ['honor', /^magic\s*(?:v\s*)?\d/],
  ['oppo', /^(?:reno|find [xn])\s*\d/],
  ['realme', /^rmx\d{4}\b/],
  ['sony', /^xperia\b|^xq [a-z]{2}\d{2}\b/],
  ['asus', /^(?:zenfone|rog phone)(?:\b|\d)/],
  ['sharp', /^aquos\b/],
]

function normalize(value?: string) {
  const text = value?.normalize('NFKC').toLowerCase().replace(/[\s_-]+/g, ' ').trim() || ''
  return /^(?:android|generic|unknown|null|n\/a)$/.test(text) ? '' : text
}

// Keep the original spelling for display and copying, but don't replace
// discovery metadata with placeholders returned by the device overview.
export function productValue(value: unknown) {
  return typeof value === 'string' && normalize(value) ? value.trim() : undefined
}

function matchBrand(value: string) {
  if (value) return brands.find(key => deviceBrands[key].pattern.test(value))
}

// USB often reports the parent company, even when the product names a sub-brand.
const subBrands: Partial<Record<Brand, Brand[]>> = {
  xiaomi: ['redmi', 'poco', 'blackshark'],
  vivo: ['iqoo'],
  oppo: ['oneplus', 'realme'],
  lenovo: ['motorola'],
  zte: ['nubia', 'redmagic'],
  nubia: ['redmagic'],
  hmd: ['nokia'],
  nothing: ['cmf'],
  tcl: ['alcatel', 'blackberry'],
}

export function deviceBrand({ platform, brand, model, name, key, connectionId }: DeviceIdentity): Brand | undefined {
  if (platform === 'ios') return 'apple'
  const manufacturer = normalize(brand)
  const reported = matchBrand(manufacturer)
  const hardware = normalize(model)
  // Only consult the display name when there is no model, and never treat
  // a connection key or serial as a product name.
  if (!hardware && manufacturer && !reported) return undefined
  const product = hardware || (name !== key && name !== connectionId ? normalize(name) : '')
  const inferred = matchBrand(product) ?? models.find(([, pattern]) => pattern.test(product))?.[0]
  if (reported) return inferred && subBrands[reported]?.includes(inferred) ? inferred : reported
  return inferred
}
