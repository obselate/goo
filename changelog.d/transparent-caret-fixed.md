## Fixed

- Stop stepping the caret blink and scheduling blink wakeups for a focused `Entry` or `TextEditor` whose caret color has zero alpha or whose node opacity is zero, so an app drawing its own caret no longer wakes the frame loop twice a second while idle. The blink resumes when the caret becomes visible.
