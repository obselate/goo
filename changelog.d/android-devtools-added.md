## Added

- Support direct portless Android DevTools discovery and tunneling (`adb://<serial>/goo-devtools-<pid>-<seq>`) over the local ADB server, loopback-only TCP endpoints (`--pipe tcp://127.0.0.1:PORT`), and `SO_PEERCRED` peer-UID verification on Android abstract sockets across `goo` CLI, `Goo.DevTools`, and the Goo MCP server (#1133).
