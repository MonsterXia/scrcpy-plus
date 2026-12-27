// SPDX-License-Identifier: MIT
/* Wrapper for the Web Notifications API.
 *
 * |Name   |Desc                |
 * |-------|--------------------|
 * |title  |Notification title  |
 * |options|Notification options|
 *
 * You can pass exactly the same options supported in the [Web Notification](https://developer.mozilla.org/en-US/docs/Web/API/Notification/Notification).
 *
 * ### Notification
 *
 * Use this to create instance when certain events like close, show, click or error needed to be handled.
 */

/* example
 * notify('utilities', {
 *     body: 'This is the notification content'
 * });
 * const notification = new notify.Notification('utilities', {
 *     body: 'This is the notification content'
 * });
 * notification.on('error', err => console.log(err));
 * notification.on('click', e => console.log(e));
 * notification.show();
 */

/* module
 * env: browser
 * since: 1.14.0
 */

import Emitter = require('./Emitter')
import root = require('./root')

declare namespace notify {
    class Notification extends Emitter {
        constructor(title: string, options?: object)
        show(): void
    }
}

type NotificationHost = notify.Notification & {
    _title: string
    _options: object
    _show(): void
    handleEvent(event: Event): void
    callSuper(parent: typeof Emitter, method: string, args: ArrayLike<unknown>): void
}

const NativeNotification: typeof globalThis.Notification | undefined = root.Notification
const extendableEmitter = Emitter as typeof Emitter & {
    extend(methods: object): typeof notify.Notification
}

function notify(title: string, options?: object): void {
    new notify.Notification(title, options).show()
}

const notificationApi = notify
notificationApi.Notification = extendableEmitter.extend({
    initialize: function Notification(this: NotificationHost, title: string, options: object = {}) {
        this._options = options
        this._title = title
        this.callSuper(Emitter, 'initialize', arguments)
    },
    handleEvent(this: NotificationHost, event: Event): void {
        this.emit(event.type, event)
    },
    show(this: NotificationHost): Emitter | void {
        if (!NativeNotification) return this.emit('error', Error('Notification is not supported'))
        if (NativeNotification.permission === 'granted') {
            this._show()
            return
        }
        let settled = false
        const accept = (permission: NotificationPermission) => {
            if (settled) return
            settled = true
            if (permission === 'granted') this._show()
            else if (permission === 'denied') this.emit('error', Error('Notification permission is denied'))
        }
        const deny = (error: unknown) => {
            if (settled) return
            settled = true
            this.emit('error', error)
        }
        try {
            // Older hosts call the callback. Modern hosts may only resolve
            // the promise, and some implementations do both.
            const pending = NativeNotification.requestPermission(accept)
            if (pending?.then) void pending.then(accept, deny)
        } catch (error) {
            deny(error)
        }
    },
    _show(this: NotificationHost): void {
        try {
            const notification = new NativeNotification!(this._title, this._options)
            for (const type of ['show', 'close', 'click', 'error']) {
                notification.addEventListener(type, this, false)
            }
        } catch (error) {
            this.emit('error', error)
        }
    },
})

export = notify
