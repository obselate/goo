package Goo

import Microsoft.Win32.SafeHandles
import System
import System.Collections.Generic
import System.IO
import System.IO.MemoryMappedFiles
import System.Runtime.InteropServices
import System.Threading

private func checkFontSize(len int64) {
  if len == 0 || len > VulkanTextFont.MaxFontBytes {
    throw InvalidDataException("Font file must contain between 1 byte and 512 MiB")
  }
}

internal unsafe sealed class FontData : SafeHandle, IProfiledManagedResource {
  public prop ProfileIdentity FrameResourceIdentity? { get; set }
  private var mapping MemoryMappedFile?
  private var view MemoryMappedViewAccessor?
  private var viewRetained bool
  private var nativeAllocated bool
  internal let Length int32
  internal let Path string?

  internal init(bytes ReadOnlySpan[uint8]) : base(nint(0), true) {
    if bytes.Length == 0 || bytes.Length > VulkanTextFont.MaxFontBytes {
      throw ArgumentOutOfRangeException("bytes")
    }
    Length = bytes.Length
    let mem = NativeMemory.Alloc(nuint(bytes.Length))
    bytes.CopyTo(Span[uint8](mem, bytes.Length))
    nativeAllocated = true
    SetHandle(nint(mem))
  }

  private init(file FileStream, path string, length int32) : base(nint(0), true) {
    Length = length
    Path = path
    try {
      mapping = MemoryMappedFile.CreateFromFile(file, nil, 0L, MemoryMappedFileAccess.Read,
        HandleInheritability.None, true)
      view = mapping!!.CreateViewAccessor(0L, int64(Length), MemoryMappedFileAccess.Read)
      view!!.SafeMemoryMappedViewHandle.DangerousAddRef(ref viewRetained)
      SetHandle(view!!.SafeMemoryMappedViewHandle.DangerousGetHandle())
    } catch (error Exception) {
      ReleaseHandle()
      rethrow
    }
  }

  shared {
    private let fontGate object = Object()
    private let fontFiles Dictionary[FontFileId, WeakReference[FontData]] =
      Dictionary[FontFileId, WeakReference[FontData]]()
    internal var linuxStatMode int32

    private func tryCachedFont(id FontFileId?) FontData? ->
      id != nil && fontFiles.TryGetValue(id, out var w) && w.TryGetTarget(out var d) && !d.IsClosed ? d : nil

    internal func FromPath(path string) FontData {
      if OperatingSystem.IsBrowser() {
        let bytes = File.ReadAllBytes(path)
        checkFontSize(int64(bytes.Length))
        return FontData(bytes)
      }
      lock fontGate {
        if let known = tryCachedFont(readFontPathId(path)) { return known }
        // FileShare.ReadWrite avoids advisory flock() on Unix/Android, which SELinux denies on /system/fonts.
        using let file = FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)
        checkFontSize(file.Length)
        let id = readFontHandleId(file.SafeFileHandle.DangerousGetHandle(), file.Length)
        if let cur = tryCachedFont(id) { return cur }
        for e in fontFiles {
          if !e.Value.TryGetTarget(out var l) || l.IsClosed { fontFiles.Remove(e.Key) }
        }
        let created = FontData(file, path, int32(file.Length))
        fontFiles[id] = WeakReference[FontData](created)
        return created
      }
    }
  }

  public override prop IsInvalid bool { get -> handle == nint(0) }

  internal func Matches(other FontData) bool {
    if Object.ReferenceEquals(this, other) { return true }
    let res = ReadOnlySpan[uint8](*uint8(handle), Length)
      .SequenceEqual(ReadOnlySpan[uint8](*uint8(other.handle), other.Length))
    GC.KeepAlive(this)
    GC.KeepAlive(other)
    return res
  }

  protected override func ReleaseHandle() bool {
    if let acc = view {
      if viewRetained { acc.SafeMemoryMappedViewHandle.DangerousRelease() }
      viewRetained = false
      acc.Dispose()
    }
    mapping?.Dispose()
    if nativeAllocated && handle != nint(0) {
      NativeMemory.Free(*void(handle))
      SetHandle(nint(0))
    }
    nativeAllocated = false
    return true
  }
}

private unsafe data struct FontFileId(Device uint64, FileIdLow uint64, FileIdHigh uint64,
  Length int64) : IEquatable[FontFileId]

private unsafe func callUnixStat(path string?, fd int32, status nint) int32 {
  if OperatingSystem.IsMacOS() {
    let x64 = RuntimeInformation.ProcessArchitecture == Architecture.X64
    if let p = path { return x64 ? MacPathStat64(p, status) : MacPathStat(p, status) }
    return x64 ? MacStat64(fd, status) : MacStat(fd, status)
  }
  let mode = Volatile.Read(in FontData.linuxStatMode)
  if mode != 2 {
    try {
      let rc = path != nil ? PathStat(path, status) : Stat(fd, status)
      if mode == 0 { Volatile.Write(ref FontData.linuxStatMode, 1) }
      return rc
    } catch (_ EntryPointNotFoundException) { Volatile.Write(ref FontData.linuxStatMode, 2) }
  }
  let ver = RuntimeInformation.ProcessArchitecture == Architecture.Arm64 ? 0 : 1
  return path != nil ? LegacyPathStat(ver, path, status) : LegacyFdStat(ver, fd, status)
}

private unsafe func unixFontId(st *uint64, len int64) FontFileId ->
  FontFileId(OperatingSystem.IsMacOS() ? (st[0] & 0xffffffffuL) : st[0], st[1], 0uL, len)

private unsafe func readFontPathId(path string) FontFileId? {
  if OperatingSystem.IsWindows() {
    using let f = OpenMetadata(path, 0u, 7u, nint(0), 3u, 0u, nint(0))
    let info * uint64 = stackalloc[3]uint64
    if f.IsInvalid || FileInformation(f.DangerousGetHandle(), 1, nint(info), 24u) == 0 { return nil }
    return readFontHandleId(f.DangerousGetHandle(), int64(info[1]))
  }
  let st * uint64 = stackalloc[32]uint64
  if callUnixStat(path, 0, nint(st)) != 0 { return nil }
  return unixFontId(st, int64(st[OperatingSystem.IsMacOS() ? 12 : 6]))
}

private unsafe func readFontHandleId(handle nint, length int64) FontFileId {
  let st * uint64 = stackalloc[32]uint64
  if OperatingSystem.IsWindows() {
    if FileInformation(handle, 18, nint(st), 24u) != 0 {
      return FontFileId(st[0], st[1], st[2], length)
    }
    if LegacyFileInformation(handle, nint(st)) == 0 {
      throw IOException("Cannot identify font file", Marshal.GetLastPInvokeError())
    }
    let w = *uint32(st)
    return FontFileId(uint64(w[7]), uint64(w[11]) << 32 | uint64(w[12]), 0uL, length)
  }
  if callUnixStat(nil, int32(handle), nint(st)) != 0 {
    throw IOException("Cannot identify font file", Marshal.GetLastPInvokeError())
  }
  return unixFontId(st, length)
}

@DllImport("libc", EntryPoint: "stat", CharSet: CharSet.Ansi)
private func PathStat(path string, status nint) int32;
@DllImport("libc", EntryPoint: "__xstat", CharSet: CharSet.Ansi)
private func LegacyPathStat(version int32, path string, status nint) int32;
@DllImport("/usr/lib/libSystem.B.dylib", EntryPoint: "stat", CharSet: CharSet.Ansi)
private func MacPathStat(path string, status nint) int32;
@DllImport("/usr/lib/libSystem.B.dylib", EntryPoint: `stat$INODE64`, CharSet: CharSet.Ansi)
private func MacPathStat64(path string, status nint) int32;
@DllImport("libc", EntryPoint: "fstat", SetLastError: true)
private func Stat(descriptor int32, status nint) int32;
@DllImport("libc", EntryPoint: "__fxstat", SetLastError: true)
private func LegacyFdStat(version int32, descriptor int32, status nint) int32;
@DllImport("/usr/lib/libSystem.B.dylib", EntryPoint: "fstat", SetLastError: true)
private func MacStat(descriptor int32, status nint) int32;
@DllImport("/usr/lib/libSystem.B.dylib", EntryPoint: `fstat$INODE64`, SetLastError: true)
private func MacStat64(descriptor int32, status nint) int32;
@DllImport("kernel32", EntryPoint: "CreateFileW", CharSet: CharSet.Unicode, SetLastError: true)
private func OpenMetadata(path string, access uint32, share uint32, attributes nint,
  disposition uint32, flags uint32, template nint) SafeFileHandle;
@DllImport("kernel32", EntryPoint: "GetFileInformationByHandleEx", SetLastError: true)
private func FileInformation(handle nint, kind int32, data nint, length uint32) int32;
@DllImport("kernel32", EntryPoint: "GetFileInformationByHandle", SetLastError: true)
private func LegacyFileInformation(handle nint, data nint) int32;
