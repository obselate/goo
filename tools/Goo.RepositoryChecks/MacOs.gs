import System
import System.Collections.Generic
import System.IO
import System.Linq
import System.Text
import System.Text.Json.Nodes

internal shared partial class Checks {
    private class MachoMetadata {
        internal let Dependencies HashSet[string] = HashSet[string](StringComparer.Ordinal)
        internal let Rpaths HashSet[string] = HashSet[string](StringComparer.Ordinal)
        internal var InstallName string? = nil
        internal var Minimum uint32? = nil
    }

    private func UInt32(bytes[]byte, offset int32) uint32 {
        Require(offset >= 0 && offset <= bytes.Length - 4, "native payload has truncated metadata")
        return System.Buffers.Binary.BinaryPrimitives.ReadUInt32LittleEndian(bytes.AsSpan(offset, 4))
    }

    private func MachoString(bytes[]byte, command int32, size int32, offset int32) string {
        Require(offset >= 8 && offset < size, "Mach-O load command has an invalid string offset")
        let start = command + offset
        let end = Array.IndexOf[byte](bytes, 0, start, size - offset)
        Require(end >= 0, "Mach-O load command has an unterminated string")
        return UTF8Encoding(false, true).GetString(bytes, start, end - start)
    }

    private func ParseMacho(bytes[]byte) MachoMetadata {
        Require(bytes.Length >= 32, "native payload has a truncated Mach-O header")
        Require(
            UInt32(bytes, 0) == uint32(0xFEEDFACF) && UInt32(bytes, 4) == uint32(0x0100000C) && UInt32(bytes, 12) == 6,
            "native payload is not a thin arm64 Mach-O dylib"
        )
        let count = UInt32(bytes, 16)
        let commandBytes = UInt32(bytes, 20)
        Require(commandBytes <= uint32(bytes.Length - 32), "native payload has a truncated Mach-O load-command table")
        let end = 32 + int32(commandBytes)
        var position = 32
        let result = MachoMetadata()
        var index uint32 = 0
        while index < count {
            Require(position <= end - 8, "native payload has a truncated Mach-O load command")
            let command = UInt32(bytes, position) & 0x7FFFFFFF
            let commandSize = UInt32(bytes, position + 4)
            Require(
                commandSize >= 8 && commandSize <= uint32(end - position),
                "native payload has an invalid Mach-O load command"
            )
            let size = int32(commandSize)
            if command == 0x0C ||
                command == 0x0D ||
                command == 0x18 ||
                command == 0x1F ||
                command == 0x20 ||
                command == 0x23 {
                Require(size >= 24, "native payload has a truncated Mach-O dylib command")
                let name = MachoString(bytes, position, size, int32(UInt32(bytes, position + 8)))
                if command == 0x0D {
                    Require(result.InstallName == nil, "native payload has multiple Mach-O install names")
                    result.InstallName = name
                } else {
                    result.Dependencies.Add(name)
                }
            } else if command == 0x1C {
                Require(size >= 12, "native payload has a truncated Mach-O rpath command")
                result.Rpaths.Add(MachoString(bytes, position, size, int32(UInt32(bytes, position + 8))))
            } else if command == 0x32 || command == 0x24 {
                Require(
                    size >= (
                        if command == 0x32 {
                            24
                        } else {
                            16
                        }
                    ),
                    "native payload has a truncated minimum macOS command"
                )
                if command == 0x32 {
                    Require(UInt32(bytes, position + 8) == 1, "native payload does not target macOS")
                }
                let value = UInt32(
                    bytes,
                    position +
                        (
                        if command == 0x32 {
                            12
                        } else {
                            8
                        }
                    )
                )
                Require(
                    result.Minimum == nil || result.Minimum == value,
                    "native payload has conflicting minimum macOS metadata"
                )
                result.Minimum = value
            }
            position += size
            index += 1
        }
        Require(position == end, "native payload has inconsistent Mach-O load commands")
        Require(
            result.InstallName != nil && result.Minimum != nil,
            "native payload lacks Mach-O identity or minimum macOS metadata"
        )
        return result
    }

    private func ValidateMacos(payloads Dictionary[string, []byte]) {
        let metadata = Dictionary[string, MachoMetadata](StringComparer.Ordinal)
        for item in payloads {
            if item.Key.EndsWith(".dylib") {
                metadata.Add(item.Key, ParseMacho(item.Value))
            }
        }
        let names = []string{"libMoltenVK.dylib", "libSDL3.dylib", "libgoo-harfbuzz-gpu.dylib", "libgoo-harfbuzz.dylib"}
        Require(HashSet[string](metadata.Keys).SetEquals(names), "macOS native payload set is incomplete")
        for name in names {
            let details = metadata[name]
            Require(details.InstallName == "@rpath/" + name, "packaged $name has an unexpected Mach-O install name")
            Require(details.Minimum!!.CompareTo(uint32(0x000E0000)) <= 0, "packaged $name requires macOS above 14.0")
            for dependency in details.Dependencies {
                Require(
                    dependency.StartsWith("/System/Library/") || dependency.StartsWith("/usr/lib/") ||
                        dependency.StartsWith("@rpath/"),
                    "packaged $name has an unexpected dependency: $dependency"
                )
                Require(
                    !dependency.StartsWith("@rpath/") ||
                        (name == "libgoo-harfbuzz-gpu.dylib" && dependency == "@rpath/libgoo-harfbuzz.dylib"),
                    "packaged $name has an unexpected private dependency: $dependency"
                )
            }
            if name == "libgoo-harfbuzz-gpu.dylib" {
                Require(
                    details.Rpaths.Contains("@loader_path/") || details.Rpaths.Contains("@loader_path"),
                    "packaged $name is missing @loader_path LC_RPATH"
                )
            }
        }
    }
}
