// SPDX-License-Identifier: MIT
/* Tween engine for JavaScript animations.
 *
 * Extend from Emitter.
 *
 * ### constructor
 *
 * |Name|Desc           |
 * |----|---------------|
 * |obj |Values to tween|
 *
 * ### to
 *
 * |Name       |Desc            |
 * |-----------|----------------|
 * |destination|Final properties|
 * |duration   |Tween duration  |
 * |ease       |Easing function |
 *
 * ### play
 *
 * Begin playing forward.
 *
 * ### pause
 *
 * Pause the animation.
 *
 * ### paused
 *
 * Get animation paused state.
 *
 * ### progress
 *
 * Update or get animation progress.
 *
 * |Name    |Desc                  |
 * |--------|----------------------|
 * |progress|Number between 0 and 1|
 */

/* example
 * const pos = { x: 0, y: 0 };
 *
 * const tween = new Tween(pos);
 * tween
 *     .on('update', function(target) {
 *         console.log(target.x, target.y);
 *     })
 *     .on('end', function(target) {
 *         console.log(target.x, target.y); // -> 100, 100
 *     });
 * tween.to({ x: 100, y: 100 }, 1000, 'inElastic').play();
 */

/* module
 * env: all
 * callMode: legacy
 */

import Emitter = require('./Emitter')
import State = require('./State')
import easing = require('./easing')
import each = require('./each')
import isFn = require('./isFn')
import now = require('./now')
import raf = require('./raf')

declare class Tween extends Emitter {
    constructor(target: any)
    to(props: any, duration?: number, ease?: string | Function): Tween
    progress(): number
    progress(progress: number): Tween
    play(): Tween
    pause(): Tween
    paused(): boolean
}

type Properties = Record<string, any>
type Curve = (progress: number) => number
type TweenState = State & { play(): void; pause(): void }
type TweenHost = Tween & {
    _target: Properties
    _dest: Properties
    _duration: number
    _progress: number
    _origin: Properties
    _diff: Record<string, number>
    _ease: Curve
    _state: TweenState
    callSuper(parent: typeof Emitter, method: string, args: ArrayLike<unknown>): void
}

const curves = easing as Record<string, Curve>
const extendableEmitter = Emitter as typeof Emitter & { extend(methods: object): typeof Tween }

const TweenConstructor = extendableEmitter.extend({
    className: 'Tween',
    initialize(this: TweenHost, target: Properties) {
        this.callSuper(Emitter, 'initialize', arguments)
        this._target = target
        this._dest = {}
        this._duration = 0
        this._progress = 0
        this._origin = {}
        this._diff = {}
        this._ease = easing.linear
        this._state = new State('pause', {
            play: { from: 'pause', to: 'play' },
            pause: { from: 'play', to: 'pause' },
        }) as TweenState
    },
    to(this: TweenHost, props: Properties, duration?: number, ease?: string | Function): Tween {
        const origin: Properties = {}
        const distance: Record<string, number> = {}
        const target = this._target
        const selected = ease || this._ease

        this._dest = props
        this._duration = duration || this._duration
        this._ease = isFn(selected) ? selected as Curve : curves[selected]

        each(props, (value, key) => {
            origin[key] = target[key]
            distance[key] = value - origin[key]
        })
        this._origin = origin
        this._diff = distance
        return this
    },
    progress(this: TweenHost, progress?: number | null): number | Tween {
        const ease = this._ease
        const target = this._target
        const origin = this._origin
        const distance = this._diff
        const destination = this._dest
        if (progress == null) return this._progress

        const position = progress < 1 ? progress : 1
        this._progress = position
        each(destination, (_value, key) => {
            target[key] = origin[key] + distance[key] * ease(position)
        })
        this.emit('update', target)
        return this
    },
    play(this: TweenHost): Tween | undefined {
        const state = this._state
        if (state.is('play')) return
        state.play()

        const started = now()
        const initial = this._progress
        const remaining = this._duration * (1 - initial)
        const target = this._target
        const render = () => {
            if (state.is('pause')) return
            this.progress(initial + (now() - started) / remaining)
            if (this._progress === 1) {
                state.pause()
                this.emit('end', target)
            } else {
                raf(render)
            }
        }

        raf(render)
        return this
    },
    pause(this: TweenHost): Tween | undefined {
        const state = this._state
        if (state.is('pause')) return
        state.pause()
        return this
    },
    paused(this: TweenHost): boolean {
        return this._state.is('pause')
    },
})

type TweenConstructor = Tween
export = TweenConstructor
