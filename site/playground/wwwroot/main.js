import { dotnet } from './_framework/dotnet.js'
import { startGooApp } from './goo-wasm.js'
import { createEditor } from './editor.js'

const status = document.querySelector('output')
const errors = document.querySelector('pre')
const live = document.querySelector('input')
const language = document.querySelector('select')
const run = document.querySelector('#run')
const reset = document.querySelector('#reset')
const canvas = document.querySelector('canvas')
const native = document.querySelector('#native')
const editor = createEditor(document.querySelector('#editor'), changed, render)
const drafts = new Map()
const starters = new Map()
let current, timer, token, preview
let revision = 0

async function loadPreview() {
    const runtime = await startGooApp(dotnet)
    const { Preview } = await runtime.getAssemblyExports('Goo.Playground.dll')
    const references = ['System.Runtime', 'System.Collections', 'System.Linq', 'System.ObjectModel', 'Microsoft.VisualBasic.Core', 'Goo']
    await Promise.all(references.map(async name => {
        const response = await fetch('refs/' + name + '.dll')
        if (!response.ok) throw Error(name + ' reference unavailable')
        Preview.Reference(new Uint8Array(await response.arrayBuffer()))
    }))
    const deadline = performance.now() + 30000
    while (!globalThis.gooBrowser?.submissions) {
        if (globalThis.gooBrowser?.error) throw Error(gooBrowser.error)
        if (performance.now() > deadline) throw Error('Goo could not start the preview. Reload to try again.')
        await new Promise(requestAnimationFrame)
    }
    return Preview
}

function setStatus(message, busy = false) {
    status.ariaBusy = String(busy)
    status.textContent = message
}

function changed() {
    revision++
    clearTimeout(timer)
    setStatus('Edited')
    if (live.checked) timer = setTimeout(render, 550)
}

function report(error) {
    setStatus('Check your code')
    errors.textContent = error.message
}

async function request(lang, data) {
    const response = await fetch(lang, {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)
    })
    if (response.status === 422) throw Error(await response.text())
    if (!response.ok) throw Error('This language requires the local Goo playground service.')
    return response
}

async function render(point) {
    clearTimeout(timer)
    const id = ++revision
    const lang = current
    const source = editor.source
    const start = performance.now()
    errors.textContent = ''
    setStatus(point ? 'Updating…' : 'Compiling…', true)
    try {
        if (lang === 'powershell') {
            const response = await request(lang, point || { source })
            const image = await response.blob()
            if (id !== revision) return
            token = response.headers.get('X-Preview')
            if (native.src) URL.revokeObjectURL(native.src)
            native.src = URL.createObjectURL(image)
            await native.decode()
            if (id !== revision) return
        } else {
            if (!preview) setStatus('Starting Goo…', true)
            preview ??= loadPreview()
            const app = await preview
            if (id !== revision) return
            setStatus('Compiling…', true)
            let error
            if (lang === 'csharp' || lang === 'visual-basic') {
                // Paint the indicator before the synchronous WASM compiler takes the main thread.
                await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
                if (id !== revision) return
                error = app.Run(source, lang === 'visual-basic')
            } else {
                const bytes = await (await request(lang, { source })).arrayBuffer()
                if (id !== revision) return
                error = app.Load(new Uint8Array(bytes))
            }
            if (error) throw Error(error)
        }
        canvas.hidden = lang === 'powershell'
        native.hidden = !canvas.hidden
        setStatus((point ? 'Updated in ' : 'Compiled in ') + Math.round(performance.now() - start) + ' ms')
    } catch (error) {
        if (id === revision) report(error)
    }
}

async function select(lang) {
    clearTimeout(timer)
    const id = ++revision
    if (current) drafts.set(current, editor.source)
    setStatus('Loading example…', true)
    run.disabled = reset.disabled = true
    const response = await fetch(lang + '.txt')
    if (!response.ok) throw Error('Example unavailable')
    const starter = await response.text()
    if (id !== revision) return
    current = lang
    starters.set(lang, starter)
    editor.show(lang, drafts.get(lang) ?? starter)
    run.disabled = reset.disabled = false
    await render()
}

native.onclick = async event => {
    if (!token || current !== 'powershell') return
    const point = {token, x:Math.floor(event.offsetX * native.naturalWidth / native.width),
        y:Math.floor(event.offsetY * native.naturalHeight / native.height)}
    token = null
    await render(point)
}
run.onclick = () => render()
reset.onclick = () => {
    editor.show(current, starters.get(current))
    render()
}
live.onchange = changed
language.onchange = () => {
    history.replaceState(null, '', '?lang=' + language.value)
    select(language.value).catch(report)
}
const initial = new URLSearchParams(location.search).get('lang')
if ([...language.options].some(option => option.value === initial)) language.value = initial
select(language.value).catch(report)
