## Added

- `Image.OnLoadFailed` gets the exception when the loader of an `ImageSource.FromAsync` source fails.

## Changed

- Breaking: every uncaught exception in the code of a Cell goes to the nearest `OnError`: first of that Cell, then of the Cells above it. New are: synchronous callbacks such as `OnClick`, events, timers, `Post`, `Application.Post`, `State.Post`, `MetricsChanged`, `FramePresented`, `onChange` of `Animate`, `DropTarget.Query`, `CanGoBack`, `CanGoForward`, a child that rebuilds alone, `Virtual` rows that scrolling builds, `Sized` builders, `Shape.Draw` and custom layouts. Before, these exceptions left `Run`. They still do when no Cell takes them.
- Breaking: `OnError` runs once for each exception, when it happens. `null` passes every exception to the next Cell above.
- Breaking: `OffscreenRenderSession.RenderAsync` fails with the exception of your code. Before, it returned `null`. `null` still means cancelled or unavailable.
- Breaking: `SvgSource.Load` throws the exception of the file or stream, such as `FileNotFoundException`. Catch `IOException` where you caught `SvgParseException` for a missing file.

## Fixed

- An error reaches the `OnError` of the closest Cell also when several Cells share one element.
