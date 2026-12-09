import assert from 'node:assert/strict';
import {execFile, spawn} from 'node:child_process';
import {createWriteStream} from 'node:fs';
import {mkdir, open, readFile, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {connect, createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {createInterface} from 'node:readline';
import {promisify} from 'node:util';
import {inflateSync} from 'node:zlib';

const run = promisify(execFile);
const root = process.cwd();
const output = path.resolve(process.argv[2] ?? '/tmp/goo-profiler-ui');
await mkdir(output, {recursive: true});
const cli = path.join(root, 'tools/Goo.DevTools.Cli/bin/Release/net10.0/Goo.DevTools.Cli.dll');
const children = [];
const proxies = [];
const descriptors = [];
function launch(file, name, args = []) {
    const child = spawn('dotnet', [path.join(root, file), ...args], {
        env: {...process.env, GOO_DEVTOOLS: '1', GOO_DEVTOOLS_INPUT: '1'},
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    const log = createWriteStream(path.join(output, name + '.log'));
    child.stdout.pipe(log);
    child.stderr.pipe(log);
    children.push(child);
    return child.pid;
}
async function stopChild(pid) {
    const child = children.find(item => item.pid === pid);
    const exited = new Promise(resolve => child.once('exit', resolve));
    child.kill('SIGTERM');
    await exited;
}
async function faultProxy(endpoint, command) {
    const state = {pipe: `goo-profiler-fault-${process.pid}-${command}`, snapshots: 0, rejected: false, disconnected: false};
    let faultId;
    const server = createServer(client => {
        const target = connect(endpoint.pipe);
        target.pipe(client);
        createInterface({input: client}).on('line', line => {
            const request = JSON.parse(line.trim());
            if (request.command === 'snapshot') state.snapshots++;
            if (!faultId && request.command === command) {
                faultId = request.id;
                if (command === 'snapshot') request.command = 'profiler-smoke-unknown-command';
                else request.payload.bufferBytes = 'invalid';
                line = JSON.stringify(request);
            }
            target.write(line + '\n');
        }).on('error', () => target.destroy());
        createInterface({input: target}).on('line', line => {
            const response = JSON.parse(line);
            if (response.id === faultId && response.ok === false) state.rejected = true;
        }).on('error', () => client.destroy());
        client.on('error', () => target.destroy());
        target.on('error', () => client.destroy());
        client.on('close', () => { state.disconnected = true; target.destroy(); });
        target.on('close', () => client.destroy());
    });
    proxies.push(server);
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(path.join(tmpdir(), 'CoreFxPipe_' + state.pipe), resolve);
    });
    const directory = process.env.GOO_DEVTOOLS_DIR ?? path.join(process.env.XDG_RUNTIME_DIR, 'goo');
    await mkdir(directory, {recursive: true});
    const descriptor = path.join(directory, state.pipe + '.json');
    await writeFile(descriptor, JSON.stringify({
        protocol: endpoint.protocol,
        pid: endpoint.pid,
        process: endpoint.process,
        pipe: state.pipe,
        transport: 'named-pipe',
        windows: [{id: endpoint.window, title: endpoint.title}],
    }));
    descriptors.push(descriptor);
    state.descriptorPath = descriptor;
    return state;
}
async function command(args) {
    return (await run('dotnet', [cli, ...args], {maxBuffer: 32 * 1024 * 1024, timeout: 35000})).stdout;
}
async function request(args) {
    return (await command([...args, '--json'])).trim().split('\n').map(JSON.parse);
}
async function snapshot(pid) {
    const responses = await request(['snapshot', '--pid', String(pid), '--wait', '30']);
    return responses.find(item => item.payload?.added).payload.added;
}
async function overrideProperty(pid, targetHandle, property, value) {
    const listing = JSON.parse(await command(['list', '--pid', String(pid), '--json']));
    const endpoint = listing.targets?.[0];
    assert(endpoint, 'Missing devtools endpoint for pid ' + pid);
    const address = endpoint.pipe.startsWith('/') ? endpoint.pipe
        : process.platform === 'win32' ? '\\\\.\\pipe\\' + endpoint.pipe
        : path.join(tmpdir(), 'CoreFxPipe_' + endpoint.pipe);
    await new Promise((resolve, reject) => {
        const socket = connect(address);
        const lines = createInterface({input: socket});
        let sent = false;
        socket.once('error', reject);
        socket.once('connect', () => {
            socket.write(JSON.stringify({type: 'hello', protocol: 'goo.devtools/1', client: 'profiler-ui-smoke'}) + '\n');
        });
        lines.on('line', line => {
            const msg = JSON.parse(line);
            if (!sent) {
                assert.equal(msg.type, 'hello', 'Expected hello from endpoint');
                assert(msg.runtimeOverrideProperties?.includes(property), 'Endpoint missing override property ' + property);
                sent = true;
                socket.write(JSON.stringify({
                    type: 'request',
                    id: 'override-' + Date.now(),
                    command: 'property.override',
                    payload: {target: targetHandle, property, value: String(value)},
                }) + '\n');
                return;
            }
            lines.close();
            socket.end();
            try {
                assert.equal(msg.ok, true, 'property.override failed: ' + line);
                resolve();
            } catch (err) {
                reject(err);
            }
        });
    });
}
async function click(pid, key) {
    const nodes = await waitSnapshot(pid, data => data.some(item => item.key === key && item.actionable),
        'Missing actionable control ' + key);
    const node = nodes.find(item => item.key === key && item.actionable);
    return request(['input', 'click', '--pid', String(pid), '--target', node.target]);
}
async function wheel(pid, key, delta, modifier) {
    const node = (await snapshot(pid)).find(item => item.key === key);
    assert(node, 'Missing wheel surface ' + key);
    await wheelNode(pid, node, delta, modifier);
}
async function wheelNode(pid, node, delta, modifier) {
    await request(['input', 'wheel', '--pid', String(pid), '--target', node.target,
        '--delta-y', String(delta), ...(modifier ? ['--' + modifier] : [])]);
}
async function waitSnapshot(pid, predicate, failure = 'Profiler UI state did not settle') {
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
        const nodes = await snapshot(pid);
        if (predicate(nodes)) return nodes;
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    await writeFile(path.join(output, `failure-${pid}.json`), JSON.stringify(await snapshot(pid)));
    const elements = (await snapshot(pid)).find(node => node.key === 'tab-elements');
    if (elements) {
        await request(['input', 'click', '--pid', String(pid), '--target', elements.target]);
        const activity = (await snapshot(pid)).find(node => node.key === 'activity-toggle');
        if (activity) await request(['input', 'click', '--pid', String(pid), '--target', activity.target]);
        await writeFile(path.join(output, `failure-${pid}-elements.json`), JSON.stringify(await snapshot(pid)));
    }
    throw Error(failure);
}
const content = nodes => nodes.filter(node => node.content).map(node => node.content).join('\n');
function branch(nodes, key) {
    const byId = new Map(nodes.map(node => [node.id, node]));
    const visit = node => node ? [node, ...(node.childIds ?? []).flatMap(id => visit(byId.get(id)))] : [];
    return visit(nodes.find(node => node.key === key));
}
const profilerTableKeys = new Set(['Timers', 'Phases', 'Memory', 'Types', 'Resources']);
function profilerTable(nodes) {
    const table = nodes.find(node => profilerTableKeys.has(node.key));
    assert(table, 'Profiler table is missing');
    return branch(nodes, table.key);
}
const text = (nodes, key) => content(branch(nodes, key));
const status = nodes => text(nodes, 'profiler-status');
function seconds(value) {
    const match = value.match(/^([+-]?[\d.]+)\s*(µs|ms|s)$/);
    assert(match, 'Not a human-readable time: ' + value);
    return Number(match[1]) * ({'µs': 1e-6, ms: 1e-3, s: 1}[match[2]]);
}
function rulerTimes(nodes) {
    const labels = branch(nodes, 'profiler-ruler').filter(node => node.content);
    const base = seconds(labels[0].content);
    return labels.map(node => node.content.startsWith('+') ? base + seconds(node.content) : seconds(node.content));
}
async function capture(pid, name) {
    await command(['capture', '--pid', String(pid), '--output', path.join(output, name + '.png')]);
    await writeFile(path.join(output, name + '.json'), JSON.stringify(await snapshot(pid)));
}
async function selectRenderedFrame(pid, nodes) {
    const chart = nodes.find(node => node.key === 'profiler-frames');
    const png = await readFile(path.join(output, 'timeline.png'));
    assert(png[24] === 8 && png[25] === 6, 'CLI capture is not an RGBA8 PNG');
    const chunks = [];
    for (let offset = 8; offset < png.length;) {
        const length = png.readUInt32BE(offset);
        if (png.toString('ascii', offset + 4, offset + 8) === 'IDAT') chunks.push(png.subarray(offset + 8, offset + 8 + length));
        offset += length + 12;
    }
    const pixels = inflateSync(Buffer.concat(chunks));
    const stride = png.readUInt32BE(16) * 4 + 1;
    for (let y = 0; y < png.readUInt32BE(20); y++) assert.equal(pixels[y * stride], 0, 'CLI capture row filter changed');
    const row = Math.round(chart.bounds.y + chart.bounds.height - 2);
    const colors = [];
    for (let x = 0; x < chart.bounds.width - 1; x++) {
        const at = row * stride + 1 + Math.round(chart.bounds.x + x) * 4;
        colors.push(pixels.subarray(at, at + 3).join(','));
    }
    const counts = new Map();
    for (const color of colors) counts.set(color, (counts.get(color) ?? 0) + 1);
    const background = [...counts].sort((a, b) => b[1] - a[1])[0][0];
    const bars = colors.map((color, x) => color === background ? -1 : x).filter(x => x >= 0);
    assert(bars.length > 0, 'Frame row drew no bars');
    for (const x of bars.filter((value, index) => index === 0 || value - bars[index - 1] > 1)) {
        await request(['input', 'click', '--pid', String(pid), '--target', chart.target,
            '--offset-x', String(x + 0.5), '--offset-y', String(chart.bounds.height - 3)]);
        const selected = await snapshot(pid);
        if (selected.some(node => node.key === 'segment-Render')) return selected;
    }
    assert.fail('No rendered frame in the frame row');
}
function segmentTimes(nodes) {
    const details = branch(nodes, 'profiler-details');
    return Object.fromEntries(details.filter(node => node.key?.startsWith('segment-')).map(node => {
        const values = details.filter(item => node.childIds.includes(item.id) && item.content).map(item => item.content);
        return [node.key.slice(8), seconds(values.at(-1))];
    }));
}
async function revealRow(pid, key) {
    let nodes = await snapshot(pid);
    for (const delta of [-1, 1]) {
        while (!nodes.some(node => node.key === key)) {
            const viewport = profilerTable(nodes).find(node => node.key === 'body');
            const end = Math.max(0, viewport.contentSize.y - viewport.bounds.height);
            if (delta < 0 ? viewport.scrollOffset.y >= end - 0.5 : viewport.scrollOffset.y < 0.5) break;
            await wheelNode(pid, viewport, delta);
            nodes = await waitSnapshot(pid, data => delta * (profilerTable(data).find(node => node.key === 'body')
                ?.scrollOffset.y - viewport.scrollOffset.y) < -0.5, 'Summary table did not scroll');
        }
    }
    assert(nodes.some(node => node.key === key), 'Summary row is missing: ' + key);
    return nodes;
}
async function resizeDetails(pid) {
    const nodes = await snapshot(pid);
    const divider = nodes.find(node => node.key === 'profiler-details-divider');
    assert(divider, 'Selected event has no details divider');
    const before = nodes.find(node => node.key === 'profiler-details').bounds.width;
    const gesture = (await request(['input', 'pointer.down', '--pid', String(pid), '--target', divider.target,
        '--offset-x', '3', '--offset-y', '50'])).find(item => item.payload)?.payload.gestureId;
    for (const event of ['pointer.move', 'pointer.up']) {
        await request(['input', event, '--pid', String(pid), '--x', String(divider.bounds.x - 80),
            '--y', String(divider.bounds.y + 50), '--gesture', gesture]);
    }
    assert((await snapshot(pid)).find(node => node.key === 'profiler-details').bounds.width > before + 50,
        'Details divider did not resize the pane');
}
async function dragRange(pid) {
    const ruler = (await snapshot(pid)).find(node => node.key === 'profiler-ruler');
    const gesture = (await request(['input', 'pointer.down', '--pid', String(pid), '--target', ruler.target,
        '--offset-x', String(ruler.bounds.width * 0.25), '--offset-y', '10'])).find(item => item.payload)?.payload.gestureId;
    for (const event of ['pointer.move', 'pointer.up']) {
        await request(['input', event, '--pid', String(pid), '--target', ruler.target,
            '--offset-x', String(ruler.bounds.width * 0.75), '--offset-y', '10', '--gesture', gesture]);
    }
}
async function traceFile(pid, action, filename, error) {
    await click(pid, action === 'Import' ? 'profiler-import' : 'profiler-export');
    const panel = await waitSnapshot(pid, data => data.some(node => node.key === 'profiler-file-path'));
    const entry = branch(panel, 'profiler-file-path').find(node => node.key === 'entry');
    await request(['input', 'click', '--pid', String(pid), '--target', entry.target]);
    const gesture = (await request(['input', 'key.down', '--pid', String(pid), '--key', 'A', '--ctrl']))
        .find(item => item.payload)?.payload.gestureId;
    await request(['input', 'key.up', '--pid', String(pid), '--key', 'A', '--ctrl', '--gesture', gesture]);
    await request(['input', 'text', '--pid', String(pid), '--text', filename]);
    await click(pid, 'profiler-file-apply');
    const expected = error ?? (action === 'Import' ? 'Imported ' : 'Exported ') + path.basename(filename);
    const done = data => error ? text(data, 'profiler-file-status').includes(expected)
        : !data.some(node => node.key === 'profiler-file-panel') && status(data).includes(expected);
    return waitSnapshot(pid, done, action + ' trace did not finish: ' + expected);
}
function validateChrome(trace) {
    assert.equal(trace.displayTimeUnit, 'ms', 'Chrome display unit changed');
    assert.equal(trace.goo.format, 'goo.profiler/1', 'Lossless Goo metadata is missing');
    const slices = new Map();
    const flows = new Map();
    const phases = new Set();
    const flowEvents = [];
    const gpuCounters = new Map();
    let sequence = 0n;
    for (const event of trace.traceEvents) {
        phases.add(event.ph);
        assert(Number.isSafeInteger(event.pid) && Number.isSafeInteger(event.tid), 'Chrome projected track ids are invalid');
        assert.equal(typeof event.name, 'string');
        if (event.ph === 'M') {
            assert(['process_name', 'thread_name'].includes(event.name));
            assert.equal(typeof event.args.name, 'string');
            continue;
        }
        assert(Number.isFinite(event.ts) && event.ts >= 0, 'Chrome timestamp is invalid');
        const track = event.pid + ':' + event.tid;
        if (event.ph === 'X') {
            assert(Number.isFinite(event.dur) && event.dur >= 0, 'Chrome duration is invalid');
            if (!slices.has(track)) slices.set(track, []);
            slices.get(track).push(event);
        } else if (event.ph === 'C') {
            assert(Object.values(event.args).length > 0 && Object.values(event.args).every(Number.isFinite),
                'Chrome counter contains an unavailable or nonnumeric value');
        } else if (event.ph === 'i') assert(['t', 'p', 'g'].includes(event.s));
        else {
            assert(['s', 't', 'f'].includes(event.ph), 'Unexpected exported Chrome phase');
            assert(Number.isSafeInteger(event.id) && event.id > 0, 'Flow id must be a projected numeric identity');
            flowEvents.push(event);
            const key = event.cat + ':' + event.id;
            if (event.ph === 's') flows.set(key, event);
            else {
                const start = flows.get(key);
                assert(start && start.ts <= event.ts, 'Flow endpoints are invalid');
                if (event.ph === 'f') flows.delete(key);
            }
        }
        if (event.goo) {
            const record = event.goo;
            assert.equal(typeof record.Sequence, 'string', 'Record identity lost string precision');
            assert(BigInt(record.Sequence) > sequence, 'Export reordered or duplicated Goo records');
            sequence = BigInt(record.Sequence);
            for (const key of ['Thread', 'Pump', 'Frame', 'Submission', 'Device', 'Resource', 'Parent', 'Allocated']) {
                assert(record[key] === null || typeof record[key] === 'string', 'Goo integer precision lost: ' + key);
            }
            const expected = Number(BigInt(record.Ticks) * 1000000n) / Number(BigInt(trace.goo.frequency));
            assert(Math.abs(event.ts - expected) <= Math.max(1e-6, Math.abs(expected) * 1e-12), 'Tick-to-microsecond conversion changed');
            if (record.Source.startsWith('vulkan.timestamp')) {
                assert.notEqual(event.ph, 'X', 'Unaligned GPU timing became a CPU-clock slice');
                if (record.GpuNs !== null) {
                    const key = record.Device + ':' + record.DeviceGeneration + ':' + record.Event;
                    for (const [other, name] of gpuCounters) {
                        if (other !== key) assert.notEqual(event.name, name, 'GPU stage or device counters were merged');
                    }
                    gpuCounters.set(key, event.name);
                    assert.equal(event.args.elapsed_ns, Number(record.GpuNs), 'GPU elapsed value changed');
                }
            }
        }
    }
    assert.equal(flows.size, 0, 'Export left unmatched flow endpoints');
    for (const events of slices.values()) {
        const stack = [];
        for (const event of events.sort((a, b) => a.ts - b.ts || b.dur - a.dur)) {
            while (stack.length && stack.at(-1) <= event.ts + 1e-9) stack.pop();
            assert(!stack.length || event.ts + event.dur <= stack.at(-1) + 1e-6, 'Chrome lane contains crossing duration slices');
            stack.push(event.ts + event.dur);
        }
    }
    for (const flow of flowEvents) {
        const candidates = slices.get(flow.pid + ':' + flow.tid) ?? [];
        assert(candidates.some(slice => flow.ph === 'f' && flow.bp !== 'e'
            ? slice.ts >= flow.ts : slice.ts <= flow.ts + 1e-9 && slice.ts + slice.dur > flow.ts),
        'Chrome flow has no slice binding');
    }
    for (const phase of ['M', 'X', 'i', 'C']) assert(phases.has(phase), 'Chrome phase mapping lost ' + phase);
    assert(phases.has('s') && phases.has('f'), 'Submission/resource flow correlations are missing');
}

try {
    const target = launch('tests/Goo.PackageSmoke/bin/Release/net10.0/Goo.PackageSmoke.dll', 'fixture', ['--profiler-ui-fixture']);
    await snapshot(target);
    const inspector = launch('apps/Goo.DevTools/bin/Release/net10.0/Goo.DevTools.dll', 'devtools', ['--pid', String(target)]);
    await snapshot(inspector);
    await click(inspector, 'tab-profiler');
    await waitSnapshot(inspector, data => data.some(node => node.key === 'profiler-empty')
        && data.find(node => node.key === 'profiler-record')?.disabled === false,
    'Connected target did not enable Record');
    await click(inspector, 'profiler-record');
    await waitSnapshot(inspector, data => status(data).startsWith('Recording ·') && /[1-9]\d* records/.test(status(data)));
    const image = (await snapshot(target)).find(node => node.key === 'profiler-workload');
    for (const opacity of [0.4, 0.6, 0.8]) {
        await overrideProperty(target, image.target, 'Opacity', opacity);
    }
    await waitSnapshot(target, data => Math.abs(data.find(node => node.key === 'profiler-workload')?.opacity - 0.8) < 0.000001,
        'Fixture workload did not update');
    await capture(target, 'fixture-during-recording');
    await writeFile(path.join(output, 'contender-discovery.json'), await command(['list', '--json']));
    const contender = launch('apps/Goo.DevTools/bin/Release/net10.0/Goo.DevTools.dll', 'busy-devtools', ['--pid', String(target)]);
    await snapshot(contender);
    await click(contender, 'tab-profiler');
    await waitSnapshot(contender, data => data.find(node => node.key === 'profiler-record')?.disabled === false);
    for (let attempt = 0; attempt < 2; attempt++) {
        await click(contender, 'profiler-record');
        const busy = await waitSnapshot(contender, data => content(data).includes('Another client is recording this target'));
        assert.equal(busy.find(node => node.key === 'profiler-record')?.disabled, false,
            'Busy response disconnected the target');
    }
    await stopChild(contender);
    await click(inspector, 'profiler-record');
    let nodes = await waitSnapshot(inspector, data => status(data).startsWith('Complete ·'));
    assert(!nodes.some(node => node.key === 'profiler-problem'), 'Normal recording was marked partial');
    await click(inspector, 'profiler-fit');
    nodes = await snapshot(inspector);
    const frameValues = new Set([...branch(nodes, 'profiler-frame-scale'), ...branch(nodes, 'profiler-frame-tooltip')]);
    const frameLabels = branch(nodes, 'profiler-frames').filter(node => !frameValues.has(node));
    assert(!/budget|16\.7 ms/.test(content(frameLabels)), 'Frame row shows a target marker');
    assert(nodes.some(node => node.key === 'profiler-frames') && nodes.some(node => node.key === 'legend-Frame, wait and other'),
        'Frame row or its legend is missing');
    assert(nodes.some(node => node.key === 'profiler-tab-Phases'), 'Phases table is missing');
    assert(!nodes.some(node => node.key === 'profiler-details'), 'Unselected trace retained an empty details pane');
    assert(nodes.some(node => node.key === 'Timers'), 'Timers table is not the default');
    await click(inspector, 'profiler-tab-Phases');
    nodes = await waitSnapshot(inspector, data => data.some(node => node.key === 'Phases'), 'Phases table did not open');
    const phaseHeader = profilerTable(nodes).find(node => node.key === 'column:c0');
    await request(['input', 'click', '--pid', String(inspector), '--x', String(phaseHeader.bounds.x + phaseHeader.bounds.width / 2),
        '--y', String(phaseHeader.bounds.y + phaseHeader.bounds.height / 2)]);
    nodes = await snapshot(inspector);
    await wheelNode(inspector, profilerTable(nodes).find(node => node.key === 'body'), 5000);
    nodes = await waitSnapshot(inspector, data => data.some(node => node.key === 'summary-row-Frame'),
        'Frame summary is missing');
    const table = profilerTable(nodes);
    const header = table.find(node => node.key === 'column:c2');
    const totalCell = branch(nodes, 'summary-row-Frame').find(node => node.key === 'column:c2');
    assert(header && totalCell, 'Frame summary is missing');
    assert(Math.abs(header.bounds.x - totalCell.bounds.x) < 1 && Math.abs(header.bounds.width - totalCell.bounds.width) < 1,
        'Numeric table header and cells are not aligned');
    assert(!/cpu\.instrumented|submit\.prepare-to-observed/.test(text(nodes, 'profiler-summary')),
        'Phase table retained raw source titles');
    await capture(inspector, 'timeline');
    nodes = await selectRenderedFrame(inspector, nodes);
    const details = text(nodes, 'profiler-details').split('\n');
    assert(details.includes('Pump'), 'Frame details lost pump correlation');
    assert.match(details[details.indexOf('Pump') + 1], /^[1-9]\d*$/, 'Frame pump correlation is invalid');
    const segments = segmentTimes(nodes);
    const duration = segments.Frame;
    assert(duration > 0, 'Frame interval is empty or reversed');
    const sum = Object.entries(segments).filter(([name]) => !['Frame', 'Wait'].includes(name) && !name.startsWith('GPU '))
        .reduce((total, [, value]) => total + value, 0);
    assert(Math.abs(sum - duration) <= duration * 0.01, `Frame segments ${sum} do not sum to ${duration}`);
    nodes = await revealRow(inspector, 'summary-row-Render');
    const renderCells = branch(nodes, 'summary-row-Render').filter(node => node.content).map(node => node.content);
    assert(renderCells.length === 7 && renderCells.slice(2, 6).every(value => seconds(value) > 0),
        'Selected frame summary left timing cells empty');
    await resizeDetails(inspector);
    await click(inspector, 'profiler-zoom-selection');
    nodes = await snapshot(inspector);
    let times = rulerTimes(nodes);
    assert(times.length >= 2 && times.at(-1) - times[0] <= duration * 1.01,
        'Zoom selection did not fit the selected interval');
    await capture(inspector, 'rendered-frame');
    await dragRange(inspector);
    nodes = await revealRow(inspector, 'summary-row-Frame');
    const frameCells = branch(nodes, 'summary-row-Frame').filter(node => node.content).map(node => node.content);
    assert(frameCells.length === 7, 'Selected range lost the Frame summary');
    assert(Math.abs(seconds(frameCells[2]) - duration * 0.5) < duration * 0.02,
        'Range summary did not clip the enclosing frame');
    assert(frameCells[6].endsWith('*'), 'Boundary-crossing allocation traffic was reported as complete');
    for (let i = 0; i < 4; i++) await click(inspector, 'profiler-zoom-in');
    nodes = await snapshot(inspector);
    assert.equal(new Set(rulerTimes(nodes)).size, rulerTimes(nodes).length, 'Narrow ruler labels lost precision');
    const ruler = branch(nodes, 'profiler-ruler').filter(node => node.content);
    assert(ruler[0].key === 'ruler-base' && ruler.slice(1).every(node => node.content.startsWith('+')),
        'Ruler did not show a base plus offsets');
    const selectedSummary = text(nodes, 'profiler-summary');
    times = rulerTimes(nodes);
    for (let i = 0; i < 5; i++) await wheel(inspector, 'profiler-frames', -120, 'shift');
    nodes = await snapshot(inspector);
    assert.equal(text(nodes, 'profiler-summary'), selectedSummary, 'Panning changed the selected range');
    assert(rulerTimes(nodes)[0] > times[0], 'Shift+wheel did not pan the viewport');
    await capture(inspector, 'selected-frame');
    await click(inspector, 'profiler-fit');
    await click(inspector, 'profiler-frames');
    const escape = (await request(['input', 'key.down', '--pid', String(inspector), '--key', 'Escape']))
        .find(item => item.payload)?.payload.gestureId;
    await request(['input', 'key.up', '--pid', String(inspector), '--key', 'Escape', '--gesture', escape]);
    nodes = await snapshot(inspector);
    assert(!nodes.some(node => node.key === 'profiler-details'), 'Escape did not clear the selection');
    await click(inspector, 'profiler-tab-Memory');
    nodes = await waitSnapshot(inspector, data => profilerTable(data).find(node => node.key === 'body')
        ?.scrollOffset.y < 0.5, 'Memory table retained the previous tab scroll offset');
    const memory = profilerTable(nodes);
    const body = memory.find(node => node.key === 'body');
    const firstCounter = memory.find(node => node.key?.startsWith('summary-row-'));
    const counterNames = new Set();
    for (let i = 0; i < 200; i++) {
        const current = profilerTable(nodes);
        for (const node of current.filter(item => item.key?.startsWith('summary-row-'))) counterNames.add(node.key);
        const viewport = current.find(node => node.key === 'body');
        const end = Math.max(0, viewport.contentSize.y - viewport.bounds.height);
        if (viewport.scrollOffset.y >= end - 0.5) break;
        const next = Math.min(end, viewport.scrollOffset.y + 24);
        await wheelNode(inspector, viewport, -1);
        nodes = await waitSnapshot(inspector, data => profilerTable(data).find(node => node.key === 'body')
            ?.scrollOffset.y >= next - 0.5, 'Memory table did not scroll');
    }
    for (const owner of ['Unknown', 'LayerTarget', 'GlyphAtlas', 'ClipAtlas', 'Staging', 'Image', 'Buffer']) {
        assert(counterNames.has('summary-row-GPU live requirements / ' + owner), 'Owner name mapping lost ' + owner);
    }
    await wheelNode(inspector, body, 5000);
    await waitSnapshot(inspector, data => {
        const current = profilerTable(data);
        const viewport = current.find(node => node.key === 'body');
        const row = current.find(node => node.key === firstCounter.key);
        return viewport?.scrollOffset.y < 0.5 && row && Math.abs(row.bounds.y - viewport.bounds.y) < 0.5;
    }, 'Memory table did not return its first row to the viewport top');
    await capture(inspector, 'memory');
    await click(inspector, 'profiler-tab-Resources');
    nodes = await snapshot(inspector);
    assert(content(nodes).includes('Image'), 'Image resource kind mapping was lost');
    assert(!content(nodes).includes('Unknown owner'), 'Ownerless resources acquired an Unknown owner label');
    await capture(inspector, 'resources');
    const resourceWidths = Array.from({length: 7}, (_, column) =>
        profilerTable(nodes).find(node => node.key === 'column:c' + column).bounds.width);
    for (const tab of ['Types', 'Phases', 'Memory', 'Resources']) {
        const viewport = profilerTable(nodes).find(node => node.key === 'body');
        if (viewport.contentSize.y > viewport.bounds.height + 0.5) {
            await wheelNode(inspector, viewport, -5000);
            await waitSnapshot(inspector, data => profilerTable(data).find(node => node.key === 'body')
                ?.scrollOffset.y > 0.5, 'Table did not scroll before switching tabs');
        }
        await click(inspector, 'profiler-tab-' + tab);
        nodes = await waitSnapshot(inspector, data => profilerTable(data).find(node => node.key === 'body')
            ?.scrollOffset.y < 0.5, tab + ' retained the previous tab scroll offset');
    }
    assert.deepEqual(Array.from({length: 7}, (_, column) =>
        profilerTable(nodes).find(node => node.key === 'column:c' + column).bounds.width),
    resourceWidths, 'Resources retained column widths from another tab');
    const rows = nodes.filter(node => node.key.startsWith('profiler-event-'));
    assert(rows.length > 0, 'Resource table is empty');
    const resourceCells = rows.map(row => branch(nodes, row.key).filter(node => node.content).map(node => node.content));
    assert(resourceCells.some(cells => /[\d.] (B|KiB|MiB|GiB)/.test(cells[4])), 'Resource bytes are not human-readable');
    assert(resourceCells.every(cells => cells[1] !== '—'), 'Resource duration did not show lifetime or live');
    assert(resourceCells.every(cells => !cells[3].includes('live before recording') && !cells[3].startsWith('vulkan.')),
        'Resource name retained lifecycle or API text');
    assert(resourceCells.some(cells => /×| (B|KiB|MiB|GiB) /.test(cells[3])), 'Allocation name has no dimensions or size');
    assert(resourceCells.every(cells => !/Resource \d+/.test(cells[5])), 'Owner chain retained an unnamed parent');
    await request(['input', 'click', '--pid', String(inspector), '--x', String(rows[0].bounds.x + rows[0].bounds.width / 2),
        '--y', String(rows[0].bounds.y + rows[0].bounds.height / 2)]);
    nodes = await snapshot(inspector);
    assert(text(nodes, 'profiler-details').includes('Kind'), 'Resource row selection lost its details');
    const bytes = value => {
        const match = value.match(/^([\d.]+) (B|KiB|MiB|GiB)$/);
        return match ? Number(match[1]) * 1024 ** ['B', 'KiB', 'MiB', 'GiB'].indexOf(match[2]) : NaN;
    };
    const sizes = data => data.filter(node => node.key?.startsWith('profiler-event-'))
        .map(row => bytes(branch(data, row.key).filter(node => node.content)[4].content)).filter(Number.isFinite);
    const descendingSizes = sizes(nodes);
    const bytesHeader = profilerTable(nodes).find(node => node.key === 'column:c4');
    await request(['input', 'click', '--pid', String(inspector), '--x', String(bytesHeader.bounds.x + bytesHeader.bounds.width / 2),
        '--y', String(bytesHeader.bounds.y + bytesHeader.bounds.height / 2)]);
    nodes = await snapshot(inspector);
    const ascendingSizes = sizes(nodes);
    assert(descendingSizes[0] >= descendingSizes.at(-1) && ascendingSizes[0] <= ascendingSizes.at(-1),
        'Resource Bytes sort did not change direction');
    await capture(inspector, 'selected-resource');
    const exportedPath = path.join(output, 'Fixture trace ü.json');
    await traceFile(inspector, 'Export', exportedPath);
    const exported = JSON.parse(await readFile(exportedPath, 'utf8'));
    validateChrome(exported);
    assert(!exported.traceEvents.some(event => event.goo?.GpuNs) || Object.keys(segments).some(name => name.startsWith('GPU ')),
        'GPU elapsed is missing from the frame details');
    await click(inspector, 'profiler-clear');
    nodes = await snapshot(inspector);
    assert(nodes.some(node => node.key === 'profiler-empty'), 'Clear retained the previous trace');
    const endpoint = (await request(['list'])).flatMap(item => item.targets).find(item => item.pid === target);
    for (const command of ['snapshot', 'profiler.start']) {
        const proxy = await faultProxy(endpoint, command);
        const client = launch('apps/Goo.DevTools/bin/Release/net10.0/Goo.DevTools.dll', 'fault-' + command,
            ['--pipe', proxy.pipe]);
        await snapshot(client);
        if (command === 'snapshot') {
            await waitSnapshot(client, data => proxy.rejected && !proxy.disconnected && proxy.snapshots >= 4
                && content(data).includes('Goo profiler fixture'), 'Errored snapshot did not resume automatic snapshots');
        } else {
            await click(client, 'tab-profiler');
            await waitSnapshot(client, data => data.find(node => node.key === 'profiler-record')?.disabled === false);
            await click(client, 'profiler-record');
            await waitSnapshot(client, data => proxy.rejected && proxy.disconnected
                && status(data).startsWith('Complete ·') && data.some(node => node.key === 'profiler-problem')
                && data.find(node => node.key === 'profiler-record')?.disabled === true,
            'Errored profiler.start did not disconnect');
        }
        console.log(`profiler-ui: fault=${command} rejected=verified snapshots=${proxy.snapshots} disconnected=${proxy.disconnected}`);
        await stopChild(client);
        await rm(proxy.descriptorPath, {force: true});
    }
    await stopChild(inspector);
    await stopChild(target);
    const offline = launch('apps/Goo.DevTools/bin/Release/net10.0/Goo.DevTools.dll', 'offline-devtools', ['--pid', String(target)]);
    await snapshot(offline);
    await click(offline, 'tab-profiler');
    assert.equal((await snapshot(offline)).find(node => node.key === 'profiler-record')?.disabled, true,
        'Offline round trip still had a live recording target');
    await traceFile(offline, 'Import', exportedPath);
    assert(status(await snapshot(offline)).includes('Imported Fixture trace ü.json'), 'Imported trace identity is not visible');
    const roundTripPath = path.join(output, 'round-trip.json');
    await traceFile(offline, 'Export', roundTripPath);
    const roundTrip = JSON.parse(await readFile(roundTripPath, 'utf8'));
    validateChrome(roundTrip);
    assert.deepEqual(roundTrip.goo, exported.goo, 'Round trip lost Goo metadata or completion state');
    assert.deepEqual(roundTrip.traceEvents.filter(event => event.goo).map(event => event.goo),
        exported.traceEvents.filter(event => event.goo).map(event => event.goo), 'Round trip lost record details, nulls or correlation ids');
    await capture(offline, 'imported-trace');
    console.log(`profiler-files: real_fixture_records=${roundTrip.traceEvents.filter(event => event.goo).length} offline_round_trip=lossless chrome_format=validated`);
    const precision = structuredClone(exported);
    precision.goo.originTicks = '9007199254740993';
    precision.goo.start.originTicks = precision.goo.originTicks;
    precision.goo.partial = true;
    precision.goo.dropped = '7';
    precision.goo.reason = 'Gap and integer-precision format fixture';
    const preciseRecords = precision.traceEvents.filter(event => event.goo).map(event => event.goo);
    const oldResource = preciseRecords.find(record => record.Resource !== null)?.Resource;
    assert(oldResource, 'Real trace contains no resource identity');
    for (const record of preciseRecords) {
        if (record.Resource === oldResource) record.Resource = '18446744073709551614';
        if (record.Parent === oldResource) record.Parent = '18446744073709551614';
    }
    const gap = Object.fromEntries(Object.keys(preciseRecords[0]).map(key => [key, null]));
    Object.assign(gap, {Sequence: (BigInt(precision.goo.lastSequence) + 1n).toString(),
        Kind: 'gap', Ticks: precision.goo.endTicks, EndTicks: precision.goo.endTicks, Window: '',
        Event: '0', Category: '0', Result: '0', Name: 'Format gap fixture', Source: 'fixture.gap',
        Unit: 'count', Validity: 'partial', Chrome: '', Value: '7'});
    precision.goo.budgetFull = true;
    precision.goo.lastSequence = precision.goo.nextSeq = (BigInt(gap.Sequence) + 100n).toString();
    precision.traceEvents.push({ph: 'i', name: gap.Name, cat: gap.Source, pid: 1, tid: 1,
        ts: Number(BigInt(gap.Ticks) * 1000000n) / Number(BigInt(precision.goo.frequency)), s: 't', goo: gap});
    const precisionPath = path.join(output, 'gap-precision-fixture.json');
    await writeFile(precisionPath, JSON.stringify(precision));
    await traceFile(offline, 'Import', precisionPath);
    assert(text(await snapshot(offline), 'profiler-problem').includes('7 dropped'),
        'Imported gap or dropped-data status was lost');
    const precisePath = path.join(output, 'gap-precision-roundtrip.json');
    await traceFile(offline, 'Export', precisePath);
    const precise = JSON.parse(await readFile(precisePath, 'utf8'));
    assert.deepEqual(precise.goo, precision.goo, 'Gap, completion or exact origin metadata was lost');
    assert.deepEqual(precise.traceEvents.filter(event => event.goo).map(event => event.goo),
        precision.traceEvents.filter(event => event.goo).map(event => event.goo), 'Gap record or 64-bit resource identity was lost');
    const span = Math.max(1, exported.traceEvents.find(event => event.ph === 'X' && event.dur > 0).dur);
    const external = {traceEvents: [
        {ph: 'M', name: 'process_name', pid: 71, args: {name: 'External fixture'}},
        {ph: 'M', name: 'thread_name', pid: 71, tid: 11, args: {name: 'Imported thread'}},
        {ph: 'B', name: 'Imported work', cat: 'external', pid: 71, tid: 11, ts: 100, args: {label: 'begin'}},
        {ph: 'i', name: 'Instant', cat: 'external', pid: 71, tid: 11, ts: 100 + span / 4, s: 't'},
        {ph: 'I', name: 'Legacy instant', cat: 'external', pid: 71, tid: 11, ts: 100 + span / 3},
        {ph: 'C', name: 'Imported counter', pid: 71, tid: 11, ts: 100 + span / 4, args: {bytes: 17.5, delta: -1.25}},
        {ph: 's', name: 'Link', cat: 'external', id: '9007199254740993', pid: 71, tid: 11, ts: 100 + span / 2},
        {ph: 't', name: 'Link', cat: 'external', id: '9007199254740993', pid: 71, tid: 11, ts: 100 + span * 0.6},
        {ph: 'X', name: 'Imported target', cat: 'external', pid: 71, tid: 12, ts: 100 + span / 2, dur: span / 4},
        {ph: 'f', name: 'Link', cat: 'external', id: '9007199254740993', pid: 71, tid: 12, ts: 100 + span * 0.6, bp: 'e'},
        {ph: 'E', pid: 71, tid: 11, ts: 100 + span, args: {label: 'end'}},
        {ph: 'X', name: 'Crossing A', cat: 'external', pid: 71, tid: 13, ts: 100, dur: span * 0.8},
        {ph: 'X', name: 'Crossing B', cat: 'external', pid: 71, tid: 13, ts: 100 + span * 0.6, dur: span * 0.8},
        {ph: '?', name: 'Future event', pid: 71, tid: 11, ts: 100 + span},
        {ph: 'M', name: 'process_name', pid: 72, args: {name: 'External fixture'}},
        {ph: 'C', name: 'Imported counter', pid: 72, tid: 11, ts: 100 + span / 4, args: {bytes: 19.5}},
    ]};
    const externalObjectPath = path.join(output, 'external-object.json');
    await writeFile(externalObjectPath, JSON.stringify(external));
    await traceFile(offline, 'Import', externalObjectPath);
    const externalPath = path.join(output, 'external-subset.json');
    await writeFile(externalPath, JSON.stringify(external.traceEvents));
    await traceFile(offline, 'Import', externalPath);
    assert(content(await snapshot(offline)).includes('unsupported Chrome'), 'Unknown Chrome events were not reported');
    assert(content(await snapshot(offline)).includes('External fixture'), 'Chrome process metadata was lost');
    await click(offline, 'profiler-tab-Memory');
    assert(content(await snapshot(offline)).includes('-1.25'), 'Fractional or negative Chrome counter was lost');
    await capture(offline, 'imported-counters');
    const canonicalPath = path.join(output, 'external-canonical.json');
    await traceFile(offline, 'Export', canonicalPath);
    const canonical = JSON.parse(await readFile(canonicalPath, 'utf8'));
    validateChrome(canonical);
    const externalRecords = canonical.traceEvents.filter(event => event.goo).map(event => event.goo);
    assert(!externalRecords.some(record => record.Kind === 'metadata'), 'Chrome names became timeline events');
    assert.equal(new Set(canonical.traceEvents.filter(event => event.ph === 'C').map(event => event.name)).size, 3,
        'Chrome counter series or processes were merged');
    assert(externalRecords.some(record => record.Kind === 'duration' && record.Chrome.includes('"ph":"B"') && record.Chrome.includes('"ph":"E"')),
        'Begin/end import lost its duration or end arguments');
    assert(externalRecords.some(record => record.Chrome.includes('9007199254740993')), 'Imported flow id lost integer precision');
    const importedFlowIds = new Map();
    for (const event of canonical.traceEvents.filter(event => event.goo?.Source === 'chrome.flow')) {
        const original = JSON.parse(event.goo.Chrome)[0];
        const key = event.goo.Window + ':' + event.cat + ':' + original.id;
        if (importedFlowIds.has(key)) assert.equal(event.id, importedFlowIds.get(key), 'Projected Chrome flow endpoints changed identity');
        else importedFlowIds.set(key, event.id);
        assert.equal(event.ph, original.ph, 'Exported Chrome flow direction changed');
    }
    assert(externalRecords.every(record => record.Category === '-1'), 'Imported events became native Goo frame phases');
    assert(externalRecords.some(record => record.Name.startsWith('Unsupported ?')), 'Unknown event became a native phase');
    const badCases = [
        ['negative-duration', {traceEvents: [{ph: 'X', name: 'bad', pid: 1, tid: 1, ts: 0, dur: -1}]}, 'Invalid Chrome duration'],
        ['unmatched-end', {traceEvents: [{ph: 'E', pid: 1, tid: 1, ts: 0}]}, 'Unmatched Chrome end event'],
        ['unmatched-begin', {traceEvents: [{ph: 'B', name: 'bad', pid: 1, tid: 1, ts: 0}]}, 'Unmatched Chrome begin event'],
        ['missing-process', {traceEvents: [{ph: 'i', name: 'bad', tid: 1, ts: 0}]}, 'Chrome event requires an integer pid'],
        ['long-name', {traceEvents: [{ph: 'i', name: 'x'.repeat(4097), pid: 1, tid: 1, ts: 0}]}, 'Trace field exceeds its size limit'],
        ['large-arguments', {traceEvents: [{ph: 'i', name: 'bad', pid: 1, tid: 1, ts: 0, args: {data: 'x'.repeat(32769)}}]}, 'Chrome event arguments are too large'],
        ['future-goo-version', {...exported, goo: {...exported.goo, format: 'goo.profiler/2'}}, 'Unsupported Goo trace file version'],
    ];
    const emptyPath = path.join(output, 'empty.json');
    await writeFile(emptyPath, '');
    await traceFile(offline, 'Import', emptyPath, 'Trace input must be a nonempty regular file');
    if (process.platform === 'linux') {
        await traceFile(offline, 'Import', '/dev/zero', 'Trace input must be a nonempty regular file');
        const fifo = path.join(output, 'trace.fifo');
        await run('mkfifo', [fifo]);
        try { await traceFile(offline, 'Import', fifo, 'Trace input must be a nonempty regular file'); }
        finally { await rm(fifo); }
    }
    for (const [name, data, error] of badCases) {
        const filename = path.join(output, name + '.json');
        await writeFile(filename, JSON.stringify(data));
        await traceFile(offline, 'Import', filename, error);
        assert(status(await snapshot(offline)).includes('Imported external-subset.json'), 'Failed import replaced the retained trace');
    }
    const infinitePath = path.join(output, 'nonfinite.json');
    await writeFile(infinitePath, '{"traceEvents":[{"ph":"X","name":"bad","pid":1,"tid":1,"ts":1e400,"dur":1}]}');
    await traceFile(offline, 'Import', infinitePath, 'Chrome timestamp or duration is out of range');
    const eventLimitPath = path.join(output, 'too-many-events.json');
    await writeFile(eventLimitPath, '{"traceEvents":[' + Array(524289).fill('{}').join(',') + ']}');
    await traceFile(offline, 'Import', eventLimitPath, 'exceeds 524288 events');
    await rm(eventLimitPath);
    const oversizedPath = path.join(tmpdir(), `goo-oversized-trace-${process.pid}.json`);
    try {
        const file = await open(oversizedPath, 'w');
        await file.truncate(256 * 1024 * 1024 + 1);
        await file.close();
        await traceFile(offline, 'Import', oversizedPath, 'Trace file exceeds the 256 MiB limit');
    } finally { await rm(oversizedPath, {force: true}); }
    await click(offline, 'profiler-file-cancel');
    const retainedPath = path.join(output, 'retained-after-errors.json');
    await traceFile(offline, 'Export', retainedPath);
    const retained = JSON.parse(await readFile(retainedPath, 'utf8'));
    assert.deepEqual(retained.traceEvents.filter(event => event.goo).map(event => event.goo), externalRecords,
        'Invalid import corrupted the previous trace');
    console.log('profiler-files: chrome_subset=verified crossing_slices=partitioned flow_ids=preserved invalid_imports=atomic file_event_name_limits=verified');
    console.log('profiler-ui: real_fixture=verified busy=connected owners=8 frame_row=verified segment_sum=verified gpu_elapsed=verified selection=stable clipped_range=verified scrolling=verified tables=verified screenshots=7 clear=verified');
} catch (error) {
    const inspector = children[1]?.pid;
    if (inspector) {
        try { await writeFile(path.join(output, 'failure-snapshot.json'), JSON.stringify(await snapshot(inspector))); } catch {}
    }
    throw error;
} finally {
    for (const child of children.reverse()) child.kill('SIGTERM');
    for (const proxy of proxies) proxy.close();
    await Promise.all(descriptors.map(file => rm(file, {force: true})));
}
