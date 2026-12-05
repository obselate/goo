## Fixed

- On macOS, activating a window again refocuses the text field that held focus when it was deactivated, keeping its caret, selection and scroll, as AppKit keeps a window's first responder. Windows and Linux still refocus only `AutoFocus` nodes.
