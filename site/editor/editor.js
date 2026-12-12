import { basicSetup } from 'codemirror'
import { EditorView, keymap } from '@codemirror/view'
import { EditorState, Prec } from '@codemirror/state'
import { StreamLanguage } from '@codemirror/language'
import { oneDark } from '@codemirror/theme-one-dark'
import { clike, csharp } from '@codemirror/legacy-modes/mode/clike'
import { fSharp } from '@codemirror/legacy-modes/mode/mllike'
import { vb } from '@codemirror/legacy-modes/mode/vb'
import { powerShell } from '@codemirror/legacy-modes/mode/powershell'

const gsharp = clike({
    keywords: word => /^(package|import|class|enum|data|struct|interface|func|init|public|private|protected|internal|shared|override|var|let|if|else|for|in|return|switch|case|guard|using|prop|open|async|await)$/.test(word),
    types: word => /^([A-Z]|int\d+|uint\d+|float\d+|bool|string)/.test(word),
    atoms: { true: 1, false: 1, nil: 1 }
})
const modes = { csharp, gsharp, fsharp: fSharp, 'visual-basic': vb, powershell: powerShell }

export function createEditor(parent, onChange, run) {
    const view = new EditorView({ parent })
    return {
        show(language, source) {
            view.setState(EditorState.create({
                doc: source,
                extensions: [
                    basicSetup, oneDark, StreamLanguage.define(modes[language]),
                    EditorView.lineWrapping,
                    EditorView.contentAttributes.of({'aria-label': 'Goo source'}),
                    EditorView.updateListener.of(update => { if (update.docChanged) onChange() }),
                    Prec.high(keymap.of([{key:'Mod-Enter', run() { run(); return true }}]))
                ]
            }))
        },
        get source() { return view.state.doc.toString() }
    }
}
