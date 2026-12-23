## Fixed

- `TextEntry` and painter text whose glyphs were not ready on the first frame no longer stay blank until something else changes them.
- `TextEditor` repaints when only its text color, decoration, stroke or shadows change, for example after a theme switch.
