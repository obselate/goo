export function createBrowserImports(getMemory) {
    const hosts = new Map();
    let nextHost = 1;
    return {
        async initialize(canvasId, shaders, frame, resize, pointer, visibility) {
            if (!navigator.gpu) throw new Error('WebGPU is unavailable');
            const canvas = document.getElementById(canvasId);
            if (!(canvas instanceof HTMLCanvasElement)) throw new Error(`Canvas not found: ${canvasId}`);
            const adapter = await navigator.gpu.requestAdapter();
            if (!adapter) throw new Error('No WebGPU adapter is available');
            const device = await adapter.requestDevice();
            const context = canvas.getContext('webgpu');
            if (!context) throw new Error('Cannot create the WebGPU canvas context');
            const format = navigator.gpu.getPreferredCanvasFormat();
            device.pushErrorScope('validation');

            const sampledImageLayout = device.createBindGroupLayout({ entries: [
                { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
                { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } }
            ] });
            const atlasLayout = device.createBindGroupLayout({ entries: [
                { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'sint' } }
            ] });
            const scissorLayout = device.createBindGroupLayout({ entries: [
                { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage', minBindingSize: 16 } },
                { binding: 1, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage', minBindingSize: 16 } }
            ] });
            const batchedPrimitiveLayout = device.createBindGroupLayout({ entries: [
                { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage', minBindingSize: 128 } },
                { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage', minBindingSize: 32 } },
                { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage', minBindingSize: 4 } },
                { binding: 3, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: 32 } }
            ] });
            const primitiveOnlyLayout = device.createBindGroupLayout({ entries: [
                { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage', minBindingSize: 128 } }
            ] });
            const strokeLayout = device.createBindGroupLayout({ entries: [
                { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage', minBindingSize: 16 } }
            ] });
            const textInstanceLayout = device.createBindGroupLayout({ entries: [
                { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage', minBindingSize: 128 } },
                { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: 48 } }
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

            const modules = shaders.map(code => device.createShaderModule({ code }));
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
            const pipelines = await Promise.all([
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

            const linearSampler = device.createSampler({
                magFilter: 'linear', minFilter: 'linear',
                addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge'
            });
            const nearestSampler = device.createSampler({
                magFilter: 'nearest', minFilter: 'nearest',
                addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge'
            });
            const fallbackTexture = device.createTexture({
                size: [1, 1], format: 'rgba8unorm',
                usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
            });
            device.queue.writeTexture({ texture: fallbackTexture }, new Uint8Array([255, 255, 255, 255]), {}, [1, 1]);
            const sampledFallbackGroup = device.createBindGroup({
                layout: sampledImageLayout,
                entries: [
                    { binding: 0, resource: fallbackTexture.createView() },
                    { binding: 1, resource: linearSampler }
                ]
            });

            const validation = await device.popErrorScope();
            if (validation) { device.destroy(); throw new Error(validation.message); }

            const id = nextHost++;
            const state = {
                canvas, device, context, format, pipelines,
                sampledImageLayout, atlasLayout, scissorLayout,
                batchedPrimitiveLayout, primitiveOnlyLayout, strokeLayout, textInstanceLayout,
                linearSampler, nearestSampler, fallbackTexture, sampledFallbackGroup,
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
                scissorGroup: null, batchedGroup: null, primitiveOnlyGroup: null, strokeGroup: null, textGroup: null,
                frame, raf: 0, timer: 0, deadline: Infinity,
                frames: 0, submissions: 0, renderInteropCalls: 0, scheduled: 0,
                primitiveCount: 0, drawCalls: 0, error: null,
                adapter: {
                    vendor: adapter.info.vendor, architecture: adapter.info.architecture,
                    device: adapter.info.device, description: adapter.info.description,
                    isFallbackAdapter: adapter.info.isFallbackAdapter ?? adapter.isFallbackAdapter
                },
                disposed: false
            };
            hosts.set(id, state);
            const fail = error => {
                state.error = String(error.message ?? error);
                cancel(state);
                visibility(false);
                console.error('Goo WebGPU:', state.error);
            };
            device.addEventListener('uncapturederror', event => fail(event.error));
            device.lost.then(info => { if (!state.disposed) fail(new Error(`WebGPU device lost: ${info.reason}: ${info.message}`)); });
            const measure = () => {
                const rect = canvas.getBoundingClientRect();
                const width = Math.max(0, Math.round(rect.width));
                const height = Math.max(0, Math.round(rect.height));
                const pixelWidth = Math.max(1, Math.round(width * devicePixelRatio));
                const pixelHeight = Math.max(1, Math.round(height * devicePixelRatio));
                if (pixelWidth > device.limits.maxTextureDimension2D || pixelHeight > device.limits.maxTextureDimension2D) {
                    fail(new Error('The canvas exceeds the WebGPU device size limit'));
                    return;
                }
                canvas.width = pixelWidth;
                canvas.height = pixelHeight;
                context.configure({
                    device, format,
                    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
                    alphaMode: 'premultiplied'
                });
                resize(width, height, devicePixelRatio);
            };
            const watchDpr = () => {
                state.dprQuery?.removeEventListener('change', state.dprListener);
                state.dprQuery = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
                state.dprQuery.addEventListener('change', state.dprListener, { once: true });
            };
            state.dprListener = () => {
                measure();
                watchDpr();
            };
            state.observer = new ResizeObserver(measure);
            state.observer.observe(canvas);
            watchDpr();
            state.visibility = () => visibility(!document.hidden);
            document.addEventListener('visibilitychange', state.visibility);
            state.pointer = event => {
                if (event.button > 0 || event.pointerType !== 'mouse') return;
                const rect = canvas.getBoundingClientRect();
                const kinds = { pointermove: 0, pointerdown: 1, pointerup: 2, pointercancel: 3 };
                if (event.type === 'pointerdown') canvas.setPointerCapture(event.pointerId);
                pointer(kinds[event.type], event.clientX - rect.left, event.clientY - rect.top);
                event.preventDefault();
            };
            for (const kind of ['pointermove', 'pointerdown', 'pointerup', 'pointercancel']) canvas.addEventListener(kind, state.pointer);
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
        submit(id, packetPointer) {
            const state = hosts.get(id);
            if (!state || state.disposed) throw new Error('The WebGPU host is disposed');
            if (state.error) throw new Error(state.error);
            const { device } = state;
            const memory = getMemory();
            const header = new Uint32Array(memory, packetPointer, 26);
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

            if (primitiveBytes > maxStorage || transformBytes > maxStorage || orderBytes > maxStorage
                || scissorBytes > maxStorage || pathBytes > maxStorage || strokeBytes > maxStorage
                || textRecordBytes > maxStorage) {
                throw new Error('Browser GPU buffer exceeds device storage binding limit');
            }

            let rebuildScissor = !state.scissorGroup;
            let rebuildBatched = !state.batchedGroup;
            let rebuildPrimOnly = !state.primitiveOnlyGroup;
            let rebuildStroke = !state.strokeGroup;
            let rebuildText = !state.textGroup;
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

            if (primitiveCount > 0) device.queue.writeBuffer(state.primitives, 0, new Uint8Array(memory, primitivePtr, primitiveCount * 128));
            if (transformCount > 0) device.queue.writeBuffer(state.transforms, 0, new Uint8Array(memory, transformPtr, transformCount * 32));
            if (orderCount > 0) device.queue.writeBuffer(state.orders, 0, new Uint8Array(memory, orderPtr, orderCount * 4));
            if (passConstCount > 0) device.queue.writeBuffer(state.passConsts, 0, new Uint8Array(memory, passConstPtr, passConstCount * 256));
            if (scissorWordCount > 0) device.queue.writeBuffer(state.scissors, 0, new Uint8Array(memory, scissorPtr, scissorWordCount * 4));
            if (pathWordCount > 0) device.queue.writeBuffer(state.paths, 0, new Uint8Array(memory, pathPtr, pathWordCount * 4));
            if (strokeWordCount > 0) device.queue.writeBuffer(state.strokes, 0, new Uint8Array(memory, strokePtr, strokeWordCount * 4));
            if (textRecordCount > 0) device.queue.writeBuffer(state.textRecords, 0, new Uint8Array(memory, textRecordPtr, textRecordCount * 128));
            if (textParamCount > 0) device.queue.writeBuffer(state.textParams, 0, new Uint8Array(memory, textParamPtr, textParamCount * 256));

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
            const commands = new Uint32Array(memory, commandPtr, commandCount * 4);
            const canvasTexture = state.context.getCurrentTexture();
            const canvasView = canvasTexture.createView();
            const encoder = device.createCommandEncoder();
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
                        entry?.texture.destroy();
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
                }
            }
            if (pass) pass.end();
            device.queue.submit([encoder.finish()]);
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
            state.observer.disconnect();
            state.dprQuery?.removeEventListener('change', state.dprListener);
            document.removeEventListener('visibilitychange', state.visibility);
            for (const kind of ['pointermove', 'pointerdown', 'pointerup', 'pointercancel']) state.canvas.removeEventListener(kind, state.pointer);
            state.context.unconfigure();
            state.primitives?.destroy();
            state.transforms?.destroy();
            state.orders?.destroy();
            state.passConsts?.destroy();
            state.scissors?.destroy();
            state.paths?.destroy();
            state.strokes?.destroy();
            state.textRecords?.destroy();
            state.textParams?.destroy();
            state.fallbackTexture.destroy();
            for (const atlas of state.atlases.values()) atlas.texture.destroy();
            for (const img of state.images.values()) img.texture.destroy();
            for (const layer of state.layerPool.values()) layer.texture.destroy();
            state.device.destroy();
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
