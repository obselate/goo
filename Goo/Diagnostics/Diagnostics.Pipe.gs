package Goo

import System
import System.Collections.Generic
import System.Globalization
import System.IO
import System.IO.Pipes
import System.Text
import System.Text.Json
import System.Threading

internal class DiagnosticPipeCompletion {
  internal let Done ManualResetEventSlim
  internal var Result string
  internal var Error string?
  internal var ErrorCode string = "command"
  private var state int32
  private var references int32 = 2

  internal init() {
    Done = ManualResetEventSlim(false)
    Result = "{}"
  }

  internal func Begin() bool -> Interlocked.CompareExchange(&state, 1, 0) == 0
  internal func CancelQueued() { Interlocked.CompareExchange(&state, 3, 0) }
  internal func Release() { if Interlocked.Decrement(&references) == 0 { Done.Dispose() } }
}

internal class DiagnosticPipeClient {
  internal let Stream NamedPipeServerStream
  internal let Capture DiagnosticCaptureTracker
  internal var Worker Thread?
  internal let RecorderGate object = Object()
  internal var Recorder FrameRecorder?
  internal var TraceOwner Guid
  internal prop IsClosed bool { get -> Volatile.Read(&closed) != 0 }
  private var closed int32

  internal init(stream NamedPipeServerStream) {
    Stream = stream
    Capture = DiagnosticCaptureTracker()
  }

  internal func Close() {
    if Interlocked.Exchange(&closed, 1) != 0 { return }
    lock RecorderGate {
      Recorder?.Stop(true)
      Recorder = nil
    }
    Stream.Dispose()
  }
}

internal partial class DiagnosticPipeHost : IDisposable {
  private const MaxClients int32 = 8
  private let session DevToolsSession
  private let endpoint DiagnosticEndpoint
  private let stopped ManualResetEventSlim
  private let gate object
  private let clients List[DiagnosticPipeClient]
  private var listener NamedPipeServerStream?
  private var worker Thread?
  private var disposed bool
  private var queuedRequests int32

  internal init(owner DevToolsSession, value DiagnosticEndpoint) {
    session = owner
    endpoint = value
    stopped = ManualResetEventSlim(false)
    gate = Object()
    clients = List[DiagnosticPipeClient]()
    if !OperatingSystem.IsWindows() {
      let limit = if OperatingSystem.IsMacOS() { 104 } else { 108 }
      if Encoding.UTF8.GetByteCount(endpoint.PipeName) >= limit {
        return
      }
    }
    try {
      let created = Thread(() -> { run() })
      created.IsBackground = true
      worker = created
      created.Start()
    } catch (_ Exception) {
      worker = nil
    }
  }

  public func Dispose() {
    let pending = List[DiagnosticPipeClient]()
    var acceptor Thread?
    lock gate {
      if disposed { return }
      disposed = true
      acceptor = worker
      listener?.Dispose()
      listener = nil
      pending.AddRange(clients)
    }
    stopped.Set()
    for client in pending { client.Close() }
    var joined = true
    if let thread = acceptor {
      joined = thread.Join(250) && joined
    }
    let deadline = Environment.TickCount64 + 750
    for client in pending {
      if let thread = client.Worker {
        let remaining = deadline - Environment.TickCount64
        joined = remaining > 0 && thread.Join(int32(remaining)) && joined
      }
    }
    if joined { stopped.Dispose() }
  }

  private func run() {
    while !stopped.IsSet {
      var current NamedPipeServerStream?
      try {
        var created NamedPipeServerStream
        lock gate {
          if disposed { return }
          created = listener ?? NamedPipeServerStream(endpoint.PipeName, PipeDirection.InOut, MaxClients + 2,
            PipeTransmissionMode.Byte, PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly)
          listener = created
        }
        current = created
        created.WaitForConnection()
        lock gate {
          listener = nil
          if !disposed {
            listener = NamedPipeServerStream(endpoint.PipeName, PipeDirection.InOut, MaxClients + 2,
              PipeTransmissionMode.Byte, PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly)
          }
        }
        if !stopped.IsSet {
          let client = DiagnosticPipeClient(created)
          var admitted = false
          lock gate {
            if !disposed && clients.Count < MaxClients {
              clients.Add(client)
              admitted = true
            }
          }
          if admitted {
            try {
              let thread = Thread(() -> { serve(client) })
              thread.IsBackground = true
              lock gate {
                if disposed { throw ObjectDisposedException("DiagnosticPipeHost") }
                thread.Start()
                client.Worker = thread
                current = nil
              }
            } catch (_ Exception) {
              lock gate { clients.Remove(client) }
              client.Close()
            }
          } else {
            client.Close()
          }
        }
      } catch (_ IOException) {
        if !stopped.IsSet { stopped.Wait(100) }
      } catch (_ Exception) {
        if !stopped.IsSet { stopped.Wait(100) }
      } finally {
        lock gate {
          if let created = current {
            if let attached = listener {
              if Object.ReferenceEquals(created, attached) { listener = nil }
            }
          }
        }
        current?.Dispose()
      }
    }
  }

  private func serve(client DiagnosticPipeClient) {
    let server = client.Stream
    let utf8 = UTF8Encoding(false)
    try {
      using let reader = StreamReader(server, utf8, false, 16 * 1024, true)
      using let writer = StreamWriter(server, utf8, 16 * 1024, true)
      writer.AutoFlush = true
      writer.NewLine = "\n"
      writer.WriteLine(hello())
      while !stopped.IsSet {
        guard let line = readRequest(reader) else { return }
        let result = dispatch(client, line)
        if result != "" {
          writer.WriteLine(result)
        }
      }
    } catch (_ InvalidDataException) {
    } catch (_ IOException) {
    } catch (_ ObjectDisposedException) {
    } catch (_ OperationCanceledException) {
    } finally {
      lock gate { clients.Remove(client) }
      client.Close()
    }
  }

  private func readRequest(reader StreamReader) string? {
    let result = StringBuilder()
    while true {
      let next = reader.Read()
      if next < 0 { return if result.Length == 0 { nil } else { result.ToString() } }
      if next == 10 { return result.ToString() }
      if result.Length >= 65536 { throw InvalidDataException("DevTools requests are limited to 65536 characters.") }
      result.Append(char(next))
    }
  }

  private func dispatch(client DiagnosticPipeClient, line string) string {
    try {
      using let document = JsonDocument.Parse(line)
      let root = document.RootElement
      let kind = text(root, "type")
      if kind == "hello" {
        return ""
      }
      if kind != "request" {
        return errorResponse("", "protocol", "Expected a request message.")
      }
      let id = text(root, "id")
      if id == "" {
        return errorResponse("", "protocol", "Request id is required.")
      }
      let commandValue = text(root, "command")
      let command = if commandValue == "" { text(root, "method") } else { commandValue }
      if command == "" {
        return errorResponse(id, "protocol", "Request command is required.")
      }
      let payload = if root.TryGetProperty("payload", out var body) { body } else { root }
      if command == "profiler.read" {
        if payload.ValueKind != JsonValueKind.Object {
          return errorResponse(id, "invalid-input", "Profiler read payload must be an object.")
        }
        try { return response(id, readProfile(client, payload)) }
        catch (error ArgumentException) { return errorResponse(id, "invalid-input", error.Message) }
      }
      return dispatchOnUi(client, id, command, payload)
    } catch (error JsonException) {
      return errorResponse("", "invalid-json", error.Message)
    } catch (error Exception) {
      return errorResponse("", "protocol", error.Message)
    }
  }

  private func dispatchOnUi(client DiagnosticPipeClient, id string, command string, payload JsonElement) string {
    if Interlocked.Increment(&queuedRequests) > 32 {
      Interlocked.Decrement(&queuedRequests)
      return errorResponse(id, "busy", "The Goo UI request queue is full.")
    }
    let completion = DiagnosticPipeCompletion()
    // Own the JSON beyond a timeout; the request document belongs to dispatch().
    let ownedPayload = payload.Clone()
    try {
      session.Post(() -> {
        try {
          if !completion.Begin() { return }
          try {
            completion.Result = execute(client, command, ownedPayload)
          } catch (error Exception) {
            completion.Error = error.Message
            completion.ErrorCode = if error is UnauthorizedAccessException { "input-disabled" }
            else if error is DiagnosticInputException { error.Code }
            else if error is KeyNotFoundException { "stale-target" }
            else if error is ObjectDisposedException { "closed" }
            else if error is ArgumentException { "invalid-input" } else { "command" }
          }
          completion.Done.Set()
        } finally {
          Interlocked.Decrement(&queuedRequests)
          completion.Release()
        }
      })
    } catch (error Exception) {
      Interlocked.Decrement(&queuedRequests)
      completion.Release()
      completion.Release()
      return errorResponse(id, "closed", error.Message)
    }
    try {
      let deadline = Environment.TickCount64 + 5000
      while !completion.Done.Wait(50) {
        if stopped.IsSet || Environment.TickCount64 >= deadline {
          completion.CancelQueued()
          return errorResponse(id, if stopped.IsSet { "closed" } else { "timeout" },
            "The request did not complete. Queued work was cancelled; an already running handler may have applied input.")
        }
      }
      if let error = completion.Error { return errorResponse(id, completion.ErrorCode, error) }
      return response(id, completion.Result)
    } finally {
      completion.Release()
    }
  }

  private func execute(client DiagnosticPipeClient, command string, payload JsonElement) string {
    if client.IsClosed { throw ObjectDisposedException("DiagnosticPipeClient") }
    if command == "profiler.start" { return startProfile(client, payload) }
    if command == "profiler.stop" { return stopProfile(client, payload) }
    if command == "input" { return session.InputPayload(payload) }
    if command == "snapshot" || command == "tree.snapshot" {
      return snapshotPayload(session.CaptureSnapshot(true))
    }
    if command == "capture" {
      if let recorder = FrameRecorder.Current {
        recorder.Instant(VulkanDiagnosticEventIds.Readback, VulkanDiagnosticCategories.Runtime,
          FrameTraceContext{WindowId: endpoint.WindowId}, source: "capture.command")
      }
      return session.CapturePayload(client.Capture)
    }
    session.RequireNoInputGesture()
    if command == "inspect.enter" || command == "inspect.start" {
      session.EnterInspectMode()
      return statePayload("inspect.enter", session.IsInspecting, session.SelectedNodeId)
    }
    if command == "inspect.exit" || command == "inspect.stop" {
      session.ExitInspectMode()
      return statePayload("inspect.exit", session.IsInspecting, session.SelectedNodeId)
    }
    if command == "inspect.clear" || command == "clear" {
      session.ClearSelection()
      return statePayload("inspect.clear", session.IsInspecting, session.SelectedNodeId)
    }
    if command == "inspect.select" || command == "select" {
      let hasTarget = payload.TryGetProperty("target", out var targetValue)
      let hasNode = payload.TryGetProperty("nodeId", out var nodeIdValue)
      if hasTarget && hasNode { throw ArgumentException("Use target or nodeId, not both.") }
      if hasTarget {
        if targetValue.ValueKind != JsonValueKind.String {
          throw ArgumentException("target must be text.")
        }
        let target = targetValue.GetString() ?? ""
        if target.Length == 0 || target.Length > 128 {
          throw ArgumentException("target must contain 1-128 characters.")
        }
        let selected = session.SelectTarget(target)
        return selectPayload(selected, session.SelectedNodeId)
      }
      if hasNode {
        let selected = session.SelectNode(integer(nodeIdValue, "nodeId"))
        return selectPayload(selected, session.SelectedNodeId)
      }
      let point = if payload.TryGetProperty("point", out var nested) { nested } else { payload }
      let selected = session.SelectAt(number(point, "x"), number(point, "y"))
      return selectPayload(selected, session.SelectedNodeId)
    }
    if command == "override" || command == "property.override" {
      return session.OverridePayload(payload)
    }
    if command == "reset" || command == "property.reset" {
      return session.ResetPayload(payload)
    }
    throw InvalidOperationException("Unsupported Goo DevTools command: " + command)
  }

  private func hello() string -> DiagnosticJson.Write((w Utf8JsonWriter) -> {
    w.WriteStartObject()
    w.WriteString("type", "hello")
    w.WriteString("protocol", endpoint.Protocol)
    w.WriteNumber("version", endpoint.Version)
    w.WriteNumber("pid", endpoint.ProcessId)
    w.WriteString("windowId", endpoint.WindowId)
    w.WriteString("sessionId", endpoint.SessionId)
    w.WriteStartArray("capabilities")
    for cap in []string{
      "tree.snapshot", "tree.resolved-semantics", "target.handles",
      "inspect.enter", "inspect.exit", "inspect.select", "inspect.clear",
      "capture.rgba8", "runtime-overrides", "runtime-overrides.describe",
      "profiler.trace.v1",
    } {
      w.WriteStringValue(cap)
    }
    if session.AllowsInput {
      w.WriteStringValue("input")
      w.WriteStringValue("input.gesture-lease")
    }
    w.WriteEndArray()
    w.WritePropertyName("runtimeOverrideProperties")
    w.WriteRawValue(diagnosticOverridePropertiesPayload())
    w.WriteEndObject()
  })

  private func response(id string, payload string) string -> DiagnosticJson.Write((w Utf8JsonWriter) -> {
    w.WriteStartObject()
    w.WriteString("type", "response")
    w.WriteString("id", id)
    w.WriteBoolean("ok", true)
    w.WritePropertyName("payload")
    w.WriteRawValue(payload)
    w.WriteEndObject()
  })

  private func errorResponse(id string, code string, message string) string -> DiagnosticJson.Write((w Utf8JsonWriter) -> {
    w.WriteStartObject()
    w.WriteString("type", "response")
    w.WriteString("id", id)
    w.WriteBoolean("ok", false)
    w.WriteStartObject("error")
    w.WriteString("code", code)
    w.WriteString("message", message)
    w.WriteEndObject()
    w.WriteEndObject()
  })

  private func statePayload(command string, inspecting bool, selected int64?) string -> DiagnosticJson.Write((w Utf8JsonWriter) -> {
    w.WriteStartObject()
    w.WriteString("command", command)
    w.WriteBoolean("inspecting", inspecting)
    writeOptionalInt64(w, "selectedId", selected)
    w.WriteEndObject()
  })

  private func selectPayload(selected bool, selectedId int64?) string -> DiagnosticJson.Write((w Utf8JsonWriter) -> {
    w.WriteStartObject()
    w.WriteString("command", "inspect.select")
    w.WriteBoolean("selected", selected)
    writeOptionalInt64(w, "selectedId", selectedId)
    w.WriteEndObject()
  })

  private func snapshotPayload(value DiagnosticSnapshot) string -> DiagnosticJson.Write((w Utf8JsonWriter) -> {
    w.WriteStartObject()
    w.WriteString("command", "snapshot")
    w.WriteNumber("sequence", value.Sequence)
    w.WriteBoolean("full", value.IsFull)
    w.WriteBoolean("hasChanges", value.HasChanges)
    w.WriteString("windowId", value.WindowId)
    w.WriteString("title", session.WindowTitle)
    w.WriteString("dimensions", session.WindowDimensions)
    w.WriteString("scale", session.WindowScale)
    w.WriteStartObject("targetIdentity")
    w.WriteNumber("pid", endpoint.ProcessId)
    w.WriteString("windowId", endpoint.WindowId)
    w.WriteString("sessionId", endpoint.SessionId)
    w.WriteEndObject()
    writeOptionalInt64(w, "rootId", value.RootId)
    writeOptionalInt64(w, "hoveredId", value.HoveredId)
    writeOptionalInt64(w, "selectedId", value.SelectedId)
    w.WriteStartArray("added")
    for item in value.Added { writeNodePayload(w, item) }
    w.WriteEndArray()
    w.WriteStartArray("updated")
    for item in value.Updated { writeNodePayload(w, item) }
    w.WriteEndArray()
    w.WriteStartArray("removed")
    for id in value.Removed { w.WriteNumberValue(id) }
    w.WriteEndArray()
    w.WriteEndObject()
  })

  private func writeNodePayload(w Utf8JsonWriter, value DiagnosticNodeSnapshot) {
    w.WriteStartObject()
    w.WriteNumber("id", value.Id)
    w.WriteString("target", value.Target)
    w.WriteBoolean("visible", value.Visible)
    w.WriteBoolean("clipped", value.Clipped)
    w.WriteBoolean("clipApproximate", value.ClipApproximate)
    w.WriteBoolean("actionable", value.Actionable)
    w.WriteString("actionStatus", value.ActionStatus)
    w.WritePropertyName("actionPoint")
    if let p = value.ActionPoint { writePoint(w, p) } else { w.WriteNullValue() }
    writeOptionalInt64(w, "accessibilityId", value.AccessibilityId)
    w.WriteString("text", value.Text)
    w.WriteNumber("textLength", value.TextLength)
    w.WriteBoolean("textTruncated", value.TextTruncated)
    writeOptionalInt32(w, "selectionStart", value.SelectionStart)
    writeOptionalInt32(w, "selectionLength", value.SelectionLength)
    writeOptionalInt32(w, "caret", value.Caret)
    writeOptionalInt64(w, "parentId", value.ParentId)
    w.WriteNumber("childIndex", value.ChildIndex)
    w.WriteStartArray("childIds")
    for id in value.ChildIds { w.WriteNumberValue(id) }
    w.WriteEndArray()
    w.WriteString("kind", value.Kind)
    w.WriteString("key", value.Key)
    w.WriteString("content", value.Content)
    w.WriteString("ownerType", value.OwnerType)
    w.WritePropertyName("bounds")
    writeRect(w, value.Bounds)
    w.WritePropertyName("borderBox")
    writeRect(w, value.BorderBox)
    w.WritePropertyName("paddingBox")
    writeRect(w, value.PaddingBox)
    w.WritePropertyName("contentBox")
    writeRect(w, value.ContentBox)
    w.WritePropertyName("marginBox")
    writeRect(w, value.MarginBox)
    w.WritePropertyName("clipBox")
    writeRect(w, value.ClipBox)
    w.WritePropertyName("scrollOffset")
    writePoint(w, value.ScrollOffset)
    w.WritePropertyName("contentSize")
    writePoint(w, value.ContentSize)
    w.WriteString("width", value.Width)
    w.WriteString("height", value.Height)
    w.WriteString("minWidth", value.MinWidth)
    w.WriteString("minHeight", value.MinHeight)
    w.WriteString("maxWidth", value.MaxWidth)
    w.WriteString("maxHeight", value.MaxHeight)
    w.WriteString("padding", value.Padding)
    w.WriteString("paddingLeft", value.PaddingLeft)
    w.WriteString("paddingTop", value.PaddingTop)
    w.WriteString("paddingRight", value.PaddingRight)
    w.WriteString("paddingBottom", value.PaddingBottom)
    w.WriteString("margin", value.Margin)
    w.WriteString("marginLeft", value.MarginLeft)
    w.WriteString("marginTop", value.MarginTop)
    w.WriteString("marginRight", value.MarginRight)
    w.WriteString("marginBottom", value.MarginBottom)
    w.WriteString("gap", value.Gap)
    w.WriteString("rowGap", value.RowGap)
    w.WriteString("columnGap", value.ColumnGap)
    w.WriteString("flexBasis", value.FlexBasis)
    w.WriteString("left", value.Left)
    w.WriteString("top", value.Top)
    w.WriteString("right", value.Right)
    w.WriteString("bottom", value.Bottom)
    w.WriteString("flexDirection", value.FlexDirection)
    w.WriteString("flexWrap", value.FlexWrap)
    w.WriteString("justifyContent", value.JustifyContent)
    w.WriteString("alignItems", value.AlignItems)
    w.WriteString("alignSelf", value.AlignSelf)
    w.WriteString("alignContent", value.AlignContent)
    w.WriteString("position", value.Position)
    w.WriteString("display", value.Display)
    w.WriteString("direction", value.Direction)
    w.WriteString("overflowX", value.OverflowX)
    w.WriteString("overflowY", value.OverflowY)
    writeFiniteNumber(w, "flexGrow", value.FlexGrow)
    writeFiniteNumber(w, "flexShrink", value.FlexShrink)
    writeFiniteNumber(w, "aspectRatio", value.AspectRatio)
    writeFiniteNumber(w, "opacity", value.Opacity)
    w.WriteString("backgroundColor", value.BackgroundColor)
    w.WriteString("borderColor", value.BorderColor)
    w.WriteString("borderWidth", value.BorderWidth)
    w.WriteString("borderRadius", value.BorderRadius)
    w.WriteString("fontFamily", value.FontFamily)
    w.WriteString("fontSize", value.FontSize)
    writeFiniteNumber(w, "fontWeight", value.FontWeight)
    w.WriteString("fontStyle", value.FontStyle)
    w.WriteString("color", value.Color)
    w.WriteString("textAlign", value.TextAlign)
    w.WriteString("textWrap", value.TextWrap)
    w.WriteString("textTrimming", value.TextTrimming)
    w.WriteString("layerReasons", value.LayerReasons)
    w.WriteBoolean("hovered", value.Hovered)
    w.WriteBoolean("pressed", value.Pressed)
    w.WriteBoolean("focused", value.Focused)
    w.WriteBoolean("disabled", value.Disabled)
    w.WriteBoolean("focusable", value.Focusable)
    w.WriteBoolean("hitTestSelf", value.HitTestSelf)
    w.WriteBoolean("hasClickHandler", value.HasClickHandler)
    w.WriteBoolean("hasPointerHandlers", value.HasPointerHandlers)
    w.WriteBoolean("hasKeyboardHandlers", value.HasKeyboardHandlers)
    w.WriteString("accessibilityRole", value.AccessibilityRole)
    w.WriteString("accessibilityCustomRole", value.AccessibilityCustomRole)
    w.WriteString("accessibilityName", value.AccessibilityName)
    w.WriteString("accessibilityDescription", value.AccessibilityDescription)
    w.WriteString("accessibilityValue", value.AccessibilityValue)
    w.WriteBoolean("accessibilityHidden", value.AccessibilityHidden)
    w.WriteString("accessibilityChecked", value.AccessibilityChecked)
    writeOptionalBool(w, "accessibilitySelected", value.AccessibilitySelected)
    writeOptionalBool(w, "accessibilityExpanded", value.AccessibilityExpanded)
    writeOptionalBool(w, "accessibilityReadOnly", value.AccessibilityReadOnly)
    writeOptionalBool(w, "accessibilityRequired", value.AccessibilityRequired)
    writeOptionalBool(w, "accessibilityInvalid", value.AccessibilityInvalid)
    writeOptionalBool(w, "accessibilityBusy", value.AccessibilityBusy)
    w.WriteString("accessibilityState", value.AccessibilityState)
    w.WriteString("configuration", value.Configuration)
    w.WriteString("computed", value.Computed)
    w.WriteString("state", value.State)
    w.WriteString("events", value.Events)
    w.WriteEndObject()
  }

  private func writeRect(w Utf8JsonWriter, value DiagnosticRect) {
    w.WriteStartObject()
    writeFiniteNumber(w, "x", value.X)
    writeFiniteNumber(w, "y", value.Y)
    writeFiniteNumber(w, "width", value.Width)
    writeFiniteNumber(w, "height", value.Height)
    w.WriteEndObject()
  }

  private func writePoint(w Utf8JsonWriter, value DiagnosticPoint) {
    w.WriteStartObject()
    writeFiniteNumber(w, "x", value.X)
    writeFiniteNumber(w, "y", value.Y)
    w.WriteEndObject()
  }

  private func writeFiniteNumber(w Utf8JsonWriter, name string, value float64) {
    if Double.IsFinite(value) { w.WriteNumber(name, value) } else { w.WriteNull(name) }
  }

  private func writeOptionalInt32(w Utf8JsonWriter, name string, value int32?) {
    if let actual = value { w.WriteNumber(name, actual) } else { w.WriteNull(name) }
  }

  private func writeOptionalInt64(w Utf8JsonWriter, name string, value int64?) {
    if let actual = value { w.WriteNumber(name, actual) } else { w.WriteNull(name) }
  }

  private func writeOptionalBool(w Utf8JsonWriter, name string, value bool?) {
    if let actual = value { w.WriteBoolean(name, actual) } else { w.WriteNull(name) }
  }

  private func number(root JsonElement, name string) float64 {
    if !root.TryGetProperty(name, out var value) { return 0.0 }
    try { return value.GetDouble() } catch (_ Exception) { return 0.0 }
  }

  private func integer(root JsonElement, name string) int64 {
    if root.ValueKind == JsonValueKind.Number {
      try { return root.GetInt64() } catch (_ Exception) { return 0 }
    }
    if root.ValueKind == JsonValueKind.String {
      let textValue = root.GetString()
      if let actual = textValue {
        if Int64.TryParse(actual, NumberStyles.Integer, CultureInfo.InvariantCulture,
          out var parsed) {
            return parsed
          }
      }
    }
    return if root.TryGetProperty(name, out var value) { integer(value, "") } else { 0 }
  }

  private func text(root JsonElement, name string) string {
    if !root.TryGetProperty(name, out var value) { return "" }
    if value.ValueKind != JsonValueKind.String { return "" }
    let result = value.GetString()
    return result ?? ""
  }

  private func boolText(value bool) string -> value ? "true" : "false"
  private func quote(value string) string -> DiagnosticJson.Quote(value)
}
