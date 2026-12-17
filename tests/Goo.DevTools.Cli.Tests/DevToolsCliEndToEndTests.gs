package Goo.DevTools.Cli.Tests

import Goo.DevTools.Cli
import ModelContextProtocol.Client
import ModelContextProtocol.Protocol
import System
import System.Buffers.Binary
import System.Collections.Generic
import System.Collections.ObjectModel
import System.Diagnostics
import System.IO
import System.IO.Compression
import System.IO.Pipes
import System.Linq
import System.Text
import System.Text.Json
import System.Text.Json.Nodes
import System.Threading.Tasks
import Xunit

class DevToolsCliEndToEndTests {
    @Fact
    async func CommandHelpUsesTheParserOptions() {
        using let directory = TemporaryDirectory.Create()
        let rootHelp = await RunCliAsync(directory.Path, "--help")
        Assert.Equal(0, rootHelp.ExitCode)
        Assert.DoesNotContain("package", rootHelp.StandardOutput)
        Assert.DoesNotContain("doctor", rootHelp.StandardOutput)
        Assert.DoesNotContain("diff", rootHelp.StandardOutput)
        Assert.DoesNotContain("attach", rootHelp.StandardOutput)
        let explicitHelp = await RunCliAsync(directory.Path, "help", "input")
        let optionHelp = await RunCliAsync(directory.Path, "input", "--help")
        Assert.Equal(0, explicitHelp.ExitCode)
        Assert.Equal(explicitHelp.StandardOutput, optionHelp.StandardOutput)
        Assert.Contains("--node-id", explicitHelp.StandardOutput)
        Assert.DoesNotContain("--configuration", explicitHelp.StandardOutput)
        Assert.Equal(0, (await RunCliAsync(directory.Path, "-h")).ExitCode)
        let renderHelp = await RunCliAsync(directory.Path, "help", "render")
        Assert.Equal(0, renderHelp.ExitCode)
        Assert.Contains("--settle", renderHelp.StandardOutput)
    }

    @Theory
    @InlineData("input", "invalid", "Valid events:")
    @InlineData("capture", "--format=invalid", "--format must")
    @InlineData("input", "click", "require --target")
    async func InvalidArgumentsFailBeforeDiscovery(command string, argument string, message string) {
        using let directory = TemporaryDirectory.Create()
        let result = await RunCliAsync(directory.Path, command, argument, "--wait", "300", "--json")
        Assert.Equal(2, result.ExitCode)
        Assert.Empty(result.StandardError)
        Assert.Contains(message, result.StandardOutput)
    }

    @Fact
    async func StandaloneMcpServesContextWithoutPluginRoot() {
        using let directory = TemporaryDirectory.Create()
        let verifyWithoutRoot = await RunCliAsync(directory.Path, "mcp", "--verify")
        Assert.Equal(2, verifyWithoutRoot.ExitCode)
        Assert.Contains("--plugin-root", verifyWithoutRoot.StandardError)
        let transportOptions = Activator.CreateInstance[StdioClientTransportOptions]()
        transportOptions.Command = "dotnet"
        transportOptions.Arguments = List[string](){Path.Combine(AppContext.BaseDirectory, "Goo.DevTools.Cli.dll"), "mcp"}
        transportOptions.EnvironmentVariables = Dictionary[string, string?](){["GOO_DEVTOOLS_DIR"] = directory.Path}
        await using let client = await McpClient.CreateAsync(StdioClientTransport(transportOptions))
        let tools = await client.ListToolsAsync(ListToolsRequestParams())
        Assert.Contains(tools.Tools, tool -> tool.Name == "goo_context")
        let callParams = Activator.CreateInstance[CallToolRequestParams]()
        callParams.Name = "goo_context"
        let response = await client.CallToolAsync(callParams)
        Assert.NotEqual(true, response.IsError)
        let payload = JsonNode.Parse(
            response.StructuredContent?.GetRawText() ?? TextContentBlock(response.Content[0]).Text
        )!!.AsObject()
        let preflight = payload["preflight"]!!.AsObject()
        Assert.True(preflight["configuration"]!!["configured"]!!.GetValue[bool]())
        Assert.Equal("standalone", preflight["plugin"]!!["loadedSource"]!!.GetValue[string]())
    }

    @Fact
    async func SessionDiscoveryChecksEndpointsInsteadOfNamespaceProcessIds() {
        using let directory = TemporaryDirectory.Create()
        let pipeName = "goo-namespace-${Guid.NewGuid():N}"
        let path = Path.Combine(directory.Path, "goo-test.json")
        await WriteDescriptorAsync(directory.Path, pipeName, "goo.devtools/1", processId: Int32.MaxValue)
        let descriptor = JsonNode.Parse(await File.ReadAllTextAsync(path))!!.AsObject()
        descriptor["sessionId"] = Guid.NewGuid().ToString("N")
        await File.WriteAllTextAsync(path, descriptor.ToJsonString())
        using let server = NamedPipeServerStream(
            pipeName, PipeDirection.InOut, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous
        )
        let listed = RunCliAsync(directory.Path, "list", "--pid", Int32.MaxValue.ToString(), "--json")
        await server.WaitForConnectionAsync().WaitAsync(TimeSpan.FromSeconds(5))
        let result = await listed
        Assert.Equal(0, result.ExitCode)
        Assert.Contains(pipeName, result.StandardOutput, StringComparison.Ordinal)
        server.Dispose()
        descriptor["pid"] = Environment.ProcessId
        await File.WriteAllTextAsync(path, descriptor.ToJsonString())
        let stale = await RunCliAsync(directory.Path, "list", "--pid", Environment.ProcessId.ToString(), "--json")
        Assert.Equal(0, stale.ExitCode)
        Assert.DoesNotContain(pipeName, stale.StandardOutput, StringComparison.Ordinal)
    }

    @Fact
    async func AbsolutePipeDiscoversPrivateDescriptorForListAndSnapshot() {
        if OperatingSystem.IsWindows() { return }
        using let directory = TemporaryDirectory.Create("goo-")
        using let unrelated = TemporaryDirectory.Create()
        let pipeName = Path.Combine(directory.Path, "goo-private")
        await WriteDescriptorAsync(directory.Path, pipeName, "goo.devtools/1", fileName: "goo-private.json")
        using let server = NamedPipeServerStream(
            pipeName, PipeDirection.InOut, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous
        )
        let listed = await RunCliAsync(unrelated.Path, "list", "--pipe", pipeName, "--json")
        Assert.Equal(0, listed.ExitCode)
        Assert.Contains(pipeName, listed.StandardOutput, StringComparison.Ordinal)
        let cliTask = RunCliAsync(unrelated.Path, "snapshot", "--pipe", pipeName, "--json", "--wait", "5")
        await server.WaitForConnectionAsync().WaitAsync(TimeSpan.FromSeconds(5))
        using let reader = StreamReader(server, leaveOpen: true)
        using let writer = StreamWriter(server, leaveOpen: true){AutoFlush = true, NewLine = "\n"}
        await ReadLineAsync(reader)
        await writer.WriteLineAsync(ServerHello([]string{"tree.snapshot"}))
        using let request = JsonDocument.Parse(await ReadLineAsync(reader))
        await writer.WriteLineAsync(
            JsonSerializer.Serialize(
                CommandAckEnvelope(
                    "response", request.RootElement.GetProperty("id").GetString(), true,
                    CommandAckPayload("snapshot", true)
                )
            )
        )
        let snapshot = await cliTask
        Assert.Equal(0, snapshot.ExitCode)
        Assert.Contains("\"command\":\"snapshot\"", snapshot.StandardOutput, StringComparison.Ordinal)
    }

    @Theory
    @InlineData("x")
    @InlineData("é")
    async func DiscoverySkipsOversizedEndpoint(character string) {
        if OperatingSystem.IsWindows() { return }
        using let directory = TemporaryDirectory.Create()
        let pipeName = Path.Combine(directory.Path, string.Concat(Enumerable.Repeat(character, 108)))
        await WriteDescriptorAsync(directory.Path, pipeName, "goo.devtools/1")
        let path = Path.Combine(directory.Path, "goo-test.json")
        let descriptor = JsonNode.Parse(await File.ReadAllTextAsync(path))!!.AsObject()
        descriptor["sessionId"] = Guid.NewGuid().ToString("N")
        await File.WriteAllTextAsync(path, descriptor.ToJsonString())
        let listed = await RunCliAsync(directory.Path, "list", "--json")
        Assert.Equal(0, listed.ExitCode)
        Assert.DoesNotContain(pipeName, listed.StandardOutput, StringComparison.Ordinal)
    }

    @Fact
    async func ConsumerStagingPreservesNestedXmlAndSeparatesSymbols() {
        if !OperatingSystem.IsLinux() {
            return
        }
        using let directory = TemporaryDirectory.Create()
        let publish = Path.Combine(directory.Path, "publish with spaces")
        Directory.CreateDirectory(Path.Combine(publish, "Assets"))
        await File.WriteAllTextAsync(Path.Combine(publish, "Consumer"), `#!/bin/sh
exit 0
`)
        await File.WriteAllTextAsync(Path.Combine(publish, "Assets", "data.xml"), "<data />")
        await File.WriteAllTextAsync(Path.Combine(publish, "Consumer.dbg"), "symbols")
        let bundle = Path.Combine(directory.Path, "bundle")
        let symbols = Path.Combine(directory.Path, "symbols")
        let result = await RunProcessAsync(
            "bash",
            Path.Combine(RepositoryRoot, ".github/scripts/stage-linux-x64.sh"),
            publish,
            bundle,
            symbols,
            "Consumer"
        )
        Assert.Equal(0, result.ExitCode)
        Assert.Equal("<data />", await File.ReadAllTextAsync(Path.Combine(bundle, "Assets", "data.xml")))
        Assert.False(File.Exists(Path.Combine(bundle, "Consumer.dbg")))
        Assert.Equal("symbols", await File.ReadAllTextAsync(Path.Combine(symbols, "Consumer.dbg")))
        Assert.Equal(0, (await RunProcessAsync(Path.Combine(bundle, "Consumer"))).ExitCode)
    }

    @Theory
    @InlineData(true, true, int32(0))
    @InlineData(true, false, int32(1))
    @InlineData(false, false, int32(2))
    async func InputRequiresCapabilityPreservesPayloadAndWaitsForAcknowledgement(
        enabled bool,
        accepted bool,
        exitCode int32
    ) {
        using let directory = TemporaryDirectory.Create()
        let pipeName = "goo-input-${Guid.NewGuid():N}"
        await WriteDescriptorAsync(directory.Path, pipeName, "goo.devtools/1")
        using let server = NamedPipeServerStream(
            pipeName,
            PipeDirection.InOut,
            1,
            PipeTransmissionMode.Byte,
            PipeOptions.Asynchronous
        )
        let cliTask = RunCliAsync(
            directory.Path,
            "input",
            "pointer.down",
            "--latest",
            "--node-id",
            "42",
            "--offset-x",
            "3.5",
            "--button",
            "Secondary",
            "--ctrl",
            "--json",
            "--wait",
            "5"
        )
        await server.WaitForConnectionAsync().WaitAsync(TimeSpan.FromSeconds(5))
        using let reader = StreamReader(server, leaveOpen: true)
        using let writer = StreamWriter(server, leaveOpen: true){AutoFlush = true, NewLine = "\n"}
        await ReadLineAsync(reader)
        await writer.WriteLineAsync(
            ServerHello(
                if enabled {
                    []string{"input", "input.gesture-lease"}
                } else {
                    System.Array.Empty[string]()
                }
            )
        )
        if enabled {
            using let request = JsonDocument.Parse(await ReadLineAsync(reader))
            Assert.Equal("input", request.RootElement.GetProperty("command").GetString())
            let payload = request.RootElement.GetProperty("payload")
            Assert.Equal("pointer.down", payload.GetProperty("event").GetString())
            Assert.Equal(int64(42), payload.GetProperty("nodeId").GetInt64())
            Assert.Equal(3.5, payload.GetProperty("offsetX").GetDouble())
            Assert.Equal("Secondary", payload.GetProperty("button").GetString())
            Assert.True(payload.GetProperty("modifiers").GetProperty("ctrl").GetBoolean())
            Assert.Equal(32, payload.GetProperty("gestureId").GetString()?.Length)
            Assert.False(cliTask.IsCompleted)
            await writer.WriteLineAsync(
                JsonSerializer.Serialize(
                    InputErrorEnvelope(
                        "response",
                        request.RootElement.GetProperty("id").GetString(),
                        accepted,
                        InputAckPayload(accepted, 12),
                        ErrorDetail("stale-target", "Target removed")
                    )
                )
            )
        }
        let result = await cliTask
        Assert.Equal(exitCode, result.ExitCode)
        Assert.Contains(
            if enabled {
                "\"sequence\":12"
            } else {
                "does not permit input"
            },
            result.StandardOutput,
            StringComparison.Ordinal
        )
        if enabled {
            Assert.Contains("[goo] gesture ", result.StandardError, StringComparison.Ordinal)
        }
    }

    @Fact
    async func InputCarriesOpaqueTargetWhenRuntimeAdvertisesHandles() {
        using let directory = TemporaryDirectory.Create()
        let pipeName = "goo-target-${Guid.NewGuid():N}"
        await WriteDescriptorAsync(directory.Path, pipeName, "goo.devtools/1")
        using let server = NamedPipeServerStream(
            pipeName,
            PipeDirection.InOut,
            1,
            PipeTransmissionMode.Byte,
            PipeOptions.Asynchronous
        )
        let cliTask = RunCliAsync(
            directory.Path,
            "input",
            "click",
            "--latest",
            "--target",
            "opaque-target",
            "--json",
            "--wait",
            "5"
        )
        await server.WaitForConnectionAsync().WaitAsync(TimeSpan.FromSeconds(5))
        using let reader = StreamReader(server, leaveOpen: true)
        using let writer = StreamWriter(server, leaveOpen: true){AutoFlush = true, NewLine = "\n"}
        await ReadLineAsync(reader)
        await writer.WriteLineAsync(ServerHello([]string{"input", "target.handles"}))
        using let request = JsonDocument.Parse(await ReadLineAsync(reader))
        Assert.Equal("opaque-target", request.RootElement.GetProperty("payload").GetProperty("target").GetString())
        await writer.WriteLineAsync(
            JsonSerializer.Serialize(
                InputOkEnvelope(
                    "response",
                    request.RootElement.GetProperty("id").GetString(),
                    true,
                    InputAckPayload(true, 4)
                )
            )
        )
        Assert.Equal(0, (await cliTask).ExitCode)
    }

    @Fact
    async func SnapshotRejectsHandshakeForAnotherWindow() {
        using let directory = TemporaryDirectory.Create()
        let pipeName = "goo-identity-${Guid.NewGuid():N}"
        await WriteDescriptorAsync(directory.Path, pipeName, "goo.devtools/1")
        using let server = NamedPipeServerStream(
            pipeName,
            PipeDirection.InOut,
            1,
            PipeTransmissionMode.Byte,
            PipeOptions.Asynchronous
        )
        let cliTask = RunCliAsync(directory.Path, "snapshot", "--latest", "--json", "--wait", "5")
        await server.WaitForConnectionAsync().WaitAsync(TimeSpan.FromSeconds(5))
        using let reader = StreamReader(server, leaveOpen: true)
        using let writer = StreamWriter(server, leaveOpen: true){AutoFlush = true, NewLine = "\n"}
        await ReadLineAsync(reader)
        await writer.WriteLineAsync(ServerHello(windowId: "window-other"))
        let result = await cliTask
        Assert.Equal(2, result.ExitCode)
        Assert.Contains("descriptor PID/window identity", result.StandardOutput, StringComparison.Ordinal)
    }

    @Fact
    async func RuntimeDescriptorShapeIsAcceptedOnlyForProtocolOne() {
        using let directory = TemporaryDirectory.Create()
        let descriptorPath = Path.Combine(directory.Path, "goo-test.json")
        let descriptor = EndpointDescriptor(
            Environment.ProcessId,
            "goo-runtime-test",
            "goo.devtools/2",
            2,
            "named-pipe",
            "goo-test-protocol",
            DateTimeOffset.UtcNow.ToString("O"),
            []DescriptorWindow{DescriptorWindow("window-1", "Runtime window")}
        )
        await File.WriteAllTextAsync(descriptorPath, JsonSerializer.Serialize(descriptor))
        let rejected = await RunCliAsync(directory.Path, "list", "--json")
        Assert.Equal(0, rejected.ExitCode)
        using let rejectedDoc = JsonDocument.Parse(rejected.StandardOutput)
        Assert.Equal(0, rejectedDoc.RootElement.GetProperty("targets").GetArrayLength())
        let accepted = EndpointDescriptor(
            Environment.ProcessId,
            "goo-runtime-test",
            "goo.devtools/1",
            1,
            "named-pipe",
            "goo-test-protocol",
            DateTimeOffset.UtcNow.ToString("O"),
            []DescriptorWindow{DescriptorWindow("window-1", "Runtime window")}
        )
        await File.WriteAllTextAsync(
            descriptorPath,
            JsonSerializer.Serialize(
                EndpointDescriptor(
                    accepted.pid,
                    accepted.process,
                    accepted.protocol,
                    2,
                    accepted.transport,
                    accepted.pipe,
                    accepted.createdUtc,
                    accepted.windows
                )
            )
        )
        let rejectedVersion = await RunCliAsync(directory.Path, "list", "--json")
        Assert.Equal(0, rejectedVersion.ExitCode)
        using let rejectedVersionDoc = JsonDocument.Parse(rejectedVersion.StandardOutput)
        Assert.Equal(0, rejectedVersionDoc.RootElement.GetProperty("targets").GetArrayLength())
        await File.WriteAllTextAsync(descriptorPath, JsonSerializer.Serialize(accepted))
        let result = await RunCliAsync(directory.Path, "list", "--json")
        Assert.Equal(0, result.ExitCode)
        using let acceptedDoc = JsonDocument.Parse(result.StandardOutput)
        Assert.Equal(1, acceptedDoc.RootElement.GetProperty("targets").GetArrayLength())
        Assert.Contains("Runtime window", result.StandardOutput, StringComparison.Ordinal)
    }

    @Theory
    @InlineData(true)
    @InlineData(false)
    async func SnapshotUsesRuntimeNamedPipeAndReportsRequestStatus(accepted bool) {
        using let directory = TemporaryDirectory.Create()
        let pipeName = "goo-test-${Guid.NewGuid():N}"
        await WriteDescriptorAsync(directory.Path, pipeName, "goo.devtools/1")
        using let server = NamedPipeServerStream(
            pipeName,
            PipeDirection.InOut,
            1,
            PipeTransmissionMode.Byte,
            PipeOptions.Asynchronous
        )
        let cliTask = RunCliAsync(directory.Path, "snapshot", "--latest", "--json", "--wait", "5")
        await server.WaitForConnectionAsync().WaitAsync(TimeSpan.FromSeconds(5))
        using let reader = StreamReader(server, leaveOpen: true)
        using let writer = StreamWriter(server, leaveOpen: true){AutoFlush = true, NewLine = "\n"}
        let hello = await ReadLineAsync(reader)
        using let helloDocument = JsonDocument.Parse(hello)
        Assert.Equal("hello", helloDocument.RootElement.GetProperty("type").GetString())
        Assert.Equal("goo.devtools/1", helloDocument.RootElement.GetProperty("protocol").GetString())
        await writer.WriteLineAsync(ServerHello([]string{"tree"}))
        let request = await ReadLineAsync(reader)
        using let requestDocument = JsonDocument.Parse(request)
        let id = requestDocument.RootElement.GetProperty("id").GetString()
        Assert.True(requestDocument.RootElement.GetProperty("payload").GetProperty("full").GetBoolean())
        await writer.WriteLineAsync(
            JsonSerializer.Serialize(
                CommandAckEnvelope(
                    "response",
                    id,
                    accepted,
                    CommandAckPayload("snapshot", true)
                )
            )
        )
        let result = await cliTask
        Assert.Equal(
            if accepted {
                0
            } else {
                1
            },
            result.ExitCode
        )
        Assert.Contains("\"command\":\"snapshot\"", result.StandardOutput, StringComparison.Ordinal)
    }

    @Fact
    async func ListedWindowIdsSelectSameTitleWindowsInOneProcess() {
        using let directory = TemporaryDirectory.Create()
        let pipeName = "goo-list-${Guid.NewGuid():N}"
        await WriteDescriptorAsync(
            directory.Path,
            pipeName + "-one",
            "goo.devtools/1",
            fileName: "one.json",
            windowId: "window-one"
        )
        await WriteDescriptorAsync(
            directory.Path,
            pipeName,
            "goo.devtools/1",
            fileName: "two.json",
            windowId: "window-two"
        )
        await File.WriteAllTextAsync(Path.Combine(directory.Path, "malformed.json"), "{")
        let listed = await RunCliAsync(directory.Path, "list", "--pid", Environment.ProcessId.ToString(), "--json")
        Assert.Equal(0, listed.ExitCode)
        using let listing = JsonDocument.Parse(listed.StandardOutput)
        let targets = listing.RootElement.GetProperty("targets")
        Assert.Equal(2, targets.GetArrayLength())
        Assert.Contains(
            targets.EnumerateArray(),
            (target JsonElement) -> target.GetProperty("window").GetString() == "window-two"
        )
        using let server = NamedPipeServerStream(
            pipeName,
            PipeDirection.InOut,
            1,
            PipeTransmissionMode.Byte,
            PipeOptions.Asynchronous
        )
        let attached = RunCliAsync(
            directory.Path,
            "snapshot",
            "--pid",
            Environment.ProcessId.ToString(),
            "--window",
            "window-two",
            "--json",
            "--wait",
            "5"
        )
        await server.WaitForConnectionAsync().WaitAsync(TimeSpan.FromSeconds(5))
        using let reader = StreamReader(server, leaveOpen: true)
        using let writer = StreamWriter(server, leaveOpen: true){AutoFlush = true, NewLine = "\n"}
        await ReadLineAsync(reader)
        await writer.WriteLineAsync(ServerHello(windowId: "window-two"))
        using let request = JsonDocument.Parse(await ReadLineAsync(reader))
        await writer.WriteLineAsync(
            JsonSerializer.Serialize(
                OkEnvelope("response", request.RootElement.GetProperty("id").GetString(), true)
            )
        )
        Assert.Equal(0, (await attached).ExitCode)
    }

    @Fact
    async func SnapshotTimesOutWhenEndpointDoesNotSendHello() {
        using let directory = TemporaryDirectory.Create()
        let pipeName = "goo-timeout-${Guid.NewGuid():N}"
        await WriteDescriptorAsync(directory.Path, pipeName, "goo.devtools/1")
        using let server = NamedPipeServerStream(
            pipeName,
            PipeDirection.InOut,
            1,
            PipeTransmissionMode.Byte,
            PipeOptions.Asynchronous
        )
        let attached = RunCliAsync(directory.Path, "snapshot", "--latest", "--wait", "1")
        await server.WaitForConnectionAsync().WaitAsync(TimeSpan.FromSeconds(5))
        let result = await attached.WaitAsync(TimeSpan.FromSeconds(5))
        Assert.NotEqual(0, result.ExitCode)
        Assert.Contains("handshake", result.StandardError)
    }

    @Fact
    async func SnapshotReportsAmbiguousWindowsForPidImmediately() {
        using let directory = TemporaryDirectory.Create()
        let processId = Environment.ProcessId
        await WriteDescriptorAsync(
            directory.Path,
            "goo-test-${Guid.NewGuid():N}-one",
            "goo.devtools/1",
            fileName: "one.json",
            processId: processId
        )
        await WriteDescriptorAsync(
            directory.Path,
            "goo-test-${Guid.NewGuid():N}-two",
            "goo.devtools/1",
            fileName: "two.json",
            processId: processId
        )
        let result = await RunCliAsync(directory.Path, "snapshot", "--pid", processId.ToString(), "--wait", "30")
        Assert.Equal(2, result.ExitCode)
        Assert.Contains("More than one running Goo app matches", result.StandardError, StringComparison.Ordinal)
    }

    @Fact
    async func CaptureEndpointErrorReturnsFailureAndMessage() {
        using let directory = TemporaryDirectory.Create()
        let pipeName = "goo-test-${Guid.NewGuid():N}"
        await WriteDescriptorAsync(directory.Path, pipeName, "goo.devtools/1")
        using let server = NamedPipeServerStream(
            pipeName,
            PipeDirection.InOut,
            1,
            PipeTransmissionMode.Byte,
            PipeOptions.Asynchronous
        )
        let cliTask = RunCliAsync(directory.Path, "capture", "--latest", "--wait", "5")
        await server.WaitForConnectionAsync().WaitAsync(TimeSpan.FromSeconds(5))
        using let reader = StreamReader(server, leaveOpen: true)
        using let writer = StreamWriter(server, leaveOpen: true){AutoFlush = true, NewLine = "\n"}
        await ReadLineAsync(reader)
        await writer.WriteLineAsync(ServerHello())
        let request = await ReadLineAsync(reader)
        using let requestDocument = JsonDocument.Parse(request)
        let id = requestDocument.RootElement.GetProperty("id").GetString()
        await writer.WriteLineAsync(
            JsonSerializer.Serialize(
                ErrorEnvelope("error", id, MessagePayload("capture unavailable"))
            )
        )
        let result = await cliTask
        Assert.Equal(2, result.ExitCode)
        Assert.Contains("capture unavailable", result.StandardError, StringComparison.Ordinal)
    }

    @Fact
    async func CapturePollsPendingAndWritesPng() {
        using let directory = TemporaryDirectory.Create()
        let pipeName = "goo-test-${Guid.NewGuid():N}"
        await WriteDescriptorAsync(directory.Path, pipeName, "goo.devtools/1")
        let outputPath = Path.Combine(directory.Path, "frame.png")
        using let server = NamedPipeServerStream(
            pipeName,
            PipeDirection.InOut,
            1,
            PipeTransmissionMode.Byte,
            PipeOptions.Asynchronous
        )
        let cliTask = RunCliAsync(directory.Path, "capture", "--latest", "--output", outputPath, "--wait", "5")
        await server.WaitForConnectionAsync().WaitAsync(TimeSpan.FromSeconds(5))
        using let reader = StreamReader(server, leaveOpen: true)
        using let writer = StreamWriter(server, leaveOpen: true){AutoFlush = true, NewLine = "\n"}
        await ReadLineAsync(reader)
        await writer.WriteLineAsync(ServerHello())
        let firstRequest = await ReadLineAsync(reader)
        using let firstDocument = JsonDocument.Parse(firstRequest)
        let firstId = firstDocument.RootElement.GetProperty("id").GetString()
        await writer.WriteLineAsync(
            JsonSerializer.Serialize(
                PendingCaptureEnvelope("response", firstId, PendingCapturePayload("capture", true))
            )
        )
        let secondRequest = await ReadLineAsync(reader)
        using let secondDocument = JsonDocument.Parse(secondRequest)
        let secondId = secondDocument.RootElement.GetProperty("id").GetString()
        Assert.NotEqual(firstId, secondId)
        Assert.Equal("capture", secondDocument.RootElement.GetProperty("command").GetString())
        let rgba = Convert.ToBase64String(
            []uint8{uint8(255), uint8(0), uint8(0), uint8(255), uint8(32), uint8(16), uint8(8), uint8(128)}
        )
        await writer.WriteLineAsync(
            JsonSerializer.Serialize(
                CaptureFrameEnvelope(
                    "response",
                    secondId,
                    CaptureFramePayload("capture", false, "rgba8-srgb-premultiplied", 2, 1, 8, rgba)
                )
            )
        )
        let result = await cliTask
        Assert.Equal(0, result.ExitCode)
        let png = await File.ReadAllBytesAsync(outputPath)
        Assert.Equal(
            []uint8{uint8(137), uint8(80), uint8(78), uint8(71), uint8(13), uint8(10), uint8(26), uint8(10)},
            png[.. 8]
        )
        Assert.Equal(2, BinaryPrimitives.ReadInt32BigEndian(png.AsSpan(16, 4)))
        Assert.Equal(1, BinaryPrimitives.ReadInt32BigEndian(png.AsSpan(20, 4)))
        let scanline = ReadPngImageData(png)
        Assert.Equal(0, int32(scanline[0]))
        Assert.Equal(
            []uint8{uint8(255), uint8(0), uint8(0), uint8(255), uint8(64), uint8(32), uint8(16), uint8(128)},
            scanline[1 ..]
        )
    }

    @Fact
    async func CapturePendingHonorsWaitBudgetWithoutWritingImage() {
        using let directory = TemporaryDirectory.Create()
        let pipeName = "goo-test-${Guid.NewGuid():N}"
        await WriteDescriptorAsync(directory.Path, pipeName, "goo.devtools/1")
        let outputPath = Path.Combine(directory.Path, "frame.png")
        using let server = NamedPipeServerStream(
            pipeName,
            PipeDirection.InOut,
            1,
            PipeTransmissionMode.Byte,
            PipeOptions.Asynchronous
        )
        let cliTask = RunCliAsync(directory.Path, "capture", "--latest", "--output", outputPath, "--wait", "1")
        await server.WaitForConnectionAsync().WaitAsync(TimeSpan.FromSeconds(5))
        using let reader = StreamReader(server, leaveOpen: true)
        let writer = StreamWriter(server, leaveOpen: true){AutoFlush = true, NewLine = "\n"}
        var requests = 0
        try {
            await ReadLineAsync(reader)
            await writer.WriteLineAsync(ServerHello())
            while await reader.ReadLineAsync().WaitAsync(TimeSpan.FromSeconds(5)) is {} request {
                using let document = JsonDocument.Parse(request)
                await writer.WriteLineAsync(
                    JsonSerializer.Serialize(
                        PendingCaptureEnvelope(
                            "response",
                            document.RootElement.GetProperty("id").GetString(),
                            PendingCapturePayload("capture", true)
                        )
                    )
                )
                requests++
            }
        } catch (IOException) { } finally {
            try {
                writer.Dispose()
            } catch (IOException) { }
        }
        let result = await cliTask
        Assert.True(requests > 1)
        Assert.Equal(2, result.ExitCode)
        Assert.Contains("wait expired", result.StandardError, StringComparison.Ordinal)
        Assert.False(File.Exists(outputPath))
    }

    @Fact
    func InspectorUsesStandaloneAppOutputAndExpectedAttachArguments() {
        let candidates = InspectorLauncher.Candidates(RepositoryRoot)
        let releaseExecutable = Path.Combine(
            RepositoryRoot,
            "apps",
            "Goo.DevTools",
            "bin",
            "Release",
            "net10.0",
            "Goo.DevTools"
        )
        Assert.Contains(releaseExecutable, candidates)
        using let metadata = JsonDocument.Parse("{}")
        let descriptor = DiscoveryDescriptor(
            "descriptor.json",
            "goo.devtools/1",
            1234,
            "Goo",
            "goo-1234-1",
            "named-pipe",
            nil,
            nil,
            nil,
            metadata.RootElement.Clone()
        )
        let start = InspectorLauncher.CreateStartInfo("Goo.DevTools", descriptor)
        Assert.Equal(Collection[string]{"--pipe", "goo-1234-1", "--pid", "1234"}, start.ArgumentList)
    }

    @Fact
    func WatchInspectorSelectionUsesLatestNewDescriptorInRuntimeDirectory() {
        using let directory = TemporaryDirectory.Create()
        using let metadata = JsonDocument.Parse("{}")
        let launchStartedAt = DateTimeOffset.UtcNow
        let oldPath = Path.Combine(directory.Path, "old.json")
        let newPath = Path.Combine(directory.Path, "new.json")
        let unrelatedPath = Path.Combine(directory.Path, "nested", "unrelated.json")
        let old = DiscoveryDescriptor(
            oldPath,
            "goo.devtools/1",
            1111,
            "old",
            "goo-old",
            "named-pipe",
            nil,
            "Old",
            launchStartedAt.AddMinutes(-1),
            metadata.RootElement.Clone()
        )
        let current = DiscoveryDescriptor(
            newPath,
            "goo.devtools/1",
            2222,
            "current",
            "goo-current",
            "named-pipe",
            nil,
            "Current",
            launchStartedAt.AddMilliseconds(1.0),
            metadata.RootElement.Clone()
        )
        let unrelated = DiscoveryDescriptor(
            unrelatedPath,
            "goo.devtools/1",
            3333,
            "unrelated",
            "goo-unrelated",
            "named-pipe",
            nil,
            "Unrelated",
            launchStartedAt.AddMinutes(1.0),
            metadata.RootElement.Clone()
        )
        let selected = CliApplication.SelectInspectorDescriptor(
            []DiscoveryDescriptor{old, current, unrelated},
            9999,
            true,
            directory.Path,
            HashSet[string]([]string{oldPath}, StringComparer.OrdinalIgnoreCase),
            launchStartedAt
        )
        Assert.NotNull(selected)
        Assert.Equal("goo-current", selected!!.Pipe)
        Assert.NotEqual(9999, selected!!.ProcessId)
    }

    @Fact
    async func NetworkTransportIsRejectedByLocalOnlyClient() {
        using let directory = TemporaryDirectory.Create()
        let descriptor = EndpointDescriptor(
            Environment.ProcessId,
            "goo-runtime-test",
            "goo.devtools/1",
            1,
            "network",
            "127.0.0.1:43999",
            DateTimeOffset.UtcNow.ToString("O"),
            []DescriptorWindow{DescriptorWindow("window-1", "Runtime window")}
        )
        await File.WriteAllTextAsync(
            Path.Combine(directory.Path, "goo-test.json"),
            JsonSerializer.Serialize(descriptor)
        )
        let result = await RunCliAsync(directory.Path, "snapshot", "--latest", "--wait", "0.1")
        Assert.Equal(2, result.ExitCode)
        Assert.Contains("unsupported transport", result.StandardError, StringComparison.OrdinalIgnoreCase)
    }

    @Fact
    async func DotnetWatchOutputReportsRestartRequiredEdits() {
        if OperatingSystem.IsWindows() {
            return
        }
        using let directory = TemporaryDirectory.Create()
        let result = await RunCliAsync(
            directory.Path,
            "dev",
            "--no-watch",
            "--",
            "/bin/sh",
            "-c",
            "printf 'hot reload requires restart\\n'"
        )
        Assert.Equal(0, result.ExitCode)
        Assert.Contains("hot reload requires restart", result.StandardError, StringComparison.OrdinalIgnoreCase)
    }

    @Fact
    async func DevRejectsLauncherOptionsBeforeSpawnAndPreservesTrailingArguments() {
        if !OperatingSystem.IsLinux() {
            return
        }
        using let directory = TemporaryDirectory.Create()
        let marker = Path.Combine(directory.Path, "started")
        let child = Path.Combine(directory.Path, "child.sh")
        await File.WriteAllTextAsync(child, (`#!/bin/sh
printf 'input=%s\n' "$GOO_DEVTOOLS_INPUT"
printf 'environment=%s,%s\n' "$FIRST" "$SECOND"
printf 'arg=%s\n' "$@"
touch ` + "$marker" + `
`))
        File.SetUnixFileMode(child, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute)
        let environment = Dictionary[string, string]{
            ["GOO_DEVTOOLS_DIR"] = directory.Path,
            ["GOO_DEVTOOLS_INPUT"] = "1"
        }
        for invalid in[]string{
            "--input=false",
            "--unknown",
            "--wait=NaN",
            "--wait=Infinity",
            "--watch",
            "--configuration Release",
            "--framework net10.0",
            "--auto-restart --no-watch",
            "--auto-restart --no-auto-restart"
        } {
            let options = invalid.Split(' ')
            let rejected = await RunProcessAsync(
                "dotnet",
                []string{
                    Path.Combine(AppContext.BaseDirectory, "Goo.DevTools.Cli.dll"),
                    "dev",
                    ...options,
                    "--",
                    child
                },
                environment
            )
            Assert.NotEqual(0, rejected.ExitCode)
            Assert.False(File.Exists(marker))
        }
        let forwarded = await RunProcessAsync(
            "dotnet",
            []string{
                Path.Combine(AppContext.BaseDirectory, "Goo.DevTools.Cli.dll"),
                "dev",
                "--no-watch",
                "--env",
                "FIRST=one",
                "--env",
                "SECOND=two",
                "--",
                child,
                "--input=false",
                "--unknown=child"
            },
            environment
        )
        Assert.Equal(0, forwarded.ExitCode)
        Assert.Contains("arg=--input=false", forwarded.StandardOutput, StringComparison.Ordinal)
        Assert.Contains("arg=--unknown=child", forwarded.StandardOutput, StringComparison.Ordinal)
        Assert.Contains("environment=one,two", forwarded.StandardOutput, StringComparison.Ordinal)
    }

    @Fact
    async func DevAutoRestartsWatchedProcessOnGshr1001() {
        if !OperatingSystem.IsLinux() {
            return
        }
        using let directory = TemporaryDirectory.Create()
        let counter = Path.Combine(directory.Path, "runs")
        let child = Path.Combine(directory.Path, "rude-child.sh")
        await File.WriteAllTextAsync(child, (`#!/bin/sh
count=0
if [ -f ` + "$counter" + ` ]; then
  count=$(cat ` + "$counter" + `)
fi
count=$((count + 1))
echo "$count" > ` + "$counter" + `
if [ "$count" -eq 1 ]; then
  echo "G# hot reload: GSHR1001: metadata shape changed (Field rows 1 -> 2)."
  sleep 30
fi
exit 0
`))
        File.SetUnixFileMode(child, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute)
        let result = await RunCliAsync(directory.Path, "dev", "--auto-restart", "--", child)
        Assert.Equal(0, result.ExitCode)
        Assert.Equal("2", (await File.ReadAllTextAsync(counter)).Trim())
        Assert.Contains("[goo] restarting watched process...", result.StandardError, StringComparison.Ordinal)
    }

    @Fact
    async func DevSignalCancellationStopsOnlyItsOwnedProcessTree() {
        if !OperatingSystem.IsLinux() {
            return
        }
        using let directory = TemporaryDirectory.Create()
        let identities = Path.Combine(directory.Path, "owned")
        let script = Path.Combine(directory.Path, "owned.sh")
        await File.WriteAllTextAsync(script, (`#!/bin/sh
trap '' TERM INT
sleep 120 &
echo "$$ $!" > ` + "$identities" + `
wait
`))
        File.SetUnixFileMode(script, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute)
        using let sentinel = Process.Start("sleep", "120") ??
            throw InvalidOperationException("Could not start sentinel.")
        let startInfo = ProcessStartInfo{
            FileName: "dotnet",
            WorkingDirectory: RepositoryRoot,
            UseShellExecute: false,
            RedirectStandardOutput: true,
            RedirectStandardError: true,
            CreateNoWindow: true
        }
        for argument in[]string{
            Path.Combine(AppContext.BaseDirectory, "Goo.DevTools.Cli.dll"),
            "dev",
            "--no-watch",
            "--project",
            directory.Path,
            "--",
            script
        } {
            startInfo.ArgumentList.Add(argument)
        }
        using let launcher = Process.Start(startInfo) ?? throw InvalidOperationException("Could not start Goo CLI.")
        let output = launcher.StandardOutput.ReadToEndAsync()
        let error = launcher.StandardError.ReadToEndAsync()
        try {
            await WaitForAsync(() -> File.Exists(identities), TimeSpan.FromSeconds(10))
            let owned = (await File.ReadAllTextAsync(identities))
                .Split(' ', StringSplitOptions.RemoveEmptyEntries)
                .Select(int32.Parse)
                .ToArray()
            Assert.All(owned, (processId int32) -> Assert.True(IsRunning(processId)))
            let signal = Process.Start("/bin/kill", "-TERM ${launcher.Id}") ??
                throw InvalidOperationException("Could not signal Goo CLI.")
            await signal.WaitForExitAsync()
            await launcher.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(10))
            await WaitForAsync(() -> owned.All((processId int32) -> !IsRunning(processId)), TimeSpan.FromSeconds(3))
            Assert.False(sentinel.HasExited)
            Assert.Equal(130, launcher.ExitCode)
        } finally {
            if !launcher.HasExited {
                launcher.Kill(true)
            }
            if !sentinel.HasExited {
                sentinel.Kill()
            }
            await Task.WhenAll(output, error)
        }
    }

    private data class ProcessResult(ExitCode int32, StandardOutput string, StandardError string) : IEquatable[
        ProcessResult
    ] { }

    private class TemporaryDirectory : IDisposable {
        private init(path string) {
            Path = path
        }

        prop Path string {
            get;
        }

        func Dispose() {
            if Directory.Exists(Path) {
                Directory.Delete(Path, true)
            }
        }

        shared {
            func Create(prefix string = "goo-devtools-tests-") TemporaryDirectory {
                let path = Path.Combine(Path.GetTempPath(), "$prefix${Guid.NewGuid():N}")
                Directory.CreateDirectory(path)
                return TemporaryDirectory(path)
            }
        }
    }

    shared {
        private prop RepositoryRoot string {
            get {
                var directory DirectoryInfo? = DirectoryInfo(AppContext.BaseDirectory)
                while directory != nil {
                    if File.Exists(Path.Combine(directory.FullName, "LICENSE")) && Path.Exists(
                        Path.Combine(directory.FullName, ".git")
                    ) {
                        return directory.FullName
                    }
                    directory = directory.Parent
                }
                throw InvalidOperationException("Could not locate the repository root.")
            }
        }

        private async func WriteDescriptorAsync(
            directory string,
            pipeName string,
            protocol string,
            transport string = "named-pipe",
            fileName string? = nil,
            processId int32? = nil,
            windowId string = "window-1"
        ) {
            let descriptor = EndpointDescriptor(
                processId ?? Environment.ProcessId,
                "goo-runtime-test",
                protocol,
                1,
                transport,
                pipeName,
                DateTimeOffset.UtcNow.ToString("O"),
                []DescriptorWindow{DescriptorWindow(windowId, "Runtime window")}
            )
            await File.WriteAllTextAsync(
                Path.Combine(directory, fileName ?? "goo-test.json"),
                JsonSerializer.Serialize(descriptor)
            )
        }

        private func ServerHello(
            capabilities[]?string = nil,
            processId int32? = nil,
            windowId string = "window-1",
            overrideProperties[]?string = nil
        ) string -> JsonSerializer
            .Serialize(
            HelloEnvelope(
                "hello",
                "goo.devtools/1",
                processId ?? Environment.ProcessId,
                windowId,
                "test-session",
                capabilities ?? System.Array.Empty[string](),
                overrideProperties
            )
        )

        private async func ReadLineAsync(reader StreamReader) string ->
            await reader.ReadLineAsync().WaitAsync(TimeSpan.FromSeconds(5)) ??
                throw InvalidOperationException("The protocol server closed before returning a line.")

        private func IsRunning(processId int32) bool {
            let path = "/proc/$processId/stat"
            if !File.Exists(path) {
                return false
            }
            let value = File.ReadAllText(path)
            let separator = value.IndexOf(") ", StringComparison.Ordinal)
            return separator >= 0 && value[separator + 2] != 'Z'
        }

        private async func WaitForAsync(condition() -> bool, timeout TimeSpan) {
            let started = Stopwatch.GetTimestamp()
            while !condition() {
                if Stopwatch.GetElapsedTime(started) >= timeout {
                    throw TimeoutException("The expected process state did not arrive.")
                }
                await Task.Delay(25)
            }
        }

        private func ReadPngImageData(png[]uint8)[]uint8 {
            using let compressed = MemoryStream()
            var offset = 8
            while offset < png.Length {
                let length = checked(int32(BinaryPrimitives.ReadUInt32BigEndian(png.AsSpan(offset, 4))))
                let type = Encoding.ASCII.GetString(png, offset + 4, 4)
                if type == "IDAT" {
                    compressed.Write(png, offset + 8, length)
                }
                offset = checked(offset + 12 + length)
                if type == "IEND" {
                    break
                }
            }
            compressed.Position = 0
            using let zlib = ZLibStream(compressed, CompressionMode.Decompress)
            using let pixels = MemoryStream()
            zlib.CopyTo(pixels)
            return pixels.ToArray()
        }

        private async func RunCliAsync(descriptorDirectory string, arguments ...string) ProcessResult ->
            await RunProcessAsync(
                "dotnet",
                []string{Path.Combine(AppContext.BaseDirectory, "Goo.DevTools.Cli.dll"), ...arguments},
                Dictionary[string, string]{["GOO_DEVTOOLS_DIR"] = descriptorDirectory}
            )

        private async func RunProcessAsync(fileName string, arguments ...string) ProcessResult ->
            await RunProcessAsync(fileName, arguments, nil)

        private async func RunProcessAsync(
            fileName string,
            arguments IReadOnlyList[string],
            environment IReadOnlyDictionary[string, string]?
        ) ProcessResult {
            let startInfo = ProcessStartInfo{
                FileName: fileName,
                WorkingDirectory: RepositoryRoot,
                UseShellExecute: false,
                RedirectStandardOutput: true,
                RedirectStandardError: true,
                CreateNoWindow: true
            }
            for argument in arguments {
                startInfo.ArgumentList.Add(argument)
            }
            if environment != nil {
                for pair in environment {
                    startInfo.Environment[pair.Key] = pair.Value
                }
            }
            using let process = Process.Start(startInfo) ??
                throw InvalidOperationException("Could not start $fileName.")
            let outputTask = process.StandardOutput.ReadToEndAsync()
            let errorTask = process.StandardError.ReadToEndAsync()
            await process.WaitForExitAsync().WaitAsync(TimeSpan.FromMinutes(2))
            return ProcessResult(process.ExitCode, await outputTask, await errorTask)
        }
    }
}

internal data class InputAckPayload(applied bool, $sequence int32) { }

internal data class ErrorDetail(code string, message string) { }

internal data class InputErrorEnvelope(
    type string,
    id string?,
    ok bool,
    payload InputAckPayload,
    error ErrorDetail
) { }

internal data class InputOkEnvelope(
    type string,
    id string?,
    ok bool,
    payload InputAckPayload
) { }

internal data class DescriptorWindow(id string, title string) { }

internal data class EndpointDescriptor(
    pid int32,
    process string,
    protocol string,
    version int32,
    transport string,
    pipe string,
    createdUtc string,
    windows[]DescriptorWindow
) { }

internal data class CommandAckPayload(command string, ok bool) { }

internal data class CommandAckEnvelope(
    type string,
    id string?,
    ok bool,
    payload CommandAckPayload
) { }

internal data class OkEnvelope(type string, id string?, ok bool) { }

internal data class MessagePayload(message string) { }

internal data class ErrorEnvelope(
    type string,
    id string?,
    payload MessagePayload
) { }

internal data class PendingCapturePayload(command string, pending bool) { }

internal data class PendingCaptureEnvelope(
    type string,
    id string?,
    payload PendingCapturePayload
) { }

internal data class CaptureFramePayload(
    command string,
    pending bool,
    format string,
    width int32,
    height int32,
    stride int32,
    rgbaBase64 string
) { }

internal data class CaptureFrameEnvelope(
    type string,
    id string?,
    payload CaptureFramePayload
) { }

internal data class HelloEnvelope(
    type string,
    protocol string,
    pid int32,
    windowId string,
    sessionId string,
    capabilities[]string,
    runtimeOverrideProperties[]?string
) { }
