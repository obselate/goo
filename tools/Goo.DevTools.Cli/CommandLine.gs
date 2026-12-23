package Goo.DevTools.Cli

import System
import System.Collections.Generic
import System.Linq
import System.Text

internal data class CommandLine(
    Command string, Options IReadOnlyDictionary[string, string?], Positionals IReadOnlyList[string],
    Trailing IReadOnlyList[string], Environment IReadOnlyList[string]
) {
    func Has(name string) bool -> Options.ContainsKey(name)
    func Get(name string) string? -> Options.TryGetValue(name, out var v) ? v : nil

    data class Opt(Name string, Val string, Desc string) : IEquatable[Opt] { }
    data class CmdDef(Summary string, Usage string, Options[]Opt) { }

    shared {
        const Ord StringComparison = StringComparison.Ordinal
        const OrdI StringComparison = StringComparison.OrdinalIgnoreCase
        let Cmp StringComparer = StringComparer.Ordinal
        let CmpI StringComparer = StringComparer.OrdinalIgnoreCase
        func Blank(s string?) bool -> string.IsNullOrWhiteSpace(s)
        func Eq(a string?, b string?) bool -> string.Equals(a, b, Ord)
        func EqI(a string?, b string?) bool -> string.Equals(a, b, OrdI)
        func Req(ok bool, msg string) { if !ok { throw CliException(msg) } }

        func Opts(specs ...string)[]Opt -> specs.Select(s -> {
            let p = s.Split(':', 3)
            return Opt(p[0], p[1], p[2])
        }).ToArray()

        func Cmd(s string, u string, o[]Opt, tgt bool = false) CmdDef ->
            CmdDef(s, u, tgt ? Targets.Concat(o).ToArray() : o)

        const JsonSpec string = "json::Write success and errors as JSON on stdout."
        const PDesc string = "Project file or directory."
        let Targets[]Opt = Opts(
            "project:PATH:$PDesc", "pid:PID:Select a process ID.",
            "pipe:NAME:Select an exact pipe, socket, adb://, or loopback tcp://HOST:PORT endpoint.", "app:NAME:Match the application name.",
            "window:ID_OR_TITLE:Match a stable window ID or window title.",
            "latest::Select the newest match instead of rejecting several matches.",
            "wait:SECONDS:Wait for an endpoint. Default: 15. Maximum: 300.")
        let Commands Dictionary[string, CmdDef] = Dictionary[string, CmdDef](Cmp){
            ["dev"] = Cmd("Start an app with hot reload and diagnostics.", "[options] [-- command args]", Opts(
                "project:PATH:$PDesc",
                "configuration:NAME:Build configuration. Not valid with a child command.",
                "framework:TFM:Target framework. Not valid with a child command.",
                "env:NAME=VALUE:Set a child environment variable. Repeatable.",
                "wait:SECONDS:Wait for the inspector target. Requires --inspector. Default: 15.",
                "no-watch::Run without hot reload.",
                "auto-restart::Restart the watched process when a G# edit requires restart.",
                "no-auto-restart::Disable automatic restart on G# rude edits when stdin is redirected.",
                "input::Permit diagnostic input in the child app.",
                "inspector::Open the bundled inspector when the app is ready.")),
            ["render"] = Cmd("Build an app and render one frame without a display.",
                "<project-or-executable> [--out PATH | --list] [options]", Opts(
                    "project:PATH:Project file or directory, instead of the positional project.",
                    "out:PATH:Required PNG output path.",
                    "size:WxH:Logical viewport size. Default: app window size.",
                    "scale:NUMBER:Pixels per logical unit. Default: 1.",
                    "theme:light|dark:Preferred app theme. Default: light.",
                    "scene:NAME:Named state registered on Window.Scenes.",
                    "settle::Settle multi-pass layout, virtualization, and immediate posted work before capturing.",
                    "list::List registered scene names without rendering.")),
            ["list"] = Cmd("List running Goo apps.", "[options]", Opts(JsonSpec), true),
            ["snapshot"] = Cmd("Read a typed snapshot of the selected window.", "[options]", Opts(
                "compact::Request the runtime's bounded snapshot instead of the full tree.", JsonSpec), true),
            ["capture"] = Cmd("Capture the selected window.", "[options]", Opts(
                "format:png|rgba8:Capture format. Default: png.",
                "output:PATH:Write the image to a file. Default: binary stdout. Required with --json.",
                JsonSpec), true),
            ["input"] = Cmd("Send input through normal Goo routing.", "<event> [options]", Opts(
                "gesture:TOKEN:Continue a held pointer or key gesture.",
                "target:HANDLE:Opaque target handle from the selected snapshot.",
                "node-id:ID:Positive node ID from the selected snapshot.",
                "key:NAME:Key for key.down or key.up.", "text:TEXT:Committed text for the text event.",
                "button:Primary|Secondary|Middle|Back|Forward:Pointer button. Default: Primary.",
                "x:NUMBER:Logical horizontal position.", "y:NUMBER:Logical vertical position.",
                "offset-x:NUMBER:Horizontal offset within a target.",
                "offset-y:NUMBER:Vertical offset within a target.",
                "delta-x:NUMBER:Horizontal wheel distance.", "delta-y:NUMBER:Vertical wheel distance.",
                "alt::Hold Alt.", "ctrl::Hold Control.", "shift::Hold Shift.", "super::Hold Super.",
                JsonSpec), true),
            ["inspector"] = Cmd("Open the bundled graphical inspector.", "[options]", []Opt{}, true),
            ["mcp"] = Cmd("Serve Goo's stdio MCP tools.", "[--plugin-root PATH] [options]", Opts(
                "plugin-root:PATH:Optional plugin directory (required with --verify).",
                "verify::Verify tools against a live starter app."))
        }
        const InputEvents string = "click, pointer.move, pointer.down, pointer.up, " +
            "pointer.cancel, wheel, key.down, key.up, text, reset"

        func Fmt(o Opt, esc bool = false) string ->
            o.Val == "" ? "--${o.Name}" : "--${o.Name} " + (esc ? o.Val.Replace("|", "\\|") : o.Val)

        func Help(cmd string = "help") string {
            let sb = StringBuilder()
            let w = (s string) -> { sb.AppendLine(s) }
            if cmd == "help" {
                w("Goo DevTools CLI\nUsage: goo <command> [options]\n\nCommands:")
                for (n, d) in Commands { w("  $n  ${d.Summary}") }
                w("\nGlobal options:\n" +
                    "  --help, -h  Show help. Use goo help <command> for command options.\n" +
                    "  --version   Print the version. Root only.\n" +
                    "  --json      Write root help or version as JSON.")
            } else {
                let d = Commands[cmd]
                w("Usage: goo $cmd ${d.Usage}\n${d.Summary}")
                if cmd == "input" { w("Events: $InputEvents") }
                w("\nOptions:")
                for o in d.Options { w("  ${Fmt(o)}  ${o.Desc}") }
                w("  --help, -h  Show this help.")
            }
            return sb.ToString().TrimEnd()
        }

        func Reference() string {
            let sb = StringBuilder("# CLI reference\n\n```sh\ngoo help input\n```\n\n")
            let w = (s string) -> { sb.AppendLine(s) }
            const tbl = "| Option | Meaning |\n| --- | --- |"
            w("Use `goo help COMMAND` for all options. " +
                "JSON success and errors go to stdout. Text errors go to stderr.\n" +
                "Exit codes: 0 success, 1 operation failure, 2 invalid arguments, 130 cancelled.\n\n" +
                "## Target options\n\nRuntime commands share these selectors. One match is selected " +
                "automatically. Several matches fail unless `--latest` is set.\n\n$tbl")
            for o in Targets { w("| `${Fmt(o)}` | ${o.Desc} |") }
            for (n, d) in Commands {
                if n == "mcp" { continue }
                w("\n## $n\n\n```sh\ngoo $n ${d.Usage}\n```\n\n${d.Summary}\n")
                if n == "dev" {
                    w("`goo dev` overwrites `.goo/reload.png` after each successful hot reload " +
                        "and prints its path.\n")
                }
                let tgt = d.Options.Any(o -> o.Name == "pid")
                if tgt { w("Use the shared [target options](#target-options).\n") }
                if n == "input" {
                    w("```sh\ngoo input click --pid PID --target HANDLE\n" +
                        "goo input text --pid PID --text \"hello\"\n```\n\n" +
                        "Use a fresh snapshot target. Release held pointer and key gestures with " +
                        "matching up events, or cancel/reset them. " +
                        "Run `goo help input` for events and parameters.")
                    continue
                }
                if n == "inspector" { continue }
                if n == "capture" {
                    w("Without `--output`, capture writes binary image bytes to stdout. " +
                        "`--json` requires an output file.\n")
                }
                w(tbl)
                for o in d.Options {
                    if !tgt || !Targets.Contains(o) { w("| `${Fmt(o, true)}` | ${o.Desc} |") }
                }
            }
            return sb.ToString().TrimEnd()
        }

        func Parse(args[]string) CommandLine {
            var cmd = args.Length == 0 || args[0].StartsWith('-') ? "help" : args[0]
            var st = cmd == "help" && (args.Length == 0 || args[0].StartsWith('-')) ? 0 : 1
            if cmd == "help" && args.Length > st && !args[st].StartsWith('-') { cmd = args[st++] }
            Req(cmd == "help" || Commands.ContainsKey(cmd), "Unknown command '$cmd'. Run `goo --help`.")
            let (opts, pos, trail, env) = (Dictionary[string, string?](Cmp),
                List[string](), List[string](), List[string]())
            if args.Length > 0 && args[0] == "help" { opts["help"] = nil }
            var after = false
            for var i = st; i < args.Length; i++ {
                let a = args[i]
                if after { trail.Add(a) }
                else if a == "--" { after = true }
                else if a == "-h" { opts["help"] = nil }
                else if !a.StartsWith("--", Ord) { pos.Add(a) }
                else {
                    let sep = a.IndexOf('=')
                    let n = sep < 0 ? a[2 ..] : a[2 .. sep]
                    let o = cmd == "help" ? nil : Commands[cmd].Options.FirstOrDefault(x -> x.Name == n)
                    Req(o != nil || n == "help" || (cmd == "help" && n is "version" or "json"),
                        "Unknown option '--$n' for $cmd.")
                    Req(!opts.ContainsKey(n) || n == "env", "Option '--$n' was specified more than once.")
                    let needs = o != nil && o.Val != ""
                    var val string? = nil
                    if sep >= 0 {
                        Req(needs, "Option '--$n' does not accept a value.")
                        val = a[(sep + 1) ..]
                    } else if needs {
                        Req(i + 1 < args.Length && !args[i + 1].StartsWith("--"), "Option '--$n' needs a value.")
                        val = args[++i]
                    }
                    Req(!needs || val != "" || n == "text", "Option '--$n' needs a value.")
                    opts[n] = val
                    if n == "env" { env.Add(val!!) }
                }
            }
            if pos.Count > 0 && cmd is not ("input" or "render") {
                throw CliException("Unexpected argument '${pos[0]}'.")
            }
            Req(trail.Count == 0 || cmd == "dev", "Only `goo dev` accepts a child command after '--'.")
            return CommandLine(cmd, opts, pos, trail, env)
        }
    }
}

internal class CliException : Exception {
    let Code string
    let Phase string
    let MayHaveApplied bool
    let RuntimeHello string?

    init(
        message string, code string = "invalid-argument", phase string = "validation",
        mayHaveApplied bool = false, runtimeHello string? = nil
    ) : base(message) {
        Code = code
        Phase = phase
        MayHaveApplied = mayHaveApplied
        RuntimeHello = runtimeHello
    }
}
