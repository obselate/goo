## Fixed

- Fix `GooStarter.gsproj` watch configuration by removing `<Watch Include="**/*.gs" />` so `dotnet watch` no longer races `Gsharp.HotReload.Runtime` or logs spurious `No managed code changes to apply` messages.
- Fix `goo dev` rude-edit handling by auto-restarting watched processes on `GSHR1001` and `GSHR1002` when stdin is redirected (or with `--auto-restart`), adding `--framework` and `--no-launch-profile`, and reporting `GSHR1000`, `GSHR1003`, and `GSHR1005` failures.
- Fix `Goo` hot-reload rebuilds to clear `Cell.OnError` error boundaries, invalidate `CustomLayout` and `Virtual` retained state, keep `LayoutCause.Environment` consistent across root and descendants, and hold diagnostics captures until hot-reload tree reconciliation completes.
