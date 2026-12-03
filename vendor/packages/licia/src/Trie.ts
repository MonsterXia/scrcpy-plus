// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.25.0
 * callMode: legacy
 */

import Class = require('./Class')
import each = require('./each')

declare class Trie {
    add(word: string): void
    remove(word: string): void
    has(word: string): boolean
    words(prefix: string): string[]
    clear(): void
}

type Edges = Record<string, number>
type State = Trie & {
    _root: number
    _idx: number
    _edges: Edges[]
    _isWord: boolean[]
    _wordsInSubtree: number[]
    _freeNodes: number[]
    _dfs(node: number, prefix: string, result: string[]): void
}

// As in the Chromium DevTools trie, reusable node indices are separate from
// their edge labels and from the terminal-word flags.
function allocate(state: State, edges: Edges[]): number {
    if (state._freeNodes.length) return state._freeNodes.pop()!
    const index = state._idx++
    state._isWord.push(false)
    state._wordsInSubtree.push(0)
    edges.push({})
    return index
}

function follow(state: State, prefix: string): number | undefined {
    let node = state._root
    for (let index = 0, length = prefix.length; index < length; index++) {
        node = state._edges[node][prefix[index]]
        if (!node) return undefined
    }
    return node
}

const TrieConstructor = Class({
    initialize: function Trie(this: State) { this.clear() },
    add(this: State, word: string) {
        const edges = this._edges
        let node = this._root
        this._wordsInSubtree[node]++
        for (let index = 0, length = word.length; index < length; index++) {
            const label = word[index]
            let child = edges[node][label]
            if (!child) {
                child = allocate(this, edges)
                edges[node][label] = child
            }
            this._wordsInSubtree[child]++
            node = child
        }
        this._isWord[node] = true
    },
    remove(this: State, word: string) {
        if (!this.has(word)) return
        let node = this._root
        this._wordsInSubtree[node]--
        for (let index = 0, length = word.length; index < length; index++) {
            const label = word[index]
            const child = this._edges[node][label]
            if (!--this._wordsInSubtree[child]) {
                delete this._edges[node][label]
                this._freeNodes.push(child)
            }
            node = child
        }
        this._isWord[node] = false
    },
    has(this: State, word: string) {
        const node = follow(this, word)
        return node === undefined ? false : this._isWord[node]
    },
    words(this: State, prefix: string) {
        const result: string[] = []
        const node = follow(this, prefix)
        if (node !== undefined) this._dfs(node, prefix, result)
        return result
    },
    clear(this: State) {
        this._idx = 1
        this._root = 0
        this._edges = [{}]
        this._isWord = [false]
        this._wordsInSubtree = [0]
        this._freeNodes = []
    },
    _dfs(this: State, node: number, prefix: string, result: string[]) {
        if (this._isWord[node]) result.push(prefix)
        each(this._edges[node], (child, label) => this._dfs(child, prefix + label, result))
    },
}) as unknown as typeof Trie

type TrieConstructor = Trie
export = TrieConstructor
