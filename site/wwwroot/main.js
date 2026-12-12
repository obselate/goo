const viewport = matchMedia('(min-width: 840px) and (min-height: 560px)')
const message = document.querySelector('output')
let timer

async function copy(text) {
    try {
        await navigator.clipboard.writeText(text)
        clearTimeout(timer)
        message.textContent = 'Copied'
        timer = setTimeout(() => message.textContent = '', 1500)
    } catch {
        prompt('Copy the command', text)
    }
}

globalThis.website = {
    get renderer() { return globalThis.gooBrowser?.mode },
    set href(url) { location.assign(url) },
    set copy(text) { copy(text) }
}

async function launch() {
    const { dotnet } = await import('./_framework/dotnet.js')
    const { startGooApp } = await import('./goo-wasm.js')
    await startGooApp(dotnet)
    while (!globalThis.gooBrowser?.submissions) {
        if (globalThis.gooBrowser?.error) throw Error(gooBrowser.error)
        await new Promise(requestAnimationFrame)
    }
    document.body.classList.add('live')
}

function start() {
    launch().catch(console.error).finally(() => document.documentElement.classList.remove('boot'))
}

if (viewport.matches) start()
else viewport.addEventListener('change', start, { once:true })
