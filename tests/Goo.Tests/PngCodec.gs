package GooTests

import System
import System.Globalization
import System.IO
import System.IO.Compression
import System.Security.Cryptography
import System.Text

internal struct PixelDiffReport {
    internal prop Scene string { get; init; }
    internal prop Width int32 { get; init; }
    internal prop Height int32 { get; init; }
    internal prop TotalPixels int32 { get; init; }
    internal prop ChangedPixels int32 { get; init; }
    internal prop FirstX int32 { get; init; }
    internal prop FirstY int32 { get; init; }
    internal prop ExpectedHex string { get; init; }
    internal prop ActualHex string { get; init; }
    internal prop DeltaR int32 { get; init; }
    internal prop DeltaG int32 { get; init; }
    internal prop DeltaB int32 { get; init; }
    internal prop DeltaA int32 { get; init; }
    internal prop MaxChannelDelta int32 { get; init; }
    internal prop MeanAbsError float64 { get; init; }
    internal prop ExpectedSha256 string { get; init; }
    internal prop ActualSha256 string { get; init; }
    internal prop DiffPngPath string { get; init; }

    internal prop IsExactMatch bool { get -> ChangedPixels == 0 }

    internal func FormatFailure() string ->
        "Visual regression in scene '$Scene' (${Width}x${Height}): " +
            "first diff at ($FirstX, $FirstY) expected=$ExpectedHex actual=$ActualHex " +
            "delta=($DeltaR,$DeltaG,$DeltaB,$DeltaA) maxChannelDelta=$MaxChannelDelta " +
            "changedPixels=$ChangedPixels/$TotalPixels mae=${MeanAbsError.ToString("F4", CultureInfo.InvariantCulture)} " +
            "expectedSha=$ExpectedSha256 actualSha=$ActualSha256 diff=$DiffPngPath"
}

internal shared class PngCodec {
    private let PngSig[]uint8 = []uint8{137, 80, 78, 71, 13, 10, 26, 10}
    private let CrcTable[]uint32 = BuildCrcTable()

    private func BuildCrcTable()[]uint32 {
        let table = [256]uint32
        for n in 0 ... 256 {
            var c = uint32(n)
            for _ in 0 ... 8 {
                c = if (c & 1u) != 0u { 0xEDB88320u ^ (c >> 1) } else { c >> 1 }
            }
            table[n] = c
        }
        return table
    }

    private func Crc32(data ReadOnlySpan[uint8]) uint32 {
        var c = 0xFFFFFFFFu
        for b in data {
            c = CrcTable[int32((c ^ uint32(b)) & 0xFFu)] ^ (c >> 8)
        }
        return c ^ 0xFFFFFFFFu
    }

    private func WriteBE32(s Stream, v uint32) {
        s.WriteByte(uint8((v >> 24) & 0xFFu))
        s.WriteByte(uint8((v >> 16) & 0xFFu))
        s.WriteByte(uint8((v >> 8) & 0xFFu))
        s.WriteByte(uint8(v & 0xFFu))
    }

    private func ReadBE32(data[]uint8, offset int32) uint32 ->
        (uint32(data[offset]) << 24) |
            (uint32(data[offset + 1]) << 16) |
            (uint32(data[offset + 2]) << 8) |
            uint32(data[offset + 3])

    private func WriteChunk(s Stream, kind string, payload[]uint8) {
        let typeAndData = [4 + payload.Length]uint8
        for i in 0 ... 4 { typeAndData[i] = uint8(kind[i]) }
        Buffer.BlockCopy(payload, 0, typeAndData, 4, payload.Length)
        WriteBE32(s, uint32(payload.Length))
        s.Write(typeAndData, 0, typeAndData.Length)
        WriteBE32(s, Crc32(ReadOnlySpan[uint8](typeAndData)))
    }

    internal func EncodeRgba(width int32, height int32, rgba[]uint8)[]uint8 {
        let stride = width * 4
        let raw = [(stride + 1) * height]uint8
        for y in 0 ... height {
            raw[y * (stride + 1)] = 0
            Buffer.BlockCopy(rgba, y * stride, raw, y * (stride + 1) + 1, stride)
        }
        using let compressed = MemoryStream()
        {
            using let zlib = ZLibStream(compressed, CompressionLevel.Optimal, true)
            zlib.Write(raw, 0, raw.Length)
        }
        let idat = compressed.ToArray()

        let ihdr = [13]uint8
        ihdr[0] = uint8((width >> 24) & 0xFF)
        ihdr[1] = uint8((width >> 16) & 0xFF)
        ihdr[2] = uint8((width >> 8) & 0xFF)
        ihdr[3] = uint8(width & 0xFF)
        ihdr[4] = uint8((height >> 24) & 0xFF)
        ihdr[5] = uint8((height >> 16) & 0xFF)
        ihdr[6] = uint8((height >> 8) & 0xFF)
        ihdr[7] = uint8(height & 0xFF)
        ihdr[8] = 8
        ihdr[9] = 6
        ihdr[10] = 0
        ihdr[11] = 0
        ihdr[12] = 0

        using let output = MemoryStream()
        output.Write(PngSig, 0, PngSig.Length)
        WriteChunk(output, "IHDR", ihdr)
        WriteChunk(output, "IDAT", idat)
        WriteChunk(output, "IEND", Array.Empty[uint8]())
        return output.ToArray()
    }

    internal func DecodeRgba(png[]uint8) (Width int32, Height int32, Rgba[]uint8) {
        if png.Length < 33 { throw InvalidDataException("PNG buffer too small") }
        for i in 0 ... 8 {
            if png[i] != PngSig[i] { throw InvalidDataException("Invalid PNG signature") }
        }
        var width = 0
        var height = 0
        using let idat = MemoryStream()
        var pos = 8
        while pos + 12 <= png.Length {
            let len = int32(ReadBE32(png, pos))
            let kind = Encoding.ASCII.GetString(png, pos + 4, 4)
            let dataStart = pos + 8
            if kind == "IHDR" {
                width = int32(ReadBE32(png, dataStart))
                height = int32(ReadBE32(png, dataStart + 4))
                if png[dataStart + 8] != 8 || png[dataStart + 9] != 6 {
                    throw InvalidDataException("Golden PNG must be 8-bit RGBA")
                }
            } else if kind == "IDAT" {
                idat.Write(png, dataStart, len)
            } else if kind == "IEND" {
                break
            }
            pos = dataStart + len + 4
        }
        let stride = width * 4
        let raw = [(stride + 1) * height]uint8
        idat.Position = 0
        using let zlib = ZLibStream(idat, CompressionMode.Decompress)
        var readTotal = 0
        while readTotal < raw.Length {
            let n = zlib.Read(raw, readTotal, raw.Length - readTotal)
            if n <= 0 { break }
            readTotal += n
        }
        let rgba = [stride * height]uint8
        for y in 0 ... height {
            let filter = raw[y * (stride + 1)]
            if filter != 0 { throw InvalidDataException("Unsupported PNG filter $filter in golden PNG") }
            Buffer.BlockCopy(raw, y * (stride + 1) + 1, rgba, y * stride, stride)
        }
        return (width, height, rgba)
    }

    internal func Sha256Hex(bytes[]uint8) string -> Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant()

    internal func HexRgba(buf[]uint8, offset int32) string ->
        "#${buf[offset]:X2}${buf[offset + 1]:X2}${buf[offset + 2]:X2}${buf[offset + 3]:X2}"

    internal func CompareExact(
        scene string,
        width int32,
        height int32,
        expected[]uint8,
        actual[]uint8,
        diffOutDir string? = nil
    ) PixelDiffReport {
        let expectedSha = Sha256Hex(expected)
        let actualSha = Sha256Hex(actual)
        let totalPixels = width * height
        if expected.Length == actual.Length && ReadOnlySpan[uint8](expected).SequenceEqual(ReadOnlySpan[uint8](actual)) {
            return PixelDiffReport{
                Scene: scene,
                Width: width,
                Height: height,
                TotalPixels: totalPixels,
                ChangedPixels: 0,
                FirstX: -1,
                FirstY: -1,
                ExpectedHex: "",
                ActualHex: "",
                ExpectedSha256: expectedSha,
                ActualSha256: actualSha,
                DiffPngPath: ""
            }
        }

        var changed = 0
        var firstX = -1
        var firstY = -1
        var expHex = ""
        var actHex = ""
        var dR = 0
        var dG = 0
        var dB = 0
        var dA = 0
        var maxDelta = 0
        var absSum = 0L

        let diffPixels = [width * height * 4]uint8
        for y in 0 ... height {
            for x in 0 ... width {
                let idx = (y * width + x) * 4
                let dr = int32(actual[idx]) - int32(expected[idx])
                let dg = int32(actual[idx + 1]) - int32(expected[idx + 1])
                let db = int32(actual[idx + 2]) - int32(expected[idx + 2])
                let da = int32(actual[idx + 3]) - int32(expected[idx + 3])
                let ar = Math.Abs(dr)
                let ag = Math.Abs(dg)
                let ab = Math.Abs(db)
                let aa = Math.Abs(da)
                let pixelMax = Math.Max(Math.Max(ar, ag), Math.Max(ab, aa))
                absSum += int64(ar + ag + ab + aa)
                if pixelMax > 0 {
                    changed++
                    if pixelMax > maxDelta { maxDelta = pixelMax }
                    if firstX < 0 {
                        firstX = x
                        firstY = y
                        expHex = HexRgba(expected, idx)
                        actHex = HexRgba(actual, idx)
                        dR = dr
                        dG = dg
                        dB = db
                        dA = da
                    }
                    // Highlight any changed pixel (even 1-LSB) in bright magenta for instant visual inspection.
                    diffPixels[idx] = 255
                    diffPixels[idx + 1] = 0
                    diffPixels[idx + 2] = 255
                    diffPixels[idx + 3] = 255
                } else {
                    diffPixels[idx] = uint8(expected[idx] / 4)
                    diffPixels[idx + 1] = uint8(expected[idx + 1] / 4)
                    diffPixels[idx + 2] = uint8(expected[idx + 2] / 4)
                    diffPixels[idx + 3] = 255
                }
            }
        }

        var diffPath = ""
        if let dir = diffOutDir && dir.Length > 0 {
            Directory.CreateDirectory(dir)
            diffPath = Path.Combine(dir, "$scene.diff.png")
            File.WriteAllBytes(diffPath, EncodeRgba(width, height, diffPixels))
        }

        return PixelDiffReport{
            Scene: scene,
            Width: width,
            Height: height,
            TotalPixels: totalPixels,
            ChangedPixels: changed,
            FirstX: firstX,
            FirstY: firstY,
            ExpectedHex: expHex,
            ActualHex: actHex,
            DeltaR: dR,
            DeltaG: dG,
            DeltaB: dB,
            DeltaA: dA,
            MaxChannelDelta: maxDelta,
            MeanAbsError: float64(absSum) / float64(totalPixels * 4),
            ExpectedSha256: expectedSha,
            ActualSha256: actualSha,
            DiffPngPath: diffPath
        }
    }
}
