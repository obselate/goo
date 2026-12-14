import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

if (!process.env.WAYLAND_DISPLAY || process.env.WAYLAND_DISPLAY === 'wayland-0') {
    throw new Error('Run this verifier inside a private headless Wayland compositor');
}

const args = process.argv.slice(2);
const force2d = args.includes('--force-2d');
const allowSoftware = args.includes('--allow-software-webgpu') || force2d;
const positional = args.filter(arg => !arg.startsWith('--'));
if (positional.length < 3) {
    throw new Error('Usage: node verify.mjs <bundleDir> <runDir> <outputDir> [--allow-software-webgpu] [--force-2d]');
}

const [bundle, run, output] = positional.map(value => path.resolve(value));
fs.mkdirSync(run, { recursive: true });
fs.mkdirSync(output, { recursive: true });
for (const name of ['cache', 'config', 'data']) fs.mkdirSync(path.join(run, name), { recursive: true });

const mimeTypes = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.wasm': 'application/wasm',
    '.txt': 'text/plain; charset=utf-8'
};

const server = http.createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const file = path.resolve(bundle, pathname === '/' ? 'index.html' : `.${pathname}`);
    if (!file.startsWith(bundle + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        response.writeHead(404);
        response.end();
        return;
    }
    response.setHeader('Content-Type', mimeTypes[path.extname(file)] ?? 'application/octet-stream');
    fs.createReadStream(file).pipe(response);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));

const environment = {
    ...process.env,
    XDG_CACHE_HOME: path.join(run, 'cache'),
    XDG_CONFIG_HOME: path.join(run, 'config'),
    XDG_DATA_HOME: path.join(run, 'data')
};
delete environment.__EGL_VENDOR_LIBRARY_FILENAMES;

const flags = [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    ...(force2d ? ['--disable-accelerated-2d-canvas'] : ['--enable-unsafe-webgpu', '--enable-features=Vulkan']),
    '--ozone-platform=wayland',
    '--remote-debugging-address=127.0.0.1',
    '--remote-debugging-port=0',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${path.join(run, 'profile')}`,
    ...JSON.parse(process.env.GOO_BROWSER_FLAGS ?? '[]'),
    'about:blank'
];

const browser = spawn(process.env.CHROMIUM ?? '/usr/bin/chromium', flags, {
    env: environment,
    detached: true,
    stdio: ['ignore', 'ignore', 'pipe']
});

const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
const events = [];
const requests = new Map();
let stderr = '';
let socket = null;
let nextId = 0;
browser.stderr.on('data', chunk => { stderr += chunk; });

function call(method, params = {}) {
    const id = ++nextId;
    const response = new Promise((resolve, reject) => requests.set(id, { resolve, reject }));
    socket.send(JSON.stringify({ id, method, params }));
    return response;
}

async function evaluate(expression) {
    const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
}

async function until(predicate, label, attempts = 250) {
    for (let attempt = 0; attempt < attempts; attempt++) {
        const result = await predicate();
        if (result) return result;
        await pause(100);
    }
    throw new Error(`Timed out waiting for: ${label}`);
}

const getState = () => evaluate(`globalThis.gooBrowser ? ({
    frames: gooBrowser.frames,
    submissions: gooBrowser.submissions,
    renderInteropCalls: gooBrowser.renderInteropCalls,
    raf: gooBrowser.raf,
    timer: gooBrowser.timer,
    primitiveCount: gooBrowser.primitiveCount,
    drawCalls: gooBrowser.drawCalls ?? 0,
    width: gooBrowser.canvas.width,
    height: gooBrowser.canvas.height,
    error: gooBrowser.error,
    adapter: gooBrowser.adapter
}) : null`);

async function captureCanvas(name) {
    await evaluate('gooBrowser.device.queue.onSubmittedWorkDone()');
    const dataUrl = await evaluate("gooBrowser.canvas.toDataURL('image/png')");
    const bytes = Buffer.from(dataUrl.split(',')[1], 'base64');
    fs.writeFileSync(path.join(output, `${name}.png`), bytes);
    return bytes;
}

async function samplePngPixel(pngBase64, points) {
    return evaluate(`(async () => {
        const res = await fetch('data:image/png;base64,' + ${JSON.stringify(pngBase64)});
        const bmp = await createImageBitmap(await res.blob());
        const c = document.createElement('canvas');
        c.width = bmp.width;
        c.height = bmp.height;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(bmp, 0, 0);
        bmp.close();
        const out = {};
        for (const [label, x, y] of ${JSON.stringify(points)}) {
            const d = ctx.getImageData(x, y, 1, 1).data;
            out[label] = [d[0], d[1], d[2], d[3]];
        }
        return out;
    })()`);
}

try {
    const port = await until(() => {
        const active = path.join(run, 'profile', 'DevToolsActivePort');
        return fs.existsSync(active) ? Number(fs.readFileSync(active, 'utf8').split('\n')[0]) : null;
    }, 'Chromium CDP port');

    const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    const pageTarget = targets.find(target => target.type === 'page');
    socket = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    socket.onmessage = event => {
        const message = JSON.parse(event.data);
        if (message.id) {
            const pending = requests.get(message.id);
            requests.delete(message.id);
            if (message.error) pending.reject(new Error(JSON.stringify(message.error)));
            else pending.resolve(message.result);
        } else {
            events.push(message);
        }
    };

    await call('Runtime.enable');
    await call('Log.enable');
    await call('Page.enable');
    if (force2d) {
        await call('Page.addScriptToEvaluateOnNewDocument', { source: 'globalThis.GOO_FORCE_2D = true;' });
    }
    await call('Emulation.setDeviceMetricsOverride', { width: 640, height: 540, deviceScaleFactor: 1, mobile: false });
    await call('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/` });

    await until(async () => {
        const current = await getState();
        if (current?.error) throw new Error(`Goo WebGPU error: ${current.error}`);
        return current && current.submissions > 0 ? current : null;
    }, 'first Goo WebGPU frame');
    await pause(300);

    const initial = await getState();
    const initialPng = await captureCanvas('initial');
    if (initialPng.length < 200) throw new Error(`Initial canvas PNG unexpectedly small: ${initialPng.length} bytes`);

    const samplePoints = [
        ['gradLeft', 256, 92],
        ['gradMid', 350, 92],
        ['gradRight', 444, 92],
        ['shadowBelow', 150, 294],
        ['scrollInside', 450, 200],
        ['belowClip', 450, 294],
        ['starCenter', 66, 378],
        ['imageCenter', 246, 374],
        ['colrGlyph', 332, 386],
        ['blendOverlap', 545, 378],
        ['effectGen', 160, 490],
        ['effectGlass', 470, 490],
    ];
    const initialPixels = await samplePngPixel(initialPng.toString('base64'), samplePoints);
    const sameRgb = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
    if (sameRgb(initialPixels.gradLeft, initialPixels.gradMid) || sameRgb(initialPixels.gradMid, initialPixels.gradRight)) {
        throw new Error(`6-stop linear gradient did not interpolate: ${JSON.stringify(initialPixels)}`);
    }
    const bg = [24, 31, 43];
    const cardBg = [34, 44, 62];
    if (sameRgb(initialPixels.shadowBelow, bg)) {
        throw new Error(`Outer box shadow did not render outside card: ${JSON.stringify(initialPixels)}`);
    }
    if (Math.abs(initialPixels.belowClip[0] - bg[0]) > 2 || Math.abs(initialPixels.belowClip[1] - bg[1]) > 2 || Math.abs(initialPixels.belowClip[2] - bg[2]) > 2) {
        throw new Error(`Scroll overflow leaked past clip bounds: ${JSON.stringify(initialPixels)}`);
    }
    if (sameRgb(initialPixels.starCenter, cardBg) || sameRgb(initialPixels.starCenter, bg)) {
        throw new Error(`Vector path shape did not render: ${JSON.stringify(initialPixels)}`);
    }
    if (sameRgb(initialPixels.imageCenter, cardBg) || sameRgb(initialPixels.imageCenter, bg)) {
        throw new Error(`Decoded PNG image did not render: ${JSON.stringify(initialPixels)}`);
    }
    if (sameRgb(initialPixels.colrGlyph, cardBg) || sameRgb(initialPixels.colrGlyph, bg)) {
        throw new Error(`COLRv1 color vector glyph did not render: ${JSON.stringify(initialPixels)}`);
    }
    if (sameRgb(initialPixels.blendOverlap, cardBg) || sameRgb(initialPixels.blendOverlap, [250, 204, 21])
        || sameRgb(initialPixels.blendOverlap, [59, 130, 246])) {
        throw new Error(`BlendMode.Difference layer did not composite with backdrop: ${JSON.stringify(initialPixels)}`);
    }
    if (!force2d) {
        if (initialPixels.effectGen[1] < 180 || initialPixels.effectGen[1] <= initialPixels.effectGen[0] + 60) {
            throw new Error(`Generator ShaderEffect with ShaderEffectData did not render expected green: ${JSON.stringify(initialPixels)}`);
        }
        if (initialPixels.effectGlass[1] < 140 || initialPixels.effectGlass[1] <= initialPixels.effectGlass[0] + 40) {
            throw new Error(`Backdrop-blur clipped ShaderEffect did not swap red backdrop to green: ${JSON.stringify(initialPixels)}`);
        }
    }

    const title = await evaluate('document.title');
    if (title !== 'Goo Wasm Tests') {
        throw new Error(`Expected document.title "Goo Wasm Tests", got ${JSON.stringify(title)}`);
    }

    await pause(700);
    const idle = await getState();
    if (initial.error || idle.error || idle.frames !== initial.frames || idle.raf !== 0 || idle.timer !== 0) {
        throw new Error(`Idle convergence failed: ${JSON.stringify({ initial, idle })}`);
    }

    if (!allowSoftware && initial.adapter?.isFallbackAdapter === true) {
        throw new Error(`Fallback WebGPU adapter detected: ${JSON.stringify(initial.adapter)}`);
    }

    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 118, y: 92, button: 'none' });
    await until(async () => (await evaluate('gooBrowser.canvas.style.cursor')) === 'pointer', 'button pointer cursor');

    const beforeWheel = (await getState()).submissions;
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 450, y: 200, button: 'none' });
    await call('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 450, y: 200, deltaX: 0, deltaY: 140 });
    await until(async () => (await getState()).submissions > beforeWheel, 'wheel scroll redraw');
    await until(async () => {
        const s = await getState();
        if (s?.error) throw new Error(`Post-wheel WebGPU error: ${s.error}`);
        return s && s.raf === 0 && s.timer === 0 ? s : null;
    }, 'post-wheel settle');
    const wheeledPng = await captureCanvas('wheeled');
    const wheeledPixels = await samplePngPixel(wheeledPng.toString('base64'), samplePoints);
    if (sameRgb(initialPixels.scrollInside, wheeledPixels.scrollInside)) {
        throw new Error(`Scroll viewport did not shift on mouse wheel: ${JSON.stringify({ initialPixels, wheeledPixels })}`);
    }
    if (Math.abs(wheeledPixels.belowClip[0] - bg[0]) > 2 || Math.abs(wheeledPixels.belowClip[1] - bg[1]) > 2 || Math.abs(wheeledPixels.belowClip[2] - bg[2]) > 2) {
        throw new Error(`Wheel-scrolled content leaked past clip bounds: ${JSON.stringify(wheeledPixels)}`);
    }

    const beforeEntry = (await getState()).submissions;
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 240, y: 38, button: 'none' });
    await until(async () => (await evaluate('gooBrowser.canvas.style.cursor')) === 'text', 'text entry cursor');
    await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: 240, y: 38, button: 'left', clickCount: 1 });
    await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 240, y: 38, button: 'left', clickCount: 1 });
    await until(async () => (await getState()).submissions > beforeEntry && (await evaluate('document.activeElement === gooBrowser.ime')), 'text entry focus and IME activation');
    const focusedEntryPng = await captureCanvas('entry-focused');

    const beforeType = (await getState()).submissions;
    await call('Input.insertText', { text: 'Goo!' });
    await until(async () => (await getState()).submissions > beforeType, 'text insert redraw');
    const beforeBackspace = (await getState()).submissions;
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
    await until(async () => (await getState()).submissions > beforeBackspace, 'backspace redraw');
    await pause(100);
    const typedPng = await captureCanvas('typed');
    if (focusedEntryPng.equals(typedPng)) {
        throw new Error('Canvas image did not change after typing into TextEntry');
    }

    for (let click = 0; click < 3; click++) {
        const before = (await getState()).submissions;
        await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 118, y: 92, button: 'none' });
        await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: 118, y: 92, button: 'left', clickCount: 1 });
        await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 118, y: 92, button: 'left', clickCount: 1 });
        await until(async () => (await getState()).submissions > before, `click ${click + 1} redraw`);
        await pause(100);
    }

    await until(async () => {
        const s = await getState();
        if (s?.error) throw new Error(`Post-click WebGPU error: ${s.error}`);
        return s && s.raf === 0 && s.timer === 0 ? s : null;
    }, 'post-click settle');
    const clicked = await getState();
    const clickedPng = await captureCanvas('clicked');
    if (initialPng.equals(clickedPng)) {
        throw new Error('Canvas image did not change after 3 button clicks');
    }
    const clickedPixels = await samplePngPixel(clickedPng.toString('base64'), samplePoints);
    if (sameRgb(wheeledPixels.scrollInside, clickedPixels.scrollInside) && sameRgb(initialPixels.scrollInside, clickedPixels.scrollInside)) {
        throw new Error(`Clipped scroll viewport did not shift on click: ${JSON.stringify({ initialPixels, wheeledPixels, clickedPixels })}`);
    }
    if (Math.abs(clickedPixels.belowClip[0] - bg[0]) > 2 || Math.abs(clickedPixels.belowClip[1] - bg[1]) > 2 || Math.abs(clickedPixels.belowClip[2] - bg[2]) > 2) {
        throw new Error(`Scrolled content leaked past clip bounds: ${JSON.stringify(clickedPixels)}`);
    }

    await pause(700);
    const finalIdle = await getState();
    if (finalIdle.error || finalIdle.frames !== clicked.frames || finalIdle.raf !== 0 || finalIdle.timer !== 0
        || finalIdle.renderInteropCalls !== finalIdle.submissions) {
        throw new Error(`Post-click idle or interop failed: ${JSON.stringify({ clicked, finalIdle })}`);
    }

    const beforeHidpi = finalIdle.submissions;
    await call('Emulation.setDeviceMetricsOverride', { width: 680, height: 500, deviceScaleFactor: 2, mobile: false });
    await until(async () => {
        const s = await getState();
        if (s?.error) throw new Error(`HiDPI WebGPU error: ${s.error}`);
        return s && s.submissions > beforeHidpi && s.width === 1360 && s.height === 1000 ? s : null;
    }, 'HiDPI 2x resize redraw');
    await pause(200);
    const hidpi = await getState();
    if (hidpi.error) throw new Error(`HiDPI WebGPU error: ${hidpi.error}`);

    const summary = {
        title,
        adapter: initial.adapter, initial, idle, clicked, finalIdle, hidpi,
        initialPixels, wheeledPixels, clickedPixels,
        initialBytes: initialPng.length, wheeledBytes: wheeledPng.length,
        typedBytes: typedPng.length, clickedBytes: clickedPng.length
    };
    fs.writeFileSync(path.join(output, 'result.json'), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary));
} catch (error) {
    fs.writeFileSync(path.join(output, 'failure.json'), JSON.stringify({ error: String(error), events }, null, 2));
    throw error;
} finally {
    socket?.close();
    try { process.kill(-browser.pid, 'SIGTERM'); } catch { }
    await new Promise(resolve => browser.exitCode !== null ? resolve() : browser.once('exit', resolve));
    fs.writeFileSync(path.join(output, 'chromium.log'), stderr);
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(run, { recursive: true, force: true });
}
