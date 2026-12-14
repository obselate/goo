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
  private var declarationSession GpuSurfaceSession?
  private var declarationFit ContentFit
  private var declarationFallback Blob?
  private var declarationPixelsPerUnit float64 = 1.0
  private var declarationSampling GpuSurfaceSampling

  internal override func coreBlob() { }

  /// Gets or sets the session supplying zero-copy GPU frames.
  public prop Session GpuSurfaceSession? {
    get -> declarationSession
    set {
      CheckMutable()
      declarationSession = value
    }
  }

  /// Gets or sets how the published GPU frame fits its destination box. Default Contain.
  public prop Fit ContentFit {
    get -> declarationFit
    set {
      CheckMutable()
      if !Enum.IsDefined(value) { throw ArgumentOutOfRangeException("Fit") }
      declarationFit = value
    }
  }

  /// Gets or sets frame pixels per logical layout unit. Positive and finite, default 1.
  public prop PixelsPerUnit float64 {
    get -> declarationPixelsPerUnit
    set {
      CheckMutable()
      if !Double.IsFinite(value) || value <= 0.0 { throw ArgumentOutOfRangeException("PixelsPerUnit") }
      declarationPixelsPerUnit = value
    }
  }

  /// Gets or sets how frame pixels are filtered when the frame is scaled. Default Linear.
  public prop Sampling GpuSurfaceSampling {
    get -> declarationSampling
    set {
      CheckMutable()
      if !Enum.IsDefined(value) { throw ArgumentOutOfRangeException("Sampling") }
      declarationSampling = value
    }
  }

  /// Gets or sets content shown inside the surface box when the session is missing, closed, or has no ready frame.
  public prop Fallback Blob? {
    get -> declarationFallback
    set {
      CheckMutable()
      declarationFallback = value
    }
  }

  /// Initializes a GPU surface with contained fit mode.
  public init() : base(BlobKind.GpuSurface) {
    declarationFit = ContentFit.Contain
  }

  /// Initializes a GPU surface bound to the given session.
  public init(session GpuSurfaceSession, fit ContentFit = ContentFit.Contain) : base(BlobKind.GpuSurface) {
    if !Enum.IsDefined(fit) { throw ArgumentOutOfRangeException("fit") }
    declarationSession = session
    declarationFit = fit
  }
}
