package Goo

import System
import System.Collections.Generic
import System.IO
import System.Text

internal enum ActivationReadStatus { Accepted; Rejected }

internal class ActivationReadResult {
    internal prop Status ActivationReadStatus { get; }
    internal prop Activation ApplicationActivation? { get; }
    internal prop Error string { get; }

    internal init(activation ApplicationActivation?, error string = "") {
        Status = if activation == nil { ActivationReadStatus.Rejected } else { ActivationReadStatus.Accepted }
        Activation = activation
        Error = error
    }
}

internal class ActivationArguments {
    private init() {}

    shared {
        internal func Read(arguments IReadOnlyList[string], workingDirectory string) ActivationReadResult {
            if arguments == nil { throw ArgumentNullException("arguments") }
            if workingDirectory == nil { throw ArgumentNullException("workingDirectory") }
            try {
                if arguments.Count > ApplicationActivation.MaxItems + 1
                    || workingDirectory.Length > ApplicationActivation.MaxStringBytes { return Rejected() }
                var inputBytes = Encoding.UTF8.GetByteCount(workingDirectory)
                if inputBytes > ApplicationActivation.MaxStringBytes { return Rejected() }
                for i in 0 ... arguments.Count {
                    let text = arguments[i]
                    if text == nil || text.Length > ApplicationActivation.MaxStringBytes { return Rejected() }
                    let count = Encoding.UTF8.GetByteCount(text)
                    if count > ApplicationActivation.MaxStringBytes
                        || count > ApplicationActivation.MaxRequestBytes - inputBytes { return Rejected() }
                    inputBytes += count
                }
                var value = ApplicationActivation{ IsInitial: true, Arguments: arguments, WorkingDirectory: workingDirectory }
                if arguments.Count != 0 {
                    let flag = arguments[0]
                    if flag == "--goo-open-uri" {
                        if arguments.Count != 2 { return Rejected() }
                        value = ApplicationActivation{
                            Kind: ApplicationActivationKind.OpenUri, IsInitial: true,
                            Target: AbsoluteUri(arguments[1]), WorkingDirectory: workingDirectory,
                        }
                    } else if flag == "--goo-open-documents" {
                        if arguments.Count < 2 || arguments.Count - 1 > ApplicationActivation.MaxItems { return Rejected() }
                        let documents = [arguments.Count - 1]Uri
                        for i in 0 ... documents.Length { documents[i] = DocumentUri(arguments[i + 1], workingDirectory) }
                        value = ApplicationActivation{
                            Kind: ApplicationActivationKind.OpenDocuments, IsInitial: true,
                            Documents: documents, WorkingDirectory: workingDirectory,
                        }
                    } else if flag == "--goo-notification" {
                        if arguments.Count != 2 { return Rejected() }
                        value = NotificationUri(AbsoluteUri(arguments[1]), workingDirectory)
                    }
                }
                if !value.TrySnapshot(out var owned) { return Rejected() }
                return ActivationReadResult(owned)
            } catch (error Exception) {
                if error is not ArgumentException && error is not UriFormatException && error is not IOException { rethrow }
                return Rejected()
            }
        }

        private func Rejected() ActivationReadResult ->
            ActivationReadResult(nil, "Activation arguments are invalid or exceed their limits")

        private func AbsoluteUri(value string) Uri {
            if !Uri.TryCreate(value, UriKind.Absolute, out var target) || target == nil {
                throw ArgumentException("An absolute activation URI is required")
            }
            return target
        }

        private func DocumentUri(value string, directory string) Uri {
            if Uri.TryCreate(value, UriKind.Absolute, out var target) && target != nil { return target }
            return Uri(Path.GetFullPath(value, directory))
        }

        internal func NotificationUri(value Uri, directory string) ApplicationActivation {
            if !value.Host.Equals("goo-notification", StringComparison.OrdinalIgnoreCase)
                || value.AbsolutePath != "/activate" || value.Fragment.Length != 0 {
                throw ArgumentException("Unknown notification activation URI")
            }
            var notification string? = nil
            var action string? = nil
            var data string? = nil
            for part in value.Query.TrimStart('?').Split('&') {
                let separator = part.IndexOf('=')
                if separator < 0 { throw ArgumentException("Incomplete notification activation") }
                let key = part.Substring(0, separator)
                let text = Uri.UnescapeDataString(part.Substring(separator + 1))
                if key == "id" && notification == nil { notification = text }
                else if key == "action" && action == nil { action = text }
                else if key == "data" && data == nil { data = text }
                else { throw ArgumentException("Unknown or repeated notification activation field") }
            }
            if notification == nil || action == nil || data == nil {
                throw ArgumentException("Incomplete notification activation")
            }
            return ApplicationActivation{
                Kind: ApplicationActivationKind.Notification, IsInitial: true,
                NotificationId: notification, ActionId: action, Payload: data, WorkingDirectory: directory,
            }
        }
    }
}
