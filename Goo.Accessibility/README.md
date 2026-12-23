# Goo.Accessibility

Optional AccessKit C 0.23.0 native runtimes for Goo desktop windows.
Add this package alongside `Goo` and `Window.Open()` / `Application.Run(window)` attaches desktop screen-reader support automatically:

```gsharp
import Goo

let window = Window{
    Title: "My app",
    Root: MyApp{},
}
Application.Run(window)
```

See the [native accessibility guide](https://github.com/obselate/goo/blob/main/docs/guides/accessibility.md) for semantics, custom hosts, and owner-thread rules.

Payloads: Linux x64 and arm64 (glibc 2.27 baseline), Windows x64 and arm64, and macOS arm64 and x64.
Linux is built from the pinned source with `.github/scripts/build-accesskit-linux-x64.sh`, which takes `linux-x64` or `linux-arm64`, and Windows with `.github/scripts/build-accesskit-windows.sh`.
macOS payloads come from the upstream checksum-pinned release. AccessKit is MIT OR Apache-2.0 licensed.

Copyright 2023 The AccessKit Authors. All rights reserved.
Derived portions: Copyright (c) 2021 Jacob Hoffman-Andrews.
The package includes `LICENSE-MIT` and `LICENSE-APACHE`.
