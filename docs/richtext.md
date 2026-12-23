# Rich text and clipboard

```gsharp
import Goo

let controller = TextEditorController("Hello")
using let formatting = TextPresentationLayer(controller.Document)
let editor = TextEditor{
    Controller: controller,
    Layers: []TextPresentationLayer{formatting},
    RichTextLayer: formatting,
}
```

Rich text editing and codec support are included in `Goo` (`import Goo`). Assign `TextEditor.RichTextLayer` so built-in Copy, Cut, and Paste read and write formatted spans using `RichTextCodec` and `Window.Clipboard`.

## Supported content

| Content | Round-trip |
| --- | --- |
| Unicode source text | UTF-16 ranges, line breaks and tabs |
| Font | One family, pixel size, normal or bold weight, normal or italic style |
| Color | Opaque 8-bit foreground color and optional inline `TextSpan` `BackgroundColor` |
| Lines | Underline and strike-through |
| HTML | Inline tags and CSS, entities, paragraphs and line breaks |
| RTF | Font and color tables, groups, code pages, Unicode fallback escapes |

- RTF font size uses half-points. A Goo size must be a multiple of two-thirds of a pixel.
- Source formatting comes only from the supplied `TextPresentationLayer`. Spelling overlays, caret state and slot children are not copied.
- Parsing limits are 16 MiB encoded data, 1 Mi UTF-16 units, 4096 styles and 64 nested groups.
- HTML and RTF round-trip their supported text and inline styles. Markup bytes are normalized.

## Custom clipboard operations

Use `Window.Clipboard` (`ReadTextAsync`, `WriteTextAsync`, `ReadAsync`, `WriteAsync`, `GetFormatsAsync`) together with `RichTextCodec` when implementing custom export, import, or plain-text paste commands on the window UI thread. See `RichTextCodec` and `WindowClipboard` XML docs in `Goo` for encoding and decoding contracts.
