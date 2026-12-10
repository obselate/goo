import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

if (!process.env.WAYLAND_DISPLAY || process.env.WAYLAND_DISPLAY === 'wayland-0') {
    throw new Error('Run this verifier inside a private headless Wayland compositor');
}

const args = process.argv.slice(2);
const allowSoftware = args.includes('--allow-software-webgpu');
const positional = args.filter(arg => !arg.startsWith('--'));
if (positional.length < 3) {
    throw new Error('Usage: node verify.mjs <bundleDir> <runDir> <outputDir> [--allow-software-webgpu]');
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
    '--enable-unsafe-webgpu',
    '--enable-features=Vulkan',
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
    await call('Emulation.setDeviceMetricsOverride', { width: 640, height: 420, deviceScaleFactor: 1, mobile: false });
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

    await pause(700);
    const idle = await getState();
    if (initial.error || idle.error || idle.frames !== initial.frames || idle.raf !== 0 || idle.timer !== 0) {
        throw new Error(`Idle convergence failed: ${JSON.stringify({ initial, idle })}`);
    }

    if (!allowSoftware && initial.adapter?.isFallbackAdapter === true) {
        throw new Error(`Fallback WebGPU adapter detected: ${JSON.stringify(initial.adapter)}`);
    }

    for (let click = 0; click < 3; click++) {
        const before = (await getState()).submissions;
        await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 120, y: 108, button: 'none' });
        await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: 120, y: 108, button: 'left', clickCount: 1 });
        await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 120, y: 108, button: 'left', clickCount: 1 });
        await until(async () => (await getState()).submissions > before, `click ${click + 1} redraw`);
        await pause(100);
    }

    const clicked = await getState();
    const clickedPng = await captureCanvas('clicked');
    if (initialPng.equals(clickedPng)) {
        throw new Error('Canvas image did not change after 3 button clicks');
    }

    await pause(700);
    const finalIdle = await getState();
    if (finalIdle.error || finalIdle.frames !== clicked.frames || finalIdle.raf !== 0 || finalIdle.timer !== 0
        || finalIdle.renderInteropCalls !== finalIdle.submissions) {
        throw new Error(`Post-click idle or interop failed: ${JSON.stringify({ clicked, finalIdle })}`);
    }

    const summary = { adapter: initial.adapter, initial, idle, clicked, finalIdle, initialBytes: initialPng.length, clickedBytes: clickedPng.length };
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
