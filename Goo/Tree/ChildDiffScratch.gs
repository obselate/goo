package Goo

import System
import System.Collections.Generic

internal data struct ChildDiffReplacement {
  internal let Old Node
  internal let Replacement Node
  internal let Cell Cell
  internal let OldKey string?
  internal let OldOutputKey string?
  internal let OldMountedNode Node?
  internal let OldMountedOwner Cell?
  internal let OldRetired bool
  internal let OldHandle ElementHandle?
}

internal data struct ChildDiffHandleReplacement {
  internal let Old Node
  internal let OldHandle ElementHandle
}

internal sealed class ChildDiffScratch {
  internal let Keyed Dictionary[string, int32] = Dictionary[string, int32](StringComparer.Ordinal)
  internal let IncomingKeys HashSet[string] = HashSet[string](StringComparer.Ordinal)
  internal let IncomingHandles HashSet[ElementHandle] = HashSet[ElementHandle]()
}
