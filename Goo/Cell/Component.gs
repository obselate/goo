package Goo

import System

private sealed class StatelessViewCell(view View) : Cell {
  internal let ViewType Type = view.GetType()
  private var current View?

  internal func Apply(next View) {
    var changed = true
    if let prev = current {
      let reader = Cell.StateReader
      Cell.StateReader = nil
      try { changed = next.CheckShouldRebuild(prev) } finally { Cell.StateReader = reader }
    }
    current = next
    if changed { MarkDirtyFromInput() }
  }

  protected override func Build() Blob {
    let view = current ?? throw InvalidOperationException("Stateless view has no declaration.")
    var env = ContextEnvironment.Current
    env.CallbackCell = view.CallbackOwner
    let prev = ContextEnvironment.Enter(env)
    try {
      return view.BuildOutput()
        ?? throw InvalidOperationException("${view.GetType().Name}.Build returned null: return an empty Container to show nothing.")
    } finally { ContextEnvironment.Current = prev }
  }
}

/// Defines a stateless declarative UI view that drops directly into Children.
/// Subclasses can override Equals or ShouldRebuild to skip unchanged subtree rebuilds.
public abstract class View : Blob {
  /// Initializes a stateless view declaration.
  protected init() : base(BlobKind.Cell) { }
  internal override func coreBlob() { }
  /// Builds the view's declarative UI subtree.
  protected open func Build() Blob;
  internal func BuildOutput() Blob -> Build()
  /// Determines whether an updated view instance requires rebuilding its subtree.
  /// Defaults to inequality via Equals(previous).
  protected open func ShouldRebuild(previous View) bool -> !Equals(previous)
  internal func CheckShouldRebuild(previous View) bool -> ShouldRebuild(previous)
  internal override prop DeclaredCellType Type { get -> GetType() }
  internal override func CreateCell() Cell -> StatelessViewCell(this)
  internal override func ApplyCellInput(cell Cell) { if cell is StatelessViewCell s { s.Apply(this) } }

  internal override func MatchesCell(old Cell) bool ->
    !old.disposed && old.mountKey == Key && (old as StatelessViewCell?)?.ViewType == GetType()
}
