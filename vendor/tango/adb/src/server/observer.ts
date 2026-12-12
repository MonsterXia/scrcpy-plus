import { EventEmitter, StickyEventEmitter } from "@yume-chan/event";

import type { AbortSignal } from "@yume-chan/stream-extra";
import { AbortController } from "@yume-chan/stream-extra";

import { Ref } from "../utils/index.js";

import { AdbServerClient, raceSignal } from "./client.js";
import type { AdbServerStream } from "./stream.js";

export function unorderedRemove<T>(array: T[], index: number) {
    if (index < 0 || index >= array.length) {
        return;
    }
    array[index] = array[array.length - 1]!;
    array.length -= 1;
}

interface Observer {
    current: readonly AdbServerClient.Device[];
    includeStates: readonly AdbServerClient.ConnectionState[];
    onDeviceAdd: EventEmitter<readonly AdbServerClient.Device[]>;
    onDeviceRemove: EventEmitter<readonly AdbServerClient.Device[]>;
    onListChange: EventEmitter<readonly AdbServerClient.Device[]>;
    onError: EventEmitter<Error>;
    stop(): Promise<void>;
}

function filterDeviceStates(
    devices: readonly AdbServerClient.Device[],
    states: readonly AdbServerClient.ConnectionState[],
) {
    return devices.filter((device) => states.includes(device.state));
}

export class AdbServerDeviceObserverOwner {
    current: readonly AdbServerClient.Device[] = [];

    readonly #client: AdbServerClient;

    #connection?: {
        controller: AbortController;
        stream: Promise<AdbServerStream>;
        ready: Promise<void>;
    };
    #observers: Observer[] = [];

    constructor(client: AdbServerClient) {
        this.#client = client;
    }

    async #receive(stream: AdbServerStream, signal: AbortSignal) {
        const response = await stream.readString();
        signal.throwIfAborted();
        this.current = AdbServerClient.parseDeviceList(response, [
            "device", "unauthorized", "offline",
        ]);

        // Visibility may change even when the transport ID hasn't changed.
        for (const observer of this.#observers.slice()) {
            const previous = observer.current;
            const next = filterDeviceStates(this.current, observer.includeStates);
            const oldIds = new Set(previous.map(device => device.transportId));
            const newIds = new Set(next.map(device => device.transportId));
            const added = next.filter(device => !oldIds.has(device.transportId));
            const removed = previous.filter(device => !newIds.has(device.transportId));
            observer.current = next;
            if (added.length) observer.onDeviceAdd.fire(added);
            if (removed.length) observer.onDeviceRemove.fire(removed);
            observer.onListChange.fire(next);
        }
    }

    async #receiveLoop(stream: AdbServerStream, signal: AbortSignal) {
        try {
            while (!signal.aborted) {
                await this.#receive(stream, signal);
            }
        } catch (e) {
            if (signal.aborted) return;
            // An error handler can start tracking again immediately. Detach
            // the whole failed group before invoking any of those handlers.
            const failed = this.#observers.slice();
            for (const observer of failed) {
                void observer.stop().catch(() => {});
            }
            for (const observer of failed) {
                observer.onError.fire(e as Error);
            }
        }
    }

    async #connect(streamPromise: Promise<AdbServerStream>, signal: AbortSignal) {
        const stream = await streamPromise;
        signal.throwIfAborted();
        await this.#receive(stream, signal);
        void this.#receiveLoop(stream, signal);
    }

    async createObserver(
        options?: AdbServerDeviceObserverOwner.Options,
    ): Promise<AdbServerClient.DeviceObserver> {
        options?.signal?.throwIfAborted();

        const onDeviceAdd = new EventEmitter<
            readonly AdbServerClient.Device[]
        >();
        const onDeviceRemove = new EventEmitter<
            readonly AdbServerClient.Device[]
        >();
        const onListChange = new StickyEventEmitter<
            readonly AdbServerClient.Device[]
        >();
        const onError = new StickyEventEmitter<Error>();

        const includeStates = options?.includeStates ?? [
            "device",
            "unauthorized",
        ];
        const observer: Observer = {
            current: [],
            includeStates,
            onDeviceAdd,
            onDeviceRemove,
            onListChange,
            onError,
            stop: () => stop(),
        };

        this.#observers.push(observer);
        if (!this.#connection) {
            // Share the startup read, but only cancel it when the last
            // observer leaves, including while waiting for the first list.
            const controller = new AbortController();
            const stream = this.#client.createConnection("host:track-devices-l", {
                unref: true,
                signal: controller.signal,
            });
            this.#connection = {
                controller,
                stream,
                ready: this.#connect(stream, controller.signal),
            };
        }
        const connection = this.#connection;
        const ref = new Ref(options);
        const signal = options?.signal;
        const aborted = () => void stop().catch(() => {});
        const stop = async () => {
            const index = this.#observers.indexOf(observer);
            if (index === -1) return;
            unorderedRemove(this.#observers, index);
            signal?.removeEventListener("abort", aborted);
            ref.unref();
            if (!this.#observers.length && this.#connection === connection) {
                this.#connection = undefined;
                connection.controller.abort();
                const stream = await connection.stream.catch(() => undefined);
                await stream?.dispose();
            }
        };

        try {
            await raceSignal(() => connection.ready, signal);
            signal?.throwIfAborted();
            // The read following the first list may already have failed.
            if (this.#connection === connection) {
                signal?.addEventListener("abort", aborted);
                observer.current = filterDeviceStates(this.current, includeStates);
                onListChange.fire(observer.current);
            }
        } catch (e) {
            void stop().catch(() => {});
            throw e;
        }

        return {
            onDeviceAdd: onDeviceAdd.event,
            onDeviceRemove: onDeviceRemove.event,
            onListChange: onListChange.event,
            onError: onError.event,
            get current() {
                return observer.current;
            },
            stop,
        };
    }
}

export namespace AdbServerDeviceObserverOwner {
    export interface Options extends AdbServerClient.ServerConnectionOptions {
        includeStates?: readonly AdbServerClient.ConnectionState[];
    }
}
