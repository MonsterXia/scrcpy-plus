// SPDX-License-Identifier: MIT
/* module
 * env: all
 * test: node
 * since: 1.31.0
 */
import Class = require('./Class')
import LinkedList = require('./LinkedList')
import camelCase = require('./camelCase')
import isStr = require('./isStr')
import map = require('./map')
import toBool = require('./toBool')

interface HeapSnapshot {
  nodes: LinkedList
  edges: LinkedList
}

interface Profile {
  snapshot: { meta: {
    node_fields: string[]
    edge_fields: string[]
    node_types: Array<string | string[]>
    edge_types: Array<string | string[]>
  } }
  nodes: number[]
  edges: number[]
  strings: string[]
}

interface Snapshot extends HeapSnapshot {
  nodeFields: string[]
  edgeFields: string[]
  nodeTypes: string | string[]
  edgeTypes: string | string[]
}

interface NodeRow {
  _heapSnapshot: Snapshot
  edgeCount: number
  [field: string]: unknown
}

interface EdgeRow {
  _heapSnapshot: Snapshot
  fromNode: NodeRow
  [field: string]: unknown
}

const HeapNode = Class({
  className: 'Node',
  initialize(this: NodeRow, snapshot: Snapshot) {
    this._heapSnapshot = snapshot
  },
}) as unknown as { new(snapshot: Snapshot): NodeRow }

const HeapEdge = Class({
  className: 'Edge',
  initialize(this: EdgeRow, snapshot: Snapshot, source: NodeRow) {
    this._heapSnapshot = snapshot
    this.fromNode = source
  },
}) as unknown as { new(snapshot: Snapshot, source: NodeRow): EdgeRow }

function decode(snapshot: Snapshot, profile: Profile) {
  const { nodes, edges, strings } = profile
  const { nodeFields, edgeFields, nodeTypes, edgeTypes } = snapshot
  const atOffset: Record<number, NodeRow> = {}
  for (let offset = 0; offset < nodes.length; offset += nodeFields.length) {
    const node = new HeapNode(snapshot)
    for (let column = 0; column < nodeFields.length; column++) {
      const field = nodeFields[column]
      const value = nodes[offset + column]
      switch (field) {
        case 'name': node[field] = strings[value]; break
        case 'type': node[field] = nodeTypes[value]; break
        case 'detachedness': node[field] = toBool(value); break
        default: node[field] = value
      }
    }
    atOffset[offset] = node
    snapshot.nodes.push(node)
  }

  let offset = 0
  snapshot.nodes.forEach((source: NodeRow) => {
    const end = offset + source.edgeCount * edgeFields.length
    delete (source as Partial<NodeRow>).edgeCount
    for (let row = offset; row < end; row += edgeFields.length) {
      const edge = new HeapEdge(snapshot, source)
      for (let column = 0; column < edgeFields.length; column++) {
        const field = edgeFields[column]
        const value = edges[row + column]
        switch (field) {
          case 'nameOrIndex': edge[field] = strings[value]; break
          case 'type': edge[field] = edgeTypes[value]; break
          case 'toNode': edge[field] = atOffset[value]; break
          default: edge[field] = value
        }
      }
      snapshot.edges.push(edge)
    }
    offset = end
  })
}

const HeapSnapshot = Class({
  className: 'HeapSnapshot',
  initialize(this: Snapshot, input: Profile | string) {
    const profile: Profile = isStr(input) ? JSON.parse(input) : input
    const { meta } = profile.snapshot
    this.nodes = new LinkedList()
    this.edges = new LinkedList()
    this.nodeFields = map(meta.node_fields, camelCase)
    this.edgeFields = map(meta.edge_fields, camelCase)
    this.nodeTypes = meta.node_types[this.nodeFields.indexOf('type')]
    this.edgeTypes = meta.edge_types[this.edgeFields.indexOf('type')]
    decode(this, profile)
  },
}) as unknown as { new(profile: any): HeapSnapshot }

export = HeapSnapshot
