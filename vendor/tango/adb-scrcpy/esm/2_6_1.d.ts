import { AdbScrcpyOptions2_6 } from "./2_6.js";
import type { AdbScrcpyClientOptions } from "./client-options.js";
export declare class AdbScrcpyOptions2_6_1<TVideo extends boolean> extends AdbScrcpyOptions2_6<TVideo> {
    constructor(init: AdbScrcpyOptions2_6_1.Init<TVideo>, clientOptions?: AdbScrcpyClientOptions);
}
export declare namespace AdbScrcpyOptions2_6_1 {
    type Init<TVideo extends boolean = boolean> = AdbScrcpyOptions2_6.Init<TVideo>;
}
