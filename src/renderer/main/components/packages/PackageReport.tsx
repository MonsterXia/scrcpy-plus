// SPDX-License-Identifier: MIT
import { useMemo, useState, type ReactNode } from 'react'
import { observer } from 'mobx-react-lite'
import type { PackageCategory, PackageFile, PackageMetadata, PackageReport } from 'common/packageAnalysis'
import { t } from 'common/util'
import { summarize } from './summary'
import Style from './PackageAnalysis.module.scss'

export const bytes = (size: number) => t('pkgBytes', { size: size.toLocaleString() })

const pageSize = 10
export const Pages = observer(function Pages({ count, item, change }: {
  count: number; item: (index: number) => ReactNode; change?: (index: number) => string
}) {
  const [page, setPage] = useState(0)
  const first = Math.min(page * pageSize, Math.max(0, Math.floor((count - 1) / pageSize) * pageSize))
  const last = Math.min(first + pageSize, count)
  if (!count) return <p>{t(change ? 'pkgSame' : 'pkgNoItems')}</p>
  return <>
    <ul>{Array.from({ length: last - first }, (_, i) =>
      <li key={first + i} data-change={change?.(first + i)}>{item(first + i)}</li>)}</ul>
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

const Declarations = observer(function Declarations({ data }: { data: PackageMetadata }) {
  const { declarations } = data
  return declarations ? <Pages count={declarations.length} item={i => {
    const { name, value } = declarations[i]
    return <><bdi>{name}</bdi>{value && <small><bdi>{value}</bdi></small>}</>
  }} /> : <p>{t('unknown')}</p>
})

function ipaFields(data: PackageMetadata) {
  return [
    [t('pkgName'), data.name], [t('pkgBundleId'), data.identifier],
    [t('pkgVersion'), data.version], [t('pkgBuild'), data.versionCode],
    [t('pkgIpaMin'), data.minimum],
  ]
}

const Extensions = observer(function Extensions({ report }: { report: PackageReport }) {
  const { extensions } = report
  return <section data-package="extensions">
    <h3>{t('pkgExtension')}</h3>
    {extensions ? <Pages count={extensions.length} item={i => {
      const { path, metadata, architectures } = extensions[i]
      return <>
        <strong><bdi>{path}</bdi></strong>
        <dl>{[...ipaFields(metadata), [t('pkgIpaArch'), architectures?.join(', ')]].map(([label, value]) =>
          <div key={label}><dt>{label}</dt><dd><bdi>{value || t('unknown')}</bdi></dd></div>)}</dl>
        <h4>{t('pkgUsages')}</h4>
        <Declarations data={metadata} />
      </>
    }} /> : <p>{t('unknown')}</p>}
  </section>
})

export function categoryLabels(): Record<PackageCategory, string> {
  return {
    resources: t('pkgResources'), assets: t('pkgAssets'), library: t('pkgLibraries'),
    code: t('pkgCode'), metadata: t('pkgMetadata'), other: t('pkgOther'),
  }
}

export default observer(function Report({ report }: { report: PackageReport }) {
  const { metadata: data, size, files, architectures } = report
  const ipa = report.format === 'ipa'
  const { categories, libraries, largest, duplicates } = useMemo(() => summarize(files), [files])
  const [category, setCategory] = useState('')
  const [search, setSearch] = useState('')
  const filtered = useMemo(() => largest.filter(file => (!category || file.category === category) &&
    file.path.toLowerCase().includes(search.toLowerCase())), [category, search, largest])
  const labels = categoryLabels()
  const fields = ipa ? [[t('pkgAppPath'), report.appPath], ...ipaFields(data)] : [
    [t('pkgName'), data.name], [t('pkgIdentifier'), data.identifier],
    [t('pkgVersion'), data.version], [t('pkgBuild'), data.versionCode],
    [t(report.format === 'apk' ? 'pkgAndroidMin' : 'pkgHapMin'), data.minimum],
  ]
  if (report.format === 'hap') fields.push(
    [t('pkgHapTarget'), data.target], [t('pkgModule'), data.module],
    [t('pkgModuleType'), data.moduleType], [t('pkgDeviceTypes'), data.devices?.join(', ')],
  )
  const notice = report.notice && {
    missing: t(ipa ? 'pkgIpaMissing' : 'pkgHapMissing'), legacy: t('pkgHapLegacy'),
    incomplete: t(ipa ? 'pkgIpaIncomplete' : 'pkgHapIncomplete'), ambiguous: t('pkgIpaAmbiguous'),
  }[report.notice]
  return <div data-package="report" className={Style.report}>
    <section data-package="metadata">
      <h3>{report.format.toUpperCase()} · {t('pkgSize')} · {bytes(size)}</h3>
      {notice && <strong role="status">{notice}</strong>}
      <dl>{fields.map(([label, value]) => <div key={label}>
        <dt>{label}</dt><dd><bdi>{value || t('unknown')}</bdi></dd>
      </div>)}
      <div><dt>{t(ipa ? 'pkgIpaArch' : 'pkgAbi')}</dt><dd>{architectures.length > pageSize
        ? <Pages count={architectures.length} item={i => <bdi>{architectures[i]}</bdi>} />
        : <bdi>{architectures.join(', ') || t(ipa ? 'unknown' : 'pkgNoItems')}</bdi>}</dd></div></dl>
      <p>{ipa ? t('pkgIpaSource') : t(report.format === 'apk' ? 'pkgApkSource' : 'pkgHapSource')}</p>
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
      <h3>{t(ipa ? 'pkgUsages' : 'pkgPermissions')}</h3>
      <Declarations data={data} />
    </section>
    {ipa && <Extensions report={report} />}
    {report.frameworks && <section data-package="frameworks">
      <h3>{t('pkgFrameworks')}</h3>
      <Pages count={report.frameworks.length} item={i => <bdi>{report.frameworks?.[i]}</bdi>} />
    </section>}
    <section data-package="libraries">
      <h3>{t('pkgLibraries')}</h3>
      <Pages count={libraries.length} item={i => <>
        {describe(libraries[i])}
        {ipa && <small>{t('pkgIpaArch')} · {libraries[i].architectures?.join(', ') || t('unknown')}</small>}
      </>} />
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
