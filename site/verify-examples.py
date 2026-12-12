import itertools
import json
import os
import signal
import socket
import statistics
import subprocess
import time
from pathlib import Path

root = Path(__file__).resolve().parents[1]
samples = root / 'artifacts/starters'
expected = root / 'site/wwwroot/examples'


def profile(pid):
    runtime = Path(os.environ['XDG_RUNTIME_DIR']) / 'goo'
    address = next(p for p in runtime.glob(f'goo-{pid}-*') if p.is_socket())
    with socket.socket(socket.AF_UNIX) as sock, sock.makefile() as stream:
        sock.settimeout(10)
        sock.connect(str(address))
        ids = itertools.count()

        def call(command, **payload):
            token = str(next(ids))
            message = dict(type='request', id=token, command=command, payload=payload)
            sock.sendall((json.dumps(message) + '\n').encode())
            for line in stream:
                response = json.loads(line)
                if response.get('id') == token:
                    if not response.get('ok'):
                        raise RuntimeError(response)
                    return response['payload']
            raise RuntimeError('Disconnected from Goo')

        def click():
            call('input', event='click', x=82, y=85)
            time.sleep(0.035)

        for _ in range(6):
            click()
        info = call('profiler.start', bufferBytes=4194304)
        for _ in range(50):
            click()
        trace = info['traceId']
        call('profiler.stop', traceId=trace)
        seq = '0'
        records = []
        for _ in range(100):
            batch = call('profiler.read', traceId=trace, afterSeq=seq, maxBytes=262144)
            if batch['dropped'] or batch['partial']:
                raise RuntimeError('Incomplete profile')
            records.extend(r for r in batch['records'] if r['kind'] == 'duration' and r['source'] == 'cpu.phase')
            seq = batch['nextSeq']
            if not batch['more'] and batch['state'] == 'Complete':
                break
            time.sleep(0.02)
        else:
            raise TimeoutError('Profile did not complete')
    phases = info['phaseNames']
    active = {r['pumpId'] for r in records if phases[int(r['eventId'])] == 'Build'}
    return [1000 * (int(r['endTicks']) - int(r['ticks'])) / int(info['frequency'])
            for r in records if phases[int(r['eventId'])] == 'Frame' and r['pumpId'] in active]


def verify(directory):
    powershell = directory.name == 'powershell'
    command = ['pwsh', '-NoProfile', '-Command', '$PID; & ./Start.ps1'] if powershell else [
        'dotnet', 'bin/Release/net10.0/GooStarter.dll']
    env = dict(os.environ, GOO_DEVTOOLS='1', GOO_DEVTOOLS_INPUT='1')
    with subprocess.Popen(command, cwd=directory, env=env, start_new_session=True, stdout=subprocess.PIPE, text=True) as process:
        try:
            pid = process.stdout.readline().strip() if powershell else str(process.pid)

            def goo(*args):
                return subprocess.check_output(['goo', *args, '--pid', pid], cwd=directory)

            def check(count):
                snapshot = json.loads(goo('snapshot', '--json').splitlines()[-1])
                if not any(node['text'] == f'Count: {count}' for node in snapshot['payload']['added']):
                    raise RuntimeError(f'Expected count {count}')

            check(0)
            for name in ['before.png', 'after.png']:
                if name == 'after.png':
                    goo('input', 'click', '--x', '82', '--y', '85')
                    check(1)
                goo('capture', '--output', name)
                if (directory / name).read_bytes() != (expected / name).read_bytes():
                    raise RuntimeError(f'Render changed in {directory.name}/{name}')
            frames = profile(pid)
            check(57)
            p95 = statistics.quantiles(frames, n=100, method='inclusive')[94]
            print(f'{directory.name}: {len(frames)} rebuilt frames, CPU p95 {p95:.2f} ms')
        finally:
            if process.poll() is None:
                os.killpg(process.pid, signal.SIGTERM)


for slug in ['csharp', 'fsharp', 'gsharp', 'visual-basic', 'powershell']:
    verify(samples / slug)
