import { parseSlashCommandTags } from './markdown.ts'
import type {
    ContentBlock,
    JsonValue,
    RawAssistantRecord,
    RawRecord,
    RawUserRecord,
    ResolvedToolResult,
    Session,
    TimelineItem,
    ToolResultBlock,
    ToolUseBlock,
} from './types.ts'

function isRecordType<T extends RawRecord>(record: RawRecord, type: string): record is T {
    return record.type === type
}

function extractResultText(content: string | JsonValue[]): string {
    if (typeof content === 'string') return content
    if (!Array.isArray(content)) return JSON.stringify(content)
    return content
        .map((block) => {
            if (block && typeof block === 'object' && !Array.isArray(block) && typeof block.type === 'string') {
                if (block.type === 'text' && typeof block.text === 'string') return block.text
                return JSON.stringify(block)
            }
            return String(block)
        })
        .join('\n')
}

interface ToolIndices {
    toolUseNames: Map<string, string>
    toolResults: Map<string, ResolvedToolResult>
}

/** First pass: index every tool_use id -> name and every tool_result id -> resolved result, over one record set. */
function indexTools(records: RawRecord[]): ToolIndices {
    const toolUseNames = new Map<string, string>()
    const toolResults = new Map<string, ResolvedToolResult>()

    for (const record of records) {
        if (isRecordType<RawAssistantRecord>(record, 'assistant') && Array.isArray(record.message?.content)) {
            for (const block of record.message.content) {
                if (block.type === 'tool_use') {
                    const toolUse = block as unknown as ToolUseBlock
                    toolUseNames.set(toolUse.id, toolUse.name)
                }
            }
        }

        if (isRecordType<RawUserRecord>(record, 'user') && Array.isArray(record.message?.content)) {
            const resultBlocks = record.message.content.filter((b: ContentBlock) => b.type === 'tool_result') as unknown as ToolResultBlock[]
            // Only trust the sibling toolUseResult field when it unambiguously belongs to a single
            // tool_result block on this record — a record with parallel tool results can't be split apart.
            const structured = resultBlocks.length === 1 ? record.toolUseResult : undefined
            for (const block of resultBlocks) {
                toolResults.set(block.tool_use_id, {
                    text: extractResultText(block.content),
                    isError: !!block.is_error,
                    structured,
                })
            }
        }
    }

    return { toolUseNames, toolResults }
}

/** Detects a tag-wrapped slash-command string; returns true if it fully handled `text` by pushing/mutating `items`. */
function handleTaggedCommand(text: string, items: TimelineItem[]): boolean {
    const tag = parseSlashCommandTags(text)
    if (tag.type === 'caveat') return true

    if (tag.type === 'command') {
        items.push({ kind: 'slashCommand', name: tag.name, args: tag.args })
        return true
    }

    if (tag.type === 'stdout') {
        const last = items[items.length - 1]
        if (last && last.kind === 'slashCommand' && last.output === undefined) {
            last.output = tag.text
        } else {
            items.push({ kind: 'system', label: 'Command output', detail: tag.text, level: 'bookkeeping' })
        }
        return true
    }

    return false
}

function asString(v: unknown): string | undefined {
    return typeof v === 'string' ? v : undefined
}

/**
 * IDE/session bookkeeping text wrapped in a recognizable shape — not something a person typed,
 * even though it arrives as a plain user-role turn (confirmed against real transcripts: these
 * show up with no `origin` field at all, same as genuine human text, so they can't be told apart
 * by provenance metadata and have to be recognized by their literal shape instead).
 */
const SYNTHETIC_TAG_PATTERN = /^<(ide_opened_file|ide_selection|ide_diagnostics|system-reminder|teammate-message|fork-boilerplate)\b/
const SYNTHETIC_PREFIX_PATTERNS = [
    /^\[Request interrupted by user/,
    /^Another Claude session sent a message:/,
    /^This session is being continued from a previous conversation/,
    /^## Context Usage/,
]

function isKnownSyntheticText(text: string): boolean {
    const trimmed = text.trim()
    return SYNTHETIC_TAG_PATTERN.test(trimmed) || SYNTHETIC_PREFIX_PATTERNS.some((p) => p.test(trimmed))
}

/**
 * Genuine human-typed turns carry origin:{kind:"human"} when the harness recorded it, but most
 * transcripts predate that field or omit it depending on entrypoint — so its absence must not by
 * itself mean "not human". A subagent's finished report and other injected notes are still
 * API-shaped as role:"user" (the Messages API has no "environment" role) but did not come from the
 * person at the keyboard; those are caught separately (pendingSubagentReports, isKnownSyntheticText).
 * Anything left over is treated as what it looks like: text a person typed.
 */
function isHumanTyped(record: RawRecord, text: string): boolean {
    const origin = record.origin as { kind?: unknown } | undefined
    if (origin) return origin.kind === 'human'
    return !isKnownSyntheticText(text)
}

function describeAttachment(record: RawRecord): string {
    const attachment = record.attachment as { type?: string } | undefined
    switch (attachment?.type) {
        case 'deferred_tools_delta':
            return 'Tool availability updated'
        case 'agent_listing_delta':
            return 'Agent list updated'
        case 'mcp_instructions_delta':
            return 'MCP server instructions loaded'
        case 'skill_listing':
            return 'Skill list loaded'
        default:
            return attachment?.type ?? 'Attachment event'
    }
}

function buildQaItems(input: Record<string, unknown>, result: ResolvedToolResult | undefined): TimelineItem[] | null {
    const rawQuestions: unknown[] | null = Array.isArray(input.questions) ? input.questions : input.question ? [input] : null
    if (!rawQuestions) return null

    const items: TimelineItem[] = []
    for (const raw of rawQuestions) {
        if (!raw || typeof raw !== 'object') continue
        const q = raw as Record<string, unknown>
        const question = asString(q.question)
        if (!question) continue

        const optionsRaw = Array.isArray(q.options) ? q.options : []
        const options = optionsRaw.map((o) => {
            if (typeof o === 'string') return o
            if (o && typeof o === 'object' && typeof (o as Record<string, unknown>).label === 'string') {
                return (o as Record<string, unknown>).label as string
            }
            return JSON.stringify(o)
        })

        items.push({
            kind: 'qa',
            header: asString(q.header),
            question,
            options,
            multiSelect: !!q.multiSelect,
            answer: result?.text,
        })
    }

    return items.length ? items : null
}

interface BuildOptions {
    /** When true, ignore the isSidechain flag and treat every record as top-level (used for whole-file-sidechain transcripts). */
    ignoreSidechainFlag?: boolean
}

function buildTimelineItems(records: RawRecord[], opts: BuildOptions = {}): TimelineItem[] {
    const isSidechainRecord = (r: RawRecord): boolean => !opts.ignoreSidechainFlag && r.isSidechain === true

    const mainRecords = records.filter((r) => !isSidechainRecord(r))
    const { toolUseNames, toolResults } = indexTools(mainRecords)

    const sidechainGroups = new Map<string, RawRecord[]>()
    for (const record of records) {
        if (!isSidechainRecord(record)) continue
        const agentId = asString(record.agentId) ?? 'unknown'
        const group = sidechainGroups.get(agentId)
        if (group) group.push(record)
        else sidechainGroups.set(agentId, [record])
    }

    const items: TimelineItem[] = []
    const emittedGroups = new Set<string>()
    let lastMode: string | undefined
    let lastPermissionMode: string | undefined
    // A Task call's synchronous tool_result is often just a launch acknowledgement — the
    // subagent's actual report arrives later as its own injected (non-human) user turn. Track
    // how many Task launches are still awaiting that report so the next injected turn can be
    // attributed to one, rather than showing as generic unlabeled content.
    let pendingSubagentReports = 0

    for (const record of records) {
        if (isSidechainRecord(record)) {
            const agentId = asString(record.agentId) ?? 'unknown'
            if (emittedGroups.has(agentId)) continue
            emittedGroups.add(agentId)
            const groupRecords = sidechainGroups.get(agentId) ?? []
            // groupRecords are all isSidechain:true (that's how they got here) — ignore the flag when
            // recursing so this nested call treats them as its own main thread instead of re-grouping
            // itself into an identical child group forever.
            items.push({ kind: 'subagentGroup', agentId, items: buildTimelineItems(groupRecords, { ignoreSidechainFlag: true }) })
            continue
        }

        switch (record.type) {
            case 'user': {
                const rec = record as unknown as RawUserRecord
                const content = rec.message?.content
                if (typeof content === 'string') {
                    if (!handleTaggedCommand(content, items)) {
                        if (isHumanTyped(record, content)) {
                            items.push({ kind: 'message', role: 'user', text: content, uuid: rec.uuid })
                        } else if (pendingSubagentReports > 0) {
                            pendingSubagentReports--
                            items.push({ kind: 'injected', text: content, variant: 'subagentReport' })
                        } else {
                            items.push({ kind: 'injected', text: content, variant: 'other' })
                        }
                    }
                } else if (Array.isArray(content)) {
                    for (const block of content) {
                        if (block.type === 'tool_result') {
                            const toolResultBlock = block as unknown as ToolResultBlock
                            if (!toolUseNames.has(toolResultBlock.tool_use_id)) {
                                const resolved = toolResults.get(toolResultBlock.tool_use_id)
                                items.push({ kind: 'orphanResult', text: resolved?.text ?? extractResultText(toolResultBlock.content) })
                            }
                            continue
                        }

                        if (block.type !== 'text') continue
                        const text = asString((block as unknown as { text?: unknown }).text)
                        if (!text || !text.trim()) continue
                        if (handleTaggedCommand(text, items)) continue

                        if (isHumanTyped(record, text)) {
                            items.push({ kind: 'message', role: 'user', text, uuid: rec.uuid })
                        } else if (pendingSubagentReports > 0) {
                            pendingSubagentReports--
                            items.push({ kind: 'injected', text, variant: 'subagentReport' })
                        } else {
                            items.push({ kind: 'injected', text, variant: 'other' })
                        }
                    }
                }
                break
            }

            case 'assistant': {
                const rec = record as unknown as RawAssistantRecord
                const content = rec.message?.content ?? []
                for (const block of content) {
                    if (block.type === 'thinking') {
                        const text = asString(block.thinking)
                        if (text && text.trim()) items.push({ kind: 'thinking', text })
                        continue
                    }

                    if (block.type === 'text') {
                        const text = asString(block.text)
                        if (text) items.push({ kind: 'message', role: 'assistant', text, uuid: rec.uuid })
                        continue
                    }

                    if (block.type === 'tool_use') {
                        const toolUse = block as unknown as ToolUseBlock
                        const result = toolResults.get(toolUse.id)

                        if (toolUse.name === 'AskUserQuestion') {
                            const qaItems = buildQaItems(toolUse.input, result)
                            if (qaItems) {
                                items.push(...qaItems)
                                continue
                            }
                        }

                        if (toolUse.name === 'Task') pendingSubagentReports++

                        items.push({
                            kind: 'tool',
                            id: toolUse.id,
                            name: toolUse.name,
                            input: toolUse.input ?? {},
                            result,
                            status: result ? (result.isError ? 'error' : 'done') : 'pending',
                        })
                    }
                }
                break
            }

            case 'mode': {
                const mode = asString(record.mode)
                if (mode && mode !== lastMode) {
                    lastMode = mode
                    items.push({ kind: 'pill', label: `Mode: ${mode}`, icon: 'mode' })
                }
                break
            }

            case 'permission-mode': {
                const mode = asString(record.permissionMode)
                if (mode && mode !== lastPermissionMode) {
                    lastPermissionMode = mode
                    items.push({ kind: 'pill', label: `Permission: ${mode}`, icon: 'permission' })
                }
                break
            }

            case 'system': {
                const subtype = asString(record.subtype)
                if (subtype === 'local_command') {
                    const content = asString(record.content)
                    if (content && !handleTaggedCommand(content, items)) {
                        items.push({ kind: 'system', label: content, level: 'bookkeeping' })
                    }
                } else if (subtype === 'informational') {
                    items.push({
                        kind: 'system',
                        label: asString(record.content) ?? 'System notice',
                        level: asString(record.level) === 'warning' ? 'warning' : 'info',
                    })
                } else if (subtype === 'stop_hook_summary') {
                    const hookInfos = Array.isArray(record.hookInfos) ? (record.hookInfos as Array<{ command?: string; durationMs?: number }>) : []
                    const detail = hookInfos.map((h) => `${h.command ?? 'hook'} (${h.durationMs ?? 0}ms)`).join(', ')
                    items.push({ kind: 'system', label: 'Stop hook ran', detail, level: 'bookkeeping' })
                } else if (subtype === 'turn_duration') {
                    const durationMs = typeof record.durationMs === 'number' ? record.durationMs : undefined
                    const messageCount = typeof record.messageCount === 'number' ? record.messageCount : undefined
                    const seconds = durationMs !== undefined ? `${(durationMs / 1000).toFixed(1)}s` : 'unknown duration'
                    items.push({
                        kind: 'system',
                        label: `Turn completed in ${seconds}`,
                        detail: messageCount !== undefined ? `${messageCount} messages` : undefined,
                        level: 'bookkeeping',
                    })
                } else {
                    items.push({ kind: 'system', label: subtype ?? 'System event', detail: asString(record.content), level: 'bookkeeping' })
                }
                break
            }

            case 'attachment':
                items.push({ kind: 'system', label: describeAttachment(record), level: 'bookkeeping' })
                break

            case 'ai-title':
                // Captured separately for the page header (see buildSession) — not worth a stream item too.
                break

            case 'last-prompt':
                items.push({ kind: 'system', label: 'Last prompt recorded', level: 'bookkeeping' })
                break

            case 'file-history-snapshot':
                items.push({ kind: 'system', label: 'File history snapshot', level: 'bookkeeping' })
                break

            default:
                items.push({ kind: 'system', label: `Unrecognized record: ${record.type}`, level: 'bookkeeping' })
        }
    }

    return items
}

export function buildSession(records: RawRecord[]): Session {
    const isWholeFileSidechain = records.length > 0 && records.every((r) => r.isSidechain === true)

    let title: string | undefined
    let sessionId: string | undefined
    for (const record of records) {
        if (record.type === 'ai-title') title = asString(record.aiTitle) ?? title
        if (!sessionId) sessionId = asString(record.sessionId)
    }

    if (isWholeFileSidechain) {
        return {
            isWholeFileSidechain: true,
            agentId: asString(records[0]?.agentId),
            title,
            sessionId,
            items: buildTimelineItems(records, { ignoreSidechainFlag: true }),
        }
    }

    return {
        isWholeFileSidechain: false,
        title,
        sessionId,
        items: buildTimelineItems(records),
    }
}
