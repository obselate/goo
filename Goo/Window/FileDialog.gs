package Goo

import System
import System.Collections.Generic
import System.IO
import System.Threading
import System.Threading.Tasks

/// Selects an open-file, save-file, or folder chooser.
public enum FileDialogKind { OpenFile; SaveFile; Folder }

internal enum FileDialogStatus { Success; Cancelled; Unsupported; TooLarge; Failed }

/// Describes one immutable native chooser filter.
public struct FileDialogFilter : IEquatable[FileDialogFilter] {
  private let name string?
  private let pattern string?
  /// Gets the label shown to the user.
  public prop Name string { get -> name ?? "" }
  /// Gets semicolon-separated extensions, such as png;jpg, or a single * for all files.
  public prop Pattern string { get -> pattern ?? "" }

  /// Creates a filter; the chooser validates the bounded label and extension syntax before launch.
  public init(name string, pattern string) {
    this.name = name
    this.pattern = pattern
  }

  /// Reports whether this filter equals another.
  public func Equals(other FileDialogFilter) bool ->
    String.Equals(Name, other.Name, StringComparison.Ordinal)
      && String.Equals(Pattern, other.Pattern, StringComparison.Ordinal)

  /// Reports whether this filter equals another object.
  public override func Equals(obj object?) bool ->
    obj is FileDialogFilter other ? Equals(other) : false

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(Name, Pattern)
}

/// Reports whether two file dialog filters are equal.
public func (left FileDialogFilter) operator == (right FileDialogFilter) bool -> left.Equals(right)
/// Reports whether two file dialog filters differ.
public func (left FileDialogFilter) operator != (right FileDialogFilter) bool -> !left.Equals(right)

/// Supplies optional native chooser hints, copied when the request starts.
public class FileDialogOptions {
  private var title string = ""
  private var initialPath string = ""
  private var suggestedName string = ""
  private var filters IReadOnlyList[FileDialogFilter] = Array.Empty[FileDialogFilter]()

  /// Gets the optional title; empty uses the platform default.
  public prop Title string { get -> title init -> title = value ?? "" }
  /// Gets the initial absolute directory or full file path on desktop.
  public prop InitialPath string { get -> initialPath init -> initialPath = value ?? "" }
  /// Gets the suggested filename for save dialogs across desktop, Android, and browser hosts.
  public prop SuggestedName string { get -> suggestedName init -> suggestedName = value ?? "" }
  /// Gets whether open-file and folder dialogs may select multiple entries.
  public prop Multiple bool { get; init; }
  /// Gets up to 64 filters; folder dialogs reject nonempty filters.
  public prop Filters IReadOnlyList[FileDialogFilter] {
    get -> filters init -> filters = value ?? Array.Empty[FileDialogFilter]()
  }

  /// Creates options with native defaults and single selection.
  public init() { }

  /// Creates options with explicit hints.
  public init(title string = "", initialPath string = "", multiple bool = false,
    filters IReadOnlyList[FileDialogFilter]? = nil, suggestedName string = "") {
    Title = title
    InitialPath = initialPath
    SuggestedName = suggestedName
    Multiple = multiple
    Filters = filters ?? Array.Empty[FileDialogFilter]()
  }
}

/// Represents a file or folder selected from a desktop, Android, or browser file picker.
public class PickedFile {
  private let openRead Func[CancellationToken, Task[Stream]]?
  private let openWrite Func[CancellationToken, Task[Stream]]?

  private init(name string, uri Uri, localPath string?,
    openRead Func[CancellationToken, Task[Stream]]?,
    openWrite Func[CancellationToken, Task[Stream]]?) {
    Name = name
    Uri = uri
    LocalPath = localPath
    this.openRead = openRead
    this.openWrite = openWrite
  }

  /// Gets the display name of the selected file or folder.
  public prop Name string { get; }
  /// Gets the platform URI identifying the selected file or folder.
  public prop Uri Uri { get; }
  /// Gets the local filesystem path on desktop hosts, or nil on Android SAF and browser hosts.
  public prop LocalPath string? { get; }
  /// Reports whether this entry can be opened for reading.
  public prop CanRead bool { get -> openRead != nil }
  /// Reports whether this entry can be opened for writing.
  public prop CanWrite bool { get -> openWrite != nil }

  /// Opens a caller-owned readable stream for this file.
  public func OpenReadAsync(
    cancellationToken CancellationToken = default(CancellationToken)) Task[Stream] ->
    openWith(openRead, "reading", cancellationToken)

  /// Opens a caller-owned writable stream for this file.
  public func OpenWriteAsync(
    cancellationToken CancellationToken = default(CancellationToken)) Task[Stream] ->
    openWith(openWrite, "writing", cancellationToken)

  private func openWith(fn Func[CancellationToken, Task[Stream]]?,
    mode string, ct CancellationToken) Task[Stream] {
    if ct.IsCancellationRequested { return Task.FromCanceled[Stream](ct) }
    guard let op = fn else {
      return Task.FromException[Stream](
        InvalidOperationException("PickedFile '$Name' cannot be opened for $mode."))
    }
    return op(ct)
  }

  shared {
    private func streamOp(path string, mode FileMode,
      access FileAccess, share FileShare) Func[CancellationToken, Task[Stream]] ->
      (ct CancellationToken) -> {
        if ct.IsCancellationRequested { return Task.FromCanceled[Stream](ct) }
        try {
          let s Stream = FileStream(path, mode, access, share, 4096, true)
          return Task.FromResult[Stream](s)
        } catch (_ OperationCanceledException) { return Task.FromCanceled[Stream](ct) }
        catch (e Exception) { return Task.FromException[Stream](e) }
      }

    internal func FromLocalPath(fullPath string, isFolder bool, canWrite bool) PickedFile {
      let norm = Path.GetFullPath(fullPath)
      let disp = Path.GetFileName(
        norm.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar))
      let r = isFolder ? nil : streamOp(norm, FileMode.Open, FileAccess.Read, FileShare.Read)
      let w = isFolder || !canWrite ? nil
        : streamOp(norm, FileMode.Create, FileAccess.Write, FileShare.None)
      return PickedFile(disp.Length == 0 ? norm : disp, Uri(norm), norm, r, w)
    }

    internal func FromStreams(name string, uri Uri, localPath string?,
      openRead Func[CancellationToken, Task[Stream]]?,
      openWrite Func[CancellationToken, Task[Stream]]?) PickedFile ->
      PickedFile(name, uri, localPath, openRead, openWrite)
  }
}

internal data struct FileDialogResult(status FileDialogStatus, paths []string,
  filterIndex int32 = -1, error string = "") {
  private let list IReadOnlyList[string]? = Array.AsReadOnly[string](paths)
  internal prop Status FileDialogStatus { get -> status }
  internal prop IsSuccess bool { get -> status == FileDialogStatus.Success }
  internal prop Paths IReadOnlyList[string] { get -> list ?? Array.Empty[string]() }
  internal prop Error string { get -> error ?? "" }
}

/// Hosts a Goo tree on one process-wide UI thread.
/// After Open or Attach, only RequestClose is safe from another thread. Use Application.Post or Application.InvokeAsync to marshal work to the UI thread.
/// Each instance has one lifetime. Create a new Window after closing.
/// A Cell or retained builder that reads a property in Build rebuilds when that property changes.
/// Event handlers and timers rebuild the Cell that adds them, except MetricsChanged and FramePresented handlers.
public partial class Window {
  /// Reports whether this open window can show a native or platform file picker.
  public prop CanPickFiles bool {
    get -> ui("Window.CanPickFiles", openHost != nil && (embeddedHost?.HostCanPickFiles
      ?? (host is SdlHost && isDesktopOs)))
  }

  /// Starts one owner-modal chooser on the open window's UI thread; other windows continue rendering.
  public func ShowFileDialogAsync(kind FileDialogKind, options FileDialogOptions? = nil,
    cancellationToken CancellationToken = default(CancellationToken)) Task[IReadOnlyList[PickedFile]] {
    requireUiThread("Window.ShowFileDialogAsync")
    WinSubCheck(openHost != nil && family?.Closing != true,
      "A file dialog requires an open, non-closing owner")
    let selected = options ?? FileDialogOptions()
    NativeFileDialog.Validate(kind, selected, embeddedHost != nil)
    let empty = Task.FromResult[IReadOnlyList[PickedFile]](Array.Empty[PickedFile]())
    if cancellationToken.IsCancellationRequested { return empty }
    if let embedded = embeddedHost {
      return embedded.HostCanPickFiles
        ? embedded.HostShowFileDialogAsync(kind, selected, cancellationToken).WaitAsync(PendingTaskToken())
        : empty
    }
    if !isDesktopOs { return empty }
    WinSubCheck(!IsInputBlocked, "The owner already has a modal child or native chooser")
    guard let native = sdl else { return empty }
    var modalStatus NativeModalStatus
    guard let lease = BeginNativeModal(&modalStatus) else {
      if modalStatus == NativeModalStatus.OwnerClosed { return empty }
      throw InvalidOperationException("The owner already has a modal child or native chooser")
    }
    let dialog = NativeFileDialog(this, native.WindowHandle, kind, selected)
    lease.Closing = dialog.Cancel
    (family ??= WindowFamily()).Dialog = dialog
    dialog.Start()
    DrainFileDialog()
    if cancellationToken.CanBeCanceled {
      let reg = cancellationToken.Register(() -> Post(() -> {
        dialog.Cancel()
        DrainFileDialog()
      }))
      let _ = dialog.Task.ContinueWith((_ Task) -> reg.Dispose(), TaskScheduler.Default)
    }
    return unwrapFileDialogAsync(dialog.Task.WaitAsync(PendingTaskToken()), kind)
  }

  private async func unwrapFileDialogAsync(pending Task[FileDialogResult],
    kind FileDialogKind) Task[IReadOnlyList[PickedFile]] {
    let r = await pending.ConfigureAwait(false)
    if !r.IsSuccess || r.Paths.Count == 0 { return Array.Empty[PickedFile]() }
    let isFolder = kind == FileDialogKind.Folder
    let files = [r.Paths.Count]PickedFile
    for i in 0 ... r.Paths.Count { files[i] = PickedFile.FromLocalPath(r.Paths[i], isFolder, !isFolder) }
    return Array.AsReadOnly[PickedFile](files)
  }

  internal func DrainFileDialog() {
    guard let st = family, let dialog = st.Dialog else { return }
    if !dialog.NativeCompleted { return }
    st.Dialog = nil
    nativeModal?.Dispose()
    dialog.Complete()
  }

  private func closeFileDialog() bool {
    guard let st = family, let dialog = st.Dialog else { return true }
    st.Closing = true
    dialog.Cancel()
    host?.PollEvents()
    DrainFileDialog()
    if st.Dialog == nil { return true }
    host?.Wake()
    return false
  }
}
