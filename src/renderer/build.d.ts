// SPDX-License-Identifier: MIT
// Vite injects these package fields into renderer bundles at build time.
declare const PRODUCT_NAME: typeof import('../../package.json').productName
declare const VERSION: typeof import('../../package.json').version
