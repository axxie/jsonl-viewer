import { Marked } from 'marked'
import DOMPurify from 'dompurify'

const marked = new Marked({ gfm: true, breaks: true })

/** Renders untrusted markdown to sanitized HTML safe to assign via innerHTML. */
export function renderMarkdown(text: string): string {
    const html = marked.parse(text, { async: false })
    return DOMPurify.sanitize(html, {
        ADD_ATTR: ['target'],
    })
}

const ANSI_ESCAPE_PATTERN = /\x1b\[[0-9;]*[a-zA-Z]/g

/** Strips ANSI escape/color codes (e.g. from captured terminal stdout) before display as plain text. */
export function stripAnsi(text: string): string {
    return text.replace(ANSI_ESCAPE_PATTERN, '')
}

export type SlashCommandTag =
    | { type: 'caveat' }
    | { type: 'command'; name: string; message: string; args: string }
    | { type: 'stdout'; text: string }
    | { type: 'none' }

const COMMAND_PATTERN =
    /^<command-name>([\s\S]*?)<\/command-name>\s*<command-message>([\s\S]*?)<\/command-message>\s*<command-args>([\s\S]*?)<\/command-args>\s*$/
const STDOUT_PATTERN = /^<local-command-stdout>([\s\S]*?)<\/local-command-stdout>\s*$/

/** Detects the tag-wrapped slash-command shapes Claude Code emits for user-typed commands. */
export function parseSlashCommandTags(text: string): SlashCommandTag {
    const trimmed = text.trim()
    if (trimmed.startsWith('<local-command-caveat>')) return { type: 'caveat' }

    const commandMatch = trimmed.match(COMMAND_PATTERN)
    if (commandMatch) {
        return { type: 'command', name: commandMatch[1].trim(), message: commandMatch[2].trim(), args: commandMatch[3].trim() }
    }

    const stdoutMatch = trimmed.match(STDOUT_PATTERN)
    if (stdoutMatch) return { type: 'stdout', text: stripAnsi(stdoutMatch[1]) }

    return { type: 'none' }
}
