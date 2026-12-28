import { csharp } from '@codemirror/legacy-modes/mode/clike'
import { fSharp } from '@codemirror/legacy-modes/mode/mllike'
import { vb } from '@codemirror/legacy-modes/mode/vb'
import { powerShell } from '@codemirror/legacy-modes/mode/powershell'

import { gsharp } from './gsharp.js'

export const modes = { csharp, gsharp, fsharp: fSharp, 'visual-basic': vb, powershell: powerShell }
