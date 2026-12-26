package Goo

import System
import System.Collections.Generic

/// Identifies the screen edge from which a predictive back gesture started.
public enum BackSwipeEdge {
    /// No edge information was supplied.
    None = 0;
    /// The gesture started from the left edge.
    Left = 1;
    /// The gesture started from the right edge.
    Right = 2;
}

/// Reports live progress for a platform predictive back gesture.
public struct BackGestureProgress : IEquatable[BackGestureProgress] {
    /// Gets or initializes normalized gesture progress in the range 0 to 1.
    public prop Progress float64 {
        get;
        init;
    }
    /// Gets or initializes the screen edge where the gesture started.
    public prop Edge BackSwipeEdge {
        get;
        init;
    }
    /// Gets or initializes the pointer X coordinate in logical layout units.
    public prop TouchX float64 {
        get;
        init;
    }
    /// Gets or initializes the pointer Y coordinate in logical layout units.
    public prop TouchY float64 {
        get;
        init;
    }

    /// Initializes a predictive back gesture progress snapshot.
    public init(progress float64, edge BackSwipeEdge = BackSwipeEdge.None, touchX float64 = 0.0, touchY float64 = 0.0) {
        Progress = Math.Clamp(Double.IsFinite(progress) ? progress : 0.0, 0.0, 1.0)
        Edge = edge
        TouchX = Double.IsFinite(touchX) ? touchX : 0.0
        TouchY = Double.IsFinite(touchY) ? touchY : 0.0
    }

    /// Reports whether this progress snapshot equals another.
    public func Equals(other BackGestureProgress) bool ->
    Progress.Equals(other.Progress) && Edge == other.Edge
    && TouchX.Equals(other.TouchX) && TouchY.Equals(other.TouchY)

    /// Reports whether this progress snapshot equals another object.
    public override func Equals(obj object?) bool -> obj is BackGestureProgress o && Equals(o)

    /// Returns a hash code consistent with value equality.
    public override func GetHashCode() int32 -> HashCode.Combine(Progress, int32(Edge), TouchX, TouchY)
}

/// Reports whether two predictive back gesture progress snapshots are equal.
public func (left BackGestureProgress) operator == (right BackGestureProgress) bool -> left.Equals(right)

/// Reports whether two predictive back gesture progress snapshots differ.
public func (left BackGestureProgress) operator != (right BackGestureProgress) bool -> !left.Equals(right)

/// Configures Back and Forward navigation callbacks registered on a window.
/// Omit CanGoBack or CanGoForward to treat a supplied OnBack or OnForward callback as always available.
public class NavigationHandler {
    /// Gets or initializes whether this handler can currently navigate back.
    public prop CanGoBack Func[bool]? {
        get;
        init;
    }
    /// Gets or initializes the callback invoked when Back navigation commits.
    public prop OnBack Action? {
        get;
        init;
    }
    /// Gets or initializes whether this handler can currently navigate forward.
    public prop CanGoForward Func[bool]? {
        get;
        init;
    }
    /// Gets or initializes the callback invoked when Forward navigation commits.
    public prop OnForward Action? {
        get;
        init;
    }
    /// Gets or initializes the callback invoked during platform predictive back progress.
    public prop OnBackProgress Action[BackGestureProgress]? {
        get;
        init;
    }
    /// Gets or initializes the callback invoked when a platform predictive back gesture cancels.
    public prop OnBackCancelled Action? {
        get;
        init;
    }

    /// Initializes an empty navigation handler descriptor.
    public init() { }

    /// Initializes a navigation handler with Back and optional Forward callbacks.
    public init(canGoBack Func[bool]?, onBack Action?, canGoForward Func[bool]? = nil, onForward Action? = nil) {
        CanGoBack = canGoBack
        OnBack = onBack
        CanGoForward = canGoForward
        OnForward = onForward
    }
}

internal sealed class NavigationRegistration(stack WindowNavigationStack, handler NavigationHandler) : IDisposable {
    internal let CellOwner Cell? = CallbackDispatch.Running
    private var owner WindowNavigationStack? = stack

    internal let Handler NavigationHandler = handler
    internal prop IsActive bool {
        get -> owner != nil
    }

    public func Dispose() {
        if let cur = owner {
            cur.Remove(this)
        }
    }

    internal func Detach() {
        owner = nil
    }
}

internal sealed class WindowNavigationStack(owner Window) {
    private let entries List[NavigationRegistration] = List[NavigationRegistration]()
    private var activeBackGesture NavigationRegistration?

    internal func Add(handler NavigationHandler) IDisposable {
        let reg = NavigationRegistration(this, handler)
        entries.Add(reg)
        owner.NotifyNavigationStateChanged()
        return reg
    }

    internal func Remove(reg NavigationRegistration) {
        owner.RequireElementHandleThread("NavigationRegistration.Dispose")
        if !reg.IsActive {
            return
        }
        reg.Detach()
        if Object.ReferenceEquals(activeBackGesture, reg) {
            activeBackGesture = nil
        }
        let _ = entries.Remove(reg)
        owner.NotifyNavigationStateChanged()
    }

    internal func Clear() {
        activeBackGesture = nil
        for e in entries {
            e.Detach()
        }
        entries.Clear()
    }

    private func canBack(reg NavigationRegistration) bool ->
        reg.Handler.OnBack != nil && allowed(reg, reg.Handler.CanGoBack)

    private func canForward(reg NavigationRegistration) bool ->
        reg.Handler.OnForward != nil && allowed(reg, reg.Handler.CanGoForward)

    private func allowed(reg NavigationRegistration, ask Func[bool]?) bool {
        guard let fn = ask else { return true }
        var answer = false
        CallbackDispatch.Guard(CallbackDispatch.ResolveOwner(fn, reg.CellOwner), () -> { answer = fn() })
        return answer
    }

    private func findTopBack() NavigationRegistration? {
        for i in entries.Count ... 0 {
            let reg = entries[i - 1]
            if reg.IsActive && canBack(reg) {
                return reg
            }
        }
        return nil
    }

    private func findTopForward() NavigationRegistration? {
        for i in entries.Count ... 0 {
            let reg = entries[i - 1]
            if reg.IsActive && canForward(reg) {
                return reg
            }
        }
        return nil
    }

    internal prop HasBackHandler bool {
        get -> findTopBack() != nil
    }
    internal prop HasForwardHandler bool {
        get -> findTopForward() != nil
    }

    internal func NotifyBackProgress(progress BackGestureProgress) {
        if activeBackGesture?.IsActive != true || !canBack(activeBackGesture!!) {
            activeBackGesture = findTopBack()
        }
        if let reg = activeBackGesture, let cb = reg.Handler.OnBackProgress {
            CallbackDispatch.Invoke(cb, progress, reg.CellOwner)
        }
    }

    internal func NotifyBackCancelled() {
        guard let reg = activeBackGesture else {
            return
        }
        activeBackGesture = nil
        if reg.IsActive {
            if let cb = reg.Handler.OnBackCancelled {
                CallbackDispatch.Invoke(cb, reg.CellOwner)
            }
        }
    }

    internal func TryInvokeBack() bool {
        let started = activeBackGesture
        activeBackGesture = nil
        let target = if let s = started && s.IsActive && canBack(s) {
            s
        } else {
            findTopBack()
        }
        guard let reg = target, let cb = reg.Handler.OnBack else {
            return false
        }
        CallbackDispatch.Invoke(cb, reg.CellOwner)
        owner.NotifyNavigationStateChanged()
        return true
    }

    internal func TryInvokeForward() bool {
        guard let reg = findTopForward(), let cb = reg.Handler.OnForward else {
            return false
        }
        CallbackDispatch.Invoke(cb, reg.CellOwner)
        owner.NotifyNavigationStateChanged()
        return true
    }
}
