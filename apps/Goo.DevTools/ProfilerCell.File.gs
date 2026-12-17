package GooDevTools

import Goo
import System
import System.Collections.Generic
import System.IO
import System.Threading
import System.Threading.Tasks

internal partial class ProfilerCell {
    internal var owner Window?
    private var fileAction string = ""
    private var filePath string = ""
    private var fileStatus string = ""
    private var fileBusy bool

    private func ShowFile(action string) {
        fileAction = action
        fileStatus = ""
        if filePath == "" {
            filePath = Path.Combine(Environment.CurrentDirectory, "goo-trace.json")
        }
    }

    private func FilePanel() Blob {
        let btn = (k string, text string, fn Action) -> dtBtn(
            text,
            () -> {
                fn()
                Rebuild()
            },
            key: k,
            disabled: fileBusy
        )
        return Row{
            Key: "profiler-file-panel",
            Width: DevToolsTheme.Full,
            FlexShrink: 0,
            AlignItems: AlignItems.Center,
            Gap: 4,
            Padding: Edges{Left: Pad, Right: Pad, Top: 4},
            Container{
                Key: "profiler-file-path",
                Width: 0,
                FlexGrow: 1,
                dtInput(
                    filePath,
                    (v string) -> {
                        filePath = v
                        Rebuild()
                    },
                    "Chrome trace JSON path",
                    "Trace file",
                    disabled: fileBusy,
                    width: DevToolsTheme.Full
                ),
            },
            btn("profiler-file-browse", "Browse…", BrowseFile),
            btn("profiler-file-apply", fileBusy ? "Working…" : fileAction, ApplyFile),
            btn(
                "profiler-file-cancel",
                "Cancel",
                () -> {
                    fileAction = ""
                }
            ),
        }
    }

    private func finishFile(done Action) {
        Post(
            () -> {
                fileBusy = false
                done()
                Rebuild()
            }
        )
    }

    private func failFile(e Exception) {
        let msg = e.GetBaseException().Message
        finishFile(
            () -> {
                fileStatus = msg
            }
        )
    }

    private func BrowseFile() {
        guard let window = owner else {
            return
        }
        if fileBusy {
            return
        }
        if !window.CanPickFiles {
            fileStatus = "File chooser unavailable. Enter a path directly."
            return
        }
        try {
            let task = window.ShowFileDialogAsync(
                fileAction == "Import" ? FileDialogKind.OpenFile : FileDialogKind.SaveFile,
                FileDialogOptions{
                    Title: fileAction + " profiler trace",
                    InitialPath: Path.GetFullPath(filePath),
                    Filters: []FileDialogFilter{FileDialogFilter("Chrome trace JSON", "json")},
                }
            )
            fileBusy = true
            let tok = Lifetime
            go (
                async () -> {
                    try {
                        let files = await task.WaitAsync(tok)
                        finishFile(
                            () -> {
                                if files.Count == 1 {
                                    filePath = files[0].LocalPath ?? files[0].Uri.AbsoluteUri
                                }
                            }
                        )
                    } catch (_ OperationCanceledException) { } catch (e Exception) {
                        failFile(e)
                    }
                }
            )()
        } catch (err Exception) {
            fileBusy = false
            fileStatus = err.Message
        }
    }

    private func ApplyFile() {
        if fileBusy || session.Profiler?.Active == true {
            return
        }
        try {
            let path = Path.GetFullPath(filePath)
            let importing = fileAction == "Import"
            let trace = session.Profiler
            if !importing && trace == nil {
                return
            }
            fileBusy = true
            fileStatus = ""
            let tok = Lifetime
            go (
                () -> {
                    try {
                        tok.ThrowIfCancellationRequested()
                        var loaded ProfilerTrace?
                        var failure = ""
                        try {
                            if importing {
                                loaded = ProfilerTrace.LoadFile(path)
                            } else if let cur = trace {
                                cur.SaveFile(path)
                            }
                        } catch (e Exception) {
                            failure = e.Message
                        }
                        tok.ThrowIfCancellationRequested()
                        finishFile(
                            () -> {
                                if loaded != nil && session.Profiler?.Active == true {
                                    fileStatus = "Import ignored because a recording started."
                                    fileAction = ""
                                } else if failure != "" {
                                    fileStatus = failure
                                } else {
                                    if let cur = loaded {
                                        session.Profiler = cur
                                        clearSelection()
                                        filterWindow = ""
                                        follow = false
                                        rects.Clear()
                                        tableKey = ""
                                        revision = cur.Revision
                                        start = 0L
                                        end = Math.Max(1L, cur.End)
                                    }
                                    fileStatus = importing ? "" : "Exported " + Path.GetFileName(path)
                                    fileAction = ""
                                }
                            }
                        )
                    } catch (_ OperationCanceledException) { } catch (e Exception) {
                        failFile(e)
                    }
                }
            )()
        } catch (err Exception) {
            fileBusy = false
            fileStatus = err.Message
        }
    }
}
