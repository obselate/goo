package Goo

import System
import System.Collections.Generic
import System.Threading
import System.Threading.Tasks

/// Selects an open-file, save-file, or folder chooser.
public enum FileDialogKind { OpenFile; SaveFile; Folder }

/// Distinguishes selected paths, cancellation, unavailable backends, excessive results, and native failures.
public enum FileDialogStatus { Success; Cancelled; Unsupported; TooLarge; Failed }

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
  /// Gets the optional title; empty uses the platform default.
  public prop Title string { get; init; }
  /// Gets the initial absolute directory or full file path; include a filename for a save suggestion.
  public prop InitialPath string { get; init; }
  /// Gets whether open-file and folder dialogs may select multiple entries; save dialogs reject true.
  public prop Multiple bool { get; init; }
  /// Gets up to 64 filters; folder dialogs reject nonempty filters.
  public prop Filters IReadOnlyList[FileDialogFilter] { get; init; }

  /// Creates options with native defaults and single selection.
  public init() {
    Title = ""
    InitialPath = ""
    Filters = Array.Empty[FileDialogFilter]()
  }

  /// Creates options with explicit hints.
  public init(title string = "", initialPath string = "", multiple bool = false,
    filters IReadOnlyList[FileDialogFilter]? = nil) {
    Title = title ?? ""
    InitialPath = initialPath ?? ""
    Multiple = multiple
    Filters = filters ?? Array.Empty[FileDialogFilter]()
  }
}

/// Contains owned native chooser results without opening or writing any selected file.
public data struct FileDialogResult {
  private let status FileDialogStatus
  private let paths IReadOnlyList[string]?
  private let filterIndex int32
  private let error string?

  /// Gets the request outcome.
  public prop Status FileDialogStatus { get -> status }
  /// Gets whether the user selected one or more paths.
  public prop IsSuccess bool { get -> status == FileDialogStatus.Success }
  /// Gets the immutable absolute paths selected by the user, valid after owner close.
  public prop Paths IReadOnlyList[string] { get -> paths ?? Array.Empty[string]() }
  /// Gets the selected filter index, or -1 when the backend does not report it.
  public prop FilterIndex int32 { get -> filterIndex }
  /// Gets a native failure or limit explanation, or an empty string.
  public prop Error string { get -> error ?? "" }

  internal init(status FileDialogStatus, paths []string, filterIndex int32 = -1, error string = "") {
    this.status = status
    this.paths = Array.AsReadOnly[string](paths)
    this.filterIndex = filterIndex
    this.error = error
  }
}

/// Opens asynchronous native choosers owned by this window.
public partial class Window {
  /// Starts one owner-modal chooser on the open window's UI thread; other windows continue rendering.
  /// @param kind The open-file, save-file, or folder chooser to show.
  /// @param options Optional title, initial path, filters, and multiple-selection hints copied before launch.
  /// @param cancellationToken Cancels the chooser and requests native dismissal where available.
  public func ShowFileDialogAsync(kind FileDialogKind, options FileDialogOptions? = nil,
    cancellationToken CancellationToken = default(CancellationToken)) Task[FileDialogResult] {
    requireUiThread("Window.ShowFileDialogAsync")
    if !IsOpen || host?.IsClosing == true || family?.Closing == true { throw InvalidOperationException("A file dialog requires an open, non-closing owner") }
    let selected = options ?? FileDialogOptions()
    NativeFileDialog.Validate(kind, selected)
    if cancellationToken.IsCancellationRequested {
      return Task.FromResult(FileDialogResult(FileDialogStatus.Cancelled, Array.Empty[string]()))
    }
    if embeddedHost != nil || (!OperatingSystem.IsLinux() && !OperatingSystem.IsWindows() && !OperatingSystem.IsMacOS()) {
      return Task.FromResult(FileDialogResult(FileDialogStatus.Unsupported, Array.Empty[string](), error: "The host does not provide desktop file dialogs"))
    }
    if IsInputBlocked { throw InvalidOperationException("The owner already has a modal child or native chooser") }
    guard let native = host as SdlHost ? else { throw NotSupportedException("A native desktop host is required") }
    var modalStatus NativeModalStatus
    guard let lease = BeginNativeModal(&modalStatus) else {
      if modalStatus == NativeModalStatus.OwnerClosed {
        return Task.FromResult(FileDialogResult(FileDialogStatus.Cancelled, Array.Empty[string]()))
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
    return dialog.Task.WaitAsync(PendingTaskToken())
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
