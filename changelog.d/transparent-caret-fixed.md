## Fixed

- Stop stepping the caret blink and scheduling blink wakeups for a focused `Entry` or `TextEditor` whose caret color is transparent, so an app drawing its own caret no longer wakes the frame loop twice a second while idle. The blink resumes when the caret color becomes visible.
