import type { ParseError, ParseResult, RawRecord } from './types.ts'

/** Parses a JSONL file's text into records, skipping and reporting any unparseable lines. */
export function parseJsonl(text: string): ParseResult {
    const records: RawRecord[] = []
    const errors: ParseError[] = []

    const lines = text.split('\n')
    for (let i = 0; i < lines.length; i++) {
        const raw = lines[i].trim()
        if (!raw) continue

        try {
            const parsed = JSON.parse(raw)
            if (parsed && typeof parsed === 'object' && typeof parsed.type === 'string') {
                records.push(parsed as RawRecord)
            } else {
                errors.push({ line: i + 1, raw, error: 'Not a JSON object with a "type" field' })
            }
        } catch (e) {
            errors.push({ line: i + 1, raw, error: e instanceof Error ? e.message : String(e) })
        }
    }

    return { records, errors }
}
