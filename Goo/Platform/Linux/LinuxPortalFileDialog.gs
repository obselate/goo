package Goo

import System
import System.Collections.Generic
import System.Globalization
import System.IO
import System.Text
import System.Threading
import System.Threading.Tasks

internal sealed class LinuxPortalFileDialog {
  private const PortalDestination string = "org.freedesktop.portal.Desktop"
  private const PortalPath string = "/org/freedesktop/portal/desktop"
  private const ChooserInterface string = "org.freedesktop.portal.FileChooser"
  private const RequestInterface string = "org.freedesktop.portal.Request"
  private const MaxUriBytes int32 = 131072
  private const MaxTotalUriBytes int32 = 4194304

  private let gate object = Object()
  private let onComplete Action[FileDialogResult]
  private var client DBusClient?
  private var subscription IDisposable?
  private var expectedPath string = ""
  private var actualPath string = ""
  private var bufferedResponse DBusMessage?
  private var completed int32
  private var cancelled bool

  internal init(onComplete Action[FileDialogResult]) {
    this.onComplete = onComplete
  }

  internal func Start(parentWindow string, kind FileDialogKind, title string, initialPath string,
    multiple bool, filters []FileDialogFilter) {
    let _ = Task.Run(() -> RunAsync(parentWindow, kind, title, initialPath, multiple, filters))
  }

  internal func Cancel() {
    var activeClient DBusClient? = nil
    var closePath = ""
    lock (gate) {
      cancelled = true
      activeClient = client
      closePath = if actualPath.Length > 0 { actualPath } else { expectedPath }
    }
    if let conn = activeClient && closePath.Length > 0 && conn.IsConnected {
      let _ = Task.Run(async () -> {
        try {
          using let cts = CancellationTokenSource(2000)
          let _ = await conn.CallAsync(PortalDestination, closePath, RequestInterface, "Close",
            cancellationToken: cts.Token).ConfigureAwait(false)
        } catch (_ Exception) { }
      })
    }
    Complete(FileDialogResult(FileDialogStatus.Cancelled, []string{}))
  }

  private async func RunAsync(parentWindow string, kind FileDialogKind, title string, initialPath string,
    multiple bool, filters []FileDialogFilter) Task {
    guard let address = DBusAddress.Session else {
      Complete(FileDialogResult(FileDialogStatus.Unsupported, []string{}, error: "D-Bus session bus is unavailable"))
      return
    }
    let conn = DBusClient(address, (_) -> Complete(FileDialogResult(FileDialogStatus.Failed, []string{},
      error: "Portal D-Bus connection closed")))
    lock (gate) {
      if cancelled || Volatile.Read(in completed) != 0 {
        conn.Dispose()
        return
      }
      client = conn
    }
    try {
      using let connectCts = CancellationTokenSource(5000)
      await conn.ConnectAsync(connectCts.Token).ConfigureAwait(false)
      let token = "goo_" + Interlocked.Increment(ref nextToken).ToString(CultureInfo.InvariantCulture)
      let sender = conn.UniqueName.TrimStart(':').Replace('.', '_')
      let predicted = "/org/freedesktop/portal/desktop/request/" + sender + "/" + token
      lock (gate) { expectedPath = predicted }

      let rule = DBusMatchRule{
        Sender: PortalDestination,
        Interface: RequestInterface,
        Member: "Response",
      }
      let sub = await conn.AddMatchAsync(rule, OnSignal).ConfigureAwait(false)
      lock (gate) {
        if cancelled || Volatile.Read(in completed) != 0 {
          sub.Dispose()
          return
        }
        subscription = sub
      }

      let method = if kind == FileDialogKind.SaveFile { "SaveFile" } else { "OpenFile" }
      let dialogTitle = if title.Length > 0 { title }
        else if kind == FileDialogKind.SaveFile { "Save File" }
        else if kind == FileDialogKind.Folder { "Open Folder" }
        else { "Open File" }
      let writer = DBusWriter(256)
      writer.WriteString(parentWindow)
      writer.WriteString(dialogTitle)
      let options = writer.WriteDictionaryStart()
      WriteStringOption(writer, "handle_token", token)
      WriteBoolOption(writer, "modal", parentWindow.Length > 0)
      if kind == FileDialogKind.Folder {
        WriteBoolOption(writer, "directory", true)
      }
      if kind != FileDialogKind.SaveFile && multiple {
        WriteBoolOption(writer, "multiple", true)
      }
      if filters.Length > 0 {
        WriteFiltersOption(writer, filters)
      }
      WriteInitialLocationOptions(writer, kind, initialPath)
      writer.WriteDictionaryEnd(options)

      using let callCts = CancellationTokenSource(10000)
      let reply = await conn.CallAsync(PortalDestination, PortalPath, ChooserInterface, method,
        "ssa{sv}", writer.ToArray(), cancellationToken: callCts.Token).ConfigureAwait(false)
      let requestPath = reply.GetBodyReader().ReadObjectPath()

      var pendingMessage DBusMessage? = nil
      var shouldClose = false
      lock (gate) {
        actualPath = requestPath
        if cancelled {
          shouldClose = true
        } else if let buffered = bufferedResponse && buffered.Path == requestPath {
          pendingMessage = buffered
          bufferedResponse = nil
        }
      }
      if shouldClose && requestPath.Length > 0 && conn.IsConnected {
        try {
          using let closeCts = CancellationTokenSource(2000)
          let _ = await conn.CallAsync(PortalDestination, requestPath, RequestInterface, "Close",
            cancellationToken: closeCts.Token).ConfigureAwait(false)
        } catch (_ Exception) { }
        Complete(FileDialogResult(FileDialogStatus.Cancelled, []string{}))
        return
      }
      if let message = pendingMessage {
        HandleResponse(message)
      }
    } catch (error DBusErrorReplyException) {
      let status = if IsUnsupportedError(error.ErrorName) { FileDialogStatus.Unsupported } else { FileDialogStatus.Failed }
      Complete(FileDialogResult(status, []string{}, error: error.Message))
    } catch (error DBusConnectionException) {
      Complete(FileDialogResult(FileDialogStatus.Unsupported, []string{}, error: error.Message))
    } catch (error Exception) {
      Complete(FileDialogResult(FileDialogStatus.Failed, []string{}, error: error.Message))
    }
  }

  private func OnSignal(message DBusMessage) {
    if Volatile.Read(in completed) != 0 { return }
    var matched = false
    lock (gate) {
      if actualPath.Length > 0 {
        matched = message.Path == actualPath
      } else if expectedPath.Length > 0 && message.Path == expectedPath {
        matched = true
      } else {
        bufferedResponse = message
      }
    }
    if matched { HandleResponse(message) }
  }

  private func HandleResponse(message DBusMessage) {
    Complete(ParseResponseMessage(message))
  }

  private func Complete(result FileDialogResult) {
    if Interlocked.Exchange(ref completed, 1) != 0 { return }
    var sub IDisposable? = nil
    var conn DBusClient? = nil
    lock (gate) {
      sub = subscription
      subscription = nil
      conn = client
      client = nil
      bufferedResponse = nil
    }
    try { sub?.Dispose() } catch (_ Exception) { }
    try { conn?.Dispose() } catch (_ Exception) { }
    onComplete(result)
  }

  shared {
    private var nextToken int64

    private func IsUnsupportedError(errorName string) bool ->
      errorName == "org.freedesktop.DBus.Error.UnknownMethod"
      || errorName == "org.freedesktop.DBus.Error.UnknownInterface"
      || errorName == "org.freedesktop.DBus.Error.NotSupported"
      || errorName == "org.freedesktop.DBus.Error.ServiceUnknown"
      || errorName == "org.freedesktop.DBus.Error.NameHasNoOwner"

    private func WriteStringOption(writer DBusWriter, key string, value string) {
      writer.WriteDictEntryStart()
      writer.WriteString(key)
      writer.WriteVariantString(value)
    }

    private func WriteBoolOption(writer DBusWriter, key string, value bool) {
      writer.WriteDictEntryStart()
      writer.WriteString(key)
      writer.WriteVariantBool(value)
    }

    private func WriteByteArrayOption(writer DBusWriter, key string, value []uint8) {
      writer.WriteDictEntryStart()
      writer.WriteString(key)
      writer.WriteVariantByteArray(value)
    }

    private func WriteInitialLocationOptions(writer DBusWriter, kind FileDialogKind, initialPath string) {
      if initialPath.Length == 0 { return }
      if kind == FileDialogKind.SaveFile {
        if Directory.Exists(initialPath) {
          WriteByteArrayOption(writer, "current_folder", EncodeNullTerminatedUtf8(initialPath))
        } else {
          let folder = Path.GetDirectoryName(initialPath) ?? ""
          let name = Path.GetFileName(initialPath)
          if folder.Length > 0 { WriteByteArrayOption(writer, "current_folder", EncodeNullTerminatedUtf8(folder)) }
          if name.Length > 0 { WriteStringOption(writer, "current_name", name) }
          if File.Exists(initialPath) {
            WriteByteArrayOption(writer, "current_file", EncodeNullTerminatedUtf8(initialPath))
          }
        }
      } else {
        let folder = if Directory.Exists(initialPath) { initialPath } else { Path.GetDirectoryName(initialPath) ?? "" }
        if folder.Length > 0 {
          WriteByteArrayOption(writer, "current_folder", EncodeNullTerminatedUtf8(folder))
        }
      }
    }

    private func EncodeNullTerminatedUtf8(text string) []uint8 {
      let count = Encoding.UTF8.GetByteCount(text)
      let bytes = [count + 1]uint8
      if count > 0 { Encoding.UTF8.GetBytes(text, 0, text.Length, bytes, 0) }
      bytes[count] = uint8(0)
      return bytes
    }

    private func WriteFiltersOption(writer DBusWriter, filters []FileDialogFilter) {
      writer.WriteDictEntryStart()
      writer.WriteString("filters")
      writer.WriteSignature("a(sa(us))")
      let outer = writer.WriteArrayStart(8)
      for filter in filters {
        writer.WriteStructStart()
        writer.WriteString(filter.Name)
        let patterns = writer.WriteArrayStart(8)
        for glob in ExpandFilterPatterns(filter.Pattern) {
          writer.WriteStructStart()
          writer.WriteUInt32(uint32(0))
          writer.WriteString(glob)
        }
        writer.WriteArrayEnd(patterns)
      }
      writer.WriteArrayEnd(outer)
    }

    internal func ExpandFilterPatterns(pattern string) []string {
      if pattern == "*" { return []string{"*"} }
      let parts = pattern.Split(';')
      let result = [parts.Length]string
      for i in 0 ... parts.Length {
        result[i] = ExpandExtensionGlob(parts[i])
      }
      return result
    }

    internal func ExpandExtensionGlob(extension string) string {
      let builder = StringBuilder(extension.Length * 4 + 2)
      builder.Append("*.")
      for ch in extension {
        if (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') {
          builder.Append('[')
          builder.Append(Char.ToLowerInvariant(ch))
          builder.Append(Char.ToUpperInvariant(ch))
          builder.Append(']')
        } else {
          builder.Append(ch)
        }
      }
      return builder.ToString()
    }

    internal func ParseResponseMessage(message DBusMessage) FileDialogResult {
      try {
        if message.Signature != "ua{sv}" {
          return FileDialogResult(FileDialogStatus.Failed, []string{}, error: "Malformed portal file chooser response")
        }
        let reader = message.GetBodyReader()
        let code = reader.ReadUInt32()
        if code == uint32(1) { return FileDialogResult(FileDialogStatus.Cancelled, []string{}) }
        if code != uint32(0) {
          return FileDialogResult(FileDialogStatus.Failed, []string{},
            error: "Portal file chooser failed (response " + code.ToString(CultureInfo.InvariantCulture) + ")")
        }
        let dictEnd = reader.ReadArrayStart(8)
        var uris []?string = nil
        while reader.HasNext(dictEnd) {
          reader.AlignStruct()
          let key = reader.ReadString()
          if key == "uris" {
            let sig = reader.ReadSignature()
            if sig != "as" {
              return FileDialogResult(FileDialogStatus.Failed, []string{}, error: "Malformed portal file chooser response")
            }
            uris = reader.ReadArrayOfString()
          } else {
            reader.SkipVariant()
          }
        }
        guard let rawUris = uris else {
          return FileDialogResult(FileDialogStatus.Failed, []string{}, error: "Malformed portal file chooser response")
        }
        return DecodeFileUris(rawUris)
      } catch (error NativePathLimitException) {
        return FileDialogResult(FileDialogStatus.TooLarge, []string{}, error: error.Message)
      } catch (error Exception) {
        return FileDialogResult(FileDialogStatus.Failed, []string{}, error: error.Message)
      }
    }

    internal func DecodeFileUris(rawUris []string) FileDialogResult {
      if rawUris.Length > NativeFilePaths.MaxCount {
        return FileDialogResult(FileDialogStatus.TooLarge, []string{}, error: "Portal file chooser exceeds 4096 paths")
      }
      let values = List[string](rawUris.Length)
      var totalBytes = 0
      var units = 0
      for uri in rawUris {
        let byteLen = Encoding.UTF8.GetByteCount(uri)
        totalBytes += byteLen
        if byteLen > MaxUriBytes || totalBytes > MaxTotalUriBytes {
          return FileDialogResult(FileDialogStatus.TooLarge, []string{}, error: "Portal file chooser exceeds its path text budget")
        }
        if !uri.StartsWith("file:///", StringComparison.Ordinal) {
          return FileDialogResult(FileDialogStatus.Failed, []string{}, error: "Portal file chooser returned a nonlocal URI")
        }
        if !Uri.TryCreate(uri, UriKind.Absolute, out var parsed) || !parsed.IsFile {
          return FileDialogResult(FileDialogStatus.Failed, []string{}, error: "Portal file chooser returned an invalid file URI")
        }
        NativeFilePaths.Add(values, parsed.LocalPath, ref units)
      }
      return FileDialogResult(if values.Count == 0 { FileDialogStatus.Cancelled } else { FileDialogStatus.Success },
        values.ToArray(), -1)
    }
  }
}
