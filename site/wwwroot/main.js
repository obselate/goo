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
    function reveal() {
        if (globalThis.gooBrowser?.error) return
        if (globalThis.gooBrowser?.frames) document.body.classList.add('live')
        else requestAnimationFrame(reveal)
    }
    reveal()
}

if (viewport.matches) launch()
else viewport.addEventListener('change', launch, { once:true })
