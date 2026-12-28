from concurrent.futures import ThreadPoolExecutor
import base64
from contextlib import contextmanager
import json
import os
import secrets
import selectors
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

root = Path(__file__).resolve().parents[1]
web = root / 'artifacts/web/wwwroot'
dotnet = Path(shutil.which('dotnet')).resolve().parent
sdk = subprocess.check_output(['dotnet', '--version'], cwd=root, text=True).strip()
fsharp = dotnet / 'sdk' / sdk / 'FSharp'
version = json.loads((root / 'global.json').read_text())['msbuild-sdks']['Gsharp.NET.Sdk']
nuget = Path(os.getenv('NUGET_PACKAGES', Path.home() / '.nuget/packages'))
gsharp = nuget / 'gsharp.net.sdk.compiler.linux-x64' / version / 'tools/net10.0/linux-x64'
powershell = Path(subprocess.check_output(['pwsh', '-NoProfile', '-Command', '$PSHOME'], text=True).strip())
refs = max((dotnet / 'packs/Microsoft.NETCore.App.Ref').glob('11.0.*/ref/net11.0'),
           key=lambda p: tuple(map(int, p.parents[1].name.split('-')[0].split('.'))))
lock = threading.Lock()


@contextmanager
def sandbox(source, extra, command):
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp)
        (path / 'source').write_text(source)
        (path / 'passwd').write_text(f'goo:x:{os.getuid()}:{os.getgid()}:goo:/tmp:/bin/sh\n')
        args = ['prlimit', '--core=0', '--cpu=15', '--fsize=268435456', '--nofile=2048', '--',
                'bwrap', '--unshare-all', '--unshare-user', '--disable-userns', '--new-session',
                '--die-with-parent', '--clearenv', '--proc', '/proc', '--dev', '/dev',
                '--size', '67108864', '--tmpfs', '/tmp', '--chdir', '/tmp',
                '--setenv', 'HOME', '/tmp', '--setenv', 'DOTNET_ROOT', '/dotnet',
                '--setenv', 'LANG', 'C.UTF-8', '--setenv', 'DOTNET_PROCESSOR_COUNT', '2',
                '--setenv', 'DOTNET_EnableDiagnostics', '0', '--setenv', 'DOTNET_GCHeapHardLimit', '20000000',
                '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib', '/lib64']
        mounts = {'/usr/lib': '/usr/lib', '/etc/passwd': path / 'passwd', '/source': path / 'source',
                  '/dotnet/shared': dotnet / 'shared', '/dotnet/host': dotnet / 'host',
                  '/dotnet/dotnet': dotnet / 'dotnet'}
        for dest, src in mounts.items():
            args += ['--ro-bind', str(src), dest]
        process = subprocess.Popen(args + extra + command, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                   stderr=subprocess.STDOUT, bufsize=0)
        try:
            yield process
        finally:
            if process.poll() is None:
                process.kill()
            process.wait()
            process.stdout.close()
            process.stdin.close()


def compile_cell(lang, source):
    name = 'Play' + secrets.token_hex(8)
    bindings = ['--ro-bind', str(refs), '/refs', '--ro-bind', str(web / 'playground/refs/Goo.dll'), '/Goo.dll']
    if lang == 'fsharp':
        bindings += ['--ro-bind', str(fsharp.parent), '/sdk']
        cmd = ['/dotnet/dotnet', '/sdk/FSharp/fsc.dll', '--target:library', '--targetprofile:netcore',
               '--noframework', '--nologo', '-r:/sdk/FSharp/FSharp.Core.dll', '-r:/Goo.dll',
               '--out:' + name + '.dll', 'Play.fs']
        cmd += ['-r:/refs/' + p.name for p in refs.glob('*.dll')]
        filename = 'Play.fs'
    else:
        bindings += ['--ro-bind', str(gsharp), '/compiler']
        cmd = ['/dotnet/dotnet', '/compiler/gsc.dll', '--workers:1', '/target:library', '/targetframework:net11.0',
               '/out:' + name + '.dll', '/assemblyname:' + name, '/r:/Goo.dll', 'Play.gs']
        cmd += ['/r:/refs/' + p.name for p in refs.glob('*.dll')]
        filename = 'Play.gs'
    bindings += ['--symlink', '/source', '/tmp/' + filename, '--ro-bind', '/usr/bin/cat', '/cat',
                 '--ro-bind', '/usr/bin/bash', '/bash']
    run = ['/bash', '-c', '"$@" >errors 2>&1 && /cat ' + name + '.dll || { /cat errors; exit 1; }', 'compiler', *cmd]
    with sandbox(source, bindings, run) as proc:
        data = proc.communicate(timeout=15)[0]
        if proc.returncode or not data.startswith(b'MZ'):
            raise ValueError(data[:1800].decode(errors='replace') or 'Compiler failed')
        return data


class PowerShell:
    process = None
    token = None

    def close(self):
        if self.process:
            self.expiry.cancel()
            self.worker.__exit__(None, None, None)
            self.process = None

    def expire(self, token):
        with lock:
            if token == self.token:
                self.close()

    def render(self, request):
        if 'source' in request:
            self.close()
            socket = Path(os.environ['XDG_RUNTIME_DIR']) / os.environ['WAYLAND_DISPLAY']
            bindings = ['--ro-bind', str(socket), '/run/wayland', '--setenv', 'XDG_RUNTIME_DIR', '/run',
                        '--setenv', 'WAYLAND_DISPLAY', 'wayland', '--ro-bind', str(powershell), '/pwsh',
                        '--ro-bind', str(root / 'artifacts/starters/powershell/GooStarter/lib'), '/goo',
                        '--setenv', 'LD_LIBRARY_PATH', '/goo/runtimes/linux-x64/native',
                        '--ro-bind', '/usr/share/vulkan/icd.d/lvp_icd.json', '/usr/share/vulkan/icd.d/lvp_icd.json',
                        '--ro-bind', '/usr/share/fonts', '/usr/share/fonts', '--ro-bind', '/usr/share/X11', '/usr/share/X11',
                        '--ro-bind', str(root / 'site/preview.ps1'), '/preview.ps1']
            run = ['/dotnet/dotnet', '/pwsh/pwsh.dll', '-NonInteractive', '-NoProfile', '-File', '/preview.ps1']
            self.worker = sandbox(request['source'], bindings, run)
            self.process = self.worker.__enter__()
        elif not self.process or self.token != request.get('token'):
            raise ValueError('Run the preview again to reconnect.')
        else:
            point = f"{int(request['x'])} {int(request['y'])}\n"
            self.process.stdin.write(point.encode())
            self.expiry.cancel()
        self.token = secrets.token_hex(16)
        self.expiry = threading.Timer(120, self.expire, [self.token])
        self.expiry.daemon = True
        self.expiry.start()
        with selectors.DefaultSelector() as selector:
            selector.register(self.process.stdout, selectors.EVENT_READ)
            data = bytearray()
            deadline = time.monotonic() + 12
            while len(data) < 3000000 and selector.select(timeout=max(0, deadline - time.monotonic())):
                chunk = self.process.stdout.read(65536)
                if not chunk:
                    break
                data.extend(chunk)
                if data.endswith(b'\n') and data.rsplit(b'\n', 2)[-2].startswith(b'iVBORw0KGgo'):
                    png = base64.b64decode(data.rsplit(b'\n', 2)[-2], validate=True)
                    return png
        self.close()
        raise ValueError(data[:1600].decode(errors='replace') or 'Preview timed out.')


preview = PowerShell()
pool = ThreadPoolExecutor(max_workers=1)


class Site(SimpleHTTPRequestHandler):
    def do_POST(self):
        origin = f'127.0.0.1:{self.server.server_port}'
        if (self.headers.get('Host') != origin or self.headers.get('Origin') != f'http://{origin}'
                or self.headers.get('Content-Type') != 'application/json'):
            return self.send_error(403)
        if self.path not in ['/playground/' + lang for lang in ('fsharp', 'gsharp', 'powershell')]:
            return self.send_error(404)
        length = self.headers.get('Content-Length', '')
        size = int(length) if length.isdecimal() and len(length) <= 5 else 0
        if not 0 < size <= 65536:
            return self.send_error(413)
        lang = self.path.split('/')[-1]
        try:
            request = json.loads(self.rfile.read(size))
            if not isinstance(request, dict) or not isinstance(request.get('source', ''), str):
                return self.send_error(400)
            with lock:
                if lang == 'powershell':
                    result = pool.submit(preview.render, request).result()
                    token = preview.token
                else:
                    result = compile_cell(lang, request['source'])
                    token = None
        except (KeyError, TypeError, OSError, ValueError, subprocess.TimeoutExpired) as e:
            self.send_response(422)
            self.send_header('Content-Type', 'text/plain; charset=utf-8')
            self.end_headers()
            self.wfile.write(str(e).encode())
            return
        self.send_response(200)
        if token:
            self.send_header('X-Preview', token)
        self.send_header('Content-Type', 'image/png' if token else 'application/octet-stream')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(result)))
        self.end_headers()
        self.wfile.write(result)


if __name__ == '__main__':
    if os.environ.get('GOO_HEADLESS_WAYLAND') != '1':
        sys.exit('Run site/serve.sh to start the local playground.')
    os.chdir(web)
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8754
    with ThreadingHTTPServer(('127.0.0.1', port), Site) as server:
        try:
            server.serve_forever()
        finally:
            preview.close()
