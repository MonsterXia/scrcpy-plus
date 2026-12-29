// SPDX-License-Identifier: MIT
import { useMemo, useState, type ReactNode } from 'react'
import { observer } from 'mobx-react-lite'
import type { PackageCategory, PackageFile, PackageReport } from 'common/packageAnalysis'
import { t } from 'common/util'
import { summarize } from './summary'
import Style from './PackageAnalysis.module.scss'

export const bytes = (size: number) => t('pkgBytes', { size: size.toLocaleString() })

const pageSize = 10
export const Pages = observer(function Pages({ count, item }: {
  count: number; item: (index: number) => ReactNode
}) {
  const [page, setPage] = useState(0)
  const first = Math.min(page * pageSize, Math.max(0, Math.floor((count - 1) / pageSize) * pageSize))
  const last = Math.min(first + pageSize, count)
  if (!count) return <p>{t('pkgNoItems')}</p>
  return <>
    <ul>{Array.from({ length: last - first }, (_, i) => <li key={first + i}>{item(first + i)}</li>)}</ul>
    {count > pageSize && <div className={Style.pager}>
      <button type="button" disabled={!first} onClick={() => setPage(page - 1)}>{t('pkgPrev')}</button>
      <span role="status">{t('pkgPages', { first: first + 1, last, total: count })}</span>
      <button type="button" disabled={last === count} onClick={() => setPage(page + 1)}>{t('pkgNext')}</button>
    </div>}
  </>
})

function describe(file: PackageFile) {
  return <><bdi>{file.path}</bdi><small>{t('pkgSizePair', {
    expanded: bytes(file.size), packed: bytes(file.compressed),
  })}</small></>
}

export default observer(function Report({ report }: { report: PackageReport }) {
  const { metadata: data, size, files, architectures } = report
  const { declarations } = data
  const { categories, libraries, largest, duplicates } = useMemo(() => summarize(files), [files])
  const [category, setCategory] = useState('')
  const [search, setSearch] = useState('')
  const filtered = useMemo(() => largest.filter(file => (!category || file.category === category) &&
    file.path.toLowerCase().includes(search.toLowerCase())), [category, search, largest])
  const labels: Record<PackageCategory, string> = {
    resources: t('pkgResources'), assets: t('pkgAssets'), library: t('pkgLibraries'),
    code: t('pkgCode'), metadata: t('pkgMetadata'), other: t('pkgOther'),
  }
  const fields = [
    [t('pkgName'), data.name], [t('pkgIdentifier'), data.identifier],
    [t('pkgVersion'), data.version], [t('pkgBuild'), data.versionCode],
    [t(report.format === 'apk' ? 'pkgAndroidMin' : 'pkgHapMin'), data.minimum],
  ]
  if (report.format === 'hap') fields.push(
    [t('pkgHapTarget'), data.target], [t('pkgModule'), data.module],
    [t('pkgModuleType'), data.moduleType], [t('pkgDeviceTypes'), data.devices?.join(', ')],
  )
  const notice = report.notice && {
    missing: t('pkgHapMissing'), legacy: t('pkgHapLegacy'), incomplete: t('pkgHapIncomplete'),
  }[report.notice]
  return <div data-package="report" className={Style.report}>
    <section data-package="metadata">
      <h3>{report.format.toUpperCase()} · {t('pkgSize')} · {bytes(size)}</h3>
      {notice && <strong role="status">{notice}</strong>}
      <dl>{fields.map(([label, value]) => <div key={label}>
        <dt>{label}</dt><dd><bdi>{value || t('unknown')}</bdi></dd>
      </div>)}
      <div><dt>{t('pkgAbi')}</dt><dd>{architectures.length > pageSize
        ? <Pages count={architectures.length} item={i => <bdi>{architectures[i]}</bdi>} />
        : <bdi>{architectures.join(', ') || t('unknown')}</bdi>}</dd></div></dl>
      <p>{t(report.format === 'apk' ? 'pkgApkSource' : 'pkgHapSource')}</p>
    </section>
    <section data-package="categories">
      <h3>{t('pkgBreakdown')}</h3>
      <table><thead><tr><th scope="col">{t('pkgFilesCount', { count: files.length })}</th>
        <th scope="col">{t('pkgExpanded')}</th><th scope="col">{t('pkgPacked')}</th></tr></thead>
        <tbody>{categories.map(([name, total]) => <tr key={name}>
          <th scope="row">{labels[name]} · {total.count}</th>
          <td>{bytes(total.size)}</td><td>{bytes(total.compressed)}</td>
        </tr>)}</tbody>
      </table>
      <p>{t('pkgEntryTotals')}</p>
    </section>
    <section data-package="declarations">
      <h3>{t('pkgPermissions')}</h3>
      {declarations ? <Pages count={declarations.length} item={i => {
        const { name, value } = declarations[i]
        return <><bdi>{name}</bdi>{value && <small><bdi>{value}</bdi></small>}</>
      }} /> : <p>{t('unknown')}</p>}
    </section>
    <section data-package="libraries">
      <h3>{t('pkgLibraries')}</h3>
      <Pages count={libraries.length} item={i => describe(libraries[i])} />
    </section>
    <section data-package="largest">
      <h3>{t('pkgLargest')}</h3>
      <div className={Style.filters}>
        <select aria-label={t('pkgFilter')} value={category} onChange={e => setCategory(e.target.value)}>
          <option value="">{t('pkgAll')}</option>
          {categories.map(([key]) => <option key={key} value={key}>{labels[key]}</option>)}
        </select>
        <input type="search" aria-label={t('pkgPath')} placeholder={t('pkgPath')} maxLength={1024}
          value={search} onChange={e => setSearch(e.target.value)} />
      </div>
      <Pages key={category + '/' + search} count={filtered.length} item={i => describe(filtered[i])} />
    </section>
    <section data-package="duplicates">
      <h3>{t('pkgDuplicates')}</h3>
      <p>{t('pkgDuplicateHint')}</p>
      <Pages count={duplicates.length} item={i => <>
        <strong>{t('pkgGroup', { number: duplicates[i].number })}</strong>{describe(duplicates[i].file)}
      </>} />
    </section>
  </div>
})
