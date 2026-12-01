## Fixed

- Apply rich text span LetterSpacing after each grapheme of the styled span instead of before the span.
- Resolve live FontSource registrations inside Window.MeasureText when fonts are registered during the current frame.
- Decouple compiled ShaderEffect modules from internal primitive and clip buffers, handle clipped ShaderEffect compositing in Goo, and remove schema and tool-hash versioning locks.
