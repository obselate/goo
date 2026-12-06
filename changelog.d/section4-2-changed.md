## Changed

- Gate HarfBuzz Slug 4x supersampling to glyphs below 16 physical ppem and hoist glyph band header decoding out of multi-sample loops.
- Hoist independent top-level offscreen layer passes ahead of the root render pass within a 64 MiB VRAM headroom budget and keep `Main`, `Offscreen`, and `Effects` GPU timestamp scopes non-overlapping outside dynamic render passes.
- Elide offscreen layers for non-isolated rounded overflow containers and bordered rounded clips using analytic rounded-box scissor records while preserving corner clipping and border draw order.
- Enable `SDL_HINT_MAC_SCROLL_MOMENTUM` and detect macOS `NSEvent.hasPreciseScrollingDeltas` so trackpad and momentum wheel events apply immediate deltas while discrete notched wheels keep smoothed scrolling.
