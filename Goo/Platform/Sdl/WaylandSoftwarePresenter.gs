package Goo

import System
import System.Runtime.InteropServices

@UnmanagedFunctionPointer(CallingConvention.Cdecl)
internal delegate WaylandBufferRelease(data nint, proxy nint);

@StructLayout(LayoutKind.Sequential)
internal struct WaylandSoftwareArguments {
    internal var First nint
    internal var Second nint
    internal var Third nint
    internal var Fourth nint
    internal var Fifth nint
    internal var Sixth nint
}

internal sealed class WaylandSoftwarePresenter : SoftwarePresenter {
    private struct Buffer {
        internal var Proxy nint
        internal var Memory nint
        internal var Busy bool
        internal var Stale VulkanDamageRegion
    }

    private let host SdlHost
    private let display nint
    private let surface nint
    private let buffers []Buffer = [3]Buffer
    private let onGlobal BackdropWaylandGlobal
    private let onRemove BackdropWaylandRemove
    private let onRelease WaylandBufferRelease
    private var queue nint
    private var registry nint
    private var shm nint
    private var listeners nint
    private var width int32
    private var height int32
    private var byteSize int32
    private var disposed bool

    internal init(host SdlHost, display nint, surface nint) {
        this.host = host
        this.display = display
        this.surface = surface
        onGlobal = BindShm
        onRemove = (_, _, _) -> {}
        onRelease = ReleaseBuffer

        var initialized = false
        try {
            Initialize()
            initialized = true
        } finally {
            if !initialized { Dispose() }
        }
    }

    private func Initialize() {
        if display == nint(0) || surface == nint(0) || wl_proxy_get_version(surface) < 4u {
            throw GraphicsUnavailableException("Software presentation requires a Wayland surface with damage_buffer")
        }
        queue = WaylandBackdrop.wl_display_create_queue(display)
        if queue == nint(0) { throw GraphicsUnavailableException("Cannot create the Wayland buffer event queue") }

        let wrapper = WaylandBackdrop.wl_proxy_create_wrapper(display)
        if wrapper == nint(0) { throw GraphicsUnavailableException("Cannot wrap the Wayland display") }
        try {
            WaylandBackdrop.wl_proxy_set_queue(wrapper, queue)
            var args = WaylandSoftwareArguments{}
            registry = Construct(wrapper, 1u, ref args, registryType, 1u)
        } finally { WaylandBackdrop.wl_proxy_wrapper_destroy(wrapper) }
        if registry == nint(0) { throw GraphicsUnavailableException("Cannot bind the Wayland registry") }

        listeners = Marshal.AllocHGlobal(3 * IntPtr.Size)
        Marshal.WriteIntPtr(listeners, Marshal.GetFunctionPointerForDelegate(onGlobal))
        Marshal.WriteIntPtr(listeners, IntPtr.Size, Marshal.GetFunctionPointerForDelegate(onRemove))
        Marshal.WriteIntPtr(listeners, 2 * IntPtr.Size, Marshal.GetFunctionPointerForDelegate(onRelease))
        if WaylandBackdrop.wl_proxy_add_listener(registry, listeners, nint(0)) != 0
            || WaylandBackdrop.wl_display_roundtrip_queue(display, queue) < 0 || shm == nint(0) {
            throw GraphicsUnavailableException("Cannot bind Wayland wl_shm")
        }
    }

    private func BindShm(data nint, proxy nint, name uint32, interfaceName nint, version uint32) {
        if shm != nint(0) || Marshal.PtrToStringUTF8(interfaceName) != "wl_shm" { return }
        var args = WaylandSoftwareArguments{First: nint(name), Second: interfaceName, Third: nint(1)}
        shm = Construct(proxy, 0u, ref args, shmType, 1u)
    }

    private func ReleaseBuffer(data nint, proxy nint) {
        for index in 0 ... buffers.Length {
            if buffers[index].Proxy != proxy { continue }
            buffers[index].Busy = false
            return
        }
    }

    public prop SupportsPerPixelAlpha bool { get -> host.Transparent }

    public func Present(pixels ReadOnlySpan[uint32], width int32, height int32, damage VulkanDamageRegion) bool {
        if WaylandBackdrop.wl_display_dispatch_queue_pending(display, queue) < 0 {
            throw InvalidOperationException("Cannot dispatch Wayland buffer events")
        }
        let version = host.PresentationGeometryVersion()
        let extent = VkExtent2D{width: uint32(width), height: uint32(height)}
        if !host.PrepareFirstPresent() || !host.IsPresentationFrameReady()
            || !host.WaylandVulkanFrameMatches(version, extent, verifyPixels: true) { return false }

        if this.width != width || this.height != height {
            DestroyBuffers()
            this.width = width
            this.height = height
            byteSize = checked(width * height * 4)
        }
        var index = 0
        while index < buffers.Length && buffers[index].Busy { index++ }
        if index == buffers.Length { return false }
        if buffers[index].Proxy == nint(0) { buffers[index] = CreateBuffer() }
        let buffer = buffers[index]

        var committed = false
        try {
            host.PrepareNativePresent()
            if SupportsPerPixelAlpha {
                var opaqueRegion = WaylandSoftwareArguments{}
                Send(surface, 4u, ref opaqueRegion)
            }
            let copy = unionSoftwareDamage(buffers[index].Stale, damage)
            if copy.Width == width {
                let offset = copy.Y * width
                let count = copy.Height * width
                CopyPixels(buffer.Memory + nint(offset * 4), in pixels[offset], nuint(count * 4))
            } else {
                for row in copy.Y ... copy.Bottom {
                    let offset = row * width + copy.X
                    CopyPixels(buffer.Memory + nint(offset * 4), in pixels[offset], nuint(copy.Width * 4))
                }
            }
            var args = WaylandSoftwareArguments{First: buffer.Proxy}
            Send(surface, 1u, ref args)
            args = WaylandSoftwareArguments{First: nint(damage.X), Second: nint(damage.Y),
                Third: nint(damage.Width), Fourth: nint(damage.Height)}
            Send(surface, 9u, ref args)
            SendEmpty(surface, 6u, nint(0))
            buffers[index].Busy = true
            buffers[index].Stale = VulkanDamageRegion{}
            for other in 0 ... buffers.Length {
                if other != index && buffers[other].Proxy != nint(0) {
                    buffers[other].Stale = unionSoftwareDamage(buffers[other].Stale, damage)
                }
            }
            committed = true
        } finally { host.FinishNativePresent(committed) }
        if WaylandBackdrop.wl_display_flush(display) < 0 && WaylandBackdrop.wl_display_get_error(display) != 0 {
            throw InvalidOperationException("Cannot flush the Wayland frame")
        }
        return true
    }

    private func CreateBuffer() Buffer {
        using let fd = ExternalNativeHandle(nint(MemFd("goo-window-frame", 1u)), false)
        if fd.IsInvalid || Truncate(int32(fd.DangerousGetHandle()), int64(byteSize)) != 0 {
            throw InvalidOperationException("Cannot allocate Wayland frame storage")
        }
        let memory = Map(nint(0), nuint(byteSize), 3, 1, int32(fd.DangerousGetHandle()), 0L)
        if memory == nint(-1) { throw InvalidOperationException("Cannot map Wayland frame storage") }

        var pool nint
        var buffer nint
        var initialized = false
        try {
            var args = WaylandSoftwareArguments{Second: fd.DangerousGetHandle(), Third: nint(byteSize)}
            pool = Construct(shm, 0u, ref args, poolType, 1u)
            if pool == nint(0) { throw InvalidOperationException("Cannot create a Wayland shared memory pool") }
            let format = SupportsPerPixelAlpha ? nint(0) : nint(1)
            args = WaylandSoftwareArguments{Third: nint(width), Fourth: nint(height), Fifth: nint(width * 4), Sixth: format}
            buffer = Construct(pool, 0u, ref args, bufferType, 1u)
            if buffer == nint(0) || WaylandBackdrop.wl_proxy_add_listener(buffer, listeners + nint(2 * IntPtr.Size), nint(0)) != 0 {
                throw InvalidOperationException("Cannot create a Wayland shared memory buffer")
            }
            initialized = true
            return Buffer{Proxy: buffer, Memory: memory, Stale: VulkanDamageRegion{Width: width, Height: height}}
        } finally {
            Destroy(pool, 1u)
            if !initialized {
                Destroy(buffer, 0u)
                Unmap(memory, nuint(byteSize))
            }
        }
    }

    private func DestroyBuffers() {
        for index in 0 ... buffers.Length {
            let buffer = buffers[index]
            if buffer.Proxy == nint(0) { continue }
            Destroy(buffer.Proxy, 0u)
            Unmap(buffer.Memory, nuint(byteSize))
            buffers[index] = Buffer{}
        }
    }

    public func Dispose() {
        if disposed { return }
        disposed = true
        DestroyBuffers()
        if shm != nint(0) { WaylandBackdrop.wl_proxy_destroy(shm) }
        if registry != nint(0) { WaylandBackdrop.wl_proxy_destroy(registry) }
        if queue != nint(0) { WaylandBackdrop.wl_event_queue_destroy(queue) }
        if listeners != nint(0) {
            Marshal.FreeHGlobal(listeners)
            listeners = nint(0)
        }
        GC.KeepAlive(onGlobal)
        GC.KeepAlive(onRemove)
        GC.KeepAlive(onRelease)
    }

    shared {
        private let library nint = NativeLibrary.Load("libwayland-client.so.0")
        private let registryType nint = NativeLibrary.GetExport(library, "wl_registry_interface")
        private let shmType nint = NativeLibrary.GetExport(library, "wl_shm_interface")
        private let poolType nint = NativeLibrary.GetExport(library, "wl_shm_pool_interface")
        private let bufferType nint = NativeLibrary.GetExport(library, "wl_buffer_interface")

        private func Destroy(proxy nint, opcode uint32) {
            if proxy == nint(0) { return }
            SendEmpty(proxy, opcode, nint(0))
            WaylandBackdrop.wl_proxy_destroy(proxy)
        }

        @DllImport("libwayland-client.so.0", EntryPoint: "wl_proxy_marshal_array_constructor_versioned")
        private func Construct(proxy nint, opcode uint32, ref args WaylandSoftwareArguments, kind nint, version uint32) nint;

        @DllImport("libwayland-client.so.0", EntryPoint: "wl_proxy_marshal_array")
        private func Send(proxy nint, opcode uint32, ref args WaylandSoftwareArguments);

        @DllImport("libwayland-client.so.0", EntryPoint: "wl_proxy_marshal_array")
        private func SendEmpty(proxy nint, opcode uint32, args nint);

        @DllImport("libwayland-client.so.0")
        private func wl_proxy_get_version(proxy nint) uint32;

        @DllImport("libc", EntryPoint: "memcpy")
        private func CopyPixels(destination nint, in source uint32, count nuint) nint;

        @DllImport("libc", EntryPoint: "memfd_create")
        private func MemFd(name string, flags uint32) int32;

        @DllImport("libc", EntryPoint: "ftruncate")
        private func Truncate(fd int32, size int64) int32;

        @DllImport("libc", EntryPoint: "mmap")
        private func Map(address nint, size nuint, protection int32, flags int32, fd int32, offset int64) nint;

        @DllImport("libc", EntryPoint: "munmap")
        private func Unmap(address nint, size nuint) int32;
    }
}
