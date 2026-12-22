import { observer } from 'mobx-react-lite'
import type { CSSProperties } from 'react'
import { deviceBrand, deviceBrands, type DeviceIdentity } from './deviceBrands'
import Style from './Devices.module.scss'

export { deviceBrand, productValue } from './deviceBrands'

export function deviceBrandName(device: DeviceIdentity) {
  const brand = deviceBrand(device)
  return brand && deviceBrands[brand].name
}

export default observer(function DeviceIcon({ device, overview = false }: {
  device?: DeviceIdentity
  overview?: boolean
}) {
  const brand = device && deviceBrand(device)
  const className = overview ? Style.overviewIcon : Style.deviceIcon
  if (!brand) {
    return <span className={className}><span className="icon-phone" aria-hidden="true" /></span>
  }

  const { icon, name, wide } = deviceBrands[brand]
  const color = icon && !['000000', 'FFFFFF'].includes(icon.hex) ? '#' + icon.hex : undefined
  return (
    <span className={className} data-brand={brand} role="img" aria-label={name} title={name}>
      {icon ? (
        <svg viewBox={wide ? '0 6 24 12' : '0 0 24 24'} aria-hidden="true" fill="currentColor"
          className={wide ? Style.wordmark : Style.symbol}
          style={{ '--brand-color': color } as CSSProperties}>
          <path d={icon.path} />
        </svg>
      ) : (
        <span className={name.length > 7 ? Style.longBrandName : Style.brandName}>{name}</span>
      )}
    </span>
  )
})
