const viewport = matchMedia('(min-width: 840px) and (min-height: 560px)')
const loading = document.querySelector('.loading')
const install = document.querySelector('.install')
const icon = install.querySelector('path')
const idle = [install.ariaLabel, icon.getAttribute('d')]
let timer

function showCopy([label, path]) {
    install.ariaLabel = label
    icon.setAttribute('d', path)
}

install.onclick = async () => {
    let result = ['Copied', 'M4 12L10 18L20 6']
    try {
        await navigator.clipboard.writeText(install.textContent)
    } catch {
        result = ['The browser blocked copying', 'M6 6L18 18M18 6L6 18']
    }
    showCopy(result)
    clearTimeout(timer)
    timer = setTimeout(showCopy, 1500, idle)
}

// The HTML page stays up until Goo has drawn, and for good if Goo cannot start.
async function start() {
    loading.hidden = false
    try {
        const { dotnet } = await import('./_framework/dotnet.js')
        const { startGooApp } = await import('./goo-wasm.js')
        await startGooApp(dotnet.withModuleConfig({
            onDownloadResourceProgress: (done, total) => loading.style.setProperty('--done', done / total)
        }))
        while (!globalThis.gooBrowser?.submissions) {
            if (globalThis.gooBrowser?.error) throw Error(gooBrowser.error)
            await new Promise(requestAnimationFrame)
        }
        document.body.classList.add('live')
    } finally {
        loading.hidden = true
    }
}

if (viewport.matches) start()
else viewport.addEventListener('change', start, { once:true })
