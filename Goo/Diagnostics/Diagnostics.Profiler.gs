package Goo

import System
import System.Globalization
import System.Text
import System.Text.Json

internal partial class DiagnosticPipeHost {
    private func profileInteger(payload JsonElement, name string, fallback int64) int64 {
        if !payload.TryGetProperty(name, out var value) {
            return fallback
        }
        if value.ValueKind == JsonValueKind.Number && value.TryGetInt64(out var number) && number >= 0L {
            return number
        }
        if value.ValueKind == JsonValueKind.String
        && Int64.TryParse(value.GetString(), NumberStyles.None, CultureInfo.InvariantCulture, out var parsed) {
            return parsed
        }
        throw ArgumentException(name + " must be a nonnegative integer.")
    }

    private func startProfile(client DiagnosticPipeClient, payload JsonElement) string {
        let requested = profileInteger(payload, "bufferBytes", int64(FrameRecorder.DefaultBufferBytes))
        let bufferBytes = int32(Math.Clamp(requested, 65536L, int64(FrameRecorder.DefaultBufferBytes)))
        let allocationSeconds = profileInteger(payload, "allocationSeconds", 0L)
        lock client.RecorderGate {
            if client.IsClosed {
                throw ObjectDisposedException("DiagnosticPipeClient")
            }
            if client.TraceOwner == Guid.Empty {
                client.TraceOwner = Guid.NewGuid()
            }
            if let previous = client.Recorder {
                if previous.Owns(client.TraceOwner) && Object.ReferenceEquals(FrameRecorder.Current, previous) {
                    return "{\"command\":\"profiler.start\",\"state\":\"Busy\"}"
                }
            }
            let recorder = FrameRecorder.Start(client.TraceOwner, bufferBytes)
            guard let current = recorder else {
                return "{\"command\":\"profiler.start\",\"state\":\"Busy\"}"
            }
            client.Recorder = current
            if allocationSeconds > 0L {
                current.CaptureAllocations(int32(Math.Clamp(allocationSeconds, 2L, 60L)))
            }
            session.SampleProfile(current)
            var device = session.ProfileMetadata()
            device.Ticks = System.Diagnostics.Stopwatch.GetTimestamp() - current.Origin
            current.Publish(device)
            Window.ProfileWindows(current, endpoint.WindowId)
            return DiagnosticJson.Write((w Utf8JsonWriter) -> {
                w.WriteStartObject()
                w.WriteString("command", "profiler.start")
                w.WriteString("state", "Recording")
                w.WriteString("traceId", current.TraceId)
                w.WriteNumber("schemaVersion", 1)
                w.WriteNumber("pid", endpoint.ProcessId)
                w.WriteString("sessionId", endpoint.SessionId)
                w.WriteString("windowId", endpoint.WindowId)
                w.WriteString("originTicks", current.Origin.ToString(CultureInfo.InvariantCulture))
                w.WriteString("frequency", System.Diagnostics.Stopwatch.Frequency.ToString(CultureInfo.InvariantCulture))
                w.WriteString("startedUtc", current.StartedUtc)
                w.WriteStartArray("categories")
                for category in []string{"frames", "cpu", "queue", "gpu", "memory", "resources"} {
                    w.WriteStringValue(category)
                }
                w.WriteEndArray()
                w.WriteStartObject("samplingIntervals")
                w.WriteNumber("managedMs", 100)
                w.WriteNumber("processMs", 500)
                w.WriteNumber("driverMs", 500)
                w.WriteEndObject()
                w.WriteNumber("bufferBytes", current.BufferBytes)
                w.WriteNumber("maxBatchBytes", FrameRecorder.MaxBatchBytes)
                w.WriteStartArray("devices")
                w.WriteStartObject()
                writeTraceId(w, "id", device.Context.DeviceId)
                writeTraceId(w, "generation", device.Context.DeviceGeneration)
                writeTraceText(w, "name", device.Name, 128)
                writeTraceText(w, "source", device.Source, 64)
                writeTraceText(w, "validity", device.Validity, 32)
                w.WriteEndObject()
                w.WriteEndArray()
                w.WriteString("gpuTiming", "per-submission-elapsed")
                w.WriteStartArray("baseline")
                w.WriteEndArray()
                w.WriteStartObject("phaseSemantics")
                w.WriteString("Paint", "entire target.Render")
                w.WriteString("Diff", "derived, not a duration")
                w.WriteString("Frame", "pump work excluding native wait")
                w.WriteString("allocatedBytes", "current-thread traffic, nested totals overlap")
                w.WriteString("gcPauseTicks", "process-wide pause delta in 100ns units, frames >= 2ms marked")
                w.WriteString("gcExclusive", "elapsed minus bounded process pause, nested scopes overlap")
                w.WriteString("CapWait", "native event wait while a capped window awaits its next frame")
                w.WriteString("allocationSamples", "opt-in 2-60s GCAllocationTick_V4 samples, at most 500 types")
                w.WriteEndObject()
                w.WriteStartObject("frameResults")
                w.WriteString("-1", "failed")
                w.WriteString("0", "skipped")
                w.WriteString("1", "rendered")
                w.WriteString("2", "deferred")
                w.WriteEndObject()
                w.WriteStartArray("phaseNames")
                for i in 0 ... int32(FrameProfileStage.Count) {
                    w.WriteStringValue(FrameProfileStage(i).ToString())
                }
                w.WriteEndArray()
                w.WriteStartArray("ownerKinds")
                for name in Enum.GetNames[VulkanMemoryOwnerKind]() {
                    w.WriteStringValue(name)
                }
                w.WriteEndArray()
                w.WriteStartArray("resourceKinds")
                for name in Enum.GetNames[FrameResourceKind]() {
                    w.WriteStringValue(name)
                }
                w.WriteEndArray()
                w.WriteEndObject()
            })
        }
    }

    private func requireProfile(client DiagnosticPipeClient, payload JsonElement) FrameRecorder {
        guard let current = client.Recorder else {
            throw ArgumentException("No trace belongs to this client.")
        }
        if text(payload, "traceId") != current.TraceId || !current.Owns(client.TraceOwner) {
            throw ArgumentException("traceId does not belong to this client.")
        }
        return current
    }

    private func stopProfile(client DiagnosticPipeClient, payload JsonElement) string {
        let current = requireProfile(client, payload)
        if Object.ReferenceEquals(FrameRecorder.Current, current) { session.SampleProfile(current, force: true) }
        current.Stop(false)
        return DiagnosticJson.Write((w Utf8JsonWriter) -> {
            w.WriteStartObject()
            w.WriteString("command", "profiler.stop")
            w.WriteString("traceId", current.TraceId)
            w.WriteString("state", "Stopping")
            w.WriteBoolean("partial", false)
            w.WriteBoolean("more", true)
            w.WriteEndObject()
        })
    }

    private func readProfile(client DiagnosticPipeClient, payload JsonElement) string {
        let current = requireProfile(client, payload)
        let afterSeq = profileInteger(payload, "afterSeq", 0L)
        let maxBytes = int32(
            Math.Clamp(
                profileInteger(payload, "maxBytes", int64(FrameRecorder.MaxBatchBytes)),
                8192L,
                int64(FrameRecorder.MaxBatchBytes)
            )
        )
        let values = current.Read(
            afterSeq,
            (maxBytes - 2048) / FrameRecorder.WireRecordBudgetBytes,
            out var nextSeq,
            out var more,
            out var state,
            out var dropped
        )
        let firstSeq = if values.Length == 0 { nextSeq } else { values[0].Seq }
        let wireState = if state == "Partial" { "Complete" } else { state }
        let isPartial = state == "Partial"
        let pollDelay = if more { 0 } else { 100 }
        return DiagnosticJson.Write((w Utf8JsonWriter) -> {
            w.WriteStartObject()
            w.WriteString("command", "profiler.read")
            w.WriteString("traceId", current.TraceId)
            w.WriteString("firstSeq", firstSeq.ToString(CultureInfo.InvariantCulture))
            w.WriteString("nextSeq", nextSeq.ToString(CultureInfo.InvariantCulture))
            w.WriteBoolean("more", more)
            w.WriteString("state", wireState)
            w.WriteBoolean("partial", isPartial)
            w.WriteNumber("dropped", dropped)
            w.WriteNumber("pollDelayMs", pollDelay)
            w.WriteStartArray("records")
            for i in 0 ... values.Length {
                writeTraceRecord(w, values[i])
            }
            w.WriteEndArray()
            w.WriteEndObject()
        })
    }

    private func writeTraceText(w Utf8JsonWriter, name string, value string?, maxLength int32) {
        guard let actual = value else {
            w.WriteNull(name)
            return
        }
        w.WriteString(name, if actual.Length > maxLength { actual.Substring(0, maxLength) } else { actual })
    }

    private func writeTraceId(w Utf8JsonWriter, name string, value uint64) {
        if value == 0uL {
            w.WriteNull(name)
        } else {
            w.WriteString(name, value.ToString(CultureInfo.InvariantCulture))
        }
    }

    private func writeOptionalUInt32(w Utf8JsonWriter, name string, value uint32?) {
        if let actual = value { w.WriteNumber(name, actual) } else { w.WriteNull(name) }
    }

    private func writeOptionalUInt64(w Utf8JsonWriter, name string, value uint64?) {
        if let actual = value { w.WriteNumber(name, actual) } else { w.WriteNull(name) }
    }

    private func writeTraceRecord(w Utf8JsonWriter, r FrameTraceRecord) {
        let c = r.Context
        w.WriteStartObject()
        w.WriteString("seq", r.Seq.ToString(CultureInfo.InvariantCulture))
        w.WriteString("kind", r.Kind.ToString().ToLowerInvariant())
        w.WriteString("ticks", r.Ticks.ToString(CultureInfo.InvariantCulture))
        if r.Kind == FrameTraceKind.Duration {
            w.WriteString("endTicks", r.EndTicks.ToString(CultureInfo.InvariantCulture))
        } else {
            w.WriteNull("endTicks")
        }
        writeOptionalInt32(w, "threadId", r.ThreadId)
        writeTraceText(w, "windowId", c.WindowId, 64)
        writeTraceId(w, "pumpId", c.PumpId)
        writeTraceId(w, "frameId", c.FrameId)
        writeTraceId(w, "submissionId", c.SubmissionId)
        writeTraceId(w, "sceneVersion", c.SceneVersion)
        writeTraceId(w, "generation", c.Generation)
        writeOptionalUInt32(w, "imageIndex", c.ImageIndex)
        w.WriteString("eventId", r.EventId.ToString(CultureInfo.InvariantCulture))
        writeTraceId(w, "deviceId", c.DeviceId)
        writeTraceId(w, "deviceGeneration", c.DeviceGeneration)
        w.WriteString("category", r.Category.ToString(CultureInfo.InvariantCulture))
        writeTraceId(w, "resourceId", r.ResourceId)
        writeTraceId(w, "parentId", r.ParentId)
        writeTraceId(w, "resourceGeneration", r.ResourceGeneration)
        writeOptionalInt32(w, "resourceKind", r.ResourceKind)
        writeOptionalInt32(w, "ownerKind", r.OwnerKind)
        w.WriteNumber("result", r.Result)
        writeOptionalInt64(w, "allocatedBytes", r.AllocatedBytes)
        writeOptionalInt64(w, "gcPauseTicks", r.GcPauseTicks)
        writeOptionalUInt64(w, "value0", r.Value0)
        writeOptionalUInt64(w, "value1", r.Value1)
        writeOptionalUInt64(w, "gpuElapsedNs", r.GpuElapsedNs)
        writeOptionalUInt64(w, "payloadBytes", r.PayloadBytes)
        writeOptionalUInt64(w, "requirementBytes", r.RequirementBytes)
        writeOptionalUInt64(w, "placementBytes", r.PlacementBytes)
        writeOptionalUInt64(w, "blockBytes", r.BlockBytes)
        writeOptionalInt32(w, "x", r.X)
        writeOptionalInt32(w, "y", r.Y)
        writeOptionalInt32(w, "width", r.Width)
        writeOptionalInt32(w, "height", r.Height)
        writeOptionalInt32(w, "memoryType", r.MemoryType)
        writeOptionalInt32(w, "heapIndex", r.HeapIndex)
        writeOptionalUInt64(w, "heapFlags", r.HeapFlags)
        writeOptionalBool(w, "dedicated", r.Dedicated)
        writeOptionalInt64(w, "sampleTicks", r.SampleTicks)
        writeOptionalInt64(w, "gcIndex", r.GcIndex)
        writeTraceText(w, "source", r.Source, 64)
        writeTraceText(w, "validity", r.Validity, 32)
        writeTraceText(w, "unit", r.Unit, 16)
        writeTraceText(w, "name", r.Name, 128)
        w.WriteEndObject()
    }
}

internal partial class DevToolsSession {
    internal func ProfileMetadata() FrameTraceRecord -> owner.ProfileMetadata()
    internal func SampleProfile(recorder FrameRecorder, force bool = false) { owner.SampleProfile(recorder, force) }
}
