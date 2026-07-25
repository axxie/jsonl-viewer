import { diffLines, diffWords } from './diff.ts'
import { renderMarkdown } from './markdown.ts'
import { getToolMeta, PILL_ICONS } from './tools.ts'
import type { DiffOp } from './diff.ts'
import type { ResolvedToolResult, Session, TimelineItem } from './types.ts'

const SYNC_RENDER_THRESHOLD = 300
const TRUNCATE_AT = 2500

type Attrs = Record<string, string | undefined>

function h(tag: string, opts?: { class?: string; attrs?: Attrs; html?: string; text?: string }, children?: Node[]): HTMLElement {
    const el = document.createElement(tag)
    if (opts?.class) el.className = opts.class
    if (opts?.attrs) {
        for (const [k, v] of Object.entries(opts.attrs)) {
            if (v !== undefined) el.setAttribute(k, v)
        }
    }
    if (opts?.html !== undefined) el.innerHTML = opts.html
    if (opts?.text !== undefined) el.textContent = opts.text
    if (children) for (const child of children) el.appendChild(child)
    return el
}

function markdownEl(tag: string, text: string, className?: string): HTMLElement {
    return h(tag, { class: className, html: renderMarkdown(text) })
}

/** A <pre> block for raw (non-markdown) text, with a "Show more" expander past TRUNCATE_AT chars. */
function codeBlock(text: string, className = ''): HTMLElement {
    const pre = h('pre', { class: `code-block ${className}`.trim() })
    if (text.length <= TRUNCATE_AT) {
        pre.textContent = text
        return pre
    }

    pre.textContent = text.slice(0, TRUNCATE_AT)
    const wrap = h('div', { class: 'truncated-block' }, [pre])
    const btn = h('button', { class: 'show-more-btn', text: `Show ${text.length - TRUNCATE_AT} more characters` }) as HTMLButtonElement
    btn.addEventListener('click', () => {
        pre.textContent = text
        btn.remove()
    })
    wrap.appendChild(btn)
    return wrap
}

const USER_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.5"/><path d="M5 20c1.5-4 4-6 7-6s5.5 2 7 6"/></svg>'
const ASSISTANT_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v3"/><rect x="4" y="8" width="16" height="12" rx="3"/><circle cx="9" cy="14" r="1.3"/><circle cx="15" cy="14" r="1.3"/></svg>'
const THINKING_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="10" r="6"/><path d="M9 20c0-2 1-3 3-3s3 1 3 3M10 20h4"/></svg>'
const ORPHAN_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/></svg>'
const CHEVRON_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>'
const SLASH_COMMAND_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2 5 14h5l-1 8 9-12h-5z"/></svg>'
const INJECTED_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v11"/><path d="m7 10 5 5 5-5"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>'
const SUBAGENT_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="2.3"/><path d="M12 7.3V11M12 11H7v2M12 11h5v2"/><circle cx="7" cy="16.5" r="2.3"/><circle cx="17" cy="16.5" r="2.3"/></svg>'

function renderMessage(item: Extract<TimelineItem, { kind: 'message' }>): HTMLElement {
    const isUser = item.role === 'user'
    return h('div', { class: `msg msg-${item.role}` }, [
        h('div', { class: 'msg-avatar', html: isUser ? USER_ICON : ASSISTANT_ICON }),
        h('div', { class: 'msg-bubble' }, [markdownEl('div', item.text, 'msg-body')]),
    ])
}

function renderThinking(item: Extract<TimelineItem, { kind: 'thinking' }>): HTMLElement {
    const details = h('details', { class: 'thinking' }) as HTMLDetailsElement
    details.appendChild(h('summary', { html: `${THINKING_ICON}<span>Thinking</span>` }))
    details.appendChild(markdownEl('div', item.text, 'thinking-body'))
    return details
}

function renderTodoList(todos: unknown[]): HTMLElement {
    const list = h('ul', { class: 'todo-list' })
    for (const raw of todos) {
        if (!raw || typeof raw !== 'object') continue
        const todo = raw as Record<string, unknown>
        const status = typeof todo.status === 'string' ? todo.status : 'pending'
        const content = typeof todo.content === 'string' ? todo.content : JSON.stringify(todo)
        list.appendChild(h('li', { class: `todo-item todo-${status}`, text: content }))
    }
    return list
}

type SplitRow = { left: string | null; right: string | null; equal: boolean }

/** Groups consecutive remove/add ops into hunks and zips each hunk's lines into aligned rows. */
function buildSplitRows(ops: DiffOp[]): SplitRow[] {
    const rows: SplitRow[] = []
    let i = 0
    while (i < ops.length) {
        const op = ops[i]
        if (op.type === 'equal') {
            rows.push({ left: op.text, right: op.text, equal: true })
            i++
            continue
        }
        const removes: string[] = []
        const adds: string[] = []
        while (i < ops.length && ops[i].type === 'remove') removes.push(ops[i++].text)
        while (i < ops.length && ops[i].type === 'add') adds.push(ops[i++].text)
        const count = Math.max(removes.length, adds.length)
        for (let k = 0; k < count; k++) {
            rows.push({ left: removes[k] ?? null, right: adds[k] ?? null, equal: false })
        }
    }
    return rows
}

/** Renders word-diff ops as spans, keeping 'equal' text plain and highlighting only the `keep` side's changes. */
function wordSpans(wordOps: DiffOp[], keep: 'add' | 'remove'): HTMLElement[] {
    const nodes: HTMLElement[] = []
    for (const op of wordOps) {
        if (op.type === 'equal') nodes.push(h('span', { text: op.text }))
        else if (op.type === keep) nodes.push(h('span', { class: `diff-word-${keep}`, text: op.text }))
    }
    return nodes
}

function diffLineRow(marker: string, text: string, cls: string): HTMLElement {
    return h('div', { class: `diff-line ${cls}` }, [
        h('span', { class: 'diff-marker', text: marker }),
        h('span', { class: 'diff-text', text }),
    ])
}

/** A modified line (has both an old and new counterpart): the marker/background mark the whole
 *  line as before, but only the actually-changed words within it are highlighted. */
function diffLineRowWords(marker: string, wordOps: DiffOp[], keep: 'add' | 'remove', cls: string): HTMLElement {
    return h('div', { class: `diff-line ${cls}` }, [
        h('span', { class: 'diff-marker', text: marker }),
        h('span', { class: 'diff-text' }, wordSpans(wordOps, keep)),
    ])
}

function renderInlineDiff(ops: DiffOp[]): HTMLElement {
    const wrap = h('div', { class: 'diff-inline' })
    for (const row of buildSplitRows(ops)) {
        if (row.equal) {
            wrap.appendChild(diffLineRow(' ', row.left ?? '', 'diff-line-context'))
        } else if (row.left !== null && row.right !== null) {
            const wordOps = diffWords(row.left, row.right)
            wrap.appendChild(diffLineRowWords('-', wordOps, 'remove', 'diff-line-remove'))
            wrap.appendChild(diffLineRowWords('+', wordOps, 'add', 'diff-line-add'))
        } else if (row.left !== null) {
            wrap.appendChild(diffLineRow('-', row.left, 'diff-line-remove'))
        } else if (row.right !== null) {
            wrap.appendChild(diffLineRow('+', row.right, 'diff-line-add'))
        }
    }
    return wrap
}

function splitCell(text: string | null, side: 'old' | 'new', changed: boolean): HTMLElement {
    if (text === null) return h('div', { class: 'diff-split-cell diff-empty' })
    return h('div', { class: `diff-split-cell diff-${side}-cell${changed ? ' changed' : ''}` }, [h('span', { text })])
}

function splitCellWords(wordOps: DiffOp[], side: 'old' | 'new'): HTMLElement {
    const keep = side === 'old' ? 'remove' : 'add'
    return h('div', { class: `diff-split-cell diff-${side}-cell changed` }, wordSpans(wordOps, keep))
}

function renderSplitDiff(ops: DiffOp[]): HTMLElement {
    const wrap = h('div', { class: 'diff-split' })
    for (const row of buildSplitRows(ops)) {
        if (row.equal) {
            wrap.appendChild(splitCell(row.left, 'old', false))
            wrap.appendChild(splitCell(row.right, 'new', false))
        } else if (row.left !== null && row.right !== null) {
            const wordOps = diffWords(row.left, row.right)
            wrap.appendChild(splitCellWords(wordOps, 'old'))
            wrap.appendChild(splitCellWords(wordOps, 'new'))
        } else {
            wrap.appendChild(splitCell(row.left, 'old', row.left !== null))
            wrap.appendChild(splitCell(row.right, 'new', row.right !== null))
        }
    }
    return wrap
}

type DiffMode = 'inline' | 'split'

// The inline/side-by-side toggle applies to every Edit card at once, not just the one clicked.
// Reset at the start of each renderTimelineIncremental call so cards from a previously loaded
// session don't linger as subscribers once a new file is opened.
let globalDiffMode: DiffMode = 'inline'
let diffModeSubscribers: Array<(mode: DiffMode) => void> = []

function setGlobalDiffMode(mode: DiffMode): void {
    if (mode === globalDiffMode) return
    globalDiffMode = mode
    for (const notify of diffModeSubscribers) notify(mode)
}

/** Edit calls: a line-level diff, switchable between an inline (+/-) view and a side-by-side view. */
function renderEditDiff(input: Record<string, unknown>): HTMLElement {
    const oldStr = typeof input.old_string === 'string' ? input.old_string : ''
    const newStr = typeof input.new_string === 'string' ? input.new_string : ''
    const ops = diffLines(oldStr, newStr)

    const body = h('div', { class: 'diff-body' })
    const inlineBtn = h('button', { class: 'diff-mode-btn', text: 'Inline' }) as HTMLButtonElement
    const splitBtn = h('button', { class: 'diff-mode-btn', text: 'Side by side' }) as HTMLButtonElement

    function applyMode(mode: DiffMode): void {
        inlineBtn.classList.toggle('active', mode === 'inline')
        splitBtn.classList.toggle('active', mode === 'split')
        body.replaceChildren(mode === 'inline' ? renderInlineDiff(ops) : renderSplitDiff(ops))
    }
    inlineBtn.addEventListener('click', (e) => {
        e.preventDefault()
        setGlobalDiffMode('inline')
    })
    splitBtn.addEventListener('click', (e) => {
        e.preventDefault()
        setGlobalDiffMode('split')
    })
    diffModeSubscribers.push(applyMode)
    applyMode(globalDiffMode)

    return h('div', { class: 'edit-diff' }, [h('div', { class: 'diff-toolbar' }, [inlineBtn, splitBtn]), body])
}

function formatBashResult(result: ResolvedToolResult): HTMLElement {
    const wrap = h('div', { class: 'bash-result' })
    const structured = result.structured as { stdout?: string; stderr?: string; interrupted?: boolean } | undefined

    if (structured && (typeof structured.stdout === 'string' || typeof structured.stderr === 'string')) {
        if (structured.interrupted) wrap.appendChild(h('div', { class: 'result-badge badge-warning', text: 'Interrupted' }))
        if (structured.stdout) wrap.appendChild(codeBlock(structured.stdout, 'stdout'))
        if (structured.stderr) wrap.appendChild(codeBlock(structured.stderr, 'stderr'))
        if (!structured.stdout && !structured.stderr) wrap.appendChild(h('div', { class: 'result-empty', text: '(no output)' }))
        return wrap
    }

    wrap.appendChild(codeBlock(result.text))
    return wrap
}

function formatReadResult(result: ResolvedToolResult): HTMLElement {
    const structured = result.structured as { file?: { content?: string; totalLines?: number } } | undefined
    if (structured?.file?.content !== undefined) {
        const wrap = h('div', { class: 'read-result' })
        if (structured.file.totalLines) {
            wrap.appendChild(h('div', { class: 'result-meta', text: `${structured.file.totalLines} lines` }))
        }
        wrap.appendChild(codeBlock(structured.file.content))
        return wrap
    }
    return codeBlock(result.text)
}

function renderToolResultBody(name: string, result: ResolvedToolResult): HTMLElement {
    if (name === 'Bash') return formatBashResult(result)
    if (name === 'Read') return formatReadResult(result)
    return codeBlock(result.text)
}

function renderToolCard(item: Extract<TimelineItem, { kind: 'tool' }>): HTMLElement {
    const meta = getToolMeta(item.name)
    const details = h('details', { class: `tool-card status-${item.status}`, attrs: { open: item.status === 'error' ? '' : undefined } }) as HTMLDetailsElement

    const summaryText = meta.summarize(item.input)
    const summary = h('summary', {}, [
        h('span', { class: 'tool-icon', html: meta.icon }),
        h('span', { class: 'tool-label', text: meta.label || item.name }),
    ])
    if (summaryText) summary.appendChild(h('code', { class: 'tool-summary', text: summaryText, attrs: { title: summaryText } }))
    if (item.status === 'pending') summary.appendChild(h('span', { class: 'result-badge badge-pending', text: 'no result recorded' }))
    if (item.status === 'error') summary.appendChild(h('span', { class: 'result-badge badge-error', text: 'error' }))
    details.appendChild(summary)

    const body = h('div', { class: 'tool-body' })

    if (item.name === 'ExitPlanMode') {
        const plan = typeof item.input.plan === 'string' ? item.input.plan : ''
        body.appendChild(markdownEl('div', plan, 'plan-block'))
    } else if (item.name === 'Edit' && typeof item.input.old_string === 'string') {
        body.appendChild(renderEditDiff(item.input))
    } else if (item.name === 'Write' && typeof item.input.content === 'string') {
        body.appendChild(codeBlock(item.input.content))
    } else if (item.name === 'TodoWrite' && Array.isArray(item.input.todos)) {
        body.appendChild(renderTodoList(item.input.todos))
    } else if (!summaryText || item.name === 'Task') {
        // Tools whose summary doesn't already say everything: show the raw input too.
        body.appendChild(codeBlock(JSON.stringify(item.input, null, 2), 'tool-input-json'))
    }

    if (item.result) {
        body.appendChild(h('div', { class: 'result-label', text: 'Result' }))
        body.appendChild(renderToolResultBody(item.name, item.result))
    }

    details.appendChild(body)
    return details
}

function renderQa(item: Extract<TimelineItem, { kind: 'qa' }>): HTMLElement {
    const card = h('div', { class: 'qa-card' })
    if (item.header) card.appendChild(h('div', { class: 'qa-header', text: item.header }))
    card.appendChild(markdownEl('div', item.question, 'qa-question'))

    const answerLower = (item.answer ?? '').toLowerCase()
    const list = h('ul', { class: 'qa-options' })
    for (const option of item.options) {
        const selected = answerLower.length > 0 && answerLower.includes(option.toLowerCase())
        list.appendChild(h('li', { class: `qa-option${selected ? ' qa-option-selected' : ''}`, text: option }))
    }
    if (item.options.length) card.appendChild(list)

    if (item.answer) {
        card.appendChild(h('div', { class: 'qa-answer-label', text: item.multiSelect ? 'Answers' : 'Answer' }))
        card.appendChild(h('div', { class: 'qa-answer', text: item.answer }))
    }

    return card
}

function renderPill(item: Extract<TimelineItem, { kind: 'pill' }>): HTMLElement {
    return h('div', { class: 'pill-row' }, [
        h('div', { class: 'pill' }, [h('span', { class: 'pill-icon', html: PILL_ICONS[item.icon] }), h('span', { text: item.label })]),
    ])
}

function renderSlashCommand(item: Extract<TimelineItem, { kind: 'slashCommand' }>): HTMLElement {
    const chip = h('div', { class: 'slash-command' })
    const header = h('div', { class: 'slash-command-header' }, [
        h('span', { class: 'slash-command-icon', html: SLASH_COMMAND_ICON }),
        h('span', { class: 'slash-command-name', text: item.name }),
    ])
    if (item.args) header.appendChild(h('span', { class: 'slash-command-args', text: item.args }))
    chip.appendChild(header)
    if (item.output) chip.appendChild(codeBlock(item.output, 'slash-command-output'))
    return chip
}

function renderSystem(item: Extract<TimelineItem, { kind: 'system' }>): HTMLElement {
    const level = item.level ?? 'bookkeeping'
    const row = h('div', { class: `system-item level-${level}${level === 'bookkeeping' ? ' system-bookkeeping' : ''}` }, [
        h('span', { class: 'system-label', text: item.label }),
    ])
    if (item.detail) row.appendChild(h('span', { class: 'system-detail', text: item.detail }))
    return row
}

function renderOrphanResult(item: Extract<TimelineItem, { kind: 'orphanResult' }>): HTMLElement {
    const details = h('details', { class: 'tool-card orphan-result' })
    details.appendChild(h('summary', { html: `${ORPHAN_ICON}<span>Tool result (no matching call in this file)</span>` }))
    const body = h('div', { class: 'tool-body' })
    body.appendChild(codeBlock(item.text))
    details.appendChild(body)
    return details
}

/** A user-role turn that wasn't typed by a human (e.g. a subagent's finished report handed back
 *  to its orchestrator, or a background task notification) — rendered distinctly from real chat. */
function renderInjected(item: Extract<TimelineItem, { kind: 'injected' }>): HTMLElement {
    const isSubagentReport = item.variant === 'subagentReport'
    const icon = isSubagentReport ? SUBAGENT_ICON : INJECTED_ICON
    const label = isSubagentReport ? 'Subagent report' : 'System message'

    return h('div', { class: 'msg msg-injected' }, [
        h('div', { class: 'msg-avatar msg-avatar-injected', html: icon }),
        h('div', { class: 'msg-bubble' }, [
            h('div', { class: 'injected-label', text: label, attrs: { title: 'Injected content — not typed by a human' } }),
            markdownEl('div', item.text, 'msg-body'),
        ]),
    ])
}

function renderSubagentGroup(item: Extract<TimelineItem, { kind: 'subagentGroup' }>): HTMLElement {
    const details = h('details', { class: 'subagent-group' })
    details.appendChild(
        h('summary', {}, [
            h('span', { class: 'subagent-chevron', html: CHEVRON_ICON }),
            h('span', { class: 'subagent-icon', html: ASSISTANT_ICON }),
            h('span', { text: `Subagent transcript (${item.agentId}) · ${item.items.length} events` }),
        ])
    )
    const inner = h('div', { class: 'subagent-body timeline' })
    for (const child of item.items) inner.appendChild(renderItem(child))
    details.appendChild(inner)
    return details
}

function renderItem(item: TimelineItem): HTMLElement {
    switch (item.kind) {
        case 'message':
            return renderMessage(item)
        case 'thinking':
            return renderThinking(item)
        case 'tool':
            return renderToolCard(item)
        case 'qa':
            return renderQa(item)
        case 'pill':
            return renderPill(item)
        case 'slashCommand':
            return renderSlashCommand(item)
        case 'system':
            return renderSystem(item)
        case 'orphanResult':
            return renderOrphanResult(item)
        case 'injected':
            return renderInjected(item)
        case 'subagentGroup':
            return renderSubagentGroup(item)
    }
}

/** Renders a timeline into `container`, chunking large sessions across animation frames so the tab doesn't freeze. */
export function renderTimelineIncremental(items: TimelineItem[], container: HTMLElement): void {
    diffModeSubscribers = []

    if (items.length <= SYNC_RENDER_THRESHOLD) {
        const fragment = document.createDocumentFragment()
        for (const item of items) fragment.appendChild(renderItem(item))
        container.appendChild(fragment)
        return
    }

    const progress = h('div', { class: 'render-progress' })
    container.appendChild(progress)

    const BATCH_SIZE = 40
    let index = 0

    function step(): void {
        const fragment = document.createDocumentFragment()
        const end = Math.min(index + BATCH_SIZE, items.length)
        for (; index < end; index++) fragment.appendChild(renderItem(items[index]))
        container.insertBefore(fragment, progress)
        if (index < items.length) {
            progress.textContent = `Rendering… ${index} / ${items.length}`
            requestAnimationFrame(step)
        } else {
            progress.remove()
        }
    }

    requestAnimationFrame(step)
}

export function renderSessionHeader(session: Session): HTMLElement {
    const parts: string[] = []
    if (session.title) parts.push(session.title)
    const meta = h('div', { class: 'session-meta' })
    if (session.sessionId) meta.appendChild(h('span', { class: 'session-id', text: session.sessionId }))
    if (session.isWholeFileSidechain) {
        meta.appendChild(h('span', { class: 'pill subagent-badge' }, [h('span', { html: ASSISTANT_ICON }), h('span', { text: 'Subagent transcript' })]))
    }

    return h('div', { class: 'session-header' }, [h('h2', { text: parts.join(' — ') || 'Session' }), meta])
}
