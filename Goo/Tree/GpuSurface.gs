package Goo

import Goo.Embedding
import System

/// Identifies how GpuSurface filters frame pixels when a frame is scaled.
public enum GpuSurfaceSampling {
  /// Blends the four nearest frame pixels.
  Linear;
  /// Uses the nearest frame pixel. Keeps hard pixel edges.
  Nearest;
}

/// Displays zero-copy imported GPU textures published through a GpuSurfaceSession.
public class GpuSurface : Element {
  private var session GpuSurfaceSession?
  private var fit ContentFit = ContentFit.Contain
  private var fallback Blob?
  private var ppu float64 = 1.0
  private var sampling GpuSurfaceSampling

  internal override func coreBlob() { }

  /// Gets or sets the session supplying zero-copy GPU frames.
  public prop Session GpuSurfaceSession? { get -> session set -> setMut(&session, value) }

  /// Gets or sets how the published GPU frame fits its destination box. Default Contain.
  public prop Fit ContentFit {
    get -> fit
    set {
      CheckMutable()
      if !Enum.IsDefined(value) { throw ArgumentOutOfRangeException("Fit") }
      fit = value
    }
  }

  /// Gets or sets frame pixels per logical layout unit. Positive and finite, default 1.
  public prop PixelsPerUnit float64 {
    get -> ppu
    set {
      CheckMutable()
      if !Double.IsFinite(value) || value <= 0.0 { throw ArgumentOutOfRangeException("PixelsPerUnit") }
      ppu = value
    }
  }

  /// Gets or sets how frame pixels are filtered when the frame is scaled. Default Linear.
  public prop Sampling GpuSurfaceSampling {
    get -> sampling
    set {
      CheckMutable()
      if !Enum.IsDefined(value) { throw ArgumentOutOfRangeException("Sampling") }
      sampling = value
    }
  }

  /// Gets or sets content shown inside the surface box when the session is missing, closed, or has no ready frame.
  public prop Fallback Blob? { get -> fallback set -> setMut(&fallback, value) }

  /// Initializes a GPU surface with contained fit mode.
  public init() : base(BlobKind.GpuSurface) { }

  /// Initializes a GPU surface bound to the given session.
  public init(session GpuSurfaceSession?, fit ContentFit = ContentFit.Contain) : base(BlobKind.GpuSurface) {
    if !Enum.IsDefined(fit) { throw ArgumentOutOfRangeException("fit") }
    this.session = session
    this.fit = fit
  }
}
