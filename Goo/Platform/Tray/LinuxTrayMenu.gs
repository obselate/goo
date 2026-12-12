package Goo

import System
import System.Threading

internal partial class LinuxTrayBackend {
    private func HandleMenu(context DBusMethodContext) {
        let member = context.Request.Member
        let signature = context.Request.Signature
        let state = Volatile.Read(in current)
        let reader = context.Request.GetBodyReader()
        if member == "GetLayout" && signature == "iias" {
            let id = reader.ReadInt32()
            let depth = reader.ReadInt32()
            let names = reader.ReadArrayOfString()
            if depth < -1 || !state.Nodes.TryGetValue(id, out var node) {
                context.ReplyError(InvalidArguments, "Unknown menu node or invalid depth")
                return
            }
            let writer = DBusWriter()
            writer.WriteUInt32(state.Revision)
            WriteLayout(writer, node, depth, names)
            context.Reply("u(ia{sv}av)", writer)
        } else if member == "GetGroupProperties" && signature == "aias" {
            let ids = reader.ReadArrayOfInt32()
            let names = reader.ReadArrayOfString()
            let writer = DBusWriter()
            let entries = writer.WriteArrayStart(8)
            if ids.Length == 0 {
                for node in state.Nodes.Values { WriteGroupNode(writer, node, names) }
            } else {
                for id in ids {
                    if state.Nodes.TryGetValue(id, out var node) { WriteGroupNode(writer, node, names) }
                }
            }
            writer.WriteArrayEnd(entries)
            context.Reply("a(ia{sv})", writer)
        } else if member == "GetProperty" && signature == "is" {
            let id = reader.ReadInt32()
            let name = reader.ReadString()
            let writer = DBusWriter()
            if !state.Nodes.TryGetValue(id, out var node) || !WriteNodeProperty(writer, node, name) {
                context.ReplyError(InvalidArguments, "Unknown menu node or property")
                return
            }
            context.Reply("v", writer)
        } else if member == "Event" && signature == "isvu" {
            let id = reader.ReadInt32()
            let action = reader.ReadString()
            reader.SkipVariant()
            reader.ReadUInt32()
            if !HandleMenuEvent(state, id, action, context.Request.Sender) {
                context.ReplyError(InvalidArguments, "Unknown menu node")
                return
            }
            context.ReplyEmpty()
        } else if member == "EventGroup" && signature == "a(isvu)" {
            HandleEventGroup(context, state)
        } else if member == "AboutToShow" && signature == "i" {
            if !state.Nodes.ContainsKey(reader.ReadInt32()) {
                context.ReplyError(InvalidArguments, "Unknown menu node")
                return
            }
            let writer = DBusWriter(8)
            writer.WriteBool(false)
            context.Reply("b", writer)
        } else if member == "AboutToShowGroup" && signature == "ai" {
            HandleAboutGroup(context, state)
        } else { context.ReplyUnknownMethodError() }
    }

    private func HandleMenuEvent(state LinuxTrayState, id int32, action string, sender string?) bool {
        if !state.Nodes.TryGetValue(id, out var node) { return false }
        if action == "clicked" {
            let activation = ConsumeToken(sender)
            if let item = node.Item {
                if node.Enabled && !item.Separator && node.Children.Length == 0 { icon.PostCommand(item.Id, activation) }
            }
        }
        return true
    }

    private func HandleEventGroup(context DBusMethodContext, state LinuxTrayState) {
        let reader = context.Request.GetBodyReader()
        let events = reader.ReadArrayStart(8)
        let sender = context.Request.Sender
        let writer = DBusWriter()
        let errors = writer.WriteArrayStart(4)
        var received = 0
        var found = 0
        while reader.HasNext(events) {
            reader.AlignStruct()
            let id = reader.ReadInt32()
            let action = reader.ReadString()
            reader.SkipVariant()
            reader.ReadUInt32()
            received++
            if HandleMenuEvent(state, id, action, sender) { found++ }
            else { writer.WriteInt32(id) }
        }
        writer.WriteArrayEnd(errors)
        if received > 0 && found == 0 {
            context.ReplyError(InvalidArguments, "No requested menu nodes exist")
            return
        }
        context.Reply("ai", writer)
    }

    private func HandleAboutGroup(context DBusMethodContext, state LinuxTrayState) {
        let reader = context.Request.GetBodyReader()
        let ids = reader.ReadArrayStart(4)
        let writer = DBusWriter()
        writer.WriteInt32Array(Array.Empty[int32]())
        let errors = writer.WriteArrayStart(4)
        var received = 0
        var found = 0
        while reader.HasNext(ids) {
            let id = reader.ReadInt32()
            received++
            if state.Nodes.ContainsKey(id) { found++ }
            else { writer.WriteInt32(id) }
        }
        writer.WriteArrayEnd(errors)
        if received > 0 && found == 0 {
            context.ReplyError(InvalidArguments, "No requested menu nodes exist")
            return
        }
        context.Reply("aiai", writer)
    }

    shared {
        private let NodeProperties []string = [11]string{
            "type", "label", "enabled", "visible", "icon-name", "icon-data", "shortcut", "toggle-type",
            "toggle-state", "children-display", "disposition"
        }

        private func WriteLayout(writer DBusWriter, node LinuxTrayNode, depth int32, names []string) {
            writer.WriteStructStart()
            writer.WriteInt32(node.Id)
            WriteNodeProperties(writer, node, names)
            let children = writer.WriteArrayStart(1)
            if depth != 0 {
                for child in node.Children {
                    writer.WriteSignature("(ia{sv}av)")
                    WriteLayout(writer, child, if depth < 0 { -1 } else { depth - 1 }, names)
                }
            }
            writer.WriteArrayEnd(children)
        }

        private func WriteGroupNode(writer DBusWriter, node LinuxTrayNode, names []string) {
            writer.WriteStructStart()
            writer.WriteInt32(node.Id)
            WriteNodeProperties(writer, node, names)
        }

        private func WriteNodeProperties(writer DBusWriter, node LinuxTrayNode, names []string) {
            let entries = writer.WriteDictionaryStart()
            for name in NodeProperties {
                if names.Length != 0 && Array.IndexOf(names, name) < 0 { continue }
                writer.WriteDictEntryStart()
                writer.WriteString(name)
                WriteNodeProperty(writer, node, name)
            }
            writer.WriteDictionaryEnd(entries)
        }

        private func WriteNodeProperty(writer DBusWriter, node LinuxTrayNode, name string) bool {
            let item = node.Item
            if name == "type" { writer.WriteVariantString(if item?.Separator == true { "separator" } else { "standard" }) }
            else if name == "label" { writer.WriteVariantString(node.Label) }
            else if name == "enabled" { writer.WriteVariantBool(node.Enabled) }
            else if name == "visible" { writer.WriteVariantBool(true) }
            else if name == "icon-name" { writer.WriteVariantString("") }
            else if name == "icon-data" { writer.WriteVariantByteArray(Array.Empty[uint8]()) }
            else if name == "children-display" {
                writer.WriteVariantString(if node.Children.Length > 0 { "submenu" } else { "" })
            } else if name == "toggle-type" {
                writer.WriteVariantString(if item?.Checked == true { "checkmark" } else { "" })
            } else if name == "toggle-state" {
                writer.WriteVariantInt32(if item?.Checked == true { 1 } else { -1 })
            } else if name == "disposition" { writer.WriteVariantString("normal") }
            else if name == "shortcut" { WriteShortcut(writer, item?.Shortcut) }
            else { return false }
            return true
        }

        private func WriteShortcut(writer DBusWriter, shortcut NativeMenuShortcut?) {
            writer.WriteSignature("aas")
            let keys = writer.WriteArrayStart(4)
            if let value = shortcut {
                let chord = writer.WriteArrayStart(4)
                if value.Modifiers.HasCtrl { writer.WriteString("Control") }
                if value.Modifiers.HasAlt { writer.WriteString("Alt") }
                if value.Modifiers.HasShift { writer.WriteString("Shift") }
                if value.Modifiers.HasSuper { writer.WriteString("Super") }
                writer.WriteString(value.Key)
                writer.WriteArrayEnd(chord)
            }
            writer.WriteArrayEnd(keys)
        }
    }
}
