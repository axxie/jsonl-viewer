export interface UploadElements {
    dropzone: HTMLElement
    fileInput: HTMLInputElement
    pickButton: HTMLElement
}

/** Wires drag-and-drop (anywhere on the page) plus a click-to-browse file input to a single handler. */
export function initUpload(elements: UploadElements, handleFile: (file: File) => void): void {
    const { dropzone, fileInput, pickButton } = elements
    let dragDepth = 0

    window.addEventListener('dragenter', (e) => {
        e.preventDefault()
        dragDepth++
        document.body.classList.add('drag-active')
    })

    window.addEventListener('dragover', (e) => {
        e.preventDefault()
    })

    window.addEventListener('dragleave', (e) => {
        e.preventDefault()
        dragDepth = Math.max(0, dragDepth - 1)
        if (dragDepth === 0) document.body.classList.remove('drag-active')
    })

    window.addEventListener('drop', (e) => {
        e.preventDefault()
        dragDepth = 0
        document.body.classList.remove('drag-active')
        const file = e.dataTransfer?.files?.[0]
        if (file) handleFile(file)
    })

    const openPicker = () => fileInput.click()
    pickButton.addEventListener('click', openPicker)
    dropzone.addEventListener('click', openPicker)

    fileInput.addEventListener('change', () => {
        const file = fileInput.files?.[0]
        if (file) handleFile(file)
        fileInput.value = ''
    })
}
