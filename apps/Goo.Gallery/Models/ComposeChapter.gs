package GooGallery

import Goo
import System

internal sealed class ComposeChapter : Component[ComposeChapterCell], IEquatable[ComposeChapter] {
    internal var Showcase int32
    internal var Window Window?

    public func Equals(other ComposeChapter?) bool ->
        other != nil && Showcase == other.Showcase && Object.Equals(Window, other.Window)

    public override func Equals(obj object?) bool -> Equals(obj as ComposeChapter?)

    public override func GetHashCode() int32 -> HashCode.Combine(Showcase, Window)
}
