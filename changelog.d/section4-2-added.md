## Added

- Add `Style.OverflowFade` (`Edges`) and `TextTrimming.Fade` to fade scrolled containers and overflowing text inline via `GooScissorKindLinearMask` without creating offscreen layers.
- Expose per-node offscreen-layer promotion reasons in `GOO_FRAME_PROFILE=1`, over the `goo.devtools/1` diagnostic protocol, in `Goo.DevTools`, and in `Goo.PluginMcp` snapshots.
