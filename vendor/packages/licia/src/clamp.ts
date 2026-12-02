// SPDX-License-Identifier: MIT
/* module
 * env: all
 */

function clamp(value: number, lower: number, upper: number): number
function clamp(value: number, upper: number): number
function clamp(value: number, bound: number, upper?: number): number {
  if (upper !== undefined && bound !== undefined && value < bound) {
    return bound
  }
  const ceiling = upper === undefined ? bound : upper
  return value > ceiling ? ceiling : value
}

export = clamp
