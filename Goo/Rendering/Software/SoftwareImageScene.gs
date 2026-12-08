package Goo

import System
import System.Collections.Generic

internal enum SoftwareProviderKind {
    Decoded; RuntimeProvider; Custom;
}

internal sealed class SoftwareImageScene : ImageScene {
    private let decodedIdentities Dictionary[uint64, SoftwareImageIdentity] = Dictionary[uint64, SoftwareImageIdentity]()
    private let runtimeProviderIdentities Dictionary[uint64, SoftwareImageIdentity] = Dictionary[uint64, SoftwareImageIdentity]()
    private let customIdentities List[SoftwareImageIdentity] = List[SoftwareImageIdentity]()
    private let images Dictionary[ValueTuple[uint64, uint64], SoftwareImage] =
        Dictionary[ValueTuple[uint64, uint64], SoftwareImage]()
    private let deadScratch List[SoftwareImage] = List[SoftwareImage]()
    private var nextProvider uint64
    private var compileStamp uint64
    private var collectStamp uint64
    private var disposeEpoch int64
    private var collectDeferred bool
    private var redrawRequired bool
    internal var ReadOnlyCompile bool

    internal prop ByteBudget int64 { get; }
    internal prop ResidentBytes int64 { get; private set; }
    internal prop Evictions int32 { get; private set; }
    internal prop Demotions int32 { get; private set; }
    internal prop Count int32 { get -> images.Count }
    public prop RedrawRequired bool { get -> !ReadOnlyCompile && redrawRequired }

    internal init(byteBudget int64 = 64 * 1024 * 1024) {
        if byteBudget < 4L { throw ArgumentOutOfRangeException("byteBudget") }
        ByteBudget = byteBudget
    }

    public func BeginCompile() {
        if ReadOnlyCompile { return }
        compileStamp++
        redrawRequired = false
    }

    public func IsBindingSettled(source ImageSourceBinding?) bool {
        guard let token = source?.CurrentToken() else { return true }
        return token.Lease.IsComplete && (token.Lease.Result() == nil || Find(token) != nil)
    }

    public func IsGpuSurfaceSettled(surface GpuSurfaceBinding?) bool -> true

    public func GpuSurfaceStateKey(surface GpuSurfaceBinding?) uint64 -> 0uL

    public func BindingStateKey(source ImageSourceBinding?) uint64 {
        guard let binding = source else { return 0uL }
        let prime = 1099511628211uL
        var key = (1469598103934665603uL ^ uint64(BitConverter.DoubleToInt64Bits(binding.PixelsPerUnit))) * prime
        if let token = binding.CurrentToken() {
            key = (key ^ token.Version) * prime
            key = (key ^ (token.Lease.IsComplete ? 1uL : 0uL)) * prime
            key = (key ^ (token.Lease.IsFailed ? 1uL : 0uL)) * prime
        }
        return (key ^ (binding.RetainedFallback?.Version ?? binding.Fallback?.Version ?? 0uL)) * prime
    }

    public func TryRetain(value CachedImageRefRecord) bool {
        if value.ImageId.Kind == SceneResourceKind.None { return true }
        guard let image = Lookup(value.ImageId) else { return false }
        if !ReadOnlyCompile {
            image.CompileStamp = compileStamp
            TryRestoreMipTail(image)
        }
        return true
    }

    public func Emit(frame SceneFrame, bounds ConservativeBounds, source ImageSourceBinding?, fit ContentFit,
        opacity float32, transformIndex int32) {
        if bounds.IsEmpty || opacity <= 0.0F { return }
        guard let binding = source else { return }
        guard let token = binding.CurrentToken() else { return }
        if let current = token.Lease.IsComplete ? Resolve(token) : nil {
            EmitImage(frame, bounds, current, fit, binding.PixelsPerUnit, opacity, transformIndex)
            if !ReadOnlyCompile { binding.Fallback = nil }
        } else if token.Lease.IsFailed {
            if !ReadOnlyCompile { binding.Fallback = nil }
        } else if let retained = binding.RetainedFallback {
            if let prior = Resolve(retained) {
                EmitImage(frame, bounds, prior, fit, retained.Binding.PixelsPerUnit, opacity, transformIndex)
            }
        } else if let prior = binding.Fallback, let image = Find(prior) {
            EmitImage(frame, bounds, image, fit, prior.Binding.PixelsPerUnit, opacity, transformIndex)
        }
    }

    public func EmitGpuSurface(frame SceneFrame, bounds ConservativeBounds, surface GpuSurfaceBinding?, fit ContentFit,
        opacity float32, transformIndex int32) {
        if bounds.IsEmpty || opacity <= 0.0F { return }
        guard let binding = surface, let external = binding.Frame else { return }
        if external.Terminal || external.Session.IsClosed { return }
        frame.AddCachedImage(CachedImageRefRecord{Bounds: bounds, Opacity: opacity, TransformIndex: transformIndex})
    }

    internal func Lookup(id ResourceId) SoftwareImage? {
        if images.TryGetValue(ValueTuple[uint64, uint64](id.LogicalId, id.Version), out var image) { return image }
        return nil
    }

    private func TryFindIdentity(source ImageSourceProvider) SoftwareImageIdentity? {
        if let imageSource = source as ImageSource? && imageSource.DecodedRuntimeId != 0uL {
            if decodedIdentities.TryGetValue(imageSource.DecodedRuntimeId, out var existing) { return existing }
            return nil
        }
        if let asyncSource = source as AsyncImageSource? {
            if runtimeProviderIdentities.TryGetValue(asyncSource.RuntimeProviderId, out var existing) { return existing }
            return nil
        }
        if let dynamicSource = source as DynamicImageSource? {
            if runtimeProviderIdentities.TryGetValue(dynamicSource.RuntimeProviderId, out var existing) { return existing }
            return nil
        }
        var index = customIdentities.Count - 1
        while index >= 0 {
            let entry = customIdentities[index]
            let target = entry.Target.Target
            if target == nil {
                let last = customIdentities.Count - 1
                if index != last { customIdentities[index] = customIdentities[last] }
                customIdentities.RemoveAt(last)
            } else if Object.ReferenceEquals(target, source) {
                return entry
            }
            index--
        }
        return nil
    }

    private func GetOrCreateIdentity(source ImageSourceProvider, decoded DecodedImage) SoftwareImageIdentity {
        if let existing = TryFindIdentity(source) { return existing }
        nextProvider++
        if let imageSource = source as ImageSource? && imageSource.DecodedRuntimeId != 0uL {
            let created = SoftwareImageIdentity(nextProvider, SoftwareProviderKind.Decoded, imageSource.DecodedRuntimeId, decoded)
            decodedIdentities[imageSource.DecodedRuntimeId] = created
            return created
        }
        if let asyncSource = source as AsyncImageSource? {
            let created = SoftwareImageIdentity(nextProvider, SoftwareProviderKind.RuntimeProvider, asyncSource.RuntimeProviderId, asyncSource)
            runtimeProviderIdentities[asyncSource.RuntimeProviderId] = created
            return created
        }
        if let dynamicSource = source as DynamicImageSource? {
            let created = SoftwareImageIdentity(nextProvider, SoftwareProviderKind.RuntimeProvider, dynamicSource.RuntimeProviderId, dynamicSource)
            runtimeProviderIdentities[dynamicSource.RuntimeProviderId] = created
            return created
        }
        let created = SoftwareImageIdentity(nextProvider, SoftwareProviderKind.Custom, 0uL, source)
        customIdentities.Add(created)
        return created
    }

    private func Find(token ImageSourceBindingToken) SoftwareImage? {
        if let provider = TryFindIdentity(token.Source)
            && images.TryGetValue(ValueTuple[uint64, uint64](provider.Id, token.Version), out var image) {
            return image
        }
        return nil
    }

    private func Resolve(token ImageSourceBindingToken) SoftwareImage? {
        if let image = Find(token) {
            if !ReadOnlyCompile { TryRestoreMipTail(image) }
            return image
        }
        if ReadOnlyCompile { return nil }
        guard let decoded = token.Lease.Result(), let pixels = decoded.Pixels() else { return nil }
        if !decoded.BindRenderer() { collectDeferred = true }
        let width = decoded.Width
        let height = decoded.Height
        var mip = 0
        var w = width
        var h = height
        while int64(w) * h * 4L > ByteBudget {
            mip++
            w = Math.Max(w >> 1, 1)
            h = Math.Max(h >> 1, 1)
        }
        var required = SoftwareImage.StorageBytes(w, h)
        var mipCount = SoftwareImage.LevelCount(w, h)
        if required > ByteBudget || !Reserve(required) {
            required = int64(w) * h * 4L
            mipCount = 1
            if !Reserve(required) {
                while ResidentBytes + required > ByteBudget {
                    guard let resident = Oldest(true) else { break }
                    ResidentBytes -= resident.DropMipTail()
                    Demotions++
                    redrawRequired = true
                }
                if ByteBudget - ResidentBytes < 4L { return nil }
                while required > ByteBudget - ResidentBytes {
                    mip++
                    w = Math.Max(w >> 1, 1)
                    h = Math.Max(h >> 1, 1)
                    required = int64(w) * h * 4L
                }
            }
        }

        let provider = GetOrCreateIdentity(token.Source, decoded)
        if provider.Version != 0uL && provider.Version < token.Version { collectDeferred = true }
        provider.Version = Math.Max(provider.Version, token.Version)
        let id = ResourceId{Kind: SceneResourceKind.Image, LogicalId: provider.Id, Version: token.Version}
        let image = SoftwareImage(id, provider, width, height, pixels, mip, mipCount, required)
        images.Add(ValueTuple[uint64, uint64](provider.Id, token.Version), image)
        ResidentBytes += required
        if mip != 0 || mipCount < SoftwareImage.LevelCount(w, h) { Demotions++ }
        return image
    }

    private func TryRestoreMipTail(image SoftwareImage) {
        if !image.CanRegenerateMipTail { return }
        let tailBytes = image.MipTailBytes
        if tailBytes <= 0L || ResidentBytes + tailBytes > ByteBudget { return }
        ResidentBytes += image.RegenerateMipTail()
    }

    private func Reserve(required int64) bool {
        while ResidentBytes + required > ByteBudget {
            guard let victim = Oldest(false) else { return false }
            Remove(victim)
            Evictions++
        }
        return true
    }

    private func Oldest(demoting bool) SoftwareImage? {
        var oldest SoftwareImage? = nil
        for entry in images.Values {
            if demoting ? entry.CompileStamp != compileStamp || entry.MipCount == 1 : entry.CompileStamp == compileStamp {
                continue
            }
            if oldest == nil || entry.CompileStamp < oldest.CompileStamp
                || entry.CompileStamp == oldest.CompileStamp && (entry.Id.LogicalId < oldest.Id.LogicalId
                    || entry.Id.LogicalId == oldest.Id.LogicalId && entry.Id.Version < oldest.Id.Version) {
                oldest = entry
            }
        }
        return oldest
    }

    private func IsIdentityDead(identity SoftwareImageIdentity) bool {
        let target = identity.Target.Target
        if target == nil { return true }
        switch identity.Kind {
            case SoftwareProviderKind.Decoded {
                return (target as DecodedImage?)?.IsValid != true
            }
            case SoftwareProviderKind.RuntimeProvider {
                if let asyncSource = target as AsyncImageSource? { return asyncSource.IsProviderDisposed }
                if let dynamicSource = target as DynamicImageSource? { return dynamicSource.IsProviderDisposed }
                return true
            }
            case SoftwareProviderKind.Custom {
                return (target as ImageSource?)?.IsDisposed == true
            }
            default { return false }
        }
    }

    private func RemoveIdentity(identity SoftwareImageIdentity) {
        switch identity.Kind {
            case SoftwareProviderKind.Decoded { decodedIdentities.Remove(identity.Key) }
            case SoftwareProviderKind.RuntimeProvider { runtimeProviderIdentities.Remove(identity.Key) }
            case SoftwareProviderKind.Custom { customIdentities.Remove(identity) }
            default { }
        }
    }

    internal func CollectDisposed() {
        let epoch = ImageSource.DisposeEpoch
        if epoch == disposeEpoch && (!collectDeferred || collectStamp == compileStamp) { return }
        disposeEpoch = epoch
        collectStamp = compileStamp
        collectDeferred = false
        deadScratch.Clear()
        for entry in images.Values {
            let identity = entry.Identity!!
            let dead = IsIdentityDead(identity)
            if !dead && entry.Id.Version == identity.Version { continue }
            if entry.CompileStamp == compileStamp { collectDeferred = true }
            else { deadScratch.Add(entry) }
        }
        for index in 0 ... deadScratch.Count {
            let dead = deadScratch[index]
            Remove(dead)
            let identity = dead.Identity!!
            if IsIdentityDead(identity) { RemoveIdentity(identity) }
        }
        deadScratch.Clear()
    }

    internal func Clear() {
        images.Clear()
        decodedIdentities.Clear()
        runtimeProviderIdentities.Clear()
        customIdentities.Clear()
        deadScratch.Clear()
        ResidentBytes = 0L
    }

    private func Remove(image SoftwareImage) {
        if images.Remove(ValueTuple[uint64, uint64](image.Id.LogicalId, image.Id.Version)) {
            ResidentBytes -= image.Bytes
        }
    }

    private func EmitImage(frame SceneFrame, bounds ConservativeBounds, image SoftwareImage, fit ContentFit,
        pixelsPerUnit float64, opacity float32, transformIndex int32) {
        if !ReadOnlyCompile { image.CompileStamp = compileStamp }
        SceneImage.Emit(frame, bounds, uint32(image.Width), uint32(image.Height), fit,
            pixelsPerUnit, image.Id, ResourceId{Kind: SceneResourceKind.Sampler, LogicalId: 1uL, Version: 1uL},
            opacity, transformIndex)
    }
}

internal sealed class SoftwareImageIdentity(id uint64, kind SoftwareProviderKind, key uint64, target object) {
    internal let Id uint64 = id
    internal let Kind SoftwareProviderKind = kind
    internal let Key uint64 = key
    internal let Target WeakReference = WeakReference(target)
    internal var Version uint64
}
