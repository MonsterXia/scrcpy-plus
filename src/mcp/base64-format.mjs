// SPDX-License-Identifier: MIT
// RFC 4648 section 4: complete 24-bit units produce four symbols. The final
// 8 or 16 bits produce two or three symbols followed by padding.
export const base64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}(?:==|[A-Za-z0-9+/]=))?$/
