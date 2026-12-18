package Goo.Android

import Android.App
import Android.Content
import Android.OS
import Android.Provider
import Android.Runtime
import Android.Systems
import Android.Webkit
import Goo
import System
import System.Collections.Generic
import System.IO
import System.Threading
import System.Threading.Tasks
import AndroidUri = Android.Net.Uri

internal sealed class AndroidFilePicker {
    private let owner Activity
    private let context Context
    private let resolver ContentResolver
    private let handler Handler = Handler(Looper.MainLooper!!)
    private var pending Pending?
    private var disposed bool

    private sealed class Pending {
        internal let Code int32
        internal let Kind FileDialogKind
        internal let Multiple bool
        internal let Completion TaskCompletionSource[IReadOnlyList[PickedFile]] =
            TaskCompletionSource[IReadOnlyList[PickedFile]](TaskCreationOptions.RunContinuationsAsynchronously)
        internal var Cancellation CancellationTokenRegistration

        internal init(code int32, kind FileDialogKind, multiple bool) {
            Code = code
            Kind = kind
            Multiple = multiple
        }
    }

    internal init(owner Activity) {
        this.owner = owner
        context = owner.ApplicationContext!!
        resolver = context.ContentResolver!!
    }

    internal func ShowAsync(kind FileDialogKind, options FileDialogOptions,
        cancellation CancellationToken) Task[IReadOnlyList[PickedFile]] {
        RequireMainThread()
        if Volatile.Read(in disposed) || owner.IsFinishing || owner.IsDestroyed
            || cancellation.IsCancellationRequested || pending != nil {
            return Task.FromResult[IReadOnlyList[PickedFile]](Array.Empty[PickedFile]())
        }
        let mimeTypes = ResolveMimeTypes(options.Filters)
        using let intent = Intent(if kind == FileDialogKind.OpenFile { Intent.ActionOpenDocument }
            else if kind == FileDialogKind.SaveFile { Intent.ActionCreateDocument }
            else { Intent.ActionOpenDocumentTree })
        let flags = if kind == FileDialogKind.SaveFile {
            ActivityFlags.GrantReadUriPermission | ActivityFlags.GrantWriteUriPermission | ActivityFlags.GrantPersistableUriPermission
        } else {
            ActivityFlags.GrantReadUriPermission | ActivityFlags.GrantWriteUriPermission | ActivityFlags.GrantPersistableUriPermission
        }
        intent.AddFlags(flags)
        if kind == FileDialogKind.Folder {
            intent.AddFlags(ActivityFlags.GrantPrefixUriPermission)
        } else {
            intent.AddCategory(Intent.CategoryOpenable)
            intent.SetType(if mimeTypes.Length == 1 { mimeTypes[0] } else { AllMimeTypes })
            if mimeTypes.Length > 1 { intent.PutExtra(Intent.ExtraMimeTypes, mimeTypes) }
            if kind == FileDialogKind.OpenFile {
                intent.PutExtra(Intent.ExtraAllowMultiple, options.Multiple)
            } else {
                let suggested = if options.SuggestedName.Length > 0 { options.SuggestedName }
                    else if options.InitialPath.Length > 0 { Path.GetFileName(options.InitialPath) }
                    else { "" }
                if suggested.Length > 0 { intent.PutExtra(Intent.ExtraTitle, suggested) }
            }
        }
        let request = Pending(Interlocked.Increment(ref nextRequestCode) & RequestCodeMask, kind, options.Multiple)
        pending = request
        request.Cancellation = cancellation.Register(() -> { handler.Post(() -> Cancel(request)) })
        try { owner.StartActivityForResult(intent, request.Code) }
        catch (_ ActivityNotFoundException) {
            Complete(request, Array.Empty[PickedFile]())
        } catch (_ Java.Lang.Exception) {
            Complete(request, Array.Empty[PickedFile]())
        }
        return request.Completion.Task
    }

    internal func HandleResult(requestCode int32, resultCode Result, data Intent?) bool {
        guard let request = pending else { return false }
        if request.Code != requestCode { return false }
        if resultCode != Result.Ok || data == nil {
            Complete(request, Array.Empty[PickedFile]())
            return true
        }
        try {
            let files = List[PickedFile]()
            let seen = HashSet[string](StringComparer.Ordinal)
            var units int32
            let isFolder = request.Kind == FileDialogKind.Folder
            let canWrite = !isFolder && (request.Kind == FileDialogKind.SaveFile
                || (data.Flags & ActivityFlags.GrantWriteUriPermission) != ActivityFlags(0))
            let add = (uri AndroidUri?) -> {
                guard let reference = uri else { return }
                let value = reference.ToString()!!
                if !seen.Add(value) { return }
                if reference.Scheme != ContentScheme { return }
                if files.Count >= NativeFilePaths.MaxCount || value.Length > NativeFilePaths.MaxPathUnits
                    || value.Length > NativeFilePaths.MaxTotalUnits - units {
                    throw ClipboardLimitException("Document selection exceeds its URI budget")
                }
                units += value.Length
                let managedUri = Uri(value, UriKind.Absolute)
                let displayName = QueryDisplayName(reference, managedUri)
                let openRead Func[CancellationToken, Task[Stream]]? = if isFolder { nil } else {
                    (token CancellationToken) -> OpenStreamAsync(managedUri, false, token)
                }
                let openWrite Func[CancellationToken, Task[Stream]]? = if !canWrite { nil } else {
                    (token CancellationToken) -> OpenStreamAsync(managedUri, true, token)
                }
                files.Add(PickedFile.FromStreams(displayName, managedUri, nil, openRead, openWrite))
            }
            using let single = data.Data
            add(single)
            using let clip = data.ClipData
            if clip != nil {
                if clip.ItemCount > NativeFilePaths.MaxCount {
                    throw ClipboardLimitException("Document selection exceeds 4096 items")
                }
                for i in 0 ... clip.ItemCount {
                    using let item = clip.GetItemAt(i)
                    using let uri = item?.Uri
                    add(uri)
                }
            }
            if files.Count == 0 || (!request.Multiple && files.Count != 1) {
                Complete(request, Array.Empty[PickedFile]())
                return true
            }
            Complete(request, Array.AsReadOnly[PickedFile](files.ToArray()))
        } catch (error Exception) when (Known(error)) {
            Complete(request, Array.Empty[PickedFile]())
        }
        return true
    }

    private func QueryDisplayName(source AndroidUri, managed Uri) string {
        try {
            using let cursor = resolver.Query(source, []string{ IOpenableColumns.DisplayName }, nil, nil, nil)
            if cursor != nil && cursor.MoveToFirst() {
                let col = cursor.GetColumnIndex(IOpenableColumns.DisplayName)
                if col >= 0 {
                    let name = cursor.GetString(col)
                    if !string.IsNullOrEmpty(name) { return name }
                }
            }
        } catch (_ Java.Lang.Exception) { }
        let segment = source.LastPathSegment
        return if !string.IsNullOrEmpty(segment) { segment } else { managed.AbsoluteUri }
    }

    private func OpenStreamAsync(uri Uri, write bool, cancellation CancellationToken) Task[Stream] ->
        Task.Run(() -> {
            cancellation.ThrowIfCancellationRequested()
            if Volatile.Read(in disposed) {
                throw ObjectDisposedException("AndroidFilePicker")
            }
            using let source = AndroidUri.Parse(uri.AbsoluteUri)!!
            if DocumentsContract.IsTreeUri(source) && !DocumentsContract.IsDocumentUri(context, source) {
                throw InvalidOperationException("Folder URI cannot be opened as a file stream.")
            }
            let stream = if write { resolver.OpenOutputStream(source, ReplaceMode) }
                else { resolver.OpenInputStream(source) }
            if stream == nil {
                throw IOException("ContentResolver could not open stream for '${uri}'.")
            }
            let retained Stream = if !write && stream is InputStreamInvoker input {
                AndroidInputStream(input.BaseInputStream)
            } else { stream }
            if Volatile.Read(in disposed) || cancellation.IsCancellationRequested {
                retained.Dispose()
                cancellation.ThrowIfCancellationRequested()
                throw ObjectDisposedException("AndroidFilePicker")
            }
            return retained
        }, cancellation)

    private func Complete(request Pending, files IReadOnlyList[PickedFile]) {
        if pending != request { return }
        pending = nil
        request.Cancellation.Dispose()
        request.Completion.TrySetResult(files)
    }

    private func Cancel(request Pending) {
        if pending != request { return }
        try { owner.FinishActivity(request.Code) } catch (_ Java.Lang.Exception) { }
        Complete(request, Array.Empty[PickedFile]())
    }

    internal func Dispose() {
        Volatile.Write(ref disposed, true)
        if let request = pending { Cancel(request) }
        handler.RemoveCallbacksAndMessages(nil)
    }

    shared {
        private const ContentScheme string = "content"
        private const AllMimeTypes string = "*/*"
        private const ReplaceMode string = "wt"
        private const RequestCodeMask int32 = 0xFFFF
        private var nextRequestCode int32 = 0x4700

        private func ResolveMimeTypes(filters IReadOnlyList[FileDialogFilter]) []string {
            if filters.Count == 0 { return []string{ AllMimeTypes } }
            let result = List[string]()
            let seen = HashSet[string](StringComparer.OrdinalIgnoreCase)
            let mimeMap = MimeTypeMap.Singleton
            for filter in filters {
                if filter.Pattern == "*" { return []string{ AllMimeTypes } }
                for ext in filter.Pattern.Split(';') {
                    let trimmed = ext.Trim().TrimStart('.')
                    if trimmed == "*" { return []string{ AllMimeTypes } }
                    let mime = mimeMap?.GetMimeTypeFromExtension(trimmed.ToLowerInvariant())
                    if !string.IsNullOrEmpty(mime) && seen.Add(mime) {
                        result.Add(mime)
                    }
                }
            }
            return if result.Count == 0 { []string{ AllMimeTypes } } else { result.ToArray() }
        }

        private func RequireMainThread() {
            if Looper.MyLooper() != Looper.MainLooper {
                throw InvalidOperationException("Document picker operations require the Android main thread")
            }
        }

        private func Known(error Exception) bool -> error is IOException || error is UnauthorizedAccessException
            || error is FormatException || error is NotSupportedException || error is ClipboardLimitException
            || error is Java.Lang.Exception || error is System.OperationCanceledException
    }
}

internal sealed class AndroidInputStream(input Java.IO.InputStream) : InputStreamInvoker(input) {
    public override prop CanSeek bool {
        get {
            if BaseInputStream is not Java.IO.FileInputStream file { return false }
            using let descriptor = file.FD!!
            try {
                Os.Lseek(descriptor, 0L, OsConstants.SeekCur)
                return true
            } catch (error ErrnoException) when (error.Errno == OsConstants.Espipe) {
                return false
            }
        }
    }
}
