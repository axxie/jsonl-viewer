import './style.css'
import { parseJsonl } from './parse.ts'
import { buildSession } from './timeline.ts'
import { renderSessionHeader, renderTimelineIncremental } from './render.ts'
import { initUpload } from './upload.ts'

function el<T extends HTMLElement = HTMLElement>(id: string): T {
    const found = document.getElementById(id)
    if (!found) throw new Error(`#${id} not found`)
    return found as T
}

const dropzone = el('dropzone')
const fileInput = el<HTMLInputElement>('file-input')
const openFileBtn = el('open-file-btn')
const toolbar = el('toolbar')
const systemToggle = el<HTMLInputElement>('system-toggle')
const errorBanner = el('error-banner')
const sessionHeaderMount = el('session-header-mount')
const timelineEl = el('timeline')

// Bookkeeping system events are hidden by default; the toggle reveals them.
document.body.classList.add('hide-system-events')
systemToggle.addEventListener('change', () => {
    document.body.classList.toggle('hide-system-events', !systemToggle.checked)
})

function showError(message: string): void {
    errorBanner.textContent = message
    errorBanner.hidden = false
}

function clearError(): void {
    errorBanner.hidden = true
    errorBanner.textContent = ''
}

async function handleFile(file: File): Promise<void> {
    clearError()

    let text: string
    try {
        text = await file.text()
    } catch (e) {
        showError(`Could not read "${file.name}": ${e instanceof Error ? e.message : String(e)}`)
        return
    }

    const { records, errors } = parseJsonl(text)

    if (records.length === 0) {
        showError(`"${file.name}" contains no readable JSONL records.`)
        return
    }

    const session = buildSession(records)

    sessionHeaderMount.replaceChildren(renderSessionHeader(session))
    timelineEl.replaceChildren()
    renderTimelineIncremental(session.items, timelineEl)

    dropzone.hidden = true
    toolbar.hidden = false

    if (errors.length > 0) {
        showError(`Loaded "${file.name}" — ${errors.length} line(s) could not be parsed and were skipped.`)
    }
}

initUpload({ dropzone, fileInput, pickButton: openFileBtn }, (file) => {
    void handleFile(file)
})
