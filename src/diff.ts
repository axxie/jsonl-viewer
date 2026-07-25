import { diffLines as jsdiffLines } from 'diff'

export type DiffOp = { type: 'equal' | 'add' | 'remove'; text: string }

/** Flattens jsdiff's Change[] (each spanning possibly-multiple lines) into one DiffOp per line. */
export function diffLines(oldStr: string, newStr: string): DiffOp[] {
    const ops: DiffOp[] = []
    for (const change of jsdiffLines(oldStr, newStr)) {
        const type = change.added ? 'add' : change.removed ? 'remove' : 'equal'
        const lines = change.value.split('\n')
        if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
        for (const text of lines) ops.push({ type, text })
    }
    return ops
}
