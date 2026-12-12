// SPDX-License-Identifier: MIT

export function modInverse(a: number, m: number): number {
    if (!Number.isSafeInteger(a) || !Number.isSafeInteger(m) || m < 2) {
        return NaN;
    }

    const modulus = BigInt(m);
    function residue(value: bigint): bigint {
        const r = value % modulus;
        return r < 0n ? r + modulus : r;
    }

    let remainder = modulus;
    let nextRemainder = residue(BigInt(a));
    let coefficient = 0n;
    let nextCoefficient = 1n;

    // Each remainder is congruent to a times its coefficient modulo m.
    // The final coefficient inverts a exactly when the last nonzero remainder
    // (the gcd) is 1.
    while (nextRemainder !== 0n) {
        const quotient = remainder / nextRemainder;
        [remainder, nextRemainder] = [
            nextRemainder,
            remainder - quotient * nextRemainder,
        ];
        [coefficient, nextCoefficient] = [
            nextCoefficient,
            coefficient - quotient * nextCoefficient,
        ];
    }

    return remainder === 1n ? Number(residue(coefficient)) : NaN;
}
