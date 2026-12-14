package Goo

import System

internal shared class CallbackDispatch {
  internal func ResolveOwner(callback Delegate, fallbackOwner Cell?) Cell? {
    if let direct = callback.Target as Cell? { return direct }
    if callback.Target != nil {
      if let fallback = fallbackOwner {
        if let declaring = declaringCellType(callback.Method.DeclaringType) {
          var current Cell? = fallback
          while let candidate = current {
            if matchesCellType(declaring, candidate) { return candidate }
            current = candidate.PropsOwner ?? candidate.mountedOwner
          }
        }
      }
    }
    return fallbackOwner
  }

  internal func Invoke(callback Action?, fallbackOwner Cell?) {
    guard let handler = callback else { return }
    let owner = ResolveOwner(handler, fallbackOwner)
    let previous = owner?.BeginCallbackScope()
    var completed = false
    try {
      handler()
      completed = true
    } finally {
      owner?.EndCallbackScope(previous, completed)
    }
  }

  internal func Invoke[T any](callback Action[T]?, value T, fallbackOwner Cell?) {
    guard let handler = callback else { return }
    let owner = ResolveOwner(handler, fallbackOwner)
    let previous = owner?.BeginCallbackScope()
    var completed = false
    try {
      handler(value)
      completed = true
    } finally {
      owner?.EndCallbackScope(previous, completed)
    }
  }

  private func declaringCellType(start Type?) Type? {
    var current = start
    while let candidate = current {
      if typeof(Cell).IsAssignableFrom(candidate) { return candidate }
      current = candidate.DeclaringType
    }
    return nil
  }

  private func matchesCellType(declaring Type, candidate Cell) bool {
    if !declaring.IsGenericTypeDefinition { return declaring.IsInstanceOfType(candidate) }
    var current Type? = candidate.GetType()
    while let type = current {
      if type.IsGenericType && type.GetGenericTypeDefinition() == declaring { return true }
      current = type.BaseType
    }
    return false
  }
}
