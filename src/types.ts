// Raw JSONL record shapes. These are deliberately loose/defensive: the format is
// Claude Code's internal session log, undocumented and prone to gaining new fields
// or record kinds over time. We only model what we render and treat everything else
// as unknown passthrough data.

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }

export interface RawRecordBase {
    type: string
    [key: string]: unknown
}

export interface ThinkingBlock {
    type: 'thinking'
    thinking: string
}

export interface TextBlock {
    type: 'text'
    text: string
}

export interface ToolUseBlock {
    type: 'tool_use'
    id: string
    name: string
    input: Record<string, unknown>
}

export interface ToolResultBlock {
    type: 'tool_result'
    tool_use_id: string
    content: string | JsonValue[]
    is_error?: boolean
}

/** A message content block as it comes off the wire — cast to Thinking/Text/ToolUse/ToolResultBlock once `.type` is checked. */
export interface ContentBlock {
    type: string
    [key: string]: unknown
}

export interface RawUserRecord extends RawRecordBase {
    type: 'user'
    uuid?: string
    parentUuid?: string | null
    isSidechain?: boolean
    agentId?: string
    timestamp?: string
    message: {
        role: 'user'
        content: string | ContentBlock[]
    }
    toolUseResult?: unknown
}

export interface RawAssistantRecord extends RawRecordBase {
    type: 'assistant'
    uuid?: string
    parentUuid?: string | null
    isSidechain?: boolean
    agentId?: string
    timestamp?: string
    message: {
        role: 'assistant'
        model?: string
        content: ContentBlock[]
    }
}

export interface RawSystemRecord extends RawRecordBase {
    type: 'system'
    subtype?: string
    content?: string
    level?: string
    timestamp?: string
    durationMs?: number
    messageCount?: number
    hookCount?: number
    hookInfos?: Array<{ command?: string; durationMs?: number }>
}

export interface RawModeRecord extends RawRecordBase {
    type: 'mode'
    mode: string
}

export interface RawPermissionModeRecord extends RawRecordBase {
    type: 'permission-mode'
    permissionMode: string
}

export interface RawAttachmentRecord extends RawRecordBase {
    type: 'attachment'
    attachment?: { type?: string; [key: string]: unknown }
}

export interface RawAiTitleRecord extends RawRecordBase {
    type: 'ai-title'
    aiTitle: string
}

export interface RawLastPromptRecord extends RawRecordBase {
    type: 'last-prompt'
    lastPrompt: string
}

export interface RawFileHistorySnapshotRecord extends RawRecordBase {
    type: 'file-history-snapshot'
}

// A deliberately wide type for records as they come off the wire: `type` plus anything.
// The specific Raw*Record interfaces above exist as cast targets once a handler has checked
// `record.type`, not as a strict discriminated union — the index signature on RawRecordBase
// would otherwise make TS narrowing on `.type` useless (every specific shape stays joined
// with the `[key: string]: unknown` catch-all).
export type RawRecord = RawRecordBase

export interface ParseError {
    line: number
    raw: string
    error: string
}

export interface ParseResult {
    records: RawRecord[]
    errors: ParseError[]
}

// --- Normalized timeline model consumed by the renderer ---

export interface ResolvedToolResult {
    /** Raw text content, already resolved from either the block's own content or a sibling toolUseResult. */
    text: string
    isError: boolean
    /** Richer structured payload when available (e.g. Bash stdout/stderr, Read file info). */
    structured?: unknown
}

export type TimelineItem =
    | { kind: 'message'; role: 'user' | 'assistant'; text: string; uuid?: string }
    | { kind: 'thinking'; text: string }
    | {
          kind: 'tool'
          id: string
          name: string
          input: Record<string, unknown>
          result?: ResolvedToolResult
          status: 'done' | 'pending' | 'error'
      }
    | {
          kind: 'qa'
          header?: string
          question: string
          options: string[]
          multiSelect: boolean
          answer?: string
      }
    | { kind: 'pill'; label: string; icon: 'mode' | 'permission' }
    | { kind: 'slashCommand'; name: string; args: string; output?: string }
    | { kind: 'system'; label: string; detail?: string; level?: 'info' | 'warning' | 'bookkeeping' }
    | { kind: 'orphanResult'; text: string }
    | { kind: 'injected'; text: string; variant: 'subagentReport' | 'other' }
    | { kind: 'subagentGroup'; agentId: string; items: TimelineItem[] }

export interface Session {
    /** Whether every record in the file is a sidechain record (i.e. the file itself is a subagent transcript). */
    isWholeFileSidechain: boolean
    agentId?: string
    title?: string
    sessionId?: string
    items: TimelineItem[]
}
