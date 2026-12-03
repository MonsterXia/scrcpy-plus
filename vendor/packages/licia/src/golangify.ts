// SPDX-License-Identifier: MIT
/* Handle errors like golang.
 *
 * |Name  |Desc                                      |
 * |------|------------------------------------------|
 * |fn    |Function that returns a Promise           |
 * |return|Like fn, but resolves with [result, error]|
 *
 * |Name  |Desc                                      |
 * |------|------------------------------------------|
 * |p     |Promise to transform                      |
 * |return|Promise that resolves with [result, error]|
 */

/* example
 * (async () => {
 *     let fnA = golangify(async () => {
 *         throw Error('err');
 *     });
 *     await fnA(); // -> [undefined, Error]
 *     let fnB = golangify(async num => num * 2);
 *     await fnB(2); // -> [4, null]
 *
 *     await golangify(Promise.reject(Error('err'))); // -> [undefined, Error]
 *     await golangify(Promise.resolve(4)); // -> [4, null]
 * })();
 */

/* module
 * env: all
 * since: 1.5.4
 * callMode: legacy
 */

import isFn = require('./isFn')

type Outcome<T, U> = [T | undefined, U | null]

function golangify<T, U = Error>(fn: (...args: any[]) => Promise<T>): (...args: any[]) => Promise<[T | undefined, U | null]>
function golangify<T, U = Error>(p: Promise<T>): Promise<[T | undefined, U | null]>
function golangify<T, U>(input: Promise<T> | ((...args: any[]) => Promise<T>)):
    Promise<Outcome<T, U>> | ((...args: any[]) => Promise<Outcome<T, U>>) {
    if (isFn(input)) {
        return function (this: any, ...args: any[]) {
            return settle<T, U>(input.apply(this, args))
        }
    }
    return settle<T, U>(input as Promise<T>)
}

function settle<T, U>(promise: Promise<T>): Promise<Outcome<T, U>> {
    return promise.then<Outcome<T, U>>(value => [value, null]).catch(error => [undefined, error])
}

export = golangify
