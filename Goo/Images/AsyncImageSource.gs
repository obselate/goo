package Goo

import System
import System.Collections.Generic
import System.Threading
import System.Threading.Tasks

internal sealed class AsyncImageSource : ImageSource {
  private let gate object = Object()
  private let runtimeId uint64 = DecodedImage.AllocateRuntimeId()
  private let load (CancellationToken) -> Task[ImageSource]
  private let leases List[ImageSourceLease] = List[ImageSourceLease]()
  private var pending CancellationTokenSource?
  private var result ImageSource?
  private var disposed bool

  internal override prop RuntimeProviderId uint64 { get -> runtimeId }
  internal override prop IsProviderDisposed bool { get { lock gate { return disposed } } }
  public override prop Width int32 { get { lock gate { return result?.Width ?? 0 } } }
  public override prop Height int32 { get { lock gate { return result?.Height ?? 0 } } }
  public override prop IsDisposed bool { get { lock gate { return disposed } } }

  internal init(load (CancellationToken) -> Task[ImageSource]) : base() {
    if Object.ReferenceEquals(load, nil) { throw ArgumentNullException("load") }
    this.load = load
  }

  internal override prop ContentVersion int64 { get -> 1L }

  internal override func Acquire() ImageSourceLease {
    var start CancellationTokenSource?
    var lease ImageSourceLease
    lock gate {
      if disposed { throw ObjectDisposedException("AsyncImageSource") }
      if let image = result { return image.Acquire() }
      lease = ImageSourceLease()
      leases.Add(lease)
      lease.Released += () -> release(lease)
      if pending == nil {
        start = CancellationTokenSource()
        pending = start
      }
    }
    if let cancellation = start { Task.Run(Func[Task](() -> run(cancellation))) }
    return lease
  }

  private func release(lease ImageSourceLease) {
    var cancellation CancellationTokenSource?
    lock gate {
      if leases.Remove(lease) && leases.Count == 0 {
        cancellation = pending
        pending = nil
      }
    }
    try { cancellation?.Cancel() } catch (error ObjectDisposedException) { }
  }

  private async func run(cancellation CancellationTokenSource) Task {
    var image ImageSource?
    var retained ImageSource?
    try {
      image = await load(cancellation.Token).ConfigureAwait(false)
      if image == nil { throw InvalidOperationException("The image loader returned no source") }
      if !cancellation.IsCancellationRequested {
        retained = image.RetainSource()
      }
    } catch (error Exception) {
      image?.Dispose()
      image = nil
    }
    var waiting []ImageSourceLease = Array.Empty[ImageSourceLease]()
    var completion ImageSource?
    lock gate {
      if Object.ReferenceEquals(pending, cancellation) && !disposed {
        pending = nil
        waiting = leases.ToArray()
        leases.Clear()
        if !cancellation.IsCancellationRequested && retained != nil {
          result = image
          completion = retained
          image = nil
          retained = nil
        }
      }
      cancellation.Dispose()
    }
    retained?.Dispose()
    image?.Dispose()
    try {
      for lease in waiting {
        if let loaded = completion { lease.Complete(loaded) } else { lease.Fail() }
      }
    } finally { completion?.Dispose() }
  }

  public override func Dispose() {
    var image ImageSource?
    var cancellation CancellationTokenSource?
    var waiting []ImageSourceLease
    lock gate {
      if disposed { return }
      disposed = true
      cancellation = pending
      pending = nil
      image = result
      result = nil
      waiting = leases.ToArray()
      leases.Clear()
    }
    try { cancellation?.Cancel() } catch (error ObjectDisposedException) { }
    for lease in waiting { lease.Fail() }
    image?.Dispose()
    ImageSource.BumpDisposeEpoch()
  }
}
