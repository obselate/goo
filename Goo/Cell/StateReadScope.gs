package Goo

import System
import System.Collections.Generic

internal data struct StateReadFrame {
  internal var Cell Cell?
  internal var Scope StateReadScope?
}

internal sealed class StateReadScope : IStateReader, IDisposable {
  private let owner Cell?
  private let invalidated Action
  private let threadId int32 = Environment.CurrentManagedThreadId
  private var reads List[StateSubscriptionEntry]?
  private var pending List[StateSubscriptionEntry]?
  private var preserving bool
  private var reading bool
  private var disposed bool
  internal var StateChanged bool

  internal init(owner Cell?, invalidated Action) {
    this.owner = owner
    this.invalidated = invalidated
  }

  shared {
    @ThreadStatic
    internal var Current StateReadScope?
  }

  private func findIndex(list List[StateSubscriptionEntry]?, state StateDependency) int32 {
    guard let entries = list else { return -1 }
    for i in 0 ... entries.Count {
      if object.ReferenceEquals(entries[i].State, state) { return i }
    }
    return -1
  }

  private func updateSlot(list List[StateSubscriptionEntry]?, state StateDependency, slot int32) bool {
    guard let entries = list else { return false }
    for i in 0 ... entries.Count {
      if object.ReferenceEquals(entries[i].State, state) {
        var entry = entries[i]
        entry.Slot = slot
        entries[i] = entry
        return true
      }
    }
    return false
  }

  func (IStateReader) UpdateStateSlot(state StateDependency, slot int32) {
    let updatedReads = updateSlot(reads, state, slot)
    let updatedPending = updateSlot(pending, state, slot)
    if !updatedReads && !updatedPending { return }
  }

  internal func Enter(preserveReads bool = false) StateReadFrame {
    if disposed || reading { throw InvalidOperationException("State read scope is disposed or already active.") }
    if Environment.CurrentManagedThreadId != threadId {
      throw InvalidOperationException("State read scopes require their owning UI thread.")
    }
    let previous = StateReadFrame{Cell: Cell.StateReader, Scope: Current}
    preserving = preserveReads
    reading = true
    Cell.StateReader = nil
    Current = this
    return previous
  }

  internal func Exit(previous StateReadFrame, succeeded bool) {
    if !reading || Current != this { throw InvalidOperationException("State read scopes must exit in reverse entry order.") }
    try {
      if succeeded && !preserving {
        if let old = reads {
          for index in 0 ... old.Count {
            let entry = old[index]
            if findIndex(pending, entry.State) < 0 {
              entry.State.RemoveReader(this, entry.Slot)
            }
          }
        }
        let old = reads
        reads = pending
        pending = old
      } else if let observed = pending {
        for index in 0 ... observed.Count {
          let entry = observed[index]
          if findIndex(reads, entry.State) >= 0 { continue }
          if succeeded {
            let list = reads ?? List[StateSubscriptionEntry]()
            reads = list
            list.Add(entry)
          } else {
            entry.State.RemoveReader(this, entry.Slot)
          }
        }
      }
      pending?.Clear()
    } finally {
      reading = false
      Current = previous.Scope
      Cell.StateReader = previous.Cell
    }
  }

  func (IStateReader) ReadState(state StateDependency) {
    let list = pending ?? List[StateSubscriptionEntry]()
    pending = list
    if findIndex(list, state) >= 0 { return }
    let existingIndex = findIndex(reads, state)
    let slot = if existingIndex >= 0 { reads!![existingIndex].Slot } else { state.AddReader(this) }
    list.Add(StateSubscriptionEntry{ State: state, Slot: slot })
    if !state.IsSafePayload() { ObserveUntrackedRead() }
  }

  internal func ObserveUntrackedRead() { owner?.RegisterUntrackedScope(this) }

  func (IStateReader) RebuildFromState() {
    StateChanged = true
    Rebuild()
  }

  public func Rebuild() {
    if !disposed { invalidated() }
  }

  public func Dispose() {
    if disposed { return }
    if reading { throw InvalidOperationException("Cannot dispose an active State read scope.") }
    disposed = true
    if let old = reads {
      for index in 0 ... old.Count {
        let entry = old[index]
        entry.State.RemoveReader(this, entry.Slot)
      }
    }
    if let observed = pending {
      for index in 0 ... observed.Count {
        let entry = observed[index]
        entry.State.RemoveReader(this, entry.Slot)
      }
    }
    reads = nil
    pending = nil
    owner?.UnregisterUntrackedScope(this)
  }
}
