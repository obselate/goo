const viewport = matchMedia('(min-width: 840px) and (min-height: 560px)')

// The HTML page stays up until Goo has drawn, and for good if Goo cannot start.
async function start() {
    const { dotnet } = await import('./_framework/dotnet.js')
    const { startGooApp } = await import('./goo-wasm.js')
    await startGooApp(dotnet)
    while (!globalThis.gooBrowser?.submissions) {
        if (globalThis.gooBrowser?.error) throw Error(gooBrowser.error)
        await new Promise(requestAnimationFrame)
    }
    document.body.classList.add('live')
}

if (viewport.matches) start()
else viewport.addEventListener('change', start, { once:true })
