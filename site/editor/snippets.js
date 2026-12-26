import { StringStream } from '@codemirror/streamparser'
import { shader } from '@codemirror/legacy-modes/mode/clike'
import { javascript } from '@codemirror/legacy-modes/mode/javascript'
import { xml } from '@codemirror/legacy-modes/mode/xml'
import { properties } from '@codemirror/legacy-modes/mode/properties'
import { shell } from '@codemirror/legacy-modes/mode/shell'
import { modes } from './modes.js'

const languages = {
    ...modes, cs: modes.csharp, gs: modes.gsharp, vb: modes['visual-basic'],
    slang: shader, js: javascript, xml, ini: properties, sh: shell, bash: shell
}

export function highlight(code, language, numbered = false) {
    const mode = languages[language]
    if (!mode) return
    const state = mode.startState(2)
    const lines = code.textContent.split('\n')
    code.replaceChildren()
    for (const [index, line] of lines.entries()) {
        if (index) code.append('\n')
        const row = numbered ? document.createElement('span') : code
        if (numbered) {
            row.className = 'line'
            code.append(row)
        }
        const stream = new StringStream(line, 4, 2)
        if (!line) mode.blankLine?.(state, 2)
        while (!stream.eol()) {
            stream.start = stream.pos
            let style = mode.token(stream, state)
            if (stream.pos === stream.start) continue
            const text = stream.current()
            if (mode === shell && !style && !line.slice(0, stream.start).trim()) style = 'builtin'
            if (style === 'variable') {
                if (mode === modes.powershell && /^(using|namespace|class|hidden|static)$/i.test(text)) style = 'keyword'
                else if (stream.peek() === '(') style = 'def'
                else if (text.startsWith('.') || line[stream.start - 1] === '.') style = 'property'
                else if (/^[A-Z]/.test(text) || (mode === shader && /^float[234]$/.test(text))) style = 'type'
            }
            if (!style) row.append(text)
            else {
                const span = document.createElement('span')
                span.className = 'tok-' + style.split(' ')[0].replaceAll('.', '-')
                span.textContent = text
                row.append(span)
            }
        }
    }
}
