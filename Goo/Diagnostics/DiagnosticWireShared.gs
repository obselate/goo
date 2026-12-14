package Goo

import System
import System.Buffers
import System.IO
import System.IO.Pipes
import System.Net.Sockets
import System.Text
import System.Text.Json
import System.Threading
import System.Threading.Tasks

internal class DiagnosticJson {
  shared {
    internal func Escape(value string?) string ->
      if value == nil { "" } else { JsonEncodedText.Encode(value).ToString() }

    internal func Quote(value string?) string ->
      if value == nil { "null" } else { "\"" + JsonEncodedText.Encode(value).ToString() + "\"" }

    internal func Write(write Action[Utf8JsonWriter]) string {
      let buffer = ArrayBufferWriter[uint8](256)
      using let writer = Utf8JsonWriter(buffer)
      write(writer)
      writer.Flush()
      return Encoding.UTF8.GetString(buffer.WrittenSpan)
    }
  }
}

internal class DiagnosticClientTransport {
  shared {
    internal func NormalizePipeName(pipe string) string {
      const prefix = "\\\\.\\pipe\\"
      return if pipe.StartsWith(prefix, StringComparison.OrdinalIgnoreCase) {
        pipe[prefix.Length ..]
      } else {
        pipe
      }
    }

    internal async func ConnectStreamAsync(
      pipe string,
      transport string,
      timeout TimeSpan,
      cancellationToken CancellationToken
    ) Task[Stream] {
      using let timeoutSource = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken)
      timeoutSource.CancelAfter(timeout)
      let token = timeoutSource.Token
      let isUnix = transport.Equals("unix", StringComparison.OrdinalIgnoreCase)
        || transport.Equals("unix-domain", StringComparison.OrdinalIgnoreCase)
        || pipe.StartsWith("/", StringComparison.Ordinal)
      if isUnix {
        if OperatingSystem.IsWindows() {
          throw NotSupportedException("Endpoint '$pipe' is a Unix socket, but this host is Windows.")
        }
        let socket = Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified)
        try {
          await socket.ConnectAsync(UnixDomainSocketEndPoint(pipe), token)
          return NetworkStream(socket, ownsSocket: true)
        } catch {
          socket.Dispose()
          rethrow
        }
      }
      let isNamedPipe = transport.Equals("named-pipe", StringComparison.OrdinalIgnoreCase)
        || transport.Equals("namedPipe", StringComparison.OrdinalIgnoreCase)
        || transport.Equals("pipe", StringComparison.OrdinalIgnoreCase)
        || string.IsNullOrWhiteSpace(transport)
      if isNamedPipe {
        if !OperatingSystem.IsWindows() && pipe.StartsWith("\\\\", StringComparison.Ordinal) {
          throw NotSupportedException("Named pipe '$pipe' uses a Windows endpoint, but this host is not Windows.")
        }
        let stream = NamedPipeClientStream(
          ".",
          NormalizePipeName(pipe),
          PipeDirection.InOut,
          PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly
        )
        try {
          await stream.ConnectAsync(token)
          return stream
        } catch {
          stream.Dispose()
          rethrow
        }
      }
      throw NotSupportedException(
        "Endpoint '$pipe' uses unsupported transport '$transport'. Goo DevTools accepts local named pipes and Unix sockets."
      )
    }
  }
}
