// SPDX-License-Identifier: MIT
import type { IColumn, RowAccessibility } from '@scrcpy-plus/ui-data-grid'
import Grid from '@scrcpy-plus/ui-data-grid/react'

const size: IColumn = { id: 'bytes', title: 'Size', format: (bytes: number) => bytes.toFixed(0) }
// @ts-expect-error Formatting produces text, never a DOM subtree.
const invalidFormat: IColumn = { ...size, format: () => document.createElement('span') }
// @ts-expect-error Dataset values are serialized strings or omitted.
const invalidData: RowAccessibility = { label: 'File', dataset: { id: 1 } }
// @ts-expect-error A keyboard-accessible row requires a label.
const missingLabel: RowAccessibility = { dataset: { id: '1' } }

const data = [{ bytes: 10, name: 'File' }]
const view = <Grid data={data} columns={[size]} selectable
  rowAccessibility={row => ({ label: row.name, dataset: { size: String(row.bytes) } })}
  onRowActivate={(row, element) => {
    const name: string = row.name
    const target: HTMLTableRowElement = element
    // @ts-expect-error Callbacks see the original record, including its numeric byte count.
    const wrong: string = row.bytes
  }} />
