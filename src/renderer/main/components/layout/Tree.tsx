// SPDX-License-Identifier: MIT
import type { Document, Element as XmlElement } from '@xmldom/xmldom'
import { observer } from 'mobx-react-lite'
import { useCallback, useRef } from 'react'
import type DomViewer from '@scrcpy-plus/ui-dom-viewer'
import UiDomViewer from '@scrcpy-plus/ui-dom-viewer/react'
import { copyPanelText } from '../../lib/util'
import xpath from '@scrcpy-plus/utilities/xpath'
import { t } from 'common/util'
import store from '../../store'
import styles from './Tree.module.scss'

interface Props {
  hierarchy?: Document
  selected: XmlElement | null
  onSelect?: (element: XmlElement) => void
  copy?: (text: string) => void
  onDomViewerCreate?: (viewer: DomViewer) => void
}

const projectedAttributes = new Set(['text', 'x', 'y', 'width', 'height'])
const verboseMetadata = new Set([
  'accessibilityId',
  'abilityName',
  'bundleName',
  'hostWindowId',
  'hierarchy',
  'pagePath',
  'hashcode',
  'origBounds',
  'bounds',
  'backgroundColor',
  'backgroundImage',
  'zIndex',
  'hitTestBehavior',
  'opacity',
  'visible',
  'checkable',
  'checked',
  'clickable',
  'longClickable',
  'enabled',
  'focused',
  'scrollable',
  'selected',
  'key',
])

const viewerNode = (node: XmlElement) => node as unknown as ChildNode

export default observer(function LayoutTree({
  hierarchy,
  selected,
  onSelect,
  copy = copyPanelText,
  onDomViewerCreate,
}: Props) {
  const activeViewer = useRef<DomViewer | null>(null)
  const root = hierarchy?.documentElement
  const detailed = store.layout.attribute
  const ignoreAttribute = useCallback(
    (_node: Element, name: string, value: string) =>
      value === '' ||
      projectedAttributes.has(name) ||
      (!detailed && verboseMetadata.has(name)),
    [detailed]
  )

  function selectNode(node: Node) {
    const element =
      node.nodeType === window.Node.TEXT_NODE ? node.parentNode : node
    if (element?.nodeType === window.Node.ELEMENT_NODE)
      onSelect?.(element as unknown as XmlElement)
  }

  function attach(viewer: DomViewer) {
    activeViewer.current = viewer
    onDomViewerCreate?.(viewer)
    if (!selected) return
    const focus = document.activeElement
    viewer.select(viewerNode(selected))
    if (
      focus instanceof window.HTMLElement &&
      focus.isConnected &&
      focus !== document.body
    )
      focus.focus()
  }

  const selectedPath = selected ? xpath(viewerNode(selected), true) : ''
  return (
    <section className={styles.container}>
      <div
        aria-label={t('layoutTree')}
        role="tree"
        tabIndex={root ? 0 : -1}
        className={styles.tree}
        onFocus={(event) => {
          const entry = selected ?? root
          if (entry && root && event.currentTarget === event.target) {
            activeViewer.current?.select(viewerNode(entry))
          }
        }}
      >
        {root && (
          <UiDomViewer
            key={detailed ? 'with-metadata' : 'summary'}
            node={viewerNode(root)}
            theme={store.theme}
            observe={false}
            lowerCaseTagName={false}
            ignoreAttr={ignoreAttribute}
            onSelect={selectNode}
            onCreate={attach}
          />
        )}
      </div>
      <footer className={styles.xpathContainer}>
        <span className={styles.xpath}>
          {selectedPath.replace(/^\/Layout(?=\/)/, '') || t('componentNotSelected')}
        </span>
        <button
          type="button"
          disabled={!selectedPath}
          aria-label={t('copy')}
          title={t('copy')}
          onClick={() => {
            if (selectedPath) copy(selectedPath)
          }}
        >
          <span className="icon-copy" aria-hidden="true" />
        </button>
      </footer>
    </section>
  )
})
