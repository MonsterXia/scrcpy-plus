// SPDX-License-Identifier: MIT
function random(min: number, max?: number, floating?: boolean): number {
    const start = max == null ? 0 : min
    const end = max == null ? min : max
    const sample = Math.random()
    if (floating || start % 1 || end % 1) {
        // The historical upper-edge adjustment depends on the sample's
        // printed precision; ordinary interpolation can differ at endpoints.
        const precision = (sample + '').length - 1
        return Math.min(start + sample * (end - start + parseFloat('1e-' + precision)), end)
    }
    return start + Math.floor(sample * (end - start + 1))
}

export = random
