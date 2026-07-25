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

const COMMAND_NAME_PATTERN = /<command-name>([\s\S]*?)<\/command-name>/
const COMMAND_MESSAGE_PATTERN = /<command-message>([\s\S]*?)<\/command-message>/
const COMMAND_ARGS_PATTERN = /<command-args>([\s\S]*?)<\/command-args>/
const STDOUT_PATTERN = /<local-command-stdout>([\s\S]*?)<\/local-command-stdout>/

/**
 * Detects the tag-wrapped slash-command shapes Claude Code emits for user-typed commands.
 * The three <command-*> tags aren't always in name/message/args order (observed: message before
 * name), so each is matched independently rather than with one fixed-order regex.
 */
export function parseSlashCommandTags(text: string): SlashCommandTag {
    const trimmed = text.trim()
    if (trimmed.startsWith('<local-command-caveat>')) return { type: 'caveat' }

    const nameMatch = trimmed.match(COMMAND_NAME_PATTERN)
    if (nameMatch) {
        const messageMatch = trimmed.match(COMMAND_MESSAGE_PATTERN)
        const argsMatch = trimmed.match(COMMAND_ARGS_PATTERN)
        return {
            type: 'command',
            name: nameMatch[1].trim(),
            message: messageMatch ? messageMatch[1].trim() : '',
            args: argsMatch ? argsMatch[1].trim() : '',
        }
    }

    const stdoutMatch = trimmed.match(STDOUT_PATTERN)
    if (stdoutMatch) return { type: 'stdout', text: stripAnsi(stdoutMatch[1]) }

    return { type: 'none' }
}
