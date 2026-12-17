package Goo

import System

internal sealed class StatelessViewCell : Cell {
  internal let ViewType Type
  private var current View?

  internal init(view View) {
    ViewType = view.GetType()
  }

  internal func Apply(next View) {
    if let previous = current {
      let reader = Cell.StateReader
      Cell.StateReader = nil
      var changed = true
      try {
        changed = next.CheckShouldRebuild(previous)
      } finally {
        Cell.StateReader = reader
      }
      current = next
      if changed { MarkDirtyFromInput() }
    } else {
      current = next
      MarkDirtyFromInput()
    }
  }

  protected override func Build() Blob {
    guard let view = current else {
      throw InvalidOperationException("Stateless view has no declaration.")
    }
    var env = ContextEnvironment.Current
    env.CallbackCell = view.CallbackOwner
    let previous = ContextEnvironment.Enter(env)
    try {
      let result = view.BuildOutput()
      if result == nil {
        throw InvalidOperationException("${view.GetType().Name}.Build returned nil.")
      }
      return result
    } finally {
      ContextEnvironment.Current = previous
    }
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

  internal override func ApplyCellInput(cell Cell) {
    if cell is StatelessViewCell stateless {
      stateless.Apply(this)
    }
  }

  internal override func MatchesCell(old Cell) bool {
    if old.disposed || old.mountKey != Key { return false }
    return if old is StatelessViewCell stateless { stateless.ViewType == GetType() } else { false }
  }
}
