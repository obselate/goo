# Goo DevTools

```sh
dotnet tool install --global Goo.DevTools
goo dev
```

The package includes the `goo` CLI, graphical inspector, and stdio MCP server. `goo dev` discovers `.csproj`, `.fsproj`, `.gsproj`, and `.vbproj` apps and enables diagnostics and hot reload.

Run the MCP server directly with .NET 10+:

```sh
dnx Goo.DevTools --yes -- mcp
```

See the [Goo DevTools guide](https://github.com/obselate/goo/blob/main/docs/devtools/README.md).

<!-- mcp-name: io.github.obselate/goo -->
