// SPDX-License-Identifier: MIT
export { default as process } from 'node:process'

// The standalone server only answers tool requests. SDK 2.4.0 calls this
// provider when a server asks a client to fill a JSON Schema form.
export class DefaultJsonSchemaValidator {
  getValidator() {
    throw new Error('The standalone Scrcpy Plus server does not support MCP form elicitation')
  }
}
