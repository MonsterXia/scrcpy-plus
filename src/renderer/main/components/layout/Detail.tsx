// SPDX-License-Identifier: MIT
import type { Element } from '@xmldom/xmldom'
import { observer } from 'mobx-react-lite'
import { copyPanelText } from '../../lib/util'
import toNum from '@scrcpy-plus/utilities/toNum'
import { t } from 'common/util'
import styles from './Detail.module.scss'

type CopyValue = (text: string) => void
type Props = { selected: Element | null; copy?: CopyValue }
const boundsAttributes = new Set(['x', 'y', 'width', 'height', 'bounds'])

function Geometry({ node }: { node: Element }) {
  const x = node.getAttribute('x')
  const y = node.getAttribute('y')
  const width = node.getAttribute('width')
  const height = node.getAttribute('height')
  return (
    <div className={styles.geometry}>
      <span className={styles.top}>{y}</span>
      <span className={styles.left}>{x}</span>
      <div className={styles.bounds}>
        <span>{width}</span>
        <span>×</span>
        <span>{height}</span>
      </div>
      <span className={styles.right}>{toNum(x) + toNum(width)}</span>
      <span className={styles.bottom}>{toNum(y) + toNum(height)}</span>
    </div>
  )
}

function PropertyValue({ name, value, copy }: { name: string; value: string; copy: CopyValue }) {
  if (value === 'true' || value === 'false') {
    const enabled = value === 'true'
    return (
      <span
        aria-label={t(enabled ? 'yes' : 'no')}
        className={
          enabled
            ? `icon-check ${styles.success}`
            : `icon-delete ${styles.danger}`
        }
        role="img"
      />
    )
  }
  return (
    <button
      type="button"
      title={t('workspaceCopyValue', { name, value })}
      onClick={() => copy(value)}
    >
      {value}
    </button>
  )
}

export default observer(function LayoutProperties({ selected, copy = copyPanelText }: Props) {
  if (!selected) {
    return (
      <div className={`${styles.container} ${styles.empty}`}>
        {t('componentNotSelected')}
      </div>
    )
  }
  const title = selected.getAttribute('class') || selected.tagName
  const properties = Array.from(selected.attributes).filter(
    (attribute) =>
      attribute.value !== '' && !boundsAttributes.has(attribute.name)
  )
  return (
    <section className={styles.container}>
      <button
        type="button"
        className={styles.title}
        title={t('copy')}
        onClick={() => copy(title)}
      >
        {title}
      </button>
      <Geometry node={selected} />
      <div className={styles.properties}>
        <table>
          <tbody>
            {properties.map(({ name, value }) => (
              <tr key={name}>
                <td className={styles.name}>{name}</td>
                <td>
                  <PropertyValue name={name} value={value} copy={copy} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
})
