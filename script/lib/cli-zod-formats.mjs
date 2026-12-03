import * as path from 'node:path'
import { fileURLToPath } from 'node:url'

const base64Module = fileURLToPath(new URL('../../src/mcp/base64-format.mjs', import.meta.url))

const isoModule = fileURLToPath(new URL('../../src/mcp/iso-formats.mjs', import.meta.url))

// Keep Zod's own module for every other export. esbuild drops the superseded
// binding when it resolves the explicit export in this facade.
export const cliZodFormats = {
  name: 'cli-zod-formats',
  setup(build) {
    build.onLoad({ filter: /[/\\]node_modules[/\\]zod[/\\]v4[/\\]core[/\\]regexes\.js$/ }, args => {
      if (args.suffix === '?upstream') return
      return {
        resolveDir: path.dirname(args.path),
        contents: `export * from './regexes.js?upstream'
export { base64 } from ${JSON.stringify(base64Module)}
export { date, time, datetime } from ${JSON.stringify(isoModule)}`,
      }
    })
  },
}
