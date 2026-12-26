package Goo

import System
import System.Collections.Generic
import System.Threading
import System.Threading.Tasks

internal sealed class AsyncImageSource : ImageSource {
  private let runtimeId uint64 = DecodedImage.AllocateRuntimeId()
  private let load (CancellationToken) -> Task[ImageSource]
  private let leases List[ImageSourceLease] = List[ImageSourceLease]()
  private var pending CancellationTokenSource?
  private var result ImageSource?

  internal override prop RuntimeProviderId uint64 { get -> runtimeId }
  public override prop Width int32 { get { lock gate { return result?.Width ?? 0 } } }
  public override prop Height int32 { get { lock gate { return result?.Height ?? 0 } } }

  internal init(load (CancellationToken) -> Task[ImageSource]) : base() {
    this.load = load ?? throw ArgumentNullException("load")
  }

  private func cancel(cts CancellationTokenSource?) {
    try { cts?.Cancel() } catch (_ ObjectDisposedException) { }
  }

  private func drainLocked() []ImageSourceLease {
    let arr = leases.ToArray()
    leases.Clear()
    return arr
  }

  internal override func Acquire() ImageSourceLease {
    var start CancellationTokenSource?
    var lease ImageSourceLease
    lock gate {
      if disposed { throw ObjectDisposedException("AsyncImageSource") }
      if let img = result { return img.Acquire() }
      lease = ImageSourceLease()
      leases.Add(lease)
      lease.Released += () -> release(lease)
      if pending == nil {
        start = CancellationTokenSource()
        pending = start
      }
    }
    if let cts = start { Task.Run(Func[Task](() -> run(cts))) }
    return lease
  }

  private func release(lease ImageSourceLease) {
    var cts CancellationTokenSource?
    lock gate {
      if leases.Remove(lease) && leases.Count == 0 {
        cts = pending
        pending = nil
      }
    }
    cancel(cts)
  }

  private async func run(cts CancellationTokenSource) Task {
    var (img, ret) = (cast[ImageSource?](nil), cast[ImageSource?](nil))
    var error Exception?
    try {
      img = await load(cts.Token).ConfigureAwait(false)
        ?? throw InvalidOperationException("The image loader returned nil.")
      if !cts.IsCancellationRequested { ret = img.RetainSource() }
    } catch (e Exception) {
      error = e
      img?.Dispose()
      img = nil
    }
    var waiting = Array.Empty[ImageSourceLease]()
    var done ImageSource?
    lock gate {
      if Object.ReferenceEquals(pending, cts) && !disposed {
        pending = nil
        waiting = drainLocked()
        if !cts.IsCancellationRequested && ret != nil {
          result = img
          done = ret
          img = nil
          ret = nil
        }
      }
      cts.Dispose()
    }
    ret?.Dispose()
    img?.Dispose()
    try { for l in waiting { if let loaded = done { l.Complete(loaded) } else { l.Fail(error) } } }
    finally { done?.Dispose() }
  }

  public override func Dispose() {
    var (img, cts) = (cast[ImageSource?](nil), cast[CancellationTokenSource?](nil))
    var waiting []ImageSourceLease
    lock gate {
      if disposed { return }
      disposed = true
      cts = pending
      pending = nil
      img = result
      result = nil
      waiting = drainLocked()
    }
    cancel(cts)
    for l in waiting { l.Fail() }
    img?.Dispose()
    ImageSource.BumpDisposeEpoch()
  }
}
