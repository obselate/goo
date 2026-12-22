package Goo.DevTools.Cli

import Goo.DevTools.Cli.CommandLine
import System
import System.Collections.Generic
import System.ComponentModel
import System.Diagnostics
import System.Globalization
import System.IO
import System.Linq

internal shared class AndroidDiscovery {
    private const SocketPrefix string = "goo-devtools-"
    private const AbstractPrefix string = "localabstract:"

    func ShouldScan() bool {
        if Eq(Environment.GetEnvironmentVariable("GOO_NO_ADB"), "1") { return false }
        if !Blank(Environment.GetEnvironmentVariable("GOO_ADB")) { return true }
        return Blank(Environment.GetEnvironmentVariable("GOO_DEVTOOLS_DIR"))
    }

    func FindAdb() string? {
        let exe = OperatingSystem.IsWindows() ? "adb.exe" : "adb"
        if let explicit = Environment.GetEnvironmentVariable("GOO_ADB") && !Blank(explicit) {
            return File.Exists(explicit) ? explicit : nil
        }
        if let pathEnv = Environment.GetEnvironmentVariable("PATH") {
            for entry in pathEnv.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries) {
                let candidate = Path.Combine(entry.Trim(), exe)
                if File.Exists(candidate) { return candidate }
            }
        }
        let sdkDirs = List[string]()
        for envName in []string{"ANDROID_HOME", "ANDROID_SDK_ROOT"} {
            if let v = Environment.GetEnvironmentVariable(envName) && !Blank(v) { sdkDirs.Add(v) }
        }
        if OperatingSystem.IsWindows() {
            let local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)
            if !Blank(local) { sdkDirs.Add(Path.Combine(local, "Android", "Sdk")) }
        } else {
            let home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile)
            if !Blank(home) {
                if OperatingSystem.IsMacOS() { sdkDirs.Add(Path.Combine(home, "Library", "Android", "sdk")) }
                else { sdkDirs.Add(Path.Combine(home, "Android", "Sdk")) }
            }
        }
        for sdk in sdkDirs {
            let candidate = Path.Combine(sdk, "platform-tools", exe)
            if File.Exists(candidate) { return candidate }
        }
        return nil
    }

    func ParseDevices(output string) IReadOnlyList[string] {
        let devices = List[string]()
        for raw in output.Split('\n') {
            let line = raw.Trim()
            if line.Length == 0 || line.StartsWith("List of devices", OrdI)
                || line.StartsWith("*", Ord) { continue }
            let parts = line.Split([]char{' ', '\t'}, StringSplitOptions.RemoveEmptyEntries)
            if parts.Length >= 2 && Eq(parts[1], "device") && !devices.Contains(parts[0], Cmp) {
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
            if !line.Contains("@$SocketPrefix", Ord) { continue }
            let parts = line.Split([]char{' ', '\t'}, StringSplitOptions.RemoveEmptyEntries)
            if parts.Length == 0 { continue }
            let path = parts[parts.Length - 1]
            if !path.StartsWith("@$SocketPrefix", Ord) { continue }
            let name = path[1 ..]
            if name.Length <= SocketPrefix.Length { continue }
            let isListen = parts.Length >= 7 && Eq(parts[3], "00010000") && Eq(parts[5], "01")
            let target = isListen ? listening : fallback
            if !target.Contains(name, Cmp) { target.Add(name) }
        }
        return listening.Count > 0 ? listening : fallback
    }

    func ParseForwards(output string, serial string) Dictionary[string, int32] {
        let forwards = Dictionary[string, int32](Cmp)
        for raw in output.Split('\n') {
            let line = raw.Trim()
            if line.Length == 0 { continue }
            let parts = line.Split([]char{' ', '\t'}, StringSplitOptions.RemoveEmptyEntries)
            if parts.Length < 3 || !Eq(parts[0], serial) { continue }
            if !parts[1].StartsWith("tcp:", OrdI) || !parts[2].StartsWith("$AbstractPrefix$SocketPrefix", Ord) {
                continue
            }
            if int32.TryParse(parts[1][4 ..], NumberStyles.None, CultureInfo.InvariantCulture, out var port)
                && port > 0 && port <= 65535 {
                let socket = parts[2][AbstractPrefix.Length ..]
                if !forwards.ContainsKey(socket) { forwards[socket] = port }
            }
        }
        return forwards
    }

    func Scan() IReadOnlyList[DiscoveryDescriptor] {
        let list = List[DiscoveryDescriptor]()
        if !ShouldScan() { return list }
        guard let adb = FindAdb() else { return list }
        guard let devOut = RunAdb(adb, []string{"devices"}, 3000) else { return list }
        let devices = ParseDevices(devOut)
        if devices.Count == 0 { return list }
        for serial in devices {
            guard let unixOut = RunAdb(adb, []string{"-s", serial, "shell", "cat", "/proc/net/unix"}, 2000) else {
                continue
            }
            let sockets = ParseGooAbstractSockets(unixOut)
            let fwdOut = RunAdb(adb, []string{"-s", serial, "forward", "--list"}, 1500) ?? ""
            let forwards = ParseForwards(fwdOut, serial)
            let activeSet = HashSet[string](sockets, Cmp)
            for kv in forwards {
                if !activeSet.Contains(kv.Key) {
                    let _ = RunAdb(adb, []string{"-s", serial, "forward", "--remove", "tcp:${kv.Value}"}, 1000)
                }
            }
            for socket in sockets {
                var port = 0
                var allocatedNew = false
                if forwards.TryGetValue(socket, out var existingPort) {
                    port = existingPort
                } else if let allocated = RunAdb(
                    adb, []string{"-s", serial, "forward", "tcp:0", "$AbstractPrefix$socket"}, 2000
                ) {
                    let trimmed = allocated.Trim()
                    if int32.TryParse(trimmed, NumberStyles.None, CultureInfo.InvariantCulture, out var parsed)
                        && parsed > 0 && parsed <= 65535 {
                        port = parsed
                        allocatedNew = true
                    }
                }
                if port <= 0 { continue }
                let pipe = "tcp://127.0.0.1:$port"
                if Discovery.TryProbeTcp(pipe, out var desc, 1000, "adb:$serial:$socket") {
                    list.Add(desc!!)
                } else if allocatedNew {
                    let _ = RunAdb(adb, []string{"-s", serial, "forward", "--remove", "tcp:$port"}, 1000)
                }
            }
        }
        return list
    }

    private func RunAdb(adb string, args[]string, timeoutMs int32) string? {
        try {
            let psi = ProcessStartInfo(adb){
                UseShellExecute = false,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                CreateNoWindow = true
            }
            for a in args { psi.ArgumentList.Add(a) }
            using let proc = Process.Start(psi)
            if proc == nil { return nil }
            let readTask = proc.StandardOutput.ReadToEndAsync()
            let errTask = proc.StandardError.ReadToEndAsync()
            if !proc.WaitForExit(timeoutMs) {
                try { proc.Kill(true) } catch (_ Exception) { }
                return nil
            }
            if proc.ExitCode != 0 { return nil }
            let _ = errTask.Wait(200)
            return readTask.Wait(200) ? readTask.Result : nil
        } catch (ex Exception) when ex is Win32Exception or IOException or InvalidOperationException {
            return nil
        }
    }
}
