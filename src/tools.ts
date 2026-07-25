// Icon/label/summary metadata for tool_use blocks. Icons are minimal hand-drawn inline SVGs
// (currentColor stroke) so the whole app stays a single dependency-free file — no icon font,
// no CDN.

function icon(inner: string): string {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`
}

const ICONS = {
    document: icon('<path d="M7 3h7l5 5v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z"/><path d="M14 3v5h5"/>'),
    documentPlus: icon(
        '<path d="M7 3h7l5 5v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z"/><path d="M14 3v5h5"/><path d="M12 12v6M9 15h6"/>'
    ),
    pencil: icon('<path d="m16.5 3.5 4 4L8 20l-4.5 1L4.5 16.5Z"/><path d="m14.5 5.5 4 4"/>'),
    terminal: icon('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M13 15h4"/>'),
    search: icon('<circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.3-4.3"/>'),
    folder: icon('<path d="M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z"/><circle cx="15" cy="14" r="3"/><path d="m19 18 2 2"/>'),
    robot: icon('<rect x="4" y="8" width="16" height="12" rx="2"/><path d="M12 8V4M9 4h6"/><circle cx="9" cy="14" r="1.2"/><circle cx="15" cy="14" r="1.2"/><path d="M8 20v1M16 20v1"/>'),
    checklist: icon('<path d="M9 6h11M9 12h11M9 18h11"/><path d="m3 6 1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17"/>'),
    globe: icon('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 6 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-6-3.8-9s1.3-6.3 3.8-9Z"/>'),
    globeSearch: icon(
        '<circle cx="10" cy="10" r="7"/><path d="M3 10h14M10 3c2 2 3 4.5 3 7s-1 5-3 7c-2-2-3-4.5-3-7s1-5 3-7Z"/><path d="m19 19-3.2-3.2"/>'
    ),
    flag: icon('<path d="M6 21V4"/><path d="M6 4h11l-2.5 4L17 12H6"/>'),
    notebook: icon('<rect x="5" y="3" width="15" height="18" rx="2"/><path d="M9 3v18M5 8h4M5 13h4"/>'),
    plug: icon('<path d="M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0Z"/><path d="M12 18v4"/>'),
    wrench: icon(
        '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.8 2.8-2-2Z"/>'
    ),
    diff: icon('<path d="M12 4v10M12 20v.01"/><path d="m7 9 5 5 5-5"/>'),
} as const

export interface ToolMeta {
    icon: string
    label: string
    summarize: (input: Record<string, unknown>) => string
}

function str(v: unknown): string {
    return typeof v === 'string' ? v : ''
}

const GENERIC: ToolMeta = {
    icon: ICONS.wrench,
    label: '',
    summarize: () => '',
}

export const TOOL_META: Record<string, ToolMeta> = {
    Read: {
        icon: ICONS.document,
        label: 'Read file',
        summarize: (i) => {
            const path = str(i.file_path)
            const range = i.offset ? ` (from line ${i.offset}${i.limit ? `, ${i.limit} lines` : ''})` : ''
            return path + range
        },
    },
    Write: {
        icon: ICONS.documentPlus,
        label: 'Write file',
        summarize: (i) => str(i.file_path),
    },
    Edit: {
        icon: ICONS.pencil,
        label: 'Edit file',
        summarize: (i) => str(i.file_path),
    },
    NotebookEdit: {
        icon: ICONS.notebook,
        label: 'Edit notebook',
        summarize: (i) => str(i.notebook_path) + (i.cell_id ? ` · cell ${str(i.cell_id)}` : ''),
    },
    Bash: {
        icon: ICONS.terminal,
        label: 'Run command',
        summarize: (i) => str(i.command),
    },
    Grep: {
        icon: ICONS.search,
        label: 'Search (grep)',
        summarize: (i) => {
            const parts = [str(i.pattern)]
            if (i.path) parts.push(`in ${str(i.path)}`)
            if (i.glob) parts.push(`(${str(i.glob)})`)
            return parts.join(' ')
        },
    },
    Glob: {
        icon: ICONS.folder,
        label: 'Find files (glob)',
        summarize: (i) => str(i.pattern) + (i.path ? ` in ${str(i.path)}` : ''),
    },
    Task: {
        icon: ICONS.robot,
        label: 'Launch subagent',
        summarize: (i) => str(i.description) || str(i.prompt).slice(0, 120),
    },
    TodoWrite: {
        icon: ICONS.checklist,
        label: 'Update todo list',
        summarize: () => '',
    },
    WebFetch: {
        icon: ICONS.globe,
        label: 'Fetch URL',
        summarize: (i) => str(i.url),
    },
    WebSearch: {
        icon: ICONS.globeSearch,
        label: 'Web search',
        summarize: (i) => str(i.query),
    },
    ExitPlanMode: {
        icon: ICONS.flag,
        label: 'Exit plan mode',
        summarize: () => '',
    },
    AskUserQuestion: {
        icon: ICONS.checklist,
        label: 'Ask question',
        summarize: () => '',
    },
}

/** Looks up display metadata for a tool name, with generic fallbacks for MCP tools and anything unrecognized. */
export function getToolMeta(name: string): ToolMeta {
    const known = TOOL_META[name]
    if (known) return known

    if (name.startsWith('mcp__')) {
        const parts = name.split('__').filter(Boolean)
        return { ...GENERIC, icon: ICONS.plug, label: parts.join(' › ') || name }
    }

    return { ...GENERIC, label: name }
}

export const PILL_ICONS = {
    mode: icon('<path d="M4 12h16M4 6h10M4 18h7"/>'),
    permission: icon('<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>'),
} as const

export const MISC_ICONS = {
    diff: ICONS.diff,
    document: ICONS.document,
} as const
