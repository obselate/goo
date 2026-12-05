## Fixed

- Invalidate `SubtreeCullable`, `HitContained`, and `PaintContained` when visual transforms or outlines toggle so transformed or outlined subtrees are not culled or missed during hit testing.
- Clear stale `VulkanWindowTarget` readback prerequisites before compiling a new scene frame so deferred text glyph uploads cannot trigger invalid cached text segment references during `CaptureAsync`.
- Cancel and commit default target values for in-flight style transitions on previously removed properties when `TransitionMs` becomes `0`, reduced motion is active, or `TransitionProperties` deselects them, and cancel queued transitions on deferred-layout target matches.
