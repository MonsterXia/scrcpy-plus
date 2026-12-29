// SPDX-License-Identifier: MIT
import { maxVisualPixels } from '../../../../common/automation/visualHistory'

export interface ChangeGroup {
  x: number
  y: number
  width: number
  height: number
  area: number
}

export interface ChangeGroups {
  count: number
  at(index: number): ChangeGroup
}

interface Bucket {
  count: number
  pages: Uint32Array[]
}

// Store the two corners as linear pixel offsets. Isolated dots only need one
// offset each, even when a noisy frame contains millions of separate dots.
const pageSize = 512

function append(buckets: Map<number, Bucket>, area: number, first: number, last: number) {
  let bucket = buckets.get(area)
  if (!bucket) {
    bucket = { count: 0, pages: [] }
    buckets.set(area, bucket)
  }
  const offset = bucket.count++ * (area === 1 ? 1 : 2) % pageSize
  if (!offset) bucket.pages.push(new Uint32Array(pageSize))
  const page = bucket.pages[bucket.pages.length - 1]
  page[offset] = first
  if (area > 1) page[offset + 1] = last
}

function sortedGroups(buckets: Map<number, Bucket>, width: number, count: number): ChangeGroups {
  // Equal areas keep discovery order. Only distinct areas need sorting;
  // their sum cannot exceed the pixel count (at most 5792 distinct sizes).
  const sizes = [...buckets].sort(([a], [b]) => b - a)
  return {
    count,
    at(index) {
      if (!Number.isInteger(index) || index < 0 || index >= count) throw RangeError('Invalid change index')
      for (const [area, bucket] of sizes) {
        if (index >= bucket.count) {
          index -= bucket.count
          continue
        }
        const offset = index * (area === 1 ? 1 : 2)
        const page = bucket.pages[Math.floor(offset / pageSize)]
        const first = page[offset % pageSize]
        const last = area === 1 ? first : page[offset % pageSize + 1]
        const x = first % width
        const y = Math.floor(first / width)
        return { x, y, width: last % width - x + 1, height: Math.floor(last / width) - y + 1, area }
      }
      throw RangeError('Invalid change index')
    },
  }
}

// Consumes the mask of effective changes (1 = changed, 0 = everything else).
// Keep the return direction of each step in the mask itself so even a single
// full-screen component needs neither recursion nor a second image-sized stack.
export async function groupChanges(mask: Uint8Array, width: number, height: number,
  signal: AbortSignal): Promise<ChangeGroups> {
  signal.throwIfAborted()
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
    mask.length !== width * height || mask.length > maxVisualPixels) throw Error('Invalid change mask')
  const directions = [-width - 1, -width, -width + 1, -1, 0, 1, width - 1, width, width + 1]
  const buckets = new Map<number, Bucket>()
  let count = 0
  let work = 0
  for (let seed = mask.indexOf(1); seed >= 0; seed = mask.indexOf(1, seed + 1)) {
    let current = seed
    mask[seed] = 0
    let area = 1
    const top = Math.floor(seed / width)
    let bottom = top
    let left = seed % width
    let right = left
    walk: while (true) {
      if (++work % 131072 === 0) {
        await new Promise(resolve => setTimeout(resolve, 0))
        signal.throwIfAborted()
      }
      const x = current % width
      const y = Math.floor(current / width)
      for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
          const next = ny * width + nx
          if (mask[next] !== 1) continue
          // Values 2..10 encode the parent's position in the 3 × 3 neighborhood.
          mask[next] = 2 + (y - ny + 1) * 3 + (x - nx + 1)
          current = next
          area++
          left = Math.min(left, nx)
          right = Math.max(right, nx)
          bottom = Math.max(bottom, ny)
          continue walk
        }
      }
      if (current === seed) break
      const parent = current + directions[mask[current] - 2]
      mask[current] = 0
      current = parent
    }
    append(buckets, area, top * width + left, bottom * width + right)
    count++
  }
  return sortedGroups(buckets, width, count)
}
