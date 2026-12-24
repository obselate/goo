const viewport = matchMedia('(min-width: 840px) and (min-height: 560px)')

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
