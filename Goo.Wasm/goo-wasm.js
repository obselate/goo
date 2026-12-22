const CSS_CURSORS = [
    'default', 'pointer', 'text', 'crosshair', 'move', 'not-allowed', 'wait', 'progress',
    'ew-resize', 'ns-resize', 'nwse-resize', 'nesw-resize',
    'nw-resize', 'n-resize', 'ne-resize', 'e-resize',
    'se-resize', 's-resize', 'sw-resize', 'w-resize'
];

const DOM_BUTTON_TO_GOO = [1, 3, 2, 4, 5];

const CODE_TO_KEY = {
    Space: 1, Quote: 2, Comma: 3, Minus: 4, Period: 5, Slash: 6,
    Digit0: 7, Digit1: 8, Digit2: 9, Digit3: 10, Digit4: 11,
    Digit5: 12, Digit6: 13, Digit7: 14, Digit8: 15, Digit9: 16,
    Semicolon: 17, Equal: 18,
    KeyA: 19, KeyB: 20, KeyC: 21, KeyD: 22, KeyE: 23, KeyF: 24, KeyG: 25,
    KeyH: 26, KeyI: 27, KeyJ: 28, KeyK: 29, KeyL: 30, KeyM: 31, KeyN: 32,
    KeyO: 33, KeyP: 34, KeyQ: 35, KeyR: 36, KeyS: 37, KeyT: 38, KeyU: 39,
    KeyV: 40, KeyW: 41, KeyX: 42, KeyY: 43, KeyZ: 44,
    BracketLeft: 45, Backslash: 46, BracketRight: 47, Backquote: 48,
    IntlBackslash: 49, IntlRo: 50,
    Escape: 51, Enter: 52, Tab: 53, Backspace: 54, Insert: 55, Delete: 56,
    ArrowRight: 57, ArrowLeft: 58, ArrowDown: 59, ArrowUp: 60,
    PageUp: 61, PageDown: 62, Home: 63, End: 64,
    CapsLock: 65, ScrollLock: 66, NumLock: 67, PrintScreen: 68, Pause: 69,
    F1: 70, F2: 71, F3: 72, F4: 73, F5: 74, F6: 75, F7: 76, F8: 77,
    F9: 78, F10: 79, F11: 80, F12: 81, F13: 82, F14: 83, F15: 84, F16: 85,
    F17: 86, F18: 87, F19: 88, F20: 89, F21: 90, F22: 91, F23: 92, F24: 93, F25: 94,
    Numpad0: 95, Numpad1: 96, Numpad2: 97, Numpad3: 98, Numpad4: 99,
    Numpad5: 100, Numpad6: 101, Numpad7: 102, Numpad8: 103, Numpad9: 104,
    NumpadDecimal: 105, NumpadDivide: 106, NumpadMultiply: 107,
    NumpadSubtract: 108, NumpadAdd: 109, NumpadEnter: 110, NumpadEqual: 111,
    ShiftLeft: 112, ControlLeft: 113, AltLeft: 114, MetaLeft: 115, OSLeft: 115,
    ShiftRight: 116, ControlRight: 117, AltRight: 118, MetaRight: 119, OSRight: 119,
    ContextMenu: 120,
    BrowserBack: 121, BrowserForward: 122, BrowserRefresh: 123, BrowserSearch: 124,
    MediaPlayPause: 125, MediaPlay: 126, MediaPause: 127, MediaStop: 128,
    MediaTrackNext: 129, MediaTrackPrevious: 130, MediaRewind: 131, MediaFastForward: 132,
    Select: 133
};

const FALLBACK_KEY_TO_GOO = {
    ' ': 1, "'": 2, ',': 3, '-': 4, '.': 5, '/': 6,
    ';': 17, '=': 18, '[': 45, '\\': 46, ']': 47, '`': 48,
    Escape: 51, Enter: 52, Tab: 53, Backspace: 54, Insert: 55, Delete: 56,
    ArrowRight: 57, ArrowLeft: 58, ArrowDown: 59, ArrowUp: 60,
    PageUp: 61, PageDown: 62, Home: 63, End: 64,
    CapsLock: 65, ScrollLock: 66, NumLock: 67, PrintScreen: 68, Pause: 69,
    Shift: 112, Control: 113, Alt: 114, Meta: 115, ContextMenu: 120,
    BrowserBack: 121, BrowserForward: 122, BrowserRefresh: 123, BrowserSearch: 124,
    MediaPlayPause: 125, MediaPlay: 126, MediaPause: 127, MediaStop: 128,
    MediaTrackNext: 129, MediaTrackPrevious: 130, MediaRewind: 131, MediaFastForward: 132,
    Select: 133
};

const PREVENT_DEFAULT_KEYS = new Set([
    51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 110
]);

function mapKeyCode(event) {
    if (event.code && CODE_TO_KEY[event.code]) return CODE_TO_KEY[event.code];
    const key = event.key;
    if (!key) return 0;
    if (FALLBACK_KEY_TO_GOO[key]) return FALLBACK_KEY_TO_GOO[key];
    if (key.length === 1) {
        const upper = key.toUpperCase();
        const ch = upper.charCodeAt(0);
        if (ch >= 65 && ch <= 90) return 19 + (ch - 65);
        if (ch >= 48 && ch <= 57) return 7 + (ch - 48);
    }
    if (key.startsWith('F') && key.length <= 3) {
        const n = Number(key.slice(1));
        if (Number.isInteger(n) && n >= 1 && n <= 25) return 69 + n;
    }
    return 0;
}

function modifierBits(event) {
    return (event.altKey ? 1 : 0)
        | (event.shiftKey ? 2 : 0)
        | (event.ctrlKey ? 4 : 0)
        | (event.metaKey ? 8 : 0);
}

function packSpatialMeta(op, device, button, modifiers, slotOrPrecision, pressure = 0) {
    const pByte = Math.round(Math.min(1, Math.max(0, pressure)) * 255) & 255;
    return (op & 15)
        | ((device & 3) << 4)
        | ((button & 7) << 6)
        | ((modifiers & 15) << 9)
        | ((slotOrPrecision & 1023) << 13)
        | (pByte << 23);
}

function packTextKind(kind, a = 0) {
    return (kind & 15) | (a << 4);
}

export function createBrowserImports(getMemory) {
    const hosts = new Map();
    let nextHost = 1;
    return {
        async initialize(canvasId, shaders, frame, resize, spatial, text) {
            const canvas = document.getElementById(canvasId);
            if (!(canvas instanceof HTMLCanvasElement)) throw new Error(`Canvas not found: ${canvasId}`);

            let mode = 'webgpu';
            let adapter = null;
            let device = null;
            let context = null;
            let format = null;
            let pipelines = null;
            let sampledImageLayout = null;
            let atlasLayout = null;
            let scissorLayout = null;
            let batchedPrimitiveLayout = null;
            let primitiveOnlyLayout = null;
            let strokeLayout = null;
            let textInstanceLayout = null;
            let effectDataLayout = null;
            let effectPipelineLayout = null;
            let shaderEffectVertModule = null;
            let premulBlend = null;
            let linearSampler = null;
            let nearestSampler = null;
            let fallbackTexture = null;
            let sampledFallbackGroup = null;
            let transparentFallbackTexture = null;
            let transparentFallbackGroup = null;
            let ctx2d = null;

            if (!globalThis.GOO_FORCE_2D && typeof navigator !== 'undefined' && navigator.gpu) {
                try {
                    adapter = await navigator.gpu.requestAdapter();
                    if (adapter) {
                        device = await adapter.requestDevice();
                        context = canvas.getContext('webgpu');
                    }
                } catch {
                    device?.destroy();
                    adapter = null;
                    device = null;
                    context = null;
                }
            }

            if (adapter && device && context) {
                format = navigator.gpu.getPreferredCanvasFormat();
                device.pushErrorScope('validation');

                sampledImageLayout = device.createBindGroupLayout({ entries: [
                    { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
                    { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } }
                ] });
                atlasLayout = device.createBindGroupLayout({ entries: [
                    { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'sint' } }
                ] });
                scissorLayout = device.createBindGroupLayout({ entries: [
                    { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage', minBindingSize: 16 } },
                    { binding: 1, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage', minBindingSize: 16 } }
                ] });
                batchedPrimitiveLayout = device.createBindGroupLayout({ entries: [
                    { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage', minBindingSize: 128 } },
                    { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage', minBindingSize: 32 } },
                    { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage', minBindingSize: 4 } },
                    { binding: 3, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: 32 } }
                ] });
                primitiveOnlyLayout = device.createBindGroupLayout({ entries: [
                    { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage', minBindingSize: 128 } }
                ] });
                strokeLayout = device.createBindGroupLayout({ entries: [
                    { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage', minBindingSize: 16 } }
                ] });
                textInstanceLayout = device.createBindGroupLayout({ entries: [
                    { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage', minBindingSize: 128 } },
                    { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: 48 } }
                ] });
                effectDataLayout = device.createBindGroupLayout({ entries: [
                    { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage', minBindingSize: 4 } },
                    { binding: 1, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: 128 } }
                ] });

                const batchedLayout = device.createPipelineLayout({
                    bindGroupLayouts: [sampledImageLayout, scissorLayout, batchedPrimitiveLayout, strokeLayout]
                });
                const textLayout = device.createPipelineLayout({
                    bindGroupLayouts: [atlasLayout, scissorLayout, textInstanceLayout]
                });
                const blendLayout = device.createPipelineLayout({
                    bindGroupLayouts: [sampledImageLayout, sampledImageLayout, primitiveOnlyLayout, scissorLayout]
                });
                effectPipelineLayout = device.createPipelineLayout({
                    bindGroupLayouts: [sampledImageLayout, sampledImageLayout, effectDataLayout, primitiveOnlyLayout]
                });

                const modules = shaders.map(code => device.createShaderModule({ code }));
                shaderEffectVertModule = modules[12];
                for (const shader of modules) {
                    const info = await shader.getCompilationInfo();
                    const errors = info.messages.filter(message => message.type === 'error');
                    if (errors.length) {
                        device.destroy();
                        throw new Error(errors.map(message => `${message.lineNum}:${message.linePos}: ${message.message}`).join('\n'));
                    }
                }

                const blend = {
                    color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
                    alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }
                };
                premulBlend = blend;
                pipelines = await Promise.all([
                    device.createRenderPipelineAsync({
                        layout: batchedLayout,
                        vertex: { module: modules[0], entryPoint: 'main' },
                        fragment: { module: modules[1], entryPoint: 'main', targets: [{ format, blend }] },
                        primitive: { topology: 'triangle-strip' }
                    }),
                    device.createRenderPipelineAsync({
                        layout: batchedLayout,
                        vertex: { module: modules[0], entryPoint: 'main' },
                        fragment: { module: modules[2], entryPoint: 'main', targets: [{ format, blend }] },
                        primitive: { topology: 'triangle-strip' }
                    }),
                    device.createRenderPipelineAsync({
                        layout: batchedLayout,
                        vertex: { module: modules[3], entryPoint: 'main' },
                        fragment: { module: modules[4], entryPoint: 'main', targets: [{ format, blend }] },
                        primitive: { topology: 'triangle-strip' }
                    }),
                    device.createRenderPipelineAsync({
                        layout: batchedLayout,
                        vertex: { module: modules[3], entryPoint: 'main' },
                        fragment: { module: modules[5], entryPoint: 'main', targets: [{ format, blend }] },
                        primitive: { topology: 'triangle-strip' }
                    }),
                    device.createRenderPipelineAsync({
                        layout: textLayout,
                        vertex: { module: modules[8], entryPoint: 'main' },
                        fragment: { module: modules[9], entryPoint: 'main', targets: [{ format, blend }] },
                        primitive: { topology: 'triangle-list' }
                    }),
                    device.createRenderPipelineAsync({
                        layout: textLayout,
                        vertex: { module: modules[8], entryPoint: 'main' },
                        fragment: { module: modules[10], entryPoint: 'main', targets: [{ format, blend }] },
                        primitive: { topology: 'triangle-list' }
                    }),
                    device.createRenderPipelineAsync({
                        layout: textLayout,
                        vertex: { module: modules[8], entryPoint: 'main' },
                        fragment: { module: modules[11], entryPoint: 'main', targets: [{ format, blend }] },
                        primitive: { topology: 'triangle-list' }
                    }),
                    device.createRenderPipelineAsync({
                        layout: blendLayout,
                        vertex: { module: modules[6], entryPoint: 'main' },
                        fragment: { module: modules[7], entryPoint: 'main', targets: [{ format, blend }] },
                        primitive: { topology: 'triangle-strip' }
                    }),
                    device.createRenderPipelineAsync({
                        layout: blendLayout,
                        vertex: { module: modules[6], entryPoint: 'main' },
                        fragment: { module: modules[7], entryPoint: 'main', targets: [{ format }] },
                        primitive: { topology: 'triangle-strip' }
                    })
                ]);

                linearSampler = device.createSampler({
                    magFilter: 'linear', minFilter: 'linear',
                    addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge'
                });
                nearestSampler = device.createSampler({
                    magFilter: 'nearest', minFilter: 'nearest',
                    addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge'
                });
                fallbackTexture = device.createTexture({
                    size: [1, 1], format: 'rgba8unorm',
                    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
                });
                device.queue.writeTexture({ texture: fallbackTexture }, new Uint8Array([255, 255, 255, 255]), {}, [1, 1]);
                sampledFallbackGroup = device.createBindGroup({
                    layout: sampledImageLayout,
                    entries: [
                        { binding: 0, resource: fallbackTexture.createView() },
                        { binding: 1, resource: linearSampler }
                    ]
                });
                transparentFallbackTexture = device.createTexture({
                    size: [1, 1], format: 'rgba8unorm',
                    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
                });
                device.queue.writeTexture({ texture: transparentFallbackTexture }, new Uint8Array([0, 0, 0, 0]), {}, [1, 1]);
                transparentFallbackGroup = device.createBindGroup({
                    layout: sampledImageLayout,
                    entries: [
                        { binding: 0, resource: transparentFallbackTexture.createView() },
                        { binding: 1, resource: linearSampler }
                    ]
                });

                const validation = await device.popErrorScope();
                if (validation) { device.destroy(); throw new Error(validation.message); }
            } else {
                mode = '2d';
                ctx2d = canvas.getContext('2d');
                if (!ctx2d) throw new Error('Neither WebGPU nor 2D canvas is available');
            }

            if (canvas.tabIndex < 0) canvas.tabIndex = 0;
            if (!canvas.style.outline) canvas.style.outline = 'none';
            if (!canvas.style.touchAction) canvas.style.touchAction = 'none';

            const ime = document.createElement('textarea');
            ime.autocapitalize = 'off';
            ime.autocomplete = 'off';
            ime.setAttribute('autocorrect', 'off');
            ime.spellcheck = false;
            ime.tabIndex = -1;
            ime.setAttribute('aria-hidden', 'true');
            ime.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;padding:0;border:0;opacity:0;pointer-events:none;z-index:-1;overflow:hidden;resize:none;white-space:pre;';
            (canvas.parentElement ?? document.body).appendChild(ime);

            const isApple = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
            const id = nextHost++;
            const state = {
                mode, canvas, ime, ctx2d, imageData: null,
                device: device ?? { queue: { onSubmittedWorkDone: () => Promise.resolve() } },
                hasGpuDevice: Boolean(device),
                context, format, pipelines,
                sampledImageLayout, atlasLayout, scissorLayout,
                batchedPrimitiveLayout, primitiveOnlyLayout, strokeLayout, textInstanceLayout,
                effectDataLayout, effectPipelineLayout, shaderEffectVertModule, premulBlend,
                linearSampler, nearestSampler, fallbackTexture, sampledFallbackGroup,
                transparentFallbackTexture, transparentFallbackGroup,
                effectPipelines: new Map(),
                atlases: new Map(),
                images: new Map(),
                layerPool: new Map(),
                primitives: null, primitivesCap: 0,
                transforms: null, transformsCap: 0,
                orders: null, ordersCap: 0,
                passConsts: null, passConstsCap: 0,
                scissors: null, scissorsCap: 0,
                paths: null, pathsCap: 0,
                strokes: null, strokesCap: 0,
                textRecords: null, textRecordsCap: 0,
                textParams: null, textParamsCap: 0,
                effectData: null, effectDataCap: 0,
                effectParams: null, effectParamsCap: 0,
                scissorGroup: null, batchedGroup: null, primitiveOnlyGroup: null, strokeGroup: null, textGroup: null, effectDataGroup: null,
                frame, spatial, text, raf: 0, timer: 0, deadline: Infinity,
                frames: 0, submissions: 0, renderInteropCalls: 0, scheduled: 0,
                primitiveCount: 0, drawCalls: 0, error: null,
                isApple,
                focused: false,
                focusCheckQueued: false,
                textInputActive: false,
                composing: false,
                physicalCtrl: false,
                pinching: false,
                pinchTimer: 0,
                pinchX: 0,
                pinchY: 0,
                pendingPasteKey: false,
                clipboardText: '',
                pointerSlots: new Map(),
                nextPointerSlot: 2,
                adapter: adapter ? {
                    vendor: adapter.info?.vendor ?? '', architecture: adapter.info?.architecture ?? '',
                    device: adapter.info?.device ?? '', description: adapter.info?.description ?? '',
                    isFallbackAdapter: adapter.info?.isFallbackAdapter ?? adapter.isFallbackAdapter ?? false
                } : {
                    vendor: 'goo', architecture: 'software-2d',
                    device: 'CanvasRenderingContext2D', description: 'Goo SoftwareWindowTarget',
                    isFallbackAdapter: true
                },
                disposed: false
            };
            hosts.set(id, state);

            const fail = error => {
                state.error = String(error.message ?? error);
                cancel(state);
                spatial(packSpatialMeta(13, 0, 0, 0, 0), 0, 0);
                console.error('Goo WebGPU:', state.error);
            };
            if (device) {
                device.addEventListener('uncapturederror', event => fail(event.error));
                device.lost.then(info => { if (!state.disposed) fail(new Error(`WebGPU device lost: ${info.reason}: ${info.message}`)); });
            }

            const measure = () => {
                const rect = canvas.getBoundingClientRect();
                const dpr = typeof devicePixelRatio === 'number' && devicePixelRatio > 0 ? devicePixelRatio : 1;
                const width = Math.max(0, Math.round(rect.width || canvas.clientWidth || 640));
                const height = Math.max(0, Math.round(rect.height || canvas.clientHeight || 480));
                const pixelWidth = Math.max(1, Math.round(width * dpr));
                const pixelHeight = Math.max(1, Math.round(height * dpr));
                const maxDim = device ? device.limits.maxTextureDimension2D : 16384;
                if (pixelWidth > maxDim || pixelHeight > maxDim) {
                    fail(new Error('The canvas exceeds the device size limit'));
                    return;
                }
                const resized = canvas.width !== pixelWidth || canvas.height !== pixelHeight || !state.surfaceConfigured;
                if (resized) {
                    canvas.width = pixelWidth;
                    canvas.height = pixelHeight;
                    if (mode === 'webgpu') {
                        context.configure({
                            device, format,
                            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
                            alphaMode: 'premultiplied'
                        });
                    }
                    state.surfaceConfigured = true;
                }
                if (resized || state.lastLogicalW !== width || state.lastLogicalH !== height || state.lastDpr !== dpr) {
                    state.lastLogicalW = width;
                    state.lastLogicalH = height;
                    state.lastDpr = dpr;
                    resize(width, height, dpr);
                }
            };
            const watchDpr = () => {
                if (typeof matchMedia !== 'function') return;
                state.dprQuery?.removeEventListener('change', state.dprListener);
                const dpr = typeof devicePixelRatio === 'number' && devicePixelRatio > 0 ? devicePixelRatio : 1;
                state.dprQuery = matchMedia(`(resolution: ${dpr}dppx)`);
                state.dprQuery?.addEventListener?.('change', state.dprListener, { once: true });
            };
            state.dprListener = () => {
                measure();
                watchDpr();
            };
            state.onWindowResize = () => measure();
            if (typeof ResizeObserver === 'function') {
                state.observer = new ResizeObserver(measure);
                state.observer.observe(canvas);
            } else {
                window.addEventListener('resize', state.onWindowResize);
            }
            watchDpr();

            const safeMatch = query => (typeof matchMedia === 'function' ? matchMedia(query) : null);
            const darkQuery = safeMatch('(prefers-color-scheme: dark)');
            const lightQuery = safeMatch('(prefers-color-scheme: light)');
            const motionQuery = safeMatch('(prefers-reduced-motion: reduce)');
            const contrastQuery = safeMatch('(prefers-contrast: more)');
            state.prefQueries = [darkQuery, lightQuery, motionQuery, contrastQuery].filter(Boolean);
            state.emitPreferences = () => {
                const theme = darkQuery?.matches ? 2 : (lightQuery?.matches ? 1 : 0);
                const rm = !motionQuery || motionQuery.media === 'not all' ? 0 : (motionQuery.matches ? 2 : 1);
                const hc = !contrastQuery || contrastQuery.media === 'not all' ? 0 : (contrastQuery.matches ? 2 : 1);
                const locales = (navigator.languages && navigator.languages.length ? navigator.languages : (navigator.language ? [navigator.language] : [])).join('\n');
                text(packTextKind(3, theme | (rm << 4) | (hc << 8)), locales, isApple ? 1 : 0);
            };
            for (const q of state.prefQueries) q.addEventListener?.('change', state.emitPreferences);
            window.addEventListener('languagechange', state.emitPreferences);

            state.visibility = () => spatial(packSpatialMeta(13, 0, 0, 0, 0), document.hidden ? 0 : 1, 0);
            document.addEventListener('visibilitychange', state.visibility);

            const updateFocus = () => {
                if (state.disposed) return;
                const active = document.activeElement;
                const nowFocused = document.hasFocus() && (active === canvas || active === ime);
                if (nowFocused !== state.focused) {
                    state.focused = nowFocused;
                    if (!nowFocused) state.physicalCtrl = false;
                    spatial(packSpatialMeta(12, 0, 0, 0, 0), nowFocused ? 1 : 0, 0);
                }
            };
            state.onFocus = () => updateFocus();
            state.onBlur = () => {
                if (state.focusCheckQueued) return;
                state.focusCheckQueued = true;
                queueMicrotask(() => {
                    state.focusCheckQueued = false;
                    updateFocus();
                });
            };
            state.onWindowBlur = () => {
                state.physicalCtrl = false;
                if (state.focused) {
                    state.focused = false;
                    spatial(packSpatialMeta(12, 0, 0, 0, 0), 0, 0);
                }
            };
            canvas.addEventListener('focus', state.onFocus);
            canvas.addEventListener('blur', state.onBlur);
            ime.addEventListener('focus', state.onFocus);
            ime.addEventListener('blur', state.onBlur);
            window.addEventListener('focus', state.onFocus);
            window.addEventListener('blur', state.onWindowBlur);

            const slotForPointer = (pointerId, deviceKind, create) => {
                if (deviceKind === 0) return 1;
                let slot = state.pointerSlots.get(pointerId);
                if (slot !== undefined) return slot;
                if (!create) return 1;
                slot = state.nextPointerSlot++;
                if (state.nextPointerSlot > 1023) state.nextPointerSlot = 2;
                state.pointerSlots.set(pointerId, slot);
                return slot;
            };

            state.contextMenu = event => event.preventDefault();
            canvas.addEventListener('contextmenu', state.contextMenu);

            state.pointer = event => {
                const deviceKind = event.pointerType === 'touch' ? 1 : (event.pointerType === 'pen' ? 2 : 0);
                const rect = canvas.getBoundingClientRect();
                const x = event.clientX - rect.left;
                const y = event.clientY - rect.top;
                const mods = modifierBits(event);
                if (event.type === 'pointerleave') {
                    if (deviceKind !== 1 && event.buttons === 0) {
                        spatial(packSpatialMeta(4, deviceKind, 0, mods, 0), x, y);
                    }
                    return;
                }
                const ops = { pointermove: 0, pointerdown: 1, pointerup: 2, pointercancel: 3 };
                const op = ops[event.type];
                let button = 0;
                if (op === 1 || op === 2) {
                    if (event.button < 0 || event.button >= DOM_BUTTON_TO_GOO.length) return;
                    button = DOM_BUTTON_TO_GOO[event.button];
                }
                const slot = slotForPointer(event.pointerId, deviceKind, op === 1 || (op === 0 && deviceKind === 2));
                const pressure = (op === 2 || op === 3) ? 0
                    : (op === 1 || event.buttons !== 0) ? (event.pressure > 0 ? event.pressure : (deviceKind === 0 ? 1.0 : 0.5))
                    : 0;
                if (op === 1) {
                    try { canvas.setPointerCapture(event.pointerId); } catch { }
                }
                spatial(packSpatialMeta(op, deviceKind, button, mods, slot, pressure), x, y);
                if (op === 1) {
                    if (!state.textInputActive && document.activeElement !== canvas) {
                        canvas.focus({ preventScroll: true });
                    }
                    event.preventDefault();
                } else if (op === 2 || op === 3) {
                    if (deviceKind !== 0) state.pointerSlots.delete(event.pointerId);
                }
            };
            for (const kind of ['pointermove', 'pointerdown', 'pointerup', 'pointercancel', 'pointerleave']) {
                canvas.addEventListener(kind, state.pointer);
            }

            state.wheel = event => {
                event.preventDefault();
                const rect = canvas.getBoundingClientRect();
                const x = event.clientX - rect.left;
                const y = event.clientY - rect.top;
                const mods = modifierBits(event);
                if (event.ctrlKey && !state.physicalCtrl && event.deltaMode === 0) {
                    const scale = Math.exp(-event.deltaY * 0.01);
                    state.pinchX = x;
                    state.pinchY = y;
                    spatial(packSpatialMeta(5, 0, 0, 0, 0), x, y);
                    if (!state.pinching) {
                        state.pinching = true;
                        spatial(packSpatialMeta(7, 0, 0, mods, 0), 1.0, 0);
                    }
                    spatial(packSpatialMeta(8, 0, 0, mods, 0), scale, 0);
                    if (state.pinchTimer) clearTimeout(state.pinchTimer);
                    state.pinchTimer = setTimeout(() => {
                        state.pinchTimer = 0;
                        if (state.pinching && !state.disposed) {
                            state.pinching = false;
                            spatial(packSpatialMeta(5, 0, 0, 0, 0), state.pinchX, state.pinchY);
                            spatial(packSpatialMeta(9, 0, 0, 0, 0), 1.0, 0);
                        }
                    }, 160);
                    return;
                }
                let precision = 1;
                let dx = 0;
                let dy = 0;
                if (event.deltaMode === 1) {
                    precision = 2;
                    dx = event.deltaX / 3.0;
                    dy = -event.deltaY / 3.0;
                } else if (event.deltaMode === 2) {
                    precision = 2;
                    dx = event.deltaX * 3.0;
                    dy = -event.deltaY * 3.0;
                } else {
                    const discrete = Number.isInteger(event.deltaX) && Number.isInteger(event.deltaY)
                        && ((Math.abs(event.deltaY) >= 100 && Math.abs(event.deltaY) % 20 === 0)
                            || (Math.abs(event.deltaX) >= 100 && Math.abs(event.deltaX) % 20 === 0))
                        && (typeof event.wheelDeltaY !== 'number' || event.wheelDeltaY === 0 || Math.abs(event.wheelDeltaY) % 120 === 0);
                    if (discrete) {
                        precision = 2;
                        dx = event.deltaX / 100.0;
                        dy = -event.deltaY / 100.0;
                    } else {
                        precision = 1;
                        dx = event.deltaX / 10.0;
                        dy = -event.deltaY / 10.0;
                    }
                }
                spatial(packSpatialMeta(5, 0, 0, 0, 0), x, y);
                spatial(packSpatialMeta(6, 0, 0, mods, precision), dx, dy);
            };
            canvas.addEventListener('wheel', state.wheel, { passive: false });

            state.keyDown = event => {
                if (event.code === 'ControlLeft' || event.code === 'ControlRight') state.physicalCtrl = true;
                if (event.isComposing || event.keyCode === 229) return;
                const keyCode = mapKeyCode(event);
                const mods = modifierBits(event);
                const primary = isApple
                    ? (event.metaKey && !event.ctrlKey && !event.altKey)
                    : (event.ctrlKey && !event.metaKey && !event.altKey);
                if (primary && !event.shiftKey && keyCode === 40) {
                    if (!event.repeat) {
                        state.pendingPasteKey = true;
                        setTimeout(() => {
                            if (state.pendingPasteKey && !state.disposed) {
                                state.pendingPasteKey = false;
                                spatial(packSpatialMeta(10, 0, 0, mods, 0), 40, 0);
                                spatial(packSpatialMeta(11, 0, 0, mods, 0), 40, 0);
                            }
                        }, 0);
                    }
                    return;
                }
                if (!event.repeat && keyCode !== 0) {
                    spatial(packSpatialMeta(10, 0, 0, mods, 0), keyCode, 0);
                }
                if (primary && !event.shiftKey && (keyCode === 21 || keyCode === 42)) return;
                if (PREVENT_DEFAULT_KEYS.has(keyCode) || (keyCode === 1 && !state.textInputActive)
                    || (primary && keyCode !== 81)) {
                    event.preventDefault();
                }
            };
            state.keyUp = event => {
                if (event.code === 'ControlLeft' || event.code === 'ControlRight') state.physicalCtrl = false;
                const keyCode = mapKeyCode(event);
                if (keyCode !== 0) {
                    spatial(packSpatialMeta(11, 0, 0, modifierBits(event), 0), keyCode, 0);
                }
            };
            canvas.addEventListener('keydown', state.keyDown);
            canvas.addEventListener('keyup', state.keyUp);
            ime.addEventListener('keydown', state.keyDown);
            ime.addEventListener('keyup', state.keyUp);

            state.compStart = event => {
                state.composing = true;
                const data = event.data ?? '';
                if (data.length > 0) text(packTextKind(1, data.length), data, 0);
            };
            state.compUpdate = event => {
                state.composing = true;
                const data = event.data ?? '';
                text(packTextKind(1, data.length), data, 0);
            };
            state.compEnd = event => {
                state.composing = false;
                const data = event.data ?? '';
                ime.value = '';
                if (data.length > 0) text(packTextKind(0), data, 0);
                else text(packTextKind(2), '', 0);
            };
            state.imeInput = event => {
                if (state.composing || event.isComposing) return;
                const data = event.data ?? ime.value;
                ime.value = '';
                if (data) text(packTextKind(0), data, 0);
            };
            ime.addEventListener('compositionstart', state.compStart);
            ime.addEventListener('compositionupdate', state.compUpdate);
            ime.addEventListener('compositionend', state.compEnd);
            ime.addEventListener('input', state.imeInput);

            state.onCopyOrCut = event => {
                if (document.activeElement !== canvas && document.activeElement !== ime) return;
                if (state.clipboardText && event.clipboardData) {
                    event.clipboardData.setData('text/plain', state.clipboardText);
                    event.preventDefault();
                }
            };
            state.onPaste = event => {
                if (document.activeElement !== canvas && document.activeElement !== ime) return;
                state.pendingPasteKey = false;
                const pasted = event.clipboardData?.getData('text/plain') ?? '';
                event.preventDefault();
                ime.value = '';
                state.clipboardText = pasted;
                text(packTextKind(4), pasted, 0);
            };
            document.addEventListener('copy', state.onCopyOrCut);
            document.addEventListener('cut', state.onCopyOrCut);
            document.addEventListener('paste', state.onPaste);

            measure();
            globalThis.gooBrowser = state;
            return id;
        },
        schedule(id, delaySeconds) {
            const state = hosts.get(id);
            if (!state || state.disposed || state.error) return;
            if (!Number.isFinite(delaySeconds) || document.hidden) { cancel(state); return; }
            const deadline = performance.now() + Math.max(0, delaySeconds * 1000);
            if ((state.raf || state.timer) && deadline >= state.deadline) return;
            cancel(state);
            state.deadline = deadline;
            const request = () => {
                state.timer = 0;
                state.raf = requestAnimationFrame(timestamp => {
                    state.raf = 0;
                    state.deadline = Infinity;
                    state.frames++;
                    state.frame(timestamp);
                });
                state.scheduled++;
            };
            if (delaySeconds <= 0) request();
            else state.timer = setTimeout(request, delaySeconds * 1000);
        },
        setCursor(id, cursor) {
            const state = hosts.get(id);
            if (!state || state.disposed) return;
            state.canvas.style.cursor = CSS_CURSORS[cursor] ?? 'default';
        },
        setTitle(title) {
            document.title = title ?? '';
        },
        startTextInput(id) {
            const state = hosts.get(id);
            if (!state || state.disposed) return;
            state.textInputActive = true;
            state.ime.value = '';
            state.ime.focus({ preventScroll: true });
        },
        stopTextInput(id) {
            const state = hosts.get(id);
            if (!state || state.disposed) return;
            state.textInputActive = false;
            state.composing = false;
            state.ime.value = '';
            if (document.activeElement === state.ime) {
                state.canvas.focus({ preventScroll: true });
            }
        },
        setImeArea(id, x, y, width, height) {
            const state = hosts.get(id);
            if (!state || state.disposed) return;
            const rect = state.canvas.getBoundingClientRect();
            state.ime.style.left = `${rect.left + x}px`;
            state.ime.style.top = `${rect.top + y}px`;
            state.ime.style.width = `${Math.max(1, width)}px`;
            state.ime.style.height = `${Math.max(1, height)}px`;
        },
        syncPreferences(id) {
            const state = hosts.get(id);
            if (!state || state.disposed) return;
            state.emitPreferences();
        },
        setClipboardCache(id, value, writeSystem) {
            const state = hosts.get(id);
            if (!state || state.disposed) return;
            state.clipboardText = value ?? '';
            if (writeSystem && navigator.clipboard?.writeText) {
                navigator.clipboard.writeText(state.clipboardText).catch(() => {});
            }
        },
        async readSystemClipboard(id) {
            const state = hosts.get(id);
            if (!state || state.disposed) return null;
            if (!navigator.clipboard?.readText) return null;
            try {
                const value = await navigator.clipboard.readText();
                state.clipboardText = value;
                return value;
            } catch {
                return null;
            }
        },
        async writeSystemClipboard(value) {
            if (!navigator.clipboard?.writeText) return false;
            try {
                await navigator.clipboard.writeText(value ?? '');
                return true;
            } catch {
                return false;
            }
        },
        openUri(url) {
            try {
                return Boolean(globalThis.open?.(url, '_blank', 'noopener,noreferrer'));
            } catch {
                return false;
            }
        },
        pickFiles(accept, multiple) {
            return new Promise((resolve) => {
                if (!globalThis.document?.createElement) { resolve(''); return; }
                const input = document.createElement('input');
                input.type = 'file';
                if (accept) input.accept = accept;
                input.multiple = Boolean(multiple);
                input.style.display = 'none';
                let settled = false;
                const finish = (value) => {
                    if (settled) return;
                    settled = true;
                    input.remove();
                    resolve(value);
                };
                input.addEventListener('cancel', () => finish(''), { once: true });
                input.addEventListener('change', async () => {
                    try {
                        const files = Array.from(input.files ?? []);
                        if (files.length === 0) { finish(''); return; }
                        const lines = [];
                        for (const file of files) {
                            const bytes = new Uint8Array(await file.arrayBuffer());
                            let binary = '';
                            for (let i = 0; i < bytes.length; i += 0x8000) {
                                binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
                            }
                            const safeName = (file.name || 'file').replace(/[\t\r\n]/g, ' ');
                            lines.push(`${safeName}\t${btoa(binary)}`);
                        }
                        finish(lines.join('\n'));
                    } catch {
                        finish('');
                    }
                }, { once: true });
                document.body?.appendChild(input);
                input.click();
            });
        },
        saveFile(name, base64) {
            try {
                if (!globalThis.document?.createElement || !globalThis.URL?.createObjectURL) return false;
                const binary = atob(base64 || '');
                const bytes = new Uint8Array(binary.length);
                for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
                const blob = new Blob([bytes], { type: 'application/octet-stream' });
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = name || 'download';
                link.style.display = 'none';
                document.body?.appendChild(link);
                link.click();
                link.remove();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
                return true;
            } catch {
                return false;
            }
        },
        isSoftware(id) {
            return hosts.get(id)?.mode === '2d';
        },
        present2d(id, ptr, dx, dy, dw, dh) {
            const state = hosts.get(id);
            if (!state || state.disposed) throw new Error('The browser host is disposed');
            if (state.error) throw new Error(state.error);
            if (dw <= 0 || dh <= 0) return;
            let img = state.imageData;
            if (!img || img.width !== dw || img.height !== dh) {
                img = state.ctx2d.createImageData(dw, dh);
                state.imageData = img;
            }
            img.data.set(new Uint8Array(getMemory(), ptr >>> 0, dw * dh * 4));
            state.ctx2d.putImageData(img, dx, dy);
            state.submissions++;
            state.renderInteropCalls++;
        },
        registerEffect(id, pipelineId, wgsl, replacesBackdrop) {
            const state = hosts.get(id);
            if (!state || state.disposed || !state.hasGpuDevice) return;
            const { device } = state;
            const module = device.createShaderModule({ code: wgsl });
            const target = replacesBackdrop ? { format: state.format } : { format: state.format, blend: state.premulBlend };
            const pipeline = device.createRenderPipeline({
                layout: state.effectPipelineLayout,
                vertex: { module: state.shaderEffectVertModule, entryPoint: 'main' },
                fragment: { module, entryPoint: 'main', targets: [target] },
                primitive: { topology: 'triangle-strip' }
            });
            state.effectPipelines.set(pipelineId, pipeline);
        },
        submit(id, packetPointer) {
            const state = hosts.get(id);
            if (!state || state.disposed) throw new Error('The WebGPU host is disposed');
            if (state.error) throw new Error(state.error);
            const { device } = state;
            const memory = getMemory();
            const header = new Uint32Array(memory, packetPointer, 32);
            const primitivePtr = header[0], primitiveCount = header[1];
            const transformPtr = header[2], transformCount = header[3];
            const orderPtr = header[4], orderCount = header[5];
            const passConstPtr = header[6], passConstCount = header[7];
            const scissorPtr = header[8], scissorWordCount = header[9];
            const pathPtr = header[10], pathWordCount = header[11];
            const textRecordPtr = header[12], textRecordCount = header[13];
            const textParamPtr = header[14], textParamCount = header[15];
            const commandPtr = header[16], commandCount = header[17];
            const atlasPtr = header[18], atlasCount = header[19];
            const strokePtr = header[20], strokeWordCount = header[21];
            const imageUploadPtr = header[22], imageUploadCount = header[23];
            const passMetaPtr = header[24], passMetaCount = header[25];
            const effectDataPtr = header[26], effectDataByteCount = header[27];
            const effectParamPtr = header[28], effectParamCount = header[29];
            const effectMetaPtr = header[30], effectMetaCount = header[31];

            const maxStorage = device.limits.maxStorageBufferBindingSize;
            const primitiveBytes = Math.max(128, primitiveCount * 128);
            const transformBytes = Math.max(32, transformCount * 32);
            const orderBytes = Math.max(16, orderCount * 4);
            const passConstBytes = Math.max(256, passConstCount * 256);
            const scissorBytes = Math.max(16, scissorWordCount * 4);
            const pathBytes = Math.max(16, pathWordCount * 4);
            const strokeBytes = Math.max(16, strokeWordCount * 4);
            const textRecordBytes = Math.max(128, textRecordCount * 128);
            const textParamBytes = Math.max(256, textParamCount * 256);
            const effectDataBytes = Math.max(16, (effectDataByteCount + 3) & ~3);
            const effectParamBytes = Math.max(256, effectParamCount * 256);

            if (primitiveBytes > maxStorage || transformBytes > maxStorage || orderBytes > maxStorage
                || scissorBytes > maxStorage || pathBytes > maxStorage || strokeBytes > maxStorage
                || textRecordBytes > maxStorage || effectDataBytes > maxStorage) {
                throw new Error('Browser GPU buffer exceeds device storage binding limit');
            }

            let rebuildScissor = !state.scissorGroup;
            let rebuildBatched = !state.batchedGroup;
            let rebuildPrimOnly = !state.primitiveOnlyGroup;
            let rebuildStroke = !state.strokeGroup;
            let rebuildText = !state.textGroup;
            let rebuildEffectData = !state.effectDataGroup;
            if (ensureBuffer(state, 'primitives', 'primitivesCap', primitiveBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST)) {
                rebuildBatched = true;
                rebuildPrimOnly = true;
            }
            if (ensureBuffer(state, 'transforms', 'transformsCap', transformBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST)) rebuildBatched = true;
            if (ensureBuffer(state, 'orders', 'ordersCap', orderBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST)) rebuildBatched = true;
            if (ensureBuffer(state, 'passConsts', 'passConstsCap', passConstBytes, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST)) rebuildBatched = true;
            if (ensureBuffer(state, 'scissors', 'scissorsCap', scissorBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST)) rebuildScissor = true;
            if (ensureBuffer(state, 'paths', 'pathsCap', pathBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST)) rebuildScissor = true;
            if (ensureBuffer(state, 'strokes', 'strokesCap', strokeBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST)) rebuildStroke = true;
            if (ensureBuffer(state, 'textRecords', 'textRecordsCap', textRecordBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST)) rebuildText = true;
            if (ensureBuffer(state, 'textParams', 'textParamsCap', textParamBytes, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST)) rebuildText = true;
            if (ensureBuffer(state, 'effectData', 'effectDataCap', effectDataBytes, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST)) rebuildEffectData = true;
            if (ensureBuffer(state, 'effectParams', 'effectParamsCap', effectParamBytes, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST)) rebuildEffectData = true;

            if (rebuildScissor) {
                state.scissorGroup = device.createBindGroup({
                    layout: state.scissorLayout,
                    entries: [
                        { binding: 0, resource: { buffer: state.scissors } },
                        { binding: 1, resource: { buffer: state.paths } }
                    ]
                });
            }
            if (rebuildBatched) {
                state.batchedGroup = device.createBindGroup({
                    layout: state.batchedPrimitiveLayout,
                    entries: [
                        { binding: 0, resource: { buffer: state.primitives } },
                        { binding: 1, resource: { buffer: state.transforms } },
                        { binding: 2, resource: { buffer: state.orders } },
                        { binding: 3, resource: { buffer: state.passConsts, size: 256 } }
                    ]
                });
            }
            if (rebuildPrimOnly) {
                state.primitiveOnlyGroup = device.createBindGroup({
                    layout: state.primitiveOnlyLayout,
                    entries: [{ binding: 0, resource: { buffer: state.primitives } }]
                });
            }
            if (rebuildStroke) {
                state.strokeGroup = device.createBindGroup({
                    layout: state.strokeLayout,
                    entries: [{ binding: 0, resource: { buffer: state.strokes } }]
                });
            }
            if (rebuildText) {
                state.textGroup = device.createBindGroup({
                    layout: state.textInstanceLayout,
                    entries: [
                        { binding: 0, resource: { buffer: state.textRecords } },
                        { binding: 1, resource: { buffer: state.textParams, size: 256 } }
                    ]
                });
            }
            if (rebuildEffectData) {
                state.effectDataGroup = device.createBindGroup({
                    layout: state.effectDataLayout,
                    entries: [
                        { binding: 0, resource: { buffer: state.effectData } },
                        { binding: 1, resource: { buffer: state.effectParams, size: 128 } }
                    ]
                });
            }

            if (primitiveCount > 0) device.queue.writeBuffer(state.primitives, 0, new Uint8Array(memory, primitivePtr, primitiveCount * 128));
            if (transformCount > 0) device.queue.writeBuffer(state.transforms, 0, new Uint8Array(memory, transformPtr, transformCount * 32));
            if (orderCount > 0) device.queue.writeBuffer(state.orders, 0, new Uint8Array(memory, orderPtr, orderCount * 4));
            if (passConstCount > 0) device.queue.writeBuffer(state.passConsts, 0, new Uint8Array(memory, passConstPtr, passConstCount * 256));
            if (scissorWordCount > 0) device.queue.writeBuffer(state.scissors, 0, new Uint8Array(memory, scissorPtr, scissorWordCount * 4));
            if (pathWordCount > 0) device.queue.writeBuffer(state.paths, 0, new Uint8Array(memory, pathPtr, pathWordCount * 4));
            if (strokeWordCount > 0) device.queue.writeBuffer(state.strokes, 0, new Uint8Array(memory, strokePtr, strokeWordCount * 4));
            if (textRecordCount > 0) device.queue.writeBuffer(state.textRecords, 0, new Uint8Array(memory, textRecordPtr, textRecordCount * 128));
            if (textParamCount > 0) device.queue.writeBuffer(state.textParams, 0, new Uint8Array(memory, textParamPtr, textParamCount * 256));
            if (effectDataByteCount > 0) device.queue.writeBuffer(state.effectData, 0, new Uint8Array(memory, effectDataPtr, (effectDataByteCount + 3) & ~3));
            if (effectParamCount > 0) device.queue.writeBuffer(state.effectParams, 0, new Uint8Array(memory, effectParamPtr, effectParamCount * 256));

            const atlases = new Uint32Array(memory, atlasPtr, atlasCount * 4);
            for (let index = 0; index < atlasCount; index++) {
                const slot = atlases[index * 4], version = atlases[index * 4 + 1];
                const address = atlases[index * 4 + 2], length = atlases[index * 4 + 3];
                let atlas = state.atlases.get(slot);
                if (atlas?.version !== version) {
                    atlas?.texture.destroy();
                    const texture = device.createTexture({
                        size: [1024, 128], format: 'rgba16sint',
                        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
                    });
                    atlas = {
                        version, texture, uploaded: 0,
                        group: device.createBindGroup({
                            layout: state.atlasLayout,
                            entries: [{ binding: 0, resource: texture.createView() }]
                        })
                    };
                    state.atlases.set(slot, atlas);
                }
                let offset = atlas.uploaded;
                while (offset < length) {
                    const column = (offset / 8) % 1024;
                    const width = Math.min(1024 - column, (length - offset) / 8);
                    device.queue.writeTexture(
                        { texture: atlas.texture, origin: [column, Math.floor(offset / 8192)] },
                        new Uint8Array(memory, address + offset, width * 8), {}, [width, 1]
                    );
                    offset += width * 8;
                }
                atlas.uploaded = length;
                atlas.frame = state.submissions;
            }
            for (const [slot, atlas] of state.atlases) {
                if (atlas.frame !== state.submissions) { atlas.texture.destroy(); state.atlases.delete(slot); }
            }

            const imageUploads = new Int32Array(memory, imageUploadPtr, imageUploadCount * 6);
            for (let index = 0; index < imageUploadCount; index++) {
                const base = index * 6;
                const slot = imageUploads[base], stamp = imageUploads[base + 1];
                const imgW = imageUploads[base + 2], imgH = imageUploads[base + 3];
                const address = imageUploads[base + 4] >>> 0, byteLen = imageUploads[base + 5];
                let entry = state.images.get(slot);
                if (!entry || entry.width !== imgW || entry.height !== imgH) {
                    entry?.texture.destroy();
                    const texture = device.createTexture({
                        size: [imgW, imgH], format: 'rgba8unorm',
                        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
                    });
                    const view = texture.createView();
                    entry = {
                        stamp: -1, width: imgW, height: imgH, texture,
                        linearGroup: device.createBindGroup({
                            layout: state.sampledImageLayout,
                            entries: [{ binding: 0, resource: view }, { binding: 1, resource: state.linearSampler }]
                        }),
                        nearestGroup: device.createBindGroup({
                            layout: state.sampledImageLayout,
                            entries: [{ binding: 0, resource: view }, { binding: 1, resource: state.nearestSampler }]
                        })
                    };
                    state.images.set(slot, entry);
                }
                if (entry.stamp !== stamp) {
                    device.queue.writeTexture(
                        { texture: entry.texture },
                        new Uint8Array(memory, address, byteLen),
                        { bytesPerRow: imgW * 4, rowsPerImage: imgH },
                        [imgW, imgH]
                    );
                    entry.stamp = stamp;
                }
                entry.frame = state.submissions;
            }
            for (const [slot, entry] of state.images) {
                if (entry.frame !== state.submissions) { entry.texture.destroy(); state.images.delete(slot); }
            }

            const passMetas = passMetaCount > 0 ? new Int32Array(memory, passMetaPtr, passMetaCount * 8) : null;
            const effectMetas = effectMetaCount > 0 ? new Int32Array(memory, effectMetaPtr, effectMetaCount * 4) : null;
            const commands = new Uint32Array(memory, commandPtr, commandCount * 4);
            const canvasTexture = state.context.getCurrentTexture();
            const canvasView = canvasTexture.createView();
            const encoder = device.createCommandEncoder();
            const retiredTextures = [];
            let pass = null;
            let activePipeline = -1;
            let boundKind = 0;
            let boundPassIndex = -1;
            let boundSampledKey = -1;
            let boundAtlasSlot = -1;
            let boundTextParam = -1;

            const resetPassState = () => {
                activePipeline = -1;
                boundKind = 0;
                boundPassIndex = -1;
                boundSampledKey = -1;
                boundAtlasSlot = -1;
                boundTextParam = -1;
            };

            const resolveSampledGroup = key => {
                if (key === 0) return state.sampledFallbackGroup;
                if ((key & 0x8000) !== 0) {
                    return state.layerPool.get(key & 0x7FFF).linearGroup;
                }
                const imgSlot = (key >>> 1) - 1;
                const entry = state.images.get(imgSlot);
                return (key & 1) !== 0 ? entry.nearestGroup : entry.linearGroup;
            };

            for (let index = 0; index < commandCount; index++) {
                const base = index * 4;
                const op = commands[base];
                const a = commands[base + 1];
                const b = commands[base + 2];
                const c = commands[base + 3];

                if (op === 16) {
                    let entry = state.layerPool.get(a);
                    if (!entry || entry.width !== b || entry.height !== c) {
                        if (entry) retiredTextures.push(entry.texture);
                        const texture = device.createTexture({
                            size: [b, c], format: state.format,
                            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
                                | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST
                        });
                        const view = texture.createView();
                        entry = {
                            width: b, height: c, texture, view,
                            linearGroup: device.createBindGroup({
                                layout: state.sampledImageLayout,
                                entries: [{ binding: 0, resource: view }, { binding: 1, resource: state.linearSampler }]
                            })
                        };
                        state.layerPool.set(a, entry);
                    }
                    entry.frame = state.submissions;
                    continue;
                }
                if (op === 17) {
                    if (pass) { pass.end(); pass = null; resetPassState(); }
                    const mb = c * 8;
                    const srcX = passMetas[mb], srcY = passMetas[mb + 1];
                    const dstX = passMetas[mb + 2], dstY = passMetas[mb + 3];
                    const copyW = passMetas[mb + 4], copyH = passMetas[mb + 5];
                    const clearFirst = passMetas[mb + 6];
                    const srcTex = a === 0xFFFFFFFF ? canvasTexture : state.layerPool.get(a).texture;
                    const dstEntry = state.layerPool.get(b);
                    if (clearFirst !== 0) {
                        const clearPass = encoder.beginRenderPass({ colorAttachments: [{
                            view: dstEntry.view,
                            clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store'
                        }] });
                        clearPass.end();
                    }
                    if (copyW > 0 && copyH > 0) {
                        encoder.copyTextureToTexture(
                            { texture: srcTex, origin: [srcX, srcY] },
                            { texture: dstEntry.texture, origin: [dstX, dstY] },
                            [copyW, copyH]
                        );
                    }
                    continue;
                }
                if (op === 18) {
                    if (pass) { pass.end(); }
                    resetPassState();
                    const mb = c * 8;
                    const contentW = passMetas[mb], contentH = passMetas[mb + 1];
                    const view = a === 0xFFFFFFFF ? canvasView : state.layerPool.get(a).view;
                    pass = encoder.beginRenderPass({ colorAttachments: [{
                        view,
                        clearValue: { r: 0, g: 0, b: 0, a: 0 },
                        loadOp: b !== 0 ? 'load' : 'clear',
                        storeOp: 'store'
                    }] });
                    pass.setViewport(0, 0, contentW, contentH, 0, 1);
                    pass.setScissorRect(0, 0, contentW, contentH);
                    continue;
                }

                if (op <= 3) {
                    if (b === 0) continue;
                    const passIdx = c & 0xFFFF;
                    const sampledKey = c >>> 16;
                    if (boundKind !== 1) {
                        pass.setBindGroup(1, state.scissorGroup);
                        pass.setBindGroup(3, state.strokeGroup);
                        boundKind = 1;
                        boundPassIndex = -1;
                        boundSampledKey = -1;
                    }
                    if (boundSampledKey !== sampledKey) {
                        pass.setBindGroup(0, resolveSampledGroup(sampledKey));
                        boundSampledKey = sampledKey;
                    }
                    if (boundPassIndex !== passIdx) {
                        pass.setBindGroup(2, state.batchedGroup, [passIdx * 256]);
                        boundPassIndex = passIdx;
                    }
                    if (activePipeline !== op) {
                        pass.setPipeline(state.pipelines[op]);
                        activePipeline = op;
                    }
                    pass.draw(4, b, a * 4, 0);
                } else if (op <= 6) {
                    if (b === 0) continue;
                    const atlasSlot = c & 0xFFFF;
                    const textParamIndex = c >>> 16;
                    if (boundKind !== 2) {
                        pass.setBindGroup(1, state.scissorGroup);
                        boundKind = 2;
                        boundAtlasSlot = -1;
                        boundTextParam = -1;
                    }
                    if (boundAtlasSlot !== atlasSlot) {
                        pass.setBindGroup(0, state.atlases.get(atlasSlot).group);
                        boundAtlasSlot = atlasSlot;
                    }
                    if (boundTextParam !== textParamIndex) {
                        pass.setBindGroup(2, state.textGroup, [textParamIndex * 256]);
                        boundTextParam = textParamIndex;
                    }
                    if (activePipeline !== op) {
                        pass.setPipeline(state.pipelines[op]);
                        activePipeline = op;
                    }
                    pass.draw(6, b, 0, a);
                } else if (op === 7 || op === 8) {
                    if (boundKind !== 3) {
                        pass.setBindGroup(2, state.primitiveOnlyGroup);
                        pass.setBindGroup(3, state.scissorGroup);
                        boundKind = 3;
                    }
                    pass.setBindGroup(0, state.layerPool.get(b).linearGroup);
                    pass.setBindGroup(1, state.layerPool.get(c).linearGroup);
                    if (activePipeline !== op) {
                        pass.setPipeline(state.pipelines[op]);
                        activePipeline = op;
                    }
                    pass.draw(4, 1, a * 4, 0);
                } else if (op === 9) {
                    const mb = b * 4;
                    const effPipelineId = effectMetas[mb];
                    const srcSlot = effectMetas[mb + 1];
                    const bgSlot = effectMetas[mb + 2];
                    const paramIdx = effectMetas[mb + 3];
                    if (boundKind !== 4) {
                        pass.setBindGroup(3, state.primitiveOnlyGroup);
                        boundKind = 4;
                    }
                    pass.setBindGroup(0, srcSlot < 0 ? state.transparentFallbackGroup : state.layerPool.get(srcSlot).linearGroup);
                    pass.setBindGroup(1, bgSlot < 0 ? state.transparentFallbackGroup : state.layerPool.get(bgSlot).linearGroup);
                    pass.setBindGroup(2, state.effectDataGroup, [paramIdx * 256]);
                    const effPipelineKey = 1000 + effPipelineId;
                    if (activePipeline !== effPipelineKey) {
                        pass.setPipeline(state.effectPipelines.get(effPipelineId));
                        activePipeline = effPipelineKey;
                    }
                    pass.draw(4, 1, a * 4, 0);
                }
            }
            if (pass) pass.end();
            device.queue.submit([encoder.finish()]);
            if (retiredTextures.length > 0) {
                device.queue.onSubmittedWorkDone().then(() => {
                    for (const tex of retiredTextures) tex.destroy();
                });
            }
            state.submissions++;
            state.renderInteropCalls++;
            state.primitiveCount = orderCount + textRecordCount;
            state.drawCalls = commandCount;
        },
        dispose(id) {
            const state = hosts.get(id);
            if (!state) return;
            state.disposed = true;
            cancel(state);
            if (state.pinchTimer) clearTimeout(state.pinchTimer);
            state.observer?.disconnect();
            window.removeEventListener('resize', state.onWindowResize);
            state.dprQuery?.removeEventListener?.('change', state.dprListener);
            for (const q of state.prefQueries) q.removeEventListener?.('change', state.emitPreferences);
            window.removeEventListener('languagechange', state.emitPreferences);
            document.removeEventListener('visibilitychange', state.visibility);
            state.canvas.removeEventListener('focus', state.onFocus);
            state.canvas.removeEventListener('blur', state.onBlur);
            state.ime.removeEventListener('focus', state.onFocus);
            state.ime.removeEventListener('blur', state.onBlur);
            window.removeEventListener('focus', state.onFocus);
            window.removeEventListener('blur', state.onWindowBlur);
            state.canvas.removeEventListener('contextmenu', state.contextMenu);
            for (const kind of ['pointermove', 'pointerdown', 'pointerup', 'pointercancel', 'pointerleave']) {
                state.canvas.removeEventListener(kind, state.pointer);
            }
            state.canvas.removeEventListener('wheel', state.wheel);
            state.canvas.removeEventListener('keydown', state.keyDown);
            state.canvas.removeEventListener('keyup', state.keyUp);
            state.ime.removeEventListener('keydown', state.keyDown);
            state.ime.removeEventListener('keyup', state.keyUp);
            state.ime.removeEventListener('compositionstart', state.compStart);
            state.ime.removeEventListener('compositionupdate', state.compUpdate);
            state.ime.removeEventListener('compositionend', state.compEnd);
            state.ime.removeEventListener('input', state.imeInput);
            document.removeEventListener('copy', state.onCopyOrCut);
            document.removeEventListener('cut', state.onCopyOrCut);
            document.removeEventListener('paste', state.onPaste);
            state.ime.remove();
            state.context?.unconfigure();
            state.primitives?.destroy();
            state.transforms?.destroy();
            state.orders?.destroy();
            state.passConsts?.destroy();
            state.scissors?.destroy();
            state.paths?.destroy();
            state.strokes?.destroy();
            state.textRecords?.destroy();
            state.textParams?.destroy();
            state.effectData?.destroy();
            state.effectParams?.destroy();
            state.fallbackTexture?.destroy();
            state.transparentFallbackTexture?.destroy();
            for (const atlas of state.atlases.values()) atlas.texture.destroy();
            for (const img of state.images.values()) img.texture.destroy();
            for (const layer of state.layerPool.values()) layer.texture.destroy();
            if (state.hasGpuDevice) state.device.destroy();
            hosts.delete(id);
        }
    };
}

function ensureBuffer(state, field, capField, bytes, usage) {
    if (state[field] && bytes <= state[capField]) return false;
    state[field]?.destroy();
    const next = Math.max(bytes, state[capField] * 2);
    state[capField] = next;
    state[field] = state.device.createBuffer({ size: next, usage });
    return true;
}

function cancel(state) {
    if (state.raf) cancelAnimationFrame(state.raf);
    if (state.timer) clearTimeout(state.timer);
    state.raf = 0;
    state.timer = 0;
    state.deadline = Infinity;
}

export async function startGooApp(dotnet) {
    const runtime = await dotnet.create();
    runtime.setModuleImports('goo-wasm', createBrowserImports(() => runtime.Module.HEAPU8.buffer));
    await runtime.runMain();
    return runtime;
}
