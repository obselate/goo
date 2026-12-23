# Goo DevTools

```sh
dotnet tool install --global Goo.DevTools
goo dev --project MyApp.gsproj --input --inspector
```

One package provides the `goo` CLI and graphical inspector. `goo dev` enables diagnostics and hot reload. Add `--no-watch` only when the app must not watch source files.

## Inspect an app

```sh
goo list
goo snapshot --project MyApp.gsproj
goo capture --project MyApp.gsproj --output frame.png
goo input click --project MyApp.gsproj --node-id 12
goo inspector --project MyApp.gsproj
```

Use a node ID from the selected window's snapshot. Input requires `goo dev --input` or both `GOO_DEVTOOLS=1` and `GOO_DEVTOOLS_INPUT=1` in the app environment. For display-free scene verification, run `goo render App.gsproj --scene NAME --size 1280x720 --settle --out frame.png`.

All targeting commands accept `--project`, `--pid`, `--pipe`, `--app`, `--window`, `--latest` and `--wait SECONDS`. One match is selected automatically. Several matches fail with a list. Select a window or use `--latest`.

```sh
goo snapshot --pid 12345 --window main --json
goo snapshot --pid 12345 --compact
goo capture --pid 12345 --output frame.png --json
```

`--json` writes success and errors to stdout. Capture requires a file path with `--json`. Without it, capture writes image bytes to stdout when `--output` is omitted or `-`.

Exit codes: `0` success, `1` operation failure, `2` invalid arguments and `130` cancellation. Text errors go to stderr. JSON errors include `code`, `phase` and `mayHaveApplied`. If an input result says it may have applied, inspect the app before another action.

## Get help

```sh
goo --help
goo help input
goo input --help
```

`goo --help` lists the commands. `goo help COMMAND` lists the options of one command.

## Run with environment values

```sh
goo dev --project MyApp.gsproj --env MODE=local --env LOG_LEVEL=debug
```

Hot reload requires Debug builds. Pass `--no-watch` when using `--configuration Release`. An explicit child command controls its own configuration:

```sh
goo dev -- dotnet run --project MyApp.gsproj --configuration Release
```

See the [protocol](protocol.md) and [contributor guide](../../CONTRIBUTING.md#devtools-and-plugin) for diagnostics protocol details.

## Edit a running app

Create the [starter counter](../../README.md#use) with `dotnet new goo -lang "G#" -n HelloGoo`, then run `goo dev` in its directory.

1. Click three times. Change `Count: $count` to `Total: $count` in `Program.gs`.
2. Wait for `G# hot reload: applied ... method update(s)`.
3. Click once. The same process must show `Total: 4`.

The G# hot reload line is authoritative. See the [watch reference](../../plugins/goo/skills/goo-authoring/references/watch.md) for restart and initializer limits.

## Android and loopback TCP endpoints

All targeting commands (`list`, `snapshot`, `capture`, `input`, `inspector`) and Goo MCP runtime tools accept `--pipe tcp://127.0.0.1:PORT` (or `localhost` / `[::1]`) for manual `adb forward`, SSH tunnels, or container port forwards, and `--pipe adb://<serial>/goo-devtools-<pid>-<seq>` for direct Android tunnels. Non-loopback TCP hosts and non-Goo Android sockets are rejected.

```sh
goo list
goo snapshot --pipe tcp://127.0.0.1:9229
goo capture --pipe tcp://127.0.0.1:9229 --output frame.png
```

When a local `adb` server is running (`127.0.0.1:5037` or `ANDROID_ADB_SERVER_PORT`) and a connected Android device runs a Debug Goo app with `DevTools.Attach`, `goo` and the MCP server discover it directly over the ADB server without creating listening host ports or spawning `adb`. Set `GOO_NO_ADB=1` to disable Android discovery. See [Android DevTools and MCP](../android.md#devtools-and-mcp).
