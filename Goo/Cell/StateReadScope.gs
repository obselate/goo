package Goo

import System
import System.Collections.Generic

internal data struct StateReadFrame(Cell Cell?, Scope StateReadScope?)

internal sealed class StateReadScope(onInvalidated Action) : IDisposable {
  private let threadId int32 = Environment.CurrentManagedThreadId
  private var reads List[StateDependency]?
  private var pending List[StateDependency]?
  private var preserving bool
  private var reading bool
  private var disposed bool
  internal var Window Window?

  shared { @ThreadStatic internal var Current StateReadScope? }

  internal func Enter(preserveReads bool = false) StateReadFrame {
    if disposed || reading { throw InvalidOperationException("State read scope is disposed or active.") }
    if Environment.CurrentManagedThreadId != threadId {
      throw InvalidOperationException("State read scopes require their owning UI thread.")
    }
    let prev = StateReadFrame(Cell.StateReader, Current)
    preserving = preserveReads
    reading = true
    Cell.StateReader = nil
    Current = this
    return prev
  }

  internal func PreserveOnExit() { preserving = true }

  internal func Exit(previous StateReadFrame, succeeded bool) {
    if !reading || Current != this {
      throw InvalidOperationException("State read scopes must exit in reverse entry order.")
    }
    try {
      if succeeded && !preserving {
        if let old = reads { for s in old { if pending?.Contains(s) != true { s.RemoveReader(this) } } }
        let old = reads
        reads = pending
        pending = old
      } else if let obs = pending {
        for s in obs {
          if reads?.Contains(s) == true { continue }
          if succeeded { (reads ??= List[StateDependency]()).Add(s) } else { s.RemoveReader(this) }
        }
      }
      pending?.Clear()
    } finally {
      reading = false
      Current = previous.Scope
      Cell.StateReader = previous.Cell
    }
  }

  internal func ReadState(state StateDependency) {
    let list = pending ??= List[StateDependency]()
    if list.Contains(state) { return }
    if reads?.Contains(state) != true { state.AddReader(this) }
    list.Add(state)
  }

  public func Rebuild() { if !disposed { onInvalidated() } }

  public func Dispose() {
    if disposed { return }
    if reading { throw InvalidOperationException("Cannot dispose an active State read scope.") }
    disposed = true
    if let list = reads { for s in list { s.RemoveReader(this) } }
    if let list = pending { for s in list { s.RemoveReader(this) } }
    reads = nil
    pending = nil
  }
}
