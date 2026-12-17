package Goo

import System
import System.Collections.Generic
import System.IO
import System.Threading
import System.Threading.Tasks

/// Selects an open-file, save-file, or folder chooser.
public enum FileDialogKind { OpenFile; SaveFile; Folder }

/// Distinguishes selected paths, cancellation, unavailable backends, excessive results, and native failures.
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
    String.Equals(Name, other.Name, StringComparison.Ordinal) && String.Equals(Pattern, other.Pattern, StringComparison.Ordinal)

  /// Reports whether this filter equals another object.
  public override func Equals(obj object?) bool -> if obj is FileDialogFilter other { Equals(other) } else { false }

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
  public prop Title string { get -> title; init -> title = value ?? "" }
  /// Gets the initial absolute directory or full file path on desktop; include a filename for a save suggestion.
  public prop InitialPath string { get -> initialPath; init -> initialPath = value ?? "" }
  /// Gets the suggested filename for save dialogs across desktop, Android, and browser hosts.
  public prop SuggestedName string { get -> suggestedName; init -> suggestedName = value ?? "" }
  /// Gets whether open-file and folder dialogs may select multiple entries; save dialogs reject true.
  public prop Multiple bool { get; init; }
  /// Gets up to 64 filters; folder dialogs reject nonempty filters.
  public prop Filters IReadOnlyList[FileDialogFilter] { get -> filters; init -> filters = value ?? Array.Empty[FileDialogFilter]() }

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
  private let name string
  private let uri Uri
  private let localPath string?
  private let openRead Func[CancellationToken, Task[Stream]]?
  private let openWrite Func[CancellationToken, Task[Stream]]?

  private init(name string, uri Uri, localPath string?,
    openRead Func[CancellationToken, Task[Stream]]?,
    openWrite Func[CancellationToken, Task[Stream]]?) {
    this.name = name
    this.uri = uri
    this.localPath = localPath
    this.openRead = openRead
    this.openWrite = openWrite
  }

  /// Gets the display name of the selected file or folder.
  public prop Name string { get -> name }
  /// Gets the platform URI identifying the selected file or folder.
  public prop Uri Uri { get -> uri }
  /// Gets the local filesystem path on desktop hosts, or nil on Android SAF and browser hosts.
  public prop LocalPath string? { get -> localPath }
  /// Reports whether this entry can be opened for reading.
  public prop CanRead bool { get -> openRead != nil }
  /// Reports whether this entry can be opened for writing.
  public prop CanWrite bool { get -> openWrite != nil }

  /// Opens a caller-owned readable stream for this file.
  /// @param cancellationToken Cancels opening the stream.
  /// @returns A readable stream.
  /// @exception InvalidOperationException when CanRead is false.
  public func OpenReadAsync(cancellationToken CancellationToken = default(CancellationToken)) Task[Stream] {
    if cancellationToken.IsCancellationRequested { return Task.FromCanceled[Stream](cancellationToken) }
    guard let reader = openRead else {
      return Task.FromException[Stream](InvalidOperationException("PickedFile '${Name}' cannot be opened for reading."))
    }
    return reader(cancellationToken)
  }

  /// Opens a caller-owned writable stream for this file.
  /// @param cancellationToken Cancels opening the stream.
  /// @returns A writable stream.
  /// @exception InvalidOperationException when CanWrite is false.
  public func OpenWriteAsync(cancellationToken CancellationToken = default(CancellationToken)) Task[Stream] {
    if cancellationToken.IsCancellationRequested { return Task.FromCanceled[Stream](cancellationToken) }
    guard let writer = openWrite else {
      return Task.FromException[Stream](InvalidOperationException("PickedFile '${Name}' cannot be opened for writing."))
    }
    return writer(cancellationToken)
  }

  shared {
    internal func FromLocalPath(fullPath string, isFolder bool, canWrite bool) PickedFile {
      let normalized = Path.GetFullPath(fullPath)
      let trimmed = normalized.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar)
      let displayName = Path.GetFileName(trimmed)
      let name = if displayName.Length == 0 { normalized } else { displayName }
      let uri = Uri(normalized)
      let reader Func[CancellationToken, Task[Stream]]? = if isFolder { nil } else {
        (token CancellationToken) -> {
          if token.IsCancellationRequested { return Task.FromCanceled[Stream](token) }
          try {
            let stream Stream = FileStream(normalized, FileMode.Open, FileAccess.Read, FileShare.Read, 4096, true)
            return Task.FromResult[Stream](stream)
          } catch (error OperationCanceledException) { return Task.FromCanceled[Stream](token) }
          catch (error Exception) { return Task.FromException[Stream](error) }
        }
      }
      let writer Func[CancellationToken, Task[Stream]]? = if isFolder || !canWrite { nil } else {
        (token CancellationToken) -> {
          if token.IsCancellationRequested { return Task.FromCanceled[Stream](token) }
          try {
            let stream Stream = FileStream(normalized, FileMode.Create, FileAccess.Write, FileShare.None, 4096, true)
            return Task.FromResult[Stream](stream)
          } catch (error OperationCanceledException) { return Task.FromCanceled[Stream](token) }
          catch (error Exception) { return Task.FromException[Stream](error) }
        }
      }
      return PickedFile(name, uri, normalized, reader, writer)
    }

    internal func FromStreams(name string, uri Uri, localPath string?,
      openRead Func[CancellationToken, Task[Stream]]?,
      openWrite Func[CancellationToken, Task[Stream]]?) PickedFile ->
      PickedFile(name, uri, localPath, openRead, openWrite)
  }
}

/// Contains owned native chooser results without opening or writing any selected file.
internal data struct FileDialogResult {
  private let status FileDialogStatus
  private let paths IReadOnlyList[string]?
  private let filterIndex int32
  private let error string?

  internal prop Status FileDialogStatus { get -> status }
  internal prop IsSuccess bool { get -> status == FileDialogStatus.Success }
  internal prop Paths IReadOnlyList[string] { get -> paths ?? Array.Empty[string]() }
  internal prop FilterIndex int32 { get -> filterIndex }
  internal prop Error string { get -> error ?? "" }

  internal init(status FileDialogStatus, paths []string, filterIndex int32 = -1, error string = "") {
    this.status = status
    this.paths = Array.AsReadOnly[string](paths)
    this.filterIndex = filterIndex
    this.error = error
  }
}

/// Opens asynchronous native choosers owned by this window.
public partial class Window {
  /// Reports whether this open window can show a native or platform file picker.
  public prop CanPickFiles bool {
    get {
      requireUiThread("Window.CanPickFiles")
      if !IsOpen || host?.IsClosing == true { return false }
      if let embedded = embeddedHost { return embedded.HostCanPickFiles }
      return host is SdlHost && (OperatingSystem.IsLinux() || OperatingSystem.IsWindows() || OperatingSystem.IsMacOS())
    }
  }

  /// Starts one owner-modal chooser on the open window's UI thread; other windows continue rendering.
  /// @param kind The open-file, save-file, or folder chooser to show.
  /// @param options Optional title, initial path, suggested name, filters, and multiple-selection hints copied before launch.
  /// @param cancellationToken Cancels the chooser and requests native dismissal where available.
  /// @returns The selected files or folders, or an empty list when cancelled, unsupported, or unavailable.
  public func ShowFileDialogAsync(kind FileDialogKind, options FileDialogOptions? = nil,
    cancellationToken CancellationToken = default(CancellationToken)) Task[IReadOnlyList[PickedFile]] {
    requireUiThread("Window.ShowFileDialogAsync")
    if !IsOpen || host?.IsClosing == true || family?.Closing == true { throw InvalidOperationException("A file dialog requires an open, non-closing owner") }
    let selected = options ?? FileDialogOptions()
    NativeFileDialog.Validate(kind, selected, embeddedHost != nil)
    if cancellationToken.IsCancellationRequested {
      return Task.FromResult[IReadOnlyList[PickedFile]](Array.Empty[PickedFile]())
    }
    if let embedded = embeddedHost {
      if !embedded.HostCanPickFiles {
        return Task.FromResult[IReadOnlyList[PickedFile]](Array.Empty[PickedFile]())
      }
      return embedded.HostShowFileDialogAsync(kind, selected, cancellationToken).WaitAsync(PendingTaskToken())
    }
    if !OperatingSystem.IsLinux() && !OperatingSystem.IsWindows() && !OperatingSystem.IsMacOS() {
      return Task.FromResult[IReadOnlyList[PickedFile]](Array.Empty[PickedFile]())
    }
    if IsInputBlocked { throw InvalidOperationException("The owner already has a modal child or native chooser") }
    guard let native = host as SdlHost? else {
      return Task.FromResult[IReadOnlyList[PickedFile]](Array.Empty[PickedFile]())
    }
    var modalStatus NativeModalStatus
    guard let lease = BeginNativeModal(&modalStatus) else {
      if modalStatus == NativeModalStatus.OwnerClosed {
        return Task.FromResult[IReadOnlyList[PickedFile]](Array.Empty[PickedFile]())
      }
      throw InvalidOperationException("The owner already has a modal child or native chooser")
    }
    let dialog = NativeFileDialog(this, native.WindowHandle, kind, selected)
    lease.Closing = () -> dialog.Cancel()
    family ??= WindowFamily()
    let state = family!!
    state.Dialog = dialog
    dialog.Start()
    DrainFileDialog()
    if cancellationToken.CanBeCanceled {
      let reg = cancellationToken.Register(() -> { Post(() -> {
        dialog.Cancel()
        DrainFileDialog()
      }) })
      let _ = dialog.Task.ContinueWith((_ Task) -> { reg.Dispose() }, TaskScheduler.Default)
    }
    let pending = dialog.Task.WaitAsync(PendingTaskToken())
    return unwrapFileDialogAsync(pending, kind)
  }

  private async func unwrapFileDialogAsync(pending Task[FileDialogResult], kind FileDialogKind) Task[IReadOnlyList[PickedFile]] {
    let result = await pending.ConfigureAwait(false)
    if !result.IsSuccess || result.Paths.Count == 0 {
      return Array.Empty[PickedFile]()
    }
    let isFolder = kind == FileDialogKind.Folder
    let canWrite = !isFolder
    let files = [result.Paths.Count]PickedFile
    for i in 0 ... result.Paths.Count {
      files[i] = PickedFile.FromLocalPath(result.Paths[i], isFolder, canWrite)
    }
    return Array.AsReadOnly[PickedFile](files)
  }

  internal func DrainFileDialog() {
    guard let state = family, let dialog = state.Dialog else { return }
    if !dialog.NativeCompleted { return }
    state.Dialog = nil
    nativeModal?.Dispose()
    dialog.Complete()
  }

  private func closeFileDialog() bool {
    guard let state = family, let dialog = state.Dialog else { return true }
    state.Closing = true
    dialog.Cancel()
    host?.PollEvents()
    DrainFileDialog()
    if state.Dialog == nil { return true }
    host?.Wake()
    return false
  }
}
