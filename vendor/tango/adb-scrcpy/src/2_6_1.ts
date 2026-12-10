import { AdbScrcpyOptions2_6 } from "./2_6.js";
import type { AdbScrcpyClientOptions } from "./client-options.js";

export class AdbScrcpyOptions2_6_1<TVideo extends boolean>
    extends AdbScrcpyOptions2_6<TVideo> {
    constructor(
        init: AdbScrcpyOptions2_6_1.Init<TVideo>,
        clientOptions?: AdbScrcpyClientOptions,
    ) {
        super(init, { ...clientOptions, version: clientOptions?.version ?? "2.6.1" });
    }
}

export namespace AdbScrcpyOptions2_6_1 {
    export type Init<TVideo extends boolean = boolean> = AdbScrcpyOptions2_6.Init<TVideo>;
}
