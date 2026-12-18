package Goo

import System
import System.Collections.Generic
import System.Text

/// Identifies a process launch, forwarded request, URI, documents, or notification response.
public enum ApplicationActivationKind { Launch; Arguments; OpenUri; OpenDocuments; Notification }

internal enum ActivationPostStatus { Accepted; NotInitialized; Closed; QueueFull; TooLarge }

/// Owns the data delivered by the process-wide application activation event.
/// URI values do not grant access to documents and notification payloads are untrusted app data.
public class ApplicationActivation {
  /// Gets the activation source category.
  public prop Kind ApplicationActivationKind { get; init; }
  /// Gets whether this request caused the process's initial activation.
  public prop IsInitial bool { get; init; }
  /// Gets the absolute target URI for an OpenUri request, or nil for other requests.
  public prop Target Uri? { get; init; }
  /// Gets absolute document URIs without converting provider URIs to filesystem paths.
  public prop Documents IReadOnlyList[Uri] { get; init; }
  /// Gets argument values with their original boundaries and empty values preserved.
  public prop Arguments IReadOnlyList[string] { get; init; }
  /// Gets the sender's working directory without changing the receiving process's directory.
  public prop WorkingDirectory string { get; init; }
  /// Gets the application-defined notification ID, or an empty string.
  public prop NotificationId string { get; init; }
  /// Gets the notification action ID, or an empty string for its default action.
  public prop ActionId string { get; init; }
  /// Gets bounded opaque notification data which the application must validate before use.
  public prop Payload string { get; init; }
  internal prop NativeActivationToken string? { get; init; }

  /// Creates a Launch request with empty argument, document, and notification data.
  public init() {
    Documents = Array.Empty[Uri]()
    Arguments = Array.Empty[string]()
    WorkingDirectory = ""
    NotificationId = ""
    ActionId = ""
    Payload = ""
  }

  internal func TrySnapshot(out owned ApplicationActivation?) bool {
    owned = nil
    if Kind < ApplicationActivationKind.Launch || Kind > ApplicationActivationKind.Notification {
      throw ArgumentOutOfRangeException("Kind")
    }
    if Documents == nil || Arguments == nil { throw ArgumentNullException("Documents or Arguments") }
    if Documents.Count > MaxItems || Arguments.Count > MaxItems { return false }
    var bytes = 0
    if !IncludeStr(WorkingDirectory, ref bytes, MaxStringBytes)
      || !IncludeStr(NotificationId, ref bytes, MaxStringBytes)
      || !IncludeStr(ActionId, ref bytes, MaxStringBytes)
      || !IncludeStr(Payload, ref bytes, MaxStringBytes) { return false }
    if let tok = NativeActivationToken && !IncludeStr(tok, ref bytes, MaxNativeTokenBytes) { return false }
    if let target = Target && !IncludeUri(target, ref bytes) { return false }
    if Kind == ApplicationActivationKind.OpenUri && Target == nil {
      throw ArgumentException("OpenUri requires Target")
    }
    let docs = Documents.Count == 0 ? Array.Empty[Uri]() : [Documents.Count]Uri
    for i in 0 ... docs.Length {
      if !IncludeUri(Documents[i], ref bytes) { return false }
      docs[i] = Documents[i]
    }
    let args = Arguments.Count == 0 ? Array.Empty[string]() : [Arguments.Count]string
    for i in 0 ... args.Length {
      if !IncludeStr(Arguments[i], ref bytes, MaxStringBytes) { return false }
      args[i] = Arguments[i]
    }
    owned = ApplicationActivation{
      Kind: Kind, IsInitial: IsInitial, Target: Target,
      Documents: docs.Length == 0 ? docs : Array.AsReadOnly[Uri](docs),
      Arguments: args.Length == 0 ? args : Array.AsReadOnly[string](args),
      WorkingDirectory: WorkingDirectory, NotificationId: NotificationId, ActionId: ActionId,
      Payload: Payload, NativeActivationToken: NativeActivationToken,
    }
    return true
  }

  shared {
    internal const MaxItems int32 = 4096
    internal const MaxStringBytes int32 = 65536
    internal const MaxRequestBytes int32 = 1048576
    internal const MaxNativeTokenBytes int32 = 65515

    private func IncludeUri(v Uri, ref bytes int32) bool {
      ArgumentNullException.ThrowIfNull(v, "URI")
      if !v.IsAbsoluteUri { throw ArgumentException("Activation URIs must be absolute") }
      return IncludeStr(v.OriginalString, ref bytes, MaxStringBytes)
    }

    private func IncludeStr(v string, ref bytes int32, limit int32) bool {
      ArgumentNullException.ThrowIfNull(v, "Activation text")
      if v.Length > limit { return false }
      let count = Encoding.UTF8.GetByteCount(v)
      if count > limit || count > MaxRequestBytes - bytes { return false }
      bytes += count
      return true
    }
  }
}
