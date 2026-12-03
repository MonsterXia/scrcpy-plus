// SPDX-License-Identifier: MIT
/* module
 * env: browser
 * since: 1.3.0
 * callMode: legacy
 */
const openFile: (options?: { accept?: string; multiple?: boolean }) => Promise<File[]> = function exports() {
    const options: { accept?: string; multiple?: boolean } = arguments[0] === undefined ? {} : arguments[0]
    return new Promise(resolve => {
        const input = document.createElement('input')
        input.style.position = 'fixed'
        input.style.bottom = '0'
        input.style.left = '0'
        input.style.visibility = 'hidden'
        input.setAttribute('type', 'file')
        if (options.accept) input.setAttribute('accept', options.accept)
        if (options.multiple) input.setAttribute('multiple', '')
        document.body.appendChild(input)
        input.addEventListener('change', () => {
            document.body.removeChild(input)
            // The historical type says File[], but callers receive the original FileList.
            resolve(input.files as unknown as File[])
        })
        input.click()
    })
}

export = openFile
