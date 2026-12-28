const keywords = new Set(`package import as class struct interface enum data func init prop get set
    public private protected internal shared override abstract virtual sealed open readonly
    operator implicit explicit let var const if else for in while switch case default break continue
    return throw try catch finally guard using async await scope is typeof this base yield`.split(/\s+/))

function quoted(stream, state) {
    if (state.quote === '"') {
        if (stream.match(/^\$[\p{L}_][\p{L}\d_]*/u)) return 'variableName.special'
        if (stream.match('${')) {
            state.braces.push(0)
            state.quote = null
            return 'operator'
        }
    }
    while (!stream.eol()) {
        const ch = stream.next()
        if (ch === state.quote) {
            state.quote = null
            break
        }
        if (ch === '\\' && state.quote !== '`') stream.next()
        if (state.quote === '"' && stream.match(/^\$[{\p{L}_]/u, false)) break
    }
    if (stream.eol() && state.quote !== '`') state.quote = null
    return 'string'
}

export const gsharp = {
    startState: () => ({ braces: [], quote: null, comment: false }),
    token(stream, state) {
        if (state.quote) return quoted(stream, state)
        if (state.comment || stream.match('/*')) {
            state.comment = !stream.match(/^.*?\*\//)
            if (state.comment) stream.skipToEnd()
            return 'comment'
        }
        if (stream.eatSpace()) return null
        if (stream.match(/^\/\/.*/)) return 'comment'
        if (stream.match(/^["'`]/)) {
            state.quote = stream.current()
            return 'string'
        }
        if (stream.match(/^(?:0[xX][\da-fA-F_]+|0[bB][01_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?)[fFdDuUlL]*/)) return 'number'
        if (stream.match(/^[\p{L}_][\p{L}\d_]*/u)) {
            const word = stream.current()
            if (keywords.has(word)) return 'keyword'
            if (/^(true|false|nil)$/.test(word)) return 'atom'
            if (stream.match(/^\s*(?:\[[^\]]+\])?\(/, false)) return 'variableName.function'
            if (stream.string[stream.start - 1] === '.' || stream.peek() === ':') return 'propertyName'
            if (/^\p{Lu}|^(?:u?int(?:8|16|32|64)?|float32|float64|bool|string|char|byte|decimal|object|void)$/u.test(word)) return 'typeName'
            return 'variableName'
        }
        if (stream.match(/^[+\-*\/%=><!?&|^~]+/)) return 'operator'
        const ch = stream.next()
        const i = state.braces.length - 1
        if (i >= 0 && ch === '{') state.braces[i]++
        if (i >= 0 && ch === '}' && state.braces[i]-- === 0) {
            state.braces.pop()
            state.quote = '"'
            return 'operator'
        }
        return null
    }
}
