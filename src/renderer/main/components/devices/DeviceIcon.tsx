import { observer } from 'mobx-react-lite'
import type { ITarget } from 'common/types'
import Style from './Devices.module.scss'

type DeviceIdentity = Pick<ITarget, 'platform' | 'brand' | 'model' | 'name'>

const brands = [
  ['xiaomi', /^(?:xiaomi|redmi|poco)(?:\b|\d)|^(?:小米|红米)/],
  ['huawei', /^huawei\b|^华为/],
  ['honor', /^honor(?:\b|\d)|^荣耀/],
  ['samsung', /^samsung\b|^三星/],
  ['google', /^google\b|^谷歌/],
  ['oneplus', /^one\s?plus(?:\b|\d)|^一加/],
  ['oppo', /^oppo(?:\b|\d)/],
  ['vivo', /^(?:vivo|iqoo)(?:\b|\d)/],
  ['motorola', /^(?:motorola|moto)\b|^摩托罗拉/],
  ['sony', /^sony\b|^索尼/],
  ['asus', /^asus\b|^华硕/],
] as const

type Brand = 'apple' | (typeof brands)[number][0]
const brandNames: Record<Brand, string> = {
  apple: 'Apple', asus: 'ASUS', google: 'Google', honor: 'HONOR',
  huawei: 'HUAWEI', motorola: 'Motorola', oneplus: 'OnePlus', oppo: 'OPPO',
  samsung: 'Samsung', sony: 'Sony', vivo: 'vivo', xiaomi: 'Xiaomi',
}

const models: [Brand, RegExp][] = [
  ['xiaomi', /^mi\s*(?:\d|mix\b|max\b|note\b|pad\b)/],
  ['samsung', /^sm [a-z]\d{3}|^galaxy\s*(?:[a-z]\s*\d|note\b|tab\b|(?:z\s*)?(?:fold|flip)(?:\d|\b))/],
  ['google', /^pixel\s*(?:$|\d|xl\b|fold\b|tablet\b)/],
  ['huawei', /^(?:mate|nova|pura)\s*\d/],
  ['sony', /^xperia\b/],
  ['asus', /^(?:zenfone|rog phone)(?:\b|\d)/],
]

function normalize(value: string) {
  return value.normalize('NFKC').trim().toLowerCase().replace(/[_-]+/g, ' ')
}

export function deviceBrand({ platform, brand, model, name }: DeviceIdentity): Brand | undefined {
  if (platform === 'ios') return 'apple'
  const manufacturer = normalize(brand || '')
  // A nickname must not override an unrecognized manufacturer or hardware model.
  if (manufacturer) return brands.find(([, pattern]) => pattern.test(manufacturer))?.[0]
  const product = normalize(model?.trim() || name)
  return brands.find(([, pattern]) => pattern.test(product))?.[0]
    ?? models.find(([, pattern]) => pattern.test(product))?.[0]
}

export default observer(function DeviceIcon({ device }: { device?: DeviceIdentity }) {
  const brand = device && deviceBrand(device)
  return <span className={Style.deviceIcon} data-brand={brand}>
    <span className="icon-phone" aria-hidden="true" />
    {brand && <span className={Style.brandName}>{brandNames[brand]}</span>}
  </span>
})
