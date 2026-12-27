// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
function evalCss(css: string): HTMLStyleElement {
  const style = document.createElement('style')
  style.textContent = css
  style.type = 'text/css'
  document.head.appendChild(style)
  return style
}

export = evalCss
