// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.12.0
 */

// https://softwareengineering.stackexchange.com/questions/260969/original-source-of-seed-9301-49297-233280-random-algorithm
const modulus = 233280

function seedRandom(seed: number, min?: number, max?: number, floating?: boolean): () => number
function seedRandom(seed: number, ...[min = 0, max = 1, floating = true]: [number?, number?, boolean?]): () => number {
    let state = seed
    return () => {
        state = (9301 * state + 49297) % modulus
        const value = min + (state / modulus) * (max - min)
        return floating ? value : Math.floor(value)
    }
}

export = seedRandom
