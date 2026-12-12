import { dotnet } from './_framework/dotnet.js'
import { startGooApp } from './goo-wasm.js'

const editor = document.querySelector('textarea')
const status = document.querySelector('output')
const errors = document.querySelector('pre')
const live = document.querySelector('input')
const run = document.querySelector('#run')
let timer

async function start() {
    const starter = await fetch('counter.txt').then(response => response.text())
    editor.value = starter
    const runtime = await startGooApp(dotnet)
    const { Preview } = await runtime.getAssemblyExports('Goo.Playground.dll')
    const references = ['System.Runtime', 'System.Collections', 'System.Linq', 'System.ObjectModel', 'Goo']
    await Promise.all(references.map(async name => {
        const response = await fetch('refs/' + name + '.dll')
        if (!response.ok) throw Error(name + ' reference unavailable')
        Preview.Reference(new Uint8Array(await response.arrayBuffer()))
    }))
    function render() {
        clearTimeout(timer)
        const start = performance.now()
        const error = Preview.Run(editor.value)
        errors.textContent = error
        status.textContent = error ? 'Check your code' : 'Compiled in ' + Math.round(performance.now() - start) + ' ms'
    }
    run.disabled = false
    run.onclick = render
    document.querySelector('#reset').onclick = () => {
        editor.value = starter
        render()
    }
    editor.oninput = live.onchange = () => {
        clearTimeout(timer)
        if (live.checked) timer = setTimeout(render, 550)
    }
    editor.onkeydown = event => {
        if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
            event.preventDefault()
            render()
        }
    }
    render()
}
start().catch(error => {
    status.textContent = 'Playground unavailable'
    errors.textContent = error.message
    console.error(error)
})
