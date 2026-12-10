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
        const finish = (files: File[]) => {
            input.removeEventListener('change', change)
            input.removeEventListener('cancel', cancel)
            input.parentNode?.removeChild(input)
            resolve(files)
        }
        // The historical successful result is the original FileList.
        const change = () => finish(input.files as unknown as File[])
        const cancel = () => finish([])
        input.addEventListener('change', change)
        input.addEventListener('cancel', cancel)
        input.click()
    })
}

export = openFile
