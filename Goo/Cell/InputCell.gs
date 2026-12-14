package Goo

import System
import System.Collections.Generic

/// Defines a stateful Goo component with an immutable props snapshot.
/// @typeparam T component props type
public abstract class Cell[T any] : Cell {
  private var props T = default(T)
  private var hasProps bool
  internal var propsOwner Cell?

  internal override prop PropsOwner Cell? { get -> propsOwner }

  internal override func ApplyComponentProps(component Blob, owner Cell?) {
    if component is T typed {
      propsOwner = owner
      SetProps(typed)
    } else {
      throw InvalidOperationException(
        "${GetType().Name} expects props of type ${typeof(T).Name}, got ${component.GetType().Name}."
      )
    }
  }

  /// Creates a props-driven component.
  protected init() { }

  /// Gets the current immutable props snapshot.
  protected prop Props T { get -> props }

  /// Derives local state from the newly stored props before Build when props change.
  /// @param previous The previous props snapshot, or default(T) on initial mount.
  protected open func PropsChanged(previous T) { }

  /// Determines whether a props update should trigger a rebuild.
  /// Defaults to inequality by EqualityComparer[T].Default.
  protected open func ShouldRebuild(previous T, next T) bool ->
    !EqualityComparer[T].Default.Equals(previous, next)

  internal override func BuildOutput() Blob {
    if !hasProps {
      throw InvalidOperationException(
        "${GetType().Name} derives from Cell[${typeof(T).Name}] and must be mounted via a Component[${GetType().Name}] declaration."
      )
    }
    return Build()
  }

  internal func SetProps(value T) bool {
    let previous = props
    let hadProps = hasProps
    let reader = Cell.StateReader
    Cell.StateReader = nil
    try {
      if hadProps && !ShouldRebuild(previous, value) {
        props = value
        return false
      }
      props = value
      hasProps = true
      PropsChanged(previous)
    } catch (error Exception) {
      props = value
      hasProps = true
      MarkDirtyFromInput()
      rethrow
    } finally {
      Cell.StateReader = reader
    }
    MarkDirtyFromInput()
    return true
  }
}
