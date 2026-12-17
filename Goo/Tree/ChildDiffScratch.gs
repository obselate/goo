package Goo

import System
import System.Collections.Generic

internal data struct ChildDiffReplacement(
  Old Node,
  Replacement Node,
  Cell Cell,
  OldKey string?,
  OldOutputKey string?,
  OldMountedNode Node?,
  OldMountedOwner Cell?,
  OldRetired bool,
  OldHandle ElementHandle?
) { }

internal data struct ChildDiffHandleReplacement(Old Node, OldHandle ElementHandle) { }

internal sealed class ChildDiffScratch {
  internal let Keyed Dictionary[string, int32] = Dictionary[string, int32](StringComparer.Ordinal)
  internal let IncomingKeys HashSet[string] = HashSet[string](StringComparer.Ordinal)
  internal let IncomingHandles HashSet[ElementHandle] = HashSet[ElementHandle]()
}
