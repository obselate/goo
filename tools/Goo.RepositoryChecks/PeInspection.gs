import System
import System.Buffers.Binary
import System.Collections.Generic
import System.IO
import System.Reflection.PortableExecutable
import System.Text

internal shared partial class Checks {
    private class PeMetadata {
        internal let Machine Machine
        internal let Imports HashSet[string]

        internal init(machine Machine, imports HashSet[string]) {
            Machine = machine
            Imports = imports
        }
    }

    private func ParsePe(bytes[]byte, label string) PeMetadata {
        Require(StartsWithBytes(bytes, []byte{77, 90}), "$label is not a PE library")
        using let stream = MemoryStream(bytes, false)
        using let pe = PEReader(stream)
        let headers = pe.PEHeaders
        let peHeader = headers.PEHeader ?? throw InvalidDataException("$label is missing a PE optional header")
        Require(peHeader.Magic == PEMagic.PE32Plus, "$label is not a PE32+ library")
        let imports = HashSet[string](StringComparer.Ordinal)
        let directory = peHeader.ImportTableDirectory
        if directory.RelativeVirtualAddress != 0 && directory.Size > 0 {
            let tableOffset = RvaToFileOffset(headers, directory.RelativeVirtualAddress, label)
            var offset = tableOffset
            while offset + 20 <= bytes.Length {
                let ilt = BinaryPrimitives.ReadUInt32LittleEndian(bytes.AsSpan(offset, 4))
                let nameRva = BinaryPrimitives.ReadUInt32LittleEndian(bytes.AsSpan(offset + 12, 4))
                let iat = BinaryPrimitives.ReadUInt32LittleEndian(bytes.AsSpan(offset + 16, 4))
                if ilt == 0u && nameRva == 0u && iat == 0u {
                    break
                }
                let nameOffset = RvaToFileOffset(headers, int32(nameRva), label)
                let end = Array.IndexOf[byte](bytes, 0, nameOffset)
                Require(end > nameOffset, "$label has an unterminated import DLL name")
                imports.Add(Encoding.ASCII.GetString(bytes, nameOffset, end - nameOffset))
                offset += 20
            }
        }
        return PeMetadata(headers.CoffHeader.Machine, imports)
    }

    private func RvaToFileOffset(headers PEHeaders, rva int32, label string) int32 {
        for section in headers.SectionHeaders {
            let size = Math.Max(section.VirtualSize, section.SizeOfRawData)
            if rva >= section.VirtualAddress && rva < section.VirtualAddress + size {
                let fileOffset = section.PointerToRawData + (rva - section.VirtualAddress)
                Require(fileOffset >= 0, "$label has an invalid section offset")
                return fileOffset
            }
        }
        throw InvalidDataException("$label has unmapped PE RVA 0x${rva:X}")
    }
}
