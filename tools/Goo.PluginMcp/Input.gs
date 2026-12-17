package Goo.PluginMcp

import System
import System.Collections.Generic
import System.Globalization
import System.IO
import System.IO.Pipes
import System.Linq
import System.Net.Sockets
import System.Text
import System.Text.Encodings.Web
import System.Text.Json
import System.Text.Json.Nodes
import System.Threading

partial class GooServer {
    let GestureGate object = System.Object()
    let Gestures Dictionary[string, string] = Dictionary[string, string]()
    let InputLocks Dictionary[string, object] = Dictionary[string, object]()

    func Input(a JsonObject) JsonObject {
        let event_ = S(a, "event")
        Require(a["target"] == nil || a["node_id"] == nil, "Use target or node_id, not both")
        Require(
            []string{"click", "pointer.move", "pointer.down", "pointer.up", "wheel"}.Contains(event_) ||
                a["target"] == nil &&
                a["node_id"] == nil,
            "target and node_id apply only to pointer and wheel events"
        )
        let key = string.Join("\0", TargetArgs(a).Where(x -> !x.StartsWith("--wait=", StringComparison.Ordinal)))
        var gate object
        lock GestureGate {
            if !InputLocks.TryGetValue(key, out gate) {
                gate = System.Object()
                InputLocks[key] = gate
            }
        }
        lock gate {
            var gesture string? = nil
            var createdGesture = false
            lock GestureGate {
                Gestures.TryGetValue(key, out gesture)
                if gesture == nil && (event_ == "pointer.down" || event_ == "key.down") {
                    gesture = Guid.NewGuid().ToString("N")
                    Gestures[key] = gesture
                    createdGesture = true
                }
            }
            let arguments = List[string](){"input", event_, "--json"}
            arguments.AddRange(TargetArgs(a))
            if gesture != nil {
                arguments.Add("--gesture=" + gesture)
            }
            for item in a {
                let name = item.Key
                if item.Value == nil ||
                    []string{"pid", "event", "window", "project", "pipe", "app", "latest", "wait"}.Contains(name) {
                    continue
                }
                if item.Value.GetValueKind() == JsonValueKind.True || item.Value.GetValueKind() == JsonValueKind.False {
                    if B(a, name) {
                        arguments.Add("--" + name)
                    }
                } else {
                    let option = name.Replace('_', '-')
                    let value = if item.Value.GetValueKind() == JsonValueKind.String {
                        item.Value.GetValue[string]()
                    } else {
                        item.Value.ToJsonString()
                    }
                    arguments.Add("--" + option + "=" + value)
                }
            }
            var result JsonObject
            try {
                result = ReadResponse(
                    Run(arguments, a["wait"]!!.GetValue[double]() + 15, uncertain: true, phase: "input"),
                    "input"
                ).Item1
            } catch (error GooFailure) {
                if error.Message.Contains("gesture-owned") || error.Message.Contains("gesture-expired") ||
                    createdGesture &&
                    !B(error.Detail, "mayHaveApplied") {
                    lock GestureGate {
                        Gestures.Remove(key)
                    }
                }
                rethrow
            }
            let payload = result["payload"]?.AsObject() ?? JsonObject()
            Require(
                B(payload, "applied"),
                "Input was not acknowledged as applied. Inspect state before another action."
            )
            lock GestureGate {
                if B(payload, "gestureActive") && S(payload, "gestureId") != "" {
                    Gestures[key] = S(payload, "gestureId")
                } else {
                    Gestures.Remove(key)
                }
            }
            result["gestureLease"] = JsonObject(){
                ["supported"] = payload.ContainsKey("gestureActive"),
                ["leaseMs"] = payload["leaseMs"]?.DeepClone() ?? JsonValue.Create(0)
            }
            return result
        }
    }

    func Mutation(
        a JsonObject,
        command string,
        payload JsonObject,
        capabilities List[string],
        property string = ""
    ) JsonObject {
        let status = CliPreflight()
        if !B(status, "compatible") {
            throw GooFailure(
                Failure(
                    "cli-incompatible",
                    status["issues"]!![0]!!.GetValue[string](),
                    "preflight",
                    action: status["actions"]!![0]!!.GetValue[string](),
                    context: JsonObject(){["cliVersion"] = status["version"]?.DeepClone()}
                )
            )
        }
        let body = RequestJson(payload)
        Require(body.Length <= 65536, "Request exceeds the endpoint request limit")
        let listed = ListTargets(a)
        let targets = listed["targets"]?.AsArray()
        if targets == nil || targets.Count == 0 {
            throw GooFailure(Failure("target-not-found", "No live Goo DevTools endpoint matched the target selector.", "discovery"))
        }
        if targets.Count > 1 && !B(a, "latest") {
            throw GooFailure(Failure("ambiguous-target", "More than one running Goo app matches. Use window, pipe, or latest=true.", "discovery"))
        }
        let target = (if B(a, "latest") { targets.Last()!! } else { targets[0]!! }).AsObject()
        let timeoutSeconds = a["wait"]!!.GetValue[double]() + 15.0
        using let cancellation = CancellationTokenSource(TimeSpan.FromSeconds(Math.Max(1.0, timeoutSeconds)))
        let token = cancellation.Token
        let pipe = S(target, "pipe")
        let transport = S(target, "transport")
        using let stream = ConnectEndpoint(pipe, transport, token)
        using let reader = StreamReader(stream, UTF8Encoding(false), false, 16 * 1024, true)
        using let writer = StreamWriter(stream, UTF8Encoding(false), 16 * 1024, true){AutoFlush = true, NewLine = "\n"}
        let clientHello = JsonObject(){
            ["type"] = "hello",
            ["protocol"] = "goo.devtools/1",
            ["client"] = "goo-mcp",
            ["version"] = Version,
            ["capabilities"] = Strings([]string{
                "tree", "properties", "layout", "events", "logs", "accessibility", "capture", "source-navigation", "hot-reload"
            })
        }
        var helloLine string?
        try {
            writer.WriteLineAsync(clientHello.ToJsonString()).WaitAsync(token).GetAwaiter().GetResult()
            helloLine = reader.ReadLineAsync(token).AsTask().GetAwaiter().GetResult()
        } catch (OperationCanceledException) {
            throw GooTimeout(Failure("timeout", "Timed out waiting for the Goo endpoint handshake.", "handshake", false))
        } catch (error Exception) when error is IOException || error is SocketException {
            throw GooFailure(Failure("io-error", "The Goo endpoint failed during handshake: ${error.Message}", "handshake"))
        }
        if helloLine == nil {
            throw GooFailure(Failure("handshake-failed", "The Goo endpoint closed before completing its protocol handshake.", "handshake"))
        }
        var hello JsonObject
        try {
            hello = JsonNode.Parse(helloLine)!!.AsObject()
        } catch (error Exception) when error is JsonException || error is InvalidOperationException {
            throw GooFailure(Failure("handshake-failed", "The Goo endpoint returned an invalid handshake.", "handshake"))
        }
        if !string.Equals(S(hello, "protocol"), "goo.devtools/1", StringComparison.OrdinalIgnoreCase) {
            throw GooFailure(Failure("handshake-failed", "The Goo endpoint did not confirm protocol goo.devtools/1.", "handshake"))
        }
        let expectedPid = I(target, "pid")
        let expectedWindow = S(target, "window")
        if (expectedPid > 0 && I(hello, "pid") != expectedPid) ||
            (expectedWindow != "" && !string.Equals(S(hello, "windowId"), expectedWindow, StringComparison.Ordinal)) {
            throw GooFailure(Failure("handshake-failed", "The Goo endpoint did not confirm descriptor PID/window identity.", "handshake"))
        }
        let advertised = hello["capabilities"]
        if !StringList(advertised) {
            throw GooFailure(
                Failure(
                    "unsupported-capability",
                    "The endpoint did not provide a valid capability list. No request was sent.",
                    "handshake",
                    context: JsonObject(){["runtime"] = RuntimeStatus(hello)}
                )
            )
        }
        let missing = capabilities
            .Where(cap -> !Has(advertised, cap))
            .Distinct(StringComparer.Ordinal)
            .ToArray()
        if missing.Length != 0 {
            throw GooFailure(
                Failure(
                    "unsupported-capability",
                    "The endpoint does not advertise required capability: ${string.Join(", ", missing)}. No request was sent.",
                    "handshake",
                    context: JsonObject(){["runtime"] = RuntimeStatus(hello)}
                )
            )
        }
        if property != "" {
            if !Has(advertised, "runtime-overrides.describe") {
                throw GooFailure(
                    Failure(
                        "unsupported-capability",
                        "The endpoint does not advertise required capability: runtime-overrides.describe. No request was sent.",
                        "handshake",
                        context: JsonObject(){["runtime"] = RuntimeStatus(hello)}
                    )
                )
            }
            let overrideProps = hello["runtimeOverrideProperties"]
            if !StringList(overrideProps) {
                throw GooFailure(
                    Failure(
                        "unsupported-property",
                        "The endpoint does not provide a valid runtime override property list. No request was sent.",
                        "handshake",
                        context: JsonObject(){["runtime"] = RuntimeStatus(hello)}
                    )
                )
            }
            if !overrideProps!!.AsArray().Any(x -> string.Equals(x?.GetValue[string](), property, StringComparison.OrdinalIgnoreCase)) {
                throw GooFailure(
                    Failure(
                        "unsupported-property",
                        "The endpoint does not advertise runtime override property '$property'. No request was sent.",
                        "handshake",
                        context: JsonObject(){["runtime"] = RuntimeStatus(hello)}
                    )
                )
            }
        }
        let requestId = Guid.NewGuid().ToString("N")
        let envelope = JsonObject(){
            ["type"] = "request",
            ["id"] = requestId,
            ["command"] = command,
            ["payload"] = JsonNode.Parse(body)
        }
        var responseLine string? = nil
        try {
            writer.WriteLineAsync(envelope.ToJsonString()).WaitAsync(token).GetAwaiter().GetResult()
            while true {
                let line = reader.ReadLineAsync(token).AsTask().GetAwaiter().GetResult()
                if line == nil {
                    break
                }
                try {
                    let parsed = JsonNode.Parse(line) as JsonObject
                    if parsed != nil && string.Equals(S(parsed, "id"), requestId, StringComparison.Ordinal) {
                        responseLine = line
                        break
                    }
                } catch (JsonException) { }
            }
        } catch (OperationCanceledException) {
            throw GooTimeout(
                Failure(
                    "cli-timeout",
                    "The endpoint did not acknowledge the $command request. The action may already have applied. Inspect state before another action and do not automatically retry it.",
                    command,
                    uncertain: true,
                    context: JsonObject(){["runtime"] = RuntimeStatus(hello)}
                )
            )
        } catch (error Exception) when error is IOException || error is SocketException {
            throw GooFailure(
                Failure(
                    "request-unconfirmed",
                    "The endpoint failed before acknowledging the $command request. It may already have applied. Inspect state before another action.",
                    command,
                    uncertain: true,
                    context: JsonObject(){["runtime"] = RuntimeStatus(hello)}
                )
            )
        }
        if responseLine == nil {
            throw GooFailure(
                Failure(
                    "request-unconfirmed",
                    "The endpoint closed without acknowledging the $command request. It may already have applied. Inspect state before another action.",
                    command,
                    uncertain: true,
                    context: JsonObject(){["runtime"] = RuntimeStatus(hello)}
                )
            )
        }
        return ReadResponse(helloLine + "\n" + responseLine, command).Item1
    }

    func Inspect(a JsonObject) JsonObject {
        let action = S(a, "action")
        let selector = []string{"target", "node_id", "x", "y"}.Any(x -> a[x] != nil)
        if action != "select" {
            Require(!selector, "Inspection selectors apply only to select")
            return Mutation(a, "inspect." + action, JsonObject(), List[string](){"inspect." + action})
        }
        var payload JsonObject
        var required List[string]
        if a["target"] != nil || a["node_id"] != nil {
            Require(a["x"] == nil && a["y"] == nil, "Use target, node_id, or x/y, not a mixture")
            let selected = MutationTarget(a)
            payload = selected.Item1
            required = selected.Item2
        } else {
            Require(a["x"] != nil && a["y"] != nil, "select requires target, node_id, or both x and y")
            Require(
                double.IsFinite(a["x"]!!.GetValue[double]()) && double.IsFinite(a["y"]!!.GetValue[double]()),
                "x and y must be finite"
            )
            payload = JsonObject(){["x"] = a["x"]?.DeepClone(), ["y"] = a["y"]?.DeepClone()}
            required = List[string]()
        }
        required.Insert(0, "inspect.select")
        return Mutation(a, "inspect.select", payload, required)
    }

    func Style(a JsonObject, reset bool) JsonObject {
        let property = S(a, "property")
        Require(!reset || a["property"] == nil || !string.IsNullOrWhiteSpace(property), "property must not be empty")
        Require(
            reset || !string.IsNullOrWhiteSpace(property) && !string.IsNullOrWhiteSpace(S(a, "value")),
            "property and value must not be empty"
        )
        let (payload, required) = MutationTarget(a)
        if !reset || a["property"] != nil {
            payload["property"] = property
        }
        if !reset {
            payload["value"] = S(a, "value")
        }
        required.Insert(0, "runtime-overrides.describe")
        required.Insert(0, "runtime-overrides")
        return Mutation(
            a,
            if reset {
                "property.reset"
            } else {
                "property.override"
            },
            payload,
            required,
            property
        )
    }

    private func ConnectEndpoint(pipe string, transport string, token CancellationToken) Stream {
        try {
            if transport.Equals("unix", StringComparison.OrdinalIgnoreCase) ||
                transport.Equals("unix-domain", StringComparison.OrdinalIgnoreCase) ||
                pipe.StartsWith("/", StringComparison.Ordinal) {
                let socket = Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified)
                try {
                    socket.ConnectAsync(UnixDomainSocketEndPoint(pipe), token).AsTask().GetAwaiter().GetResult()
                    return NetworkStream(socket, ownsSocket: true)
                } catch {
                    socket.Dispose()
                    rethrow
                }
            }
            var pipeName = pipe
            const prefix = "\\\\.\\pipe\\"
            if pipeName.StartsWith(prefix, StringComparison.OrdinalIgnoreCase) {
                pipeName = pipeName[prefix.Length ..]
            }
            let namedPipe = NamedPipeClientStream(
                ".",
                pipeName,
                PipeDirection.InOut,
                PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly
            )
            try {
                namedPipe.ConnectAsync(token).GetAwaiter().GetResult()
                return namedPipe
            } catch {
                namedPipe.Dispose()
                rethrow
            }
        } catch (OperationCanceledException) {
            throw GooTimeout(Failure("cli-timeout", "Timed out connecting to Goo endpoint.", "handshake", false))
        } catch (error Exception) when error is IOException || error is SocketException {
            throw GooFailure(Failure("io-error", "Could not connect to Goo endpoint '$pipe': ${error.Message}", "handshake"))
        }
    }

    shared {
        private let RequestJsonOptions JsonSerializerOptions = JsonSerializerOptions(){
            Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping
        }

        func RequestJson(payload JsonObject) string {
            let json = payload.ToJsonString(RequestJsonOptions)
            let result = StringBuilder(json.Length)
            for character in json {
                if character >= '\u007f' {
                    result.Append("\\u").Append(int32(character).ToString("x4", CultureInfo.InvariantCulture))
                } else {
                    result.Append(character)
                }
            }
            return result.ToString()
        }

        func MutationTarget(a JsonObject)(JsonObject, List[string]) {
            Require((a["target"] == nil) != (a["node_id"] == nil), "Provide exactly one of target or node_id")
            if a["target"] != nil {
                let target = S(a, "target")
                Require(target.Length > 0 && target.Length <= 128, "target must contain 1-128 characters")
                return (JsonObject(){["target"] = target}, List[string](){"target.handles"})
            }
            Require(I(a, "node_id") > 0, "node_id must be positive")
            return (JsonObject(){["nodeId"] = I(a, "node_id")}, List[string]())
        }
    }
}
