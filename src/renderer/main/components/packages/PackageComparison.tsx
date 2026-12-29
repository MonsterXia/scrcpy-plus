// SPDX-License-Identifier: MIT
import { useMemo, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { PackageFile, PackageReport } from 'common/packageAnalysis'
import { comparePackages, type DeclarationChange, type DuplicateChange, type FileChange } from './compare'
import Report, { bytes, categoryLabels, Pages } from './PackageReport'
import Style from './PackageAnalysis.module.scss'

function delta(value: number) {
  return (value > 0 ? '+' : '') + bytes(value)
}

function label(change: FileChange['change']) {
  return { added: t('pkgAdded'), removed: t('pkgRemoved'), changed: t('pkgChanged') }[change]
}

function pair(before: string | undefined, after: string | undefined) {
  return <>
    <small><bdi>{t('pkgOldItem', { value: before ?? t('pkgNoFile') })}</bdi></small>
    <small><bdi>{t('pkgNewItem', { value: after ?? t('pkgNoFile') })}</bdi></small>
  </>
}

const Declarations = observer(function Declarations({ rows }: { rows?: DeclarationChange[] }) {
  if (!rows) return <p>{t('unknown')}</p>
  const format = (values?: string[]) => values?.map(item => item || t('pkgNoDetail')).join('\n')
  return <Pages count={rows.length} change={i => rows[i].change} item={i => {
    const row = rows[i]
    return <>
      <strong>{label(row.change)} · <bdi>{row.name}</bdi></strong>
      {pair(format(row.before), format(row.after))}
    </>
  }} />
})

type Named = { name: string; change: 'added' | 'removed' }
const Names = observer(function Names({ rows }: { rows?: Named[] }) {
  return rows ? <Pages count={rows.length} change={i => rows[i].change} item={i =>
    <span>{label(rows[i].change)} · <bdi>{rows[i].name}</bdi></span>} /> : <p>{t('unknown')}</p>
})

function details(file: PackageFile | undefined, ipa: boolean, groups: Map<string, number>) {
  if (!file) return
  const parts = [t('pkgSizePair', { expanded: bytes(file.size), packed: bytes(file.compressed) })]
  if (ipa && file.category === 'library') parts.push(file.architectures?.join(', ') || t('unknown'))
  const number = groups.get(file.digest)
  if (number) parts.push(t('pkgGroup', { number }))
  return parts.join(' · ')
}

const Files = observer(function Files({ rows, ipa, duplicates }: {
  rows: FileChange[]; ipa: boolean; duplicates: DuplicateChange[]
}) {
  const groups = useMemo(() => new Map(duplicates.map((group, i) => [group.digest, i + 1])), [duplicates])
  const [filter, setFilter] = useState('')
  const [query, setQuery] = useState('')
  const labels = categoryLabels()
  const group = (row: FileChange) => (row.after ?? row.before)!.category
  const categories = [...new Set(rows.map(group))]
  const needle = query.toLowerCase()
  const changes = rows.filter(row => (!filter || group(row) === filter) && row.path.toLowerCase().includes(needle))
  return <section data-package="diff-files">
    <h3>{t('pkgChangedFiles')} · {rows.length}</h3>
    {!!rows.length && <div className={Style.filters}>
      <select aria-label={t('pkgFilter')} value={filter} onChange={event => setFilter(event.target.value)}>
        <option value="">{t('pkgAll')}</option>
        {categories.map(key => <option key={key} value={key}>{labels[key]}</option>)}
      </select>
      <input type="search" aria-label={t('pkgPath')} placeholder={t('pkgPath')} value={query} maxLength={1024}
        onChange={event => setQuery(event.target.value)} />
    </div>}
    <Pages key={filter + '/' + query} count={changes.length}
      change={rows.length && !changes.length ? undefined : i => changes[i].change} item={i => {
      const row = changes[i]
      return <>
        <strong>{label(row.change)} · {labels[group(row)]} · {t('pkgFileDelta', { delta: delta(row.delta) })}</strong>
        <bdi>{row.path}</bdi>
        {row.before && row.after && <span>{t(row.before.digest === row.after.digest ? 'pkgSizeOnly' : 'pkgChangedContents')}</span>}
        {pair(details(row.before, ipa, groups), details(row.after, ipa, groups))}
      </>
    }} />
  </section>
})

const Copies = observer(function Copies({ rows }: { rows: DuplicateChange[] }) {
  const [query, setQuery] = useState('')
  const matches = (path: string) => path.toLowerCase().includes(query.toLowerCase())
  const groups = rows.map((row, i) => ({ ...row, number: i + 1 }))
    .filter(row => row.before.some(matches) || row.after.some(matches))
  return <section data-package="diff-duplicates">
    <h3>{t('pkgChangedCopies')}</h3>
    <p>{t('pkgDuplicateHint')}</p>
    {!!rows.length && <input type="search" aria-label={t('pkgPath')} placeholder={t('pkgPath')} value={query}
      maxLength={1024} onChange={event => setQuery(event.target.value)} />}
    <Pages key={query} count={groups.length} item={i => {
      const { before, after, number, delta: change } = groups[i]
      return <>
        <strong>{t('pkgGroup', { number })} · {t('pkgFileDelta', { delta: delta(change) })}</strong>
        <span>{t('pkgOld')} · {before.length}</span>
        {!!before.length && <Pages count={before.length} item={j => <bdi>{before[j]}</bdi>} />}
        <span>{t('pkgNew')} · {after.length}</span>
        {!!after.length && <Pages count={after.length} item={j => <bdi>{after[j]}</bdi>} />}
      </>
    }} />
  </section>
})

export default observer(function Comparison({ before, after }: { before: PackageReport; after: PackageReport }) {
  const changes = useMemo(() => comparePackages(before, after), [before, after])
  if ('error' in changes) return <>
    <p data-package="comparison-error" role="alert">
      {changes.error === 'format' ? t('pkgMismatch') : t(changes.error === 'module' ? 'pkgModuleMismatch' : 'pkgIdentityMismatch')}
    </p>
    <Report report={before} />
  </>
  const { files, extensions, duplicates } = changes
  const ipa = before.format === 'ipa'
  const left = before.metadata
  const right = after.metadata
  const minimum = ipa ? t('pkgIpaMin') : t(before.format === 'apk' ? 'pkgAndroidMin' : 'pkgHapMin')
  const fields = [
    [t('pkgVersion'), left.version, right.version], [t('pkgBuild'), left.versionCode, right.versionCode],
    [minimum, left.minimum, right.minimum], [t('pkgSize'), bytes(before.size), bytes(after.size)],
  ]
  if (before.format === 'hap') fields.push(
    [t('pkgHapTarget'), left.target, right.target], [t('pkgModule'), left.module, right.module],
    [t('pkgModuleType'), left.moduleType, right.moduleType],
    [t('pkgDeviceTypes'), left.devices?.join(', '), right.devices?.join(', ')],
  )
  return <div className={Style.report} data-package="comparison">
    <section data-package="diff-metadata">
      <h3>{t('pkgDifferences')} · {before.format.toUpperCase()} · <bdi>{left.identifier}</bdi></h3>
      <table><thead><tr><th scope="col">{t('pkgMetadata')}</th>
        <th scope="col">{t('pkgOld')}</th><th scope="col">{t('pkgNew')}</th></tr></thead>
        <tbody>{fields.map(([name, a, b]) => <tr key={name}>
          <th scope="row">{name}</th><td><bdi>{a || t('unknown')}</bdi></td><td><bdi>{b || t('unknown')}</bdi></td>
        </tr>)}</tbody>
      </table>
      <dl>
        <div><dt>{t('pkgDelta')}</dt><dd>{delta(changes.delta)}</dd></div>
        <div><dt>{t('pkgPackedDelta')}</dt><dd>{delta(changes.packedDelta)}</dd></div>
      </dl>
      {!files.length && !changes.delta && <strong data-package="diff-identical" role="status">{t('pkgIdentical')}</strong>}
      <p>{t('pkgReading')}</p>
      {ipa && <p>{t('pkgIpaCompare')}</p>}
    </section>
    <section data-package="diff-declarations">
      <h3>{t(ipa ? 'pkgUsages' : 'pkgPermissions')}</h3>
      <Declarations rows={changes.declarations} />
    </section>
    <section data-package="diff-architectures">
      <h3>{t(ipa ? 'pkgIpaArch' : 'pkgAbi')}</h3><Names rows={changes.architectures} />
    </section>
    {ipa && <>
      <section data-package="diff-frameworks">
        <h3>{t('pkgFrameworks')}</h3><Names rows={changes.frameworks} />
      </section>
      <section data-package="diff-extensions">
        <h3>{t('pkgExtension')}</h3>
        {extensions ? <Pages count={extensions.length} item={i => {
          const item = extensions[i]
          return <>
            <strong><bdi>{item.identifier}</bdi></strong>
            {item.before && item.after ? <>
              <h4>{t('pkgUsages')}</h4><Declarations rows={item.declarations} />
              <h4>{t('pkgIpaArch')}</h4><Names rows={item.architectures} />
            </> : <span>{t(item.before ? 'pkgRemoved' : 'pkgAdded')}</span>}
          </>
        }} /> : <p>{t('unknown')}</p>}
      </section>
    </>}
    <Files rows={files} ipa={ipa} duplicates={duplicates} />
    <Copies rows={duplicates} />
  </div>
})
