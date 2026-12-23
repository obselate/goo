package Goo.DevTools.Cli

import Goo
import Goo.DevTools.Cli.CommandLine
import System
import System.Collections.Generic
import System.IO
import System.Linq
import System.Net.Sockets
import System.Text
import System.Threading

internal shared class AndroidDiscovery {
    private const MaxProcNetUnixBytes int32 = 2 * 1024 * 1024

    func ShouldScan(explicitProject string? = nil) bool {
        if Eq(Environment.GetEnvironmentVariable("GOO_NO_ADB"), "1") { return false }
        if !Blank(Environment.GetEnvironmentVariable("GOO_DEVTOOLS_DIR")) { return false }
        if !Blank(explicitProject) { return IsAndroidProject(explicitProject!!) }
        return true
    }

    func IsAndroidProject(path string) bool {
        try {
            let full = Path.GetFullPath(path)
            if File.Exists(full) { return ProjectFileTargetsAndroid(full) }
            if Directory.Exists(full) {
                let exts = []string{".gsproj", ".csproj", ".fsproj", ".vbproj"}
                for file in Directory.EnumerateFiles(full, "*.*proj") {
                    if exts.Any(e -> file.EndsWith(e, OrdI)) && ProjectFileTargetsAndroid(file) { return true }
                }
            }
            return false
        } catch (ex Exception) when ex is IOException or UnauthorizedAccessException or ArgumentException {
            return false
        }
    }

    private func ProjectFileTargetsAndroid(path string) bool {
        let text = File.ReadAllText(path)
        return text.Contains("-android", OrdI) || text.Contains("Goo.Android", OrdI)
    }

    func ParseDevices(output string) IReadOnlyList[string] {
        let devices = List[string]()
        for raw in output.Split('\n') {
            let line = raw.Trim()
            if line.Length == 0 { continue }
            let parts = line.Split([]char{' ', '\t'}, StringSplitOptions.RemoveEmptyEntries)
            if parts.Length >= 2 && Eq(parts[1], "device") && !parts[0].StartsWith('-')
                && !devices.Contains(parts[0], Cmp) {
                devices.Add(parts[0])
            }
        }
        return devices
    }

    func ParseGooAbstractSockets(procNetUnix string) IReadOnlyList[string] {
        let listening = List[string]()
        let fallback = List[string]()
        for raw in procNetUnix.Split('\n') {
            let line = raw.Trim()
            if !line.Contains("@${DiagnosticClientTransport.GooAbstractSocketPrefix}", Ord) { continue }
            let parts = line.Split([]char{' ', '\t'}, StringSplitOptions.RemoveEmptyEntries)
            if parts.Length == 0 { continue }
            let path = parts[parts.Length - 1]
            if path.Length < 2 || path[0] != '@' { continue }
            let name = path[1 ..]
            if !DiagnosticClientTransport.TryParseGooAbstractSocket(name, out var _pid, out var _seq) { continue }
            let isListen = parts.Length >= 7 && Eq(parts[3], "00010000") && Eq(parts[5], "01")
            let target = isListen ? listening : fallback
            if !target.Contains(name, Cmp) { target.Add(name) }
        }
        return listening.Count > 0 ? listening : fallback
    }

    func Scan() IReadOnlyList[DiscoveryDescriptor] {
        let list = List[DiscoveryDescriptor]()
        if !ShouldScan() { return list }
        let devOut = QueryDevices()
        if Blank(devOut) { return list }
        for serial in ParseDevices(devOut!!) {
            let unixOut = ReadProcNetUnix(serial)
            if Blank(unixOut) { continue }
            for socket in ParseGooAbstractSockets(unixOut!!) {
                if Discovery.TryProbeEndpoint("adb://$serial/$socket", out var desc, 1000) {
                    list.Add(desc!!)
                }
            }
        }
        return list
    }

    private func QueryDevices() string? {
        try {
            return DiagnosticClientTransport
                .QueryAdbHostAsync("host:devices", TimeSpan.FromMilliseconds(500), CancellationToken.None)
                .GetAwaiter().GetResult()
        } catch (ex Exception) when ex is SocketException or IOException or
            OperationCanceledException or TimeoutException {
            return nil
        }
    }

    private func ReadProcNetUnix(serial string) string? {
        try {
            using let cts = CancellationTokenSource(TimeSpan.FromMilliseconds(1500))
            using let stream = DiagnosticClientTransport
                .OpenAdbServiceAsync(serial, "exec:cat /proc/net/unix", TimeSpan.FromMilliseconds(1500), cts.Token)
                .GetAwaiter().GetResult()
            using let ms = MemoryStream()
            let buf = [8192]uint8
            while ms.Length < MaxProcNetUnixBytes {
                let toRead = int32(Math.Min(int64(buf.Length), int64(MaxProcNetUnixBytes) - ms.Length))
                let read = stream.ReadAsync(buf, 0, toRead, cts.Token).GetAwaiter().GetResult()
                if read <= 0 { break }
                ms.Write(buf, 0, read)
            }
            return Encoding.UTF8.GetString(ms.GetBuffer(), 0, int32(ms.Length))
        } catch (ex Exception) when ex is SocketException or IOException or
            OperationCanceledException or TimeoutException {
            return nil
        }
    }
}
