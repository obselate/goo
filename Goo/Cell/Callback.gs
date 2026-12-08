package Goo

import System
import System.Collections.Generic
import System.Threading.Tasks

internal shared class CallbackBindInvokers[TTarget class] {
  internal let Action Action[object, Delegate, object?, int64] = (target, handler, _, _) ->
    cast[Action[TTarget]](handler)(cast[TTarget](target))
  internal let ActionInt32 Action[object, Delegate, object?, int64] = (target, handler, _, scalar) ->
    cast[Action[TTarget, int32]](handler)(cast[TTarget](target), int32(scalar))
  internal let ActionInt64 Action[object, Delegate, object?, int64] = (target, handler, _, scalar) ->
    cast[Action[TTarget, int64]](handler)(cast[TTarget](target), scalar)
}

internal shared class CallbackBindArgInvokers[TTarget class, TArg any] {
  internal let Action Action[object, Delegate, object?, int64] = (target, handler, arg, _) ->
    cast[Action[TTarget, TArg]](handler)(cast[TTarget](target), arg is TArg typed ? typed : default(TArg))
}

internal shared class CallbackTypedBindInvokers[TTarget class, T any] {
  internal let Action Action[object, Delegate, object?, int64, T] = (target, handler, _, _, value) ->
    cast[Action[TTarget, T]](handler)(cast[TTarget](target), value)
  internal let ActionInt32 Action[object, Delegate, object?, int64, T] = (target, handler, _, scalar, value) ->
    cast[Action[TTarget, int32, T]](handler)(cast[TTarget](target), int32(scalar), value)
  internal let ActionInt64 Action[object, Delegate, object?, int64, T] = (target, handler, _, scalar, value) ->
    cast[Action[TTarget, int64, T]](handler)(cast[TTarget](target), scalar, value)
}

internal shared class CallbackTypedBindArgInvokers[TTarget class, TArg any, T any] {
  internal let Action Action[object, Delegate, object?, int64, T] = (target, handler, arg, _, value) ->
    cast[Action[TTarget, TArg, T]](handler)(cast[TTarget](target), arg is TArg typed ? typed : default(TArg), value)
}

internal shared class CallbackDispatch {
  internal func ObserveTask(owner Cell?, task Task) {
    if task.IsCompleted {
      if task.IsFaulted {
        if let err = task.Exception {
          owner?.ReportAsyncError(err.InnerExceptions.Count == 1 ? err.InnerExceptions[0] : err)
        }
      }
      return
    }
    guard let cell = owner else { return }
    let window = cell.contextWindow
    let generation = cell.CallbackGenerationSnapshot
    task.ContinueWith((completed Task) -> {
      let finish = () -> {
        if cell.disposed || cell.CallbackGenerationSnapshot != generation { return }
        if completed.IsFaulted {
          if let err = completed.Exception {
            cell.ReportAsyncError(err.InnerExceptions.Count == 1 ? err.InnerExceptions[0] : err)
          }
        } else if !completed.IsCanceled {
          cell.RebuildIfNotSkipped()
        }
      }
      if let host = window { host.Post(finish) }
    }, TaskScheduler.Default)
  }
}

/// Represents a zero-boilerplate, value-equatable UI callback with automatic owning-Cell rebuild semantics.
public struct Callback : IEquatable[Callback] {
  private let owner Cell?
  private let target object?
  private let handler Delegate?
  private let boxArg object?
  private let scalarArg int64
  private let invoker Action[object, Delegate, object?, int64]?
  private let kind uint8

  /// Gets whether this callback has no bound target.
  public prop IsEmpty bool { get -> kind == uint8(0) }

  internal prop Owner Cell? { get -> owner }

  /// Creates a callback wrapping a synchronous action.
  public init(action Action?) {
    if let fn = action {
      owner = (fn.Target as Cell?) ?? ContextEnvironment.CallbackOwner
      target = fn
      handler = nil
      boxArg = nil
      scalarArg = 0L
      invoker = nil
      kind = uint8(1)
    }
  }

  /// Creates a callback wrapping an asynchronous task factory.
  public init(action Func[Task]?) {
    if let fn = action {
      owner = (fn.Target as Cell?) ?? ContextEnvironment.CallbackOwner
      target = fn
      handler = nil
      boxArg = nil
      scalarArg = 0L
      invoker = nil
      kind = uint8(2)
    }
  }

  private init(owner Cell?, target object, handler Delegate, boxArg object?, scalarArg int64,
    invoker Action[object, Delegate, object?, int64]) {
    this.owner = owner
    this.target = target
    this.handler = handler
    this.boxArg = boxArg
    this.scalarArg = scalarArg
    this.invoker = invoker
    kind = uint8(3)
  }

  /// Invokes this callback if present, applying owning-Cell auto-rebuild semantics.
  public func Invoke() { InvokeOwned(nil) }

  internal func InvokeOwned(fallbackOwner Cell?) {
    if kind == uint8(0) { return }
    let effectiveOwner = kind == uint8(3) ? owner : (owner ?? fallbackOwner)
    let previous = effectiveOwner?.BeginCallbackScope()
    var completed = false
    try {
      switch kind {
        case uint8(1): cast[Action](target!!)()
        case uint8(2): {
          let task = cast[Func[Task]](target!!)()
          if task != nil { CallbackDispatch.ObserveTask(effectiveOwner, task) }
        }
        case uint8(3): invoker!!(target!!, handler!!, boxArg, scalarArg)
        default: { }
      }
      completed = true
    } finally {
      effectiveOwner?.EndCallbackScope(previous, completed)
    }
  }

  /// Reports whether another callback has the same target, handler, and bound argument.
  public func Equals(other Callback) bool ->
    kind == other.kind
      && Object.ReferenceEquals(owner, other.owner)
      && Object.Equals(target, other.target)
      && Object.Equals(handler, other.handler)
      && Object.Equals(boxArg, other.boxArg)
      && scalarArg == other.scalarArg
      && Object.ReferenceEquals(invoker, other.invoker)

  /// Reports whether an object is an equal callback.
  public override func Equals(obj object?) bool -> if obj is Callback other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 ->
    HashCode.Combine(kind, target, handler, boxArg, scalarArg)

  /// Implicitly wraps an Action in a Callback.
  public func operator implicit(action Action?) Callback -> Callback(action)

  /// Implicitly wraps an async Func[Task] in a Callback.
  public func operator implicit(action Func[Task]?) Callback -> Callback(action)

  shared {
    /// Gets an empty callback.
    public prop Empty Callback { get -> Callback{} }

    /// Binds a target instance and static/open handler with zero closure allocation.
    public func Bind[TTarget class](target TTarget, handler Action[TTarget]) Callback {
      ArgumentNullException.ThrowIfNull(target, "target")
      ArgumentNullException.ThrowIfNull(handler, "handler")
      return Callback(target as Cell?, target, handler, nil, 0L, CallbackBindInvokers[TTarget].Action)
    }

    /// Binds a target instance, an int32 argument, and a handler with zero closure allocation.
    public func Bind[TTarget class](target TTarget, arg int32, handler Action[TTarget, int32]) Callback {
      ArgumentNullException.ThrowIfNull(target, "target")
      ArgumentNullException.ThrowIfNull(handler, "handler")
      return Callback(target as Cell?, target, handler, nil, int64(arg), CallbackBindInvokers[TTarget].ActionInt32)
    }

    /// Binds a target instance, an int64 argument, and a handler with zero closure allocation.
    public func Bind[TTarget class](target TTarget, arg int64, handler Action[TTarget, int64]) Callback {
      ArgumentNullException.ThrowIfNull(target, "target")
      ArgumentNullException.ThrowIfNull(handler, "handler")
      return Callback(target as Cell?, target, handler, nil, arg, CallbackBindInvokers[TTarget].ActionInt64)
    }

    /// Binds a target instance, an argument, and a handler with zero closure allocation.
    public func Bind[TTarget class, TArg any](target TTarget, arg TArg, handler Action[TTarget, TArg]) Callback {
      ArgumentNullException.ThrowIfNull(target, "target")
      ArgumentNullException.ThrowIfNull(handler, "handler")
      return Callback(target as Cell?, target, handler, arg, 0L, CallbackBindArgInvokers[TTarget, TArg].Action)
    }
  }
}

/// Represents a zero-boilerplate, value-equatable typed UI callback with automatic owning-Cell rebuild semantics.
public struct Callback[T any] : IEquatable[Callback[T]] {
  private let owner Cell?
  private let target object?
  private let handler Delegate?
  private let boxArg object?
  private let scalarArg int64
  private let invoker Action[object, Delegate, object?, int64, T]?
  private let kind uint8

  /// Gets whether this callback has no bound target.
  public prop IsEmpty bool { get -> kind == uint8(0) }

  internal prop Owner Cell? { get -> owner }

  /// Creates a typed callback wrapping a synchronous action.
  public init(action Action[T]?) {
    if let fn = action {
      owner = (fn.Target as Cell?) ?? ContextEnvironment.CallbackOwner
      target = fn
      handler = nil
      boxArg = nil
      scalarArg = 0L
      invoker = nil
      kind = uint8(1)
    }
  }

  /// Creates a typed callback wrapping an asynchronous task factory.
  public init(action Func[T, Task]?) {
    if let fn = action {
      owner = (fn.Target as Cell?) ?? ContextEnvironment.CallbackOwner
      target = fn
      handler = nil
      boxArg = nil
      scalarArg = 0L
      invoker = nil
      kind = uint8(2)
    }
  }

  private init(owner Cell?, target object, handler Delegate, boxArg object?, scalarArg int64,
    invoker Action[object, Delegate, object?, int64, T]) {
    this.owner = owner
    this.target = target
    this.handler = handler
    this.boxArg = boxArg
    this.scalarArg = scalarArg
    this.invoker = invoker
    kind = uint8(3)
  }

  /// Invokes this callback with value if present, applying owning-Cell auto-rebuild semantics.
  public func Invoke(value T) { InvokeOwned(value, nil) }

  internal func InvokeOwned(value T, fallbackOwner Cell?) {
    if kind == uint8(0) { return }
    let effectiveOwner = kind == uint8(3) ? owner : (owner ?? fallbackOwner)
    let previous = effectiveOwner?.BeginCallbackScope()
    var completed = false
    try {
      switch kind {
        case uint8(1): cast[Action[T]](target!!)(value)
        case uint8(2): {
          let task = cast[Func[T, Task]](target!!)(value)
          if task != nil { CallbackDispatch.ObserveTask(effectiveOwner, task) }
        }
        case uint8(3): invoker!!(target!!, handler!!, boxArg, scalarArg, value)
        default: { }
      }
      completed = true
    } finally {
      effectiveOwner?.EndCallbackScope(previous, completed)
    }
  }

  /// Reports whether another callback has the same target, handler, and bound argument.
  public func Equals(other Callback[T]) bool ->
    kind == other.kind
      && Object.ReferenceEquals(owner, other.owner)
      && Object.Equals(target, other.target)
      && Object.Equals(handler, other.handler)
      && Object.Equals(boxArg, other.boxArg)
      && scalarArg == other.scalarArg
      && Object.ReferenceEquals(invoker, other.invoker)

  /// Reports whether an object is an equal callback.
  public override func Equals(obj object?) bool -> if obj is Callback[T] other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 ->
    HashCode.Combine(kind, target, handler, boxArg, scalarArg)

  /// Implicitly wraps an Action[T] in a Callback[T].
  public func operator implicit(action Action[T]?) Callback[T] -> Callback[T](action)

  /// Implicitly wraps an async Func[T, Task] in a Callback[T].
  public func operator implicit(action Func[T, Task]?) Callback[T] -> Callback[T](action)

  shared {
    /// Gets an empty callback.
    public prop Empty Callback[T] { get -> Callback[T]{} }

    /// Binds a target instance and handler with zero closure allocation.
    public func Bind[TTarget class](target TTarget, handler Action[TTarget, T]) Callback[T] {
      ArgumentNullException.ThrowIfNull(target, "target")
      ArgumentNullException.ThrowIfNull(handler, "handler")
      return Callback[T](target as Cell?, target, handler, nil, 0L, CallbackTypedBindInvokers[TTarget, T].Action)
    }

    /// Binds a target instance, an int32 argument, and a handler with zero closure allocation.
    public func Bind[TTarget class](target TTarget, arg int32, handler Action[TTarget, int32, T]) Callback[T] {
      ArgumentNullException.ThrowIfNull(target, "target")
      ArgumentNullException.ThrowIfNull(handler, "handler")
      return Callback[T](target as Cell?, target, handler, nil, int64(arg), CallbackTypedBindInvokers[TTarget, T].ActionInt32)
    }

    /// Binds a target instance, an int64 argument, and a handler with zero closure allocation.
    public func Bind[TTarget class](target TTarget, arg int64, handler Action[TTarget, int64, T]) Callback[T] {
      ArgumentNullException.ThrowIfNull(target, "target")
      ArgumentNullException.ThrowIfNull(handler, "handler")
      return Callback[T](target as Cell?, target, handler, nil, arg, CallbackTypedBindInvokers[TTarget, T].ActionInt64)
    }

    /// Binds a target instance, an argument, and a handler with zero closure allocation.
    public func Bind[TTarget class, TArg any](target TTarget, arg TArg, handler Action[TTarget, TArg, T]) Callback[T] {
      ArgumentNullException.ThrowIfNull(target, "target")
      ArgumentNullException.ThrowIfNull(handler, "handler")
      return Callback[T](target as Cell?, target, handler, arg, 0L, CallbackTypedBindArgInvokers[TTarget, TArg, T].Action)
    }
  }
}

/// Reports whether two callbacks are equal.
public func (left Callback) operator == (right Callback) bool -> left.Equals(right)

/// Reports whether two callbacks differ.
public func (left Callback) operator != (right Callback) bool -> !left.Equals(right)

/// Reports whether two typed callbacks are equal.
public func (left Callback[T]) operator == (right Callback[T]) bool -> left.Equals(right)

/// Reports whether two typed callbacks differ.
public func (left Callback[T]) operator != (right Callback[T]) bool -> !left.Equals(right)
