package Goo

import System
import System.Buffers.Binary
import System.Collections.Generic
import System.Text

internal open class DBusException : Exception {
    internal init(message string): base(message) { }
    internal init(message string, inner Exception): base(message, inner) { }
}

internal class DBusConnectionException : DBusException {
    internal init(message string): base(message) { }
    internal init(message string, inner Exception): base(message, inner) { }
}

internal class DBusMessageException : DBusException {
    internal init(message string): base(message) { }
}

internal class DBusErrorReplyException : DBusException {
    internal let ErrorName string
    internal let ErrorMessage string
    internal let WireSeq int64

    internal init(errorName string, errorMessage string, wireSeq int64 = 0L)
        : base(if string.IsNullOrEmpty(errorMessage) { errorName } else { errorName + ": " + errorMessage }) {
        ErrorName = errorName
        ErrorMessage = errorMessage
        WireSeq = wireSeq
    }
}

internal data struct DBusArrayScope {
    internal prop LengthOffset int32 { get; init; }
    internal prop DataStart int32 { get; init; }
}

internal sealed class DBusMessage {
    internal let MessageType uint8
    internal let Flags uint8
    internal let Serial uint32
    internal let ReplySerial uint32
    internal let Path string
    internal let Interface string
    internal let Member string
    internal let ErrorName string
    internal let Destination string
    internal let Sender string
    internal let Signature string
    internal let Body []uint8
    internal let LittleEndian bool
    internal let WireSeq int64

    internal init(messageType uint8, flags uint8, serial uint32, replySerial uint32,
        path string, iface string, member string, errorName string, destination string,
        sender string, signature string, body []uint8, littleEndian bool, wireSeq int64) {
        MessageType = messageType
        Flags = flags
        Serial = serial
        ReplySerial = replySerial
        Path = path
        Interface = iface
        Member = member
        ErrorName = errorName
        Destination = destination
        Sender = sender
        Signature = signature
        Body = body
        LittleEndian = littleEndian
        WireSeq = wireSeq
    }

    internal func GetBodyReader() DBusReader -> DBusReader(Body, Body.Length, LittleEndian)
}

internal sealed class DBusWriter {
    private var buffer []uint8
    private var position int32

    internal prop Length int32 { get -> position }

    internal init(capacity int32 = 256) {
        buffer = [if capacity < 16 { 16 } else { capacity }]uint8
        position = 0
    }

    private func EnsureCapacity(additional int32) {
        let required = position + additional
        if required <= buffer.Length { return }
        var nextSize = buffer.Length * 2
        if nextSize < required { nextSize = required }
        let next = [nextSize]uint8
        Array.Copy(buffer, 0, next, 0, position)
        buffer = next
    }

    internal func Align(alignment int32) {
        if alignment <= 1 { return }
        let aligned = DBusWire.AlignUp(position, alignment)
        let pad = aligned - position
        if pad == 0 { return }
        EnsureCapacity(pad)
        Array.Clear(buffer, position, pad)
        position = aligned
    }

    internal func WriteByte(value uint8) {
        EnsureCapacity(1)
        buffer[position] = value
        position++
    }

    internal func WriteBool(value bool) {
        WriteUInt32(if value { uint32(1) } else { uint32(0) })
    }

    internal func WriteInt16(value int16) {
        Align(2)
        EnsureCapacity(2)
        BinaryPrimitives.WriteInt16LittleEndian(buffer.AsSpan(position, 2), value)
        position += 2
    }

    internal func WriteUInt16(value uint16) {
        Align(2)
        EnsureCapacity(2)
        BinaryPrimitives.WriteUInt16LittleEndian(buffer.AsSpan(position, 2), value)
        position += 2
    }

    internal func WriteInt32(value int32) {
        Align(4)
        EnsureCapacity(4)
        BinaryPrimitives.WriteInt32LittleEndian(buffer.AsSpan(position, 4), value)
        position += 4
    }

    internal func WriteUInt32(value uint32) {
        Align(4)
        EnsureCapacity(4)
        BinaryPrimitives.WriteUInt32LittleEndian(buffer.AsSpan(position, 4), value)
        position += 4
    }

    internal func WriteInt64(value int64) {
        Align(8)
        EnsureCapacity(8)
        BinaryPrimitives.WriteInt64LittleEndian(buffer.AsSpan(position, 8), value)
        position += 8
    }

    internal func WriteUInt64(value uint64) {
        Align(8)
        EnsureCapacity(8)
        BinaryPrimitives.WriteUInt64LittleEndian(buffer.AsSpan(position, 8), value)
        position += 8
    }

    internal func WriteDouble(value float64) {
        WriteInt64(BitConverter.DoubleToInt64Bits(value))
    }

    internal func WriteString(value string) {
        let byteCount = Encoding.UTF8.GetByteCount(value)
        if byteCount > DBusWire.MaxArrayLength { throw DBusMessageException("D-Bus string exceeds maximum length") }
        Align(4)
        EnsureCapacity(4 + byteCount + 1)
        BinaryPrimitives.WriteUInt32LittleEndian(buffer.AsSpan(position, 4), uint32(byteCount))
        position += 4
        if byteCount > 0 {
            Encoding.UTF8.GetBytes(value.AsSpan(), buffer.AsSpan(position, byteCount))
            position += byteCount
        }
        buffer[position] = uint8(0)
        position++
    }

    internal func WriteObjectPath(value string) {
        WriteString(value)
    }

    internal func WriteSignature(value string) {
        let byteCount = Encoding.ASCII.GetByteCount(value)
        if byteCount > 255 { throw DBusMessageException("D-Bus signature exceeds 255 bytes") }
        EnsureCapacity(1 + byteCount + 1)
        buffer[position] = uint8(byteCount)
        position++
        if byteCount > 0 {
            Encoding.ASCII.GetBytes(value.AsSpan(), buffer.AsSpan(position, byteCount))
            position += byteCount
        }
        buffer[position] = uint8(0)
        position++
    }

    internal func WriteStructStart() {
        Align(8)
    }

    internal func WriteDictEntryStart() {
        Align(8)
    }

    internal func WriteArrayStart(elementAlignment int32) DBusArrayScope {
        Align(4)
        let lengthOffset = position
        WriteUInt32(uint32(0))
        Align(elementAlignment)
        return DBusArrayScope { LengthOffset: lengthOffset, DataStart: position }
    }

    internal func WriteArrayEnd(arrayScope DBusArrayScope) {
        let byteLength = position - arrayScope.DataStart
        if byteLength < 0 || byteLength > DBusWire.MaxArrayLength {
            throw DBusMessageException("D-Bus array exceeds maximum length")
        }
        BinaryPrimitives.WriteUInt32LittleEndian(buffer.AsSpan(arrayScope.LengthOffset, 4), uint32(byteLength))
    }

    internal func WriteDictionaryStart() DBusArrayScope -> WriteArrayStart(8)

    internal func WriteDictionaryEnd(arrayScope DBusArrayScope) {
        WriteArrayEnd(arrayScope)
    }

    internal func WriteByteArray(values []uint8) {
        if values.Length > DBusWire.MaxArrayLength { throw DBusMessageException("D-Bus byte array exceeds maximum length") }
        WriteUInt32(uint32(values.Length))
        WriteRawBytes(values)
    }

    internal func WriteInt32Array(values []int32) {
        let arrayScope = WriteArrayStart(4)
        for value in values { WriteInt32(value) }
        WriteArrayEnd(arrayScope)
    }

    internal func WriteStringArray(values []string) {
        let arrayScope = WriteArrayStart(4)
        for value in values { WriteString(value) }
        WriteArrayEnd(arrayScope)
    }

    internal func WriteVariantByte(value uint8) {
        WriteSignature("y")
        WriteByte(value)
    }

    internal func WriteVariantBool(value bool) {
        WriteSignature("b")
        WriteBool(value)
    }

    internal func WriteVariantInt32(value int32) {
        WriteSignature("i")
        WriteInt32(value)
    }

    internal func WriteVariantUInt32(value uint32) {
        WriteSignature("u")
        WriteUInt32(value)
    }

    internal func WriteVariantInt64(value int64) {
        WriteSignature("x")
        WriteInt64(value)
    }

    internal func WriteVariantUInt64(value uint64) {
        WriteSignature("t")
        WriteUInt64(value)
    }

    internal func WriteVariantDouble(value float64) {
        WriteSignature("d")
        WriteDouble(value)
    }

    internal func WriteVariantString(value string) {
        WriteSignature("s")
        WriteString(value)
    }

    internal func WriteVariantObjectPath(value string) {
        WriteSignature("o")
        WriteObjectPath(value)
    }

    internal func WriteVariantSignature(value string) {
        WriteSignature("g")
        WriteSignature(value)
    }

    internal func WriteVariantStringArray(values []string) {
        WriteSignature("as")
        WriteStringArray(values)
    }

    internal func WriteVariantByteArray(values []uint8) {
        WriteSignature("ay")
        WriteByteArray(values)
    }

    internal func WriteRawBytes(bytes []uint8) {
        if bytes.Length == 0 { return }
        EnsureCapacity(bytes.Length)
        Array.Copy(bytes, 0, buffer, position, bytes.Length)
        position += bytes.Length
    }

    internal func ToArray() []uint8 {
        if position == 0 { return Array.Empty[uint8]() }
        let result = [position]uint8
        Array.Copy(buffer, 0, result, 0, position)
        return result
    }
}

internal sealed class DBusReader {
    private let buffer []uint8
    private let length int32
    private let littleEndian bool
    private var position int32

    internal prop Position int32 { get -> position }

    internal init(buffer []uint8, length int32, littleEndian bool = true) {
        this.buffer = buffer
        this.length = length
        this.littleEndian = littleEndian
        position = 0
    }

    private func Require(count int32) {
        if count < 0 || count > length - position {
            throw DBusMessageException("Unexpected end of D-Bus message")
        }
    }

    internal func Align(alignment int32) {
        if alignment <= 1 { return }
        let aligned = DBusWire.AlignUp(position, alignment)
        if aligned > length { throw DBusMessageException("Unexpected end of D-Bus message during alignment") }
        position = aligned
    }

    internal func AlignStruct() {
        Align(8)
    }

    internal func ReadByte() uint8 {
        Require(1)
        let value = buffer[position]
        position++
        return value
    }

    internal func ReadBool() bool {
        let value = ReadUInt32()
        if value > uint32(1) { throw DBusMessageException("Invalid D-Bus boolean value") }
        return value != uint32(0)
    }

    internal func ReadInt16() int16 {
        Align(2)
        Require(2)
        let span = buffer.AsSpan(position, 2)
        position += 2
        return if littleEndian { BinaryPrimitives.ReadInt16LittleEndian(span) }
            else { BinaryPrimitives.ReadInt16BigEndian(span) }
    }

    internal func ReadUInt16() uint16 {
        Align(2)
        Require(2)
        let span = buffer.AsSpan(position, 2)
        position += 2
        return if littleEndian { BinaryPrimitives.ReadUInt16LittleEndian(span) }
            else { BinaryPrimitives.ReadUInt16BigEndian(span) }
    }

    internal func ReadInt32() int32 {
        Align(4)
        Require(4)
        let span = buffer.AsSpan(position, 4)
        position += 4
        return if littleEndian { BinaryPrimitives.ReadInt32LittleEndian(span) }
            else { BinaryPrimitives.ReadInt32BigEndian(span) }
    }

    internal func ReadUInt32() uint32 {
        Align(4)
        Require(4)
        let span = buffer.AsSpan(position, 4)
        position += 4
        return if littleEndian { BinaryPrimitives.ReadUInt32LittleEndian(span) }
            else { BinaryPrimitives.ReadUInt32BigEndian(span) }
    }

    internal func ReadInt64() int64 {
        Align(8)
        Require(8)
        let span = buffer.AsSpan(position, 8)
        position += 8
        return if littleEndian { BinaryPrimitives.ReadInt64LittleEndian(span) }
            else { BinaryPrimitives.ReadInt64BigEndian(span) }
    }

    internal func ReadUInt64() uint64 {
        Align(8)
        Require(8)
        let span = buffer.AsSpan(position, 8)
        position += 8
        return if littleEndian { BinaryPrimitives.ReadUInt64LittleEndian(span) }
            else { BinaryPrimitives.ReadUInt64BigEndian(span) }
    }

    internal func ReadDouble() float64 -> BitConverter.Int64BitsToDouble(ReadInt64())

    internal func ReadStringAsSpan() ReadOnlySpan[uint8] {
        let byteLen = ReadUInt32()
        if byteLen > uint32(DBusWire.MaxArrayLength) {
            throw DBusMessageException("D-Bus string exceeds maximum length")
        }
        let count = int32(byteLen)
        if length - position < 1 || count > length - position - 1 {
            throw DBusMessageException("Truncated D-Bus string")
        }
        if buffer[position + count] != uint8(0) {
            throw DBusMessageException("D-Bus string missing NUL terminator")
        }
        let span = ReadOnlySpan[uint8](buffer, position, count)
        position += count + 1
        return span
    }

    internal func ReadString() string -> Encoding.UTF8.GetString(ReadStringAsSpan())

    internal func ReadObjectPath() string -> ReadString()

    internal func ReadSignature() string {
        let count = int32(ReadByte())
        if length - position < 1 || count > length - position - 1 {
            throw DBusMessageException("Truncated D-Bus signature")
        }
        if buffer[position + count] != uint8(0) {
            throw DBusMessageException("D-Bus signature missing NUL terminator")
        }
        let value = Encoding.ASCII.GetString(buffer, position, count)
        position += count + 1
        return value
    }

    internal func ReadSignature(expected string) {
        let actual = ReadSignature()
        if actual != expected {
            throw DBusMessageException("Unexpected D-Bus signature: " + actual)
        }
    }

    internal func ReadArrayStart(elementAlignment int32) int32 {
        let byteLen = ReadUInt32()
        if byteLen > uint32(DBusWire.MaxArrayLength) {
            throw DBusMessageException("D-Bus array exceeds maximum length")
        }
        Align(elementAlignment)
        let count = int32(byteLen)
        if count > length - position {
            throw DBusMessageException("Truncated D-Bus array")
        }
        return position + count
    }

    internal func HasNext(endOffset int32) bool -> position < endOffset

    internal func ReadArrayOfByte() []uint8 {
        let end = ReadArrayStart(1)
        let count = end - position
        if count == 0 { return Array.Empty[uint8]() }
        let result = [count]uint8
        Array.Copy(buffer, position, result, 0, count)
        position = end
        return result
    }

    internal func ReadArrayOfInt32() []int32 {
        let end = ReadArrayStart(4)
        let byteCount = end - position
        if (byteCount & 3) != 0 { throw DBusMessageException("Invalid int32 array byte length") }
        let count = byteCount >> 2
        if count == 0 { return Array.Empty[int32]() }
        let result = [count]int32
        for i in 0 ... count { result[i] = ReadInt32() }
        return result
    }

    internal func ReadArrayOfString() []string {
        let end = ReadArrayStart(4)
        if position == end { return Array.Empty[string]() }
        let list = List[string]()
        while position < end { list.Add(ReadString()) }
        if position != end { throw DBusMessageException("Invalid string array framing") }
        return list.ToArray()
    }

    internal func SkipVariant() {
        SkipVariantDepth(0)
    }

    internal func SkipValueBySignature(signature string) {
        var index = 0
        SkipValue(signature, ref index, 0)
        if index != signature.Length {
            throw DBusMessageException("Trailing characters in D-Bus signature")
        }
    }

    private func SkipVariantDepth(depth int32) {
        if depth > DBusWire.MaxContainerDepth {
            throw DBusMessageException("D-Bus variant nesting exceeds limit")
        }
        let signature = ReadSignature()
        var index = 0
        SkipValue(signature, ref index, depth + 1)
        if index != signature.Length {
            throw DBusMessageException("Invalid variant signature: " + signature)
        }
    }

    private func SkipValue(signature string, ref index int32, depth int32) {
        if depth > DBusWire.MaxContainerDepth {
            throw DBusMessageException("D-Bus container nesting exceeds limit")
        }
        if index >= signature.Length {
            throw DBusMessageException("Unexpected end of D-Bus signature")
        }
        let ch = signature[index]
        index++
        if ch == 'y' { ReadByte() }
        else if ch == 'b' { ReadBool() }
        else if ch == 'n' { ReadInt16() }
        else if ch == 'q' { ReadUInt16() }
        else if ch == 'i' { ReadInt32() }
        else if ch == 'u' || ch == 'h' { ReadUInt32() }
        else if ch == 'x' { ReadInt64() }
        else if ch == 't' { ReadUInt64() }
        else if ch == 'd' { ReadDouble() }
        else if ch == 's' || ch == 'o' { ReadStringAsSpan() }
        else if ch == 'g' { ReadSignature() }
        else if ch == 'v' { SkipVariantDepth(depth + 1) }
        else if ch == 'a' {
            if index >= signature.Length { throw DBusMessageException("Incomplete D-Bus array signature") }
            let elemAlignment = DBusWire.ElementAlignment(signature[index])
            let end = ReadArrayStart(elemAlignment)
            AdvanceCompleteType(signature, ref index, depth + 1)
            position = end
        } else if ch == '(' {
            Align(8)
            var count = 0
            while index < signature.Length && signature[index] != ')' {
                SkipValue(signature, ref index, depth + 1)
                count++
            }
            if count == 0 || index >= signature.Length || signature[index] != ')' {
                throw DBusMessageException("Invalid D-Bus struct signature")
            }
            index++
        } else if ch == '{' {
            Align(8)
            SkipValue(signature, ref index, depth + 1)
            SkipValue(signature, ref index, depth + 1)
            if index >= signature.Length || signature[index] != '}' {
                throw DBusMessageException("Invalid D-Bus dict entry signature")
            }
            index++
        } else {
            throw DBusMessageException("Unsupported D-Bus signature type")
        }
    }

    private func AdvanceCompleteType(signature string, ref index int32, depth int32) {
        if depth > DBusWire.MaxContainerDepth {
            throw DBusMessageException("D-Bus signature nesting exceeds limit")
        }
        if index >= signature.Length {
            throw DBusMessageException("Unexpected end of D-Bus signature")
        }
        let ch = signature[index]
        index++
        if ch == 'y' || ch == 'b' || ch == 'n' || ch == 'q' || ch == 'i' || ch == 'u'
            || ch == 'x' || ch == 't' || ch == 'd' || ch == 'h' || ch == 's' || ch == 'o'
            || ch == 'g' || ch == 'v' {
            return
        }
        if ch == 'a' {
            AdvanceCompleteType(signature, ref index, depth + 1)
            return
        }
        if ch == '(' {
            var count = 0
            while index < signature.Length && signature[index] != ')' {
                AdvanceCompleteType(signature, ref index, depth + 1)
                count++
            }
            if count == 0 || index >= signature.Length || signature[index] != ')' {
                throw DBusMessageException("Invalid D-Bus struct signature")
            }
            index++
            return
        }
        if ch == '{' {
            if index >= signature.Length { throw DBusMessageException("Invalid D-Bus dict entry signature") }
            let key = signature[index]
            if key != 'y' && key != 'b' && key != 'n' && key != 'q' && key != 'i' && key != 'u'
                && key != 'x' && key != 't' && key != 'd' && key != 'h' && key != 's' && key != 'o'
                && key != 'g' {
                throw DBusMessageException("D-Bus dict key must be a basic type")
            }
            index++
            AdvanceCompleteType(signature, ref index, depth + 1)
            if index >= signature.Length || signature[index] != '}' {
                throw DBusMessageException("Invalid D-Bus dict entry signature")
            }
            index++
            return
        }
        throw DBusMessageException("Unsupported D-Bus signature type")
    }
}

internal sealed class DBusWire {
    shared {
        internal const MethodCall uint8 = 1
        internal const MethodReturn uint8 = 2
        internal const Error uint8 = 3
        internal const Signal uint8 = 4

        internal const FlagNone uint8 = 0
        internal const FlagNoReplyExpected uint8 = 1
        internal const FlagNoAutoStart uint8 = 2

        internal const FieldPath uint8 = 1
        internal const FieldInterface uint8 = 2
        internal const FieldMember uint8 = 3
        internal const FieldErrorName uint8 = 4
        internal const FieldReplySerial uint8 = 5
        internal const FieldDestination uint8 = 6
        internal const FieldSender uint8 = 7
        internal const FieldSignature uint8 = 8

        internal const MaxArrayLength int32 = 67108864
        internal const MaxMessageLength int32 = 134217728
        internal const MaxContainerDepth int32 = 64

        internal func AlignUp(offset int32, alignment int32) int32 -> (offset + alignment - 1) & ~(alignment - 1)

        internal func ElementAlignment(typeChar char) int32 {
            if typeChar == '(' || typeChar == '{' || typeChar == 'x' || typeChar == 't' || typeChar == 'd' { return 8 }
            if typeChar == 'b' || typeChar == 'i' || typeChar == 'u' || typeChar == 'h'
                || typeChar == 's' || typeChar == 'o' || typeChar == 'a' { return 4 }
            if typeChar == 'n' || typeChar == 'q' { return 2 }
            if typeChar == 'y' || typeChar == 'g' || typeChar == 'v' { return 1 }
            throw DBusMessageException("Unsupported D-Bus element type")
        }

        internal func EncodeMessage(messageType uint8, flags uint8, serial uint32,
            path string, iface string, member string, errorName string, replySerial uint32,
            destination string, bodySignature string, body []uint8) []uint8 {
            let writer = DBusWriter(160 + body.Length)
            writer.WriteByte(uint8('l'))
            writer.WriteByte(messageType)
            writer.WriteByte(flags)
            writer.WriteByte(uint8(1))
            writer.WriteUInt32(uint32(body.Length))
            writer.WriteUInt32(serial)
            let fields = writer.WriteArrayStart(8)
            if path.Length != 0 { WriteHeaderObjectPath(writer, FieldPath, path) }
            if iface.Length != 0 { WriteHeaderString(writer, FieldInterface, iface) }
            if member.Length != 0 { WriteHeaderString(writer, FieldMember, member) }
            if errorName.Length != 0 { WriteHeaderString(writer, FieldErrorName, errorName) }
            if replySerial != uint32(0) { WriteHeaderUInt32(writer, FieldReplySerial, replySerial) }
            if destination.Length != 0 { WriteHeaderString(writer, FieldDestination, destination) }
            if bodySignature.Length != 0 { WriteHeaderSignature(writer, FieldSignature, bodySignature) }
            writer.WriteArrayEnd(fields)
            writer.Align(8)
            writer.WriteRawBytes(body)
            return writer.ToArray()
        }

        internal func DecodeHeader(prefix []uint8, fields []uint8, fieldsLength int32,
            body []uint8, wireSeq int64) DBusMessage {
            let endian = prefix[0]
            if endian != uint8('l') && endian != uint8('B') {
                throw DBusMessageException("Invalid D-Bus message endianness")
            }
            let littleEndian = endian == uint8('l')
            let messageType = prefix[1]
            let flags = prefix[2]
            if prefix[3] != uint8(1) {
                throw DBusMessageException("Unsupported D-Bus protocol version")
            }
            let serial = ReadHeaderUInt32(prefix, 8, littleEndian)
            var path = ""
            var iface = ""
            var member = ""
            var errorName = ""
            var replySerial uint32 = 0
            var destination = ""
            var sender = ""
            var signature = ""
            let reader = DBusReader(fields, fieldsLength, littleEndian)
            while reader.Position < fieldsLength {
                reader.AlignStruct()
                let code = reader.ReadByte()
                let fieldSignature = reader.ReadSignature()
                if code == FieldPath && fieldSignature == "o" { path = reader.ReadObjectPath() }
                else if code == FieldInterface && fieldSignature == "s" { iface = reader.ReadString() }
                else if code == FieldMember && fieldSignature == "s" { member = reader.ReadString() }
                else if code == FieldErrorName && fieldSignature == "s" { errorName = reader.ReadString() }
                else if code == FieldReplySerial && fieldSignature == "u" { replySerial = reader.ReadUInt32() }
                else if code == FieldDestination && fieldSignature == "s" { destination = reader.ReadString() }
                else if code == FieldSender && fieldSignature == "s" { sender = reader.ReadString() }
                else if code == FieldSignature && fieldSignature == "g" { signature = reader.ReadSignature() }
                else { reader.SkipValueBySignature(fieldSignature) }
            }
            return DBusMessage(messageType, flags, serial, replySerial, path, iface, member,
                errorName, destination, sender, signature, body, littleEndian, wireSeq)
        }

        internal func ReadHeaderUInt32(prefix []uint8, offset int32, littleEndian bool) uint32 ->
            if littleEndian { BinaryPrimitives.ReadUInt32LittleEndian(prefix.AsSpan(offset, 4)) }
            else { BinaryPrimitives.ReadUInt32BigEndian(prefix.AsSpan(offset, 4)) }

        private func WriteHeaderObjectPath(writer DBusWriter, code uint8, value string) {
            writer.WriteStructStart()
            writer.WriteByte(code)
            writer.WriteVariantObjectPath(value)
        }

        private func WriteHeaderString(writer DBusWriter, code uint8, value string) {
            writer.WriteStructStart()
            writer.WriteByte(code)
            writer.WriteVariantString(value)
        }

        private func WriteHeaderUInt32(writer DBusWriter, code uint8, value uint32) {
            writer.WriteStructStart()
            writer.WriteByte(code)
            writer.WriteVariantUInt32(value)
        }

        private func WriteHeaderSignature(writer DBusWriter, code uint8, value string) {
            writer.WriteStructStart()
            writer.WriteByte(code)
            writer.WriteVariantSignature(value)
        }
    }
}
