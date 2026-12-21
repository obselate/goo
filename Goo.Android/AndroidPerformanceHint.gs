package Goo.Android

import System
import System.Diagnostics
import System.Runtime.InteropServices

internal unsafe sealed class AndroidPerformanceHint : IDisposable {
    private var androidLib nint
    private var manager nint
    private var session nint
    private var workDuration nint
    private var lastTargetNanos int64
    private var lastExtraTid int32
    private var available bool
    private var disposed bool

    private var fnGetManager (unmanaged[Cdecl]() -> nint)?
    private var fnCreateSession (unmanaged[Cdecl](nint, *int32, nuint, int64) -> nint)?
    private var fnCreateSessionConfig (unmanaged[Cdecl](nint, nint, *nint) -> int32)?
    private var fnConfigCreate (unmanaged[Cdecl]() -> nint)?
    private var fnConfigRelease (unmanaged[Cdecl](nint) -> void)?
    private var fnConfigSetTids (unmanaged[Cdecl](nint, *int32, nuint) -> int32)?
    private var fnConfigSetTarget (unmanaged[Cdecl](nint, int64) -> int32)?
    private var fnConfigSetGraphics (unmanaged[Cdecl](nint, uint8) -> int32)?
    private var fnUpdateTarget (unmanaged[Cdecl](nint, int64) -> int32)?
    private var fnReportActual (unmanaged[Cdecl](nint, int64) -> int32)?
    private var fnReportActual2 (unmanaged[Cdecl](nint, nint) -> int32)?
    private var fnWorkCreate (unmanaged[Cdecl]() -> nint)?
    private var fnWorkRelease (unmanaged[Cdecl](nint) -> void)?
    private var fnWorkSetStart (unmanaged[Cdecl](nint, int64) -> void)?
    private var fnWorkSetTotal (unmanaged[Cdecl](nint, int64) -> void)?
    private var fnWorkSetCpu (unmanaged[Cdecl](nint, int64) -> void)?
    private var fnWorkSetGpu (unmanaged[Cdecl](nint, int64) -> void)?
    private var fnSetThreads (unmanaged[Cdecl](nint, *int32, nuint) -> int32)?
    private var fnCloseSession (unmanaged[Cdecl](nint) -> void)?

    internal init() {
        if !NativeLibrary.TryLoad("libandroid.so", out androidLib) { return }
        if !NativeLibrary.TryGetExport(androidLib, "APerformanceHint_getManager", out var pMgr)
            || !NativeLibrary.TryGetExport(androidLib, "APerformanceHint_createSession", out var pCreate)
            || !NativeLibrary.TryGetExport(androidLib, "APerformanceHint_updateTargetWorkDuration", out var pTarget)
            || !NativeLibrary.TryGetExport(androidLib, "APerformanceHint_reportActualWorkDuration", out var pReport)
            || !NativeLibrary.TryGetExport(androidLib, "APerformanceHint_closeSession", out var pClose) {
            return
        }
        fnGetManager = pMgr as (unmanaged[Cdecl]() -> nint)?
        fnCreateSession = pCreate as (unmanaged[Cdecl](nint, *int32, nuint, int64) -> nint)?
        fnUpdateTarget = pTarget as (unmanaged[Cdecl](nint, int64) -> int32)?
        fnReportActual = pReport as (unmanaged[Cdecl](nint, int64) -> int32)?
        if NativeLibrary.TryGetExport(androidLib, "APerformanceHint_setThreads", out var pSetThreads) {
            fnSetThreads = pSetThreads as (unmanaged[Cdecl](nint, *int32, nuint) -> int32)?
        }
        if NativeLibrary.TryGetExport(androidLib, "APerformanceHint_reportActualWorkDuration2", out var pRep2)
            && NativeLibrary.TryGetExport(androidLib, "AWorkDuration_create", out var pWCreate)
            && NativeLibrary.TryGetExport(androidLib, "AWorkDuration_release", out var pWRelease)
            && NativeLibrary.TryGetExport(androidLib, "AWorkDuration_setWorkPeriodStartTimestampNanos", out var pWStart)
            && NativeLibrary.TryGetExport(androidLib, "AWorkDuration_setActualTotalDurationNanos", out var pWTotal)
            && NativeLibrary.TryGetExport(androidLib, "AWorkDuration_setActualCpuDurationNanos", out var pWCpu)
            && NativeLibrary.TryGetExport(androidLib, "AWorkDuration_setActualGpuDurationNanos", out var pWGpu) {
            fnReportActual2 = pRep2 as (unmanaged[Cdecl](nint, nint) -> int32)?
            fnWorkCreate = pWCreate as (unmanaged[Cdecl]() -> nint)?
            fnWorkRelease = pWRelease as (unmanaged[Cdecl](nint) -> void)?
            fnWorkSetStart = pWStart as (unmanaged[Cdecl](nint, int64) -> void)?
            fnWorkSetTotal = pWTotal as (unmanaged[Cdecl](nint, int64) -> void)?
            fnWorkSetCpu = pWCpu as (unmanaged[Cdecl](nint, int64) -> void)?
            fnWorkSetGpu = pWGpu as (unmanaged[Cdecl](nint, int64) -> void)?
            if let createW = fnWorkCreate { workDuration = createW() }
        }
        if NativeLibrary.TryGetExport(androidLib, "APerformanceHint_createSessionUsingConfig", out var pCreateCfg)
            && NativeLibrary.TryGetExport(androidLib, "ASessionCreationConfig_create", out var pCfgCreate)
            && NativeLibrary.TryGetExport(androidLib, "ASessionCreationConfig_release", out var pCfgRelease)
            && NativeLibrary.TryGetExport(androidLib, "ASessionCreationConfig_setTids", out var pCfgTids)
            && NativeLibrary.TryGetExport(androidLib, "ASessionCreationConfig_setTargetWorkDurationNanos", out var pCfgTarget)
            && NativeLibrary.TryGetExport(androidLib, "ASessionCreationConfig_setGraphicsPipeline", out var pCfgGfx) {
            fnCreateSessionConfig = pCreateCfg as (unmanaged[Cdecl](nint, nint, *nint) -> int32)?
            fnConfigCreate = pCfgCreate as (unmanaged[Cdecl]() -> nint)?
            fnConfigRelease = pCfgRelease as (unmanaged[Cdecl](nint) -> void)?
            fnConfigSetTids = pCfgTids as (unmanaged[Cdecl](nint, *int32, nuint) -> int32)?
            fnConfigSetTarget = pCfgTarget as (unmanaged[Cdecl](nint, int64) -> int32)?
            fnConfigSetGraphics = pCfgGfx as (unmanaged[Cdecl](nint, uint8) -> int32)?
        }
        fnCloseSession = pClose as (unmanaged[Cdecl](nint) -> void)?
        if let getMgr = fnGetManager {
            manager = getMgr()
            available = manager != 0
        }
    }

    internal func EnsureSession(targetDurationNanos int64, extraTid int32 = 0) {
        if disposed || !available { return }
        let clampedTarget = Math.Clamp(targetDurationNanos, 2_000_000L, 100_000_000L)
        if session == 0 {
            guard let create = fnCreateSession else { return }
            let uiTid = GetTid()
            if uiTid <= 0 { return }
            let tids *int32 = stackalloc[2]int32
            tids[0] = uiTid
            var count = nuint(1)
            if extraTid > 0 && extraTid != uiTid {
                tids[1] = extraTid
                count = nuint(2)
            }
            if let createCfg = fnCreateSessionConfig, let cfgNew = fnConfigCreate, let cfgFree = fnConfigRelease,
                let cfgTids = fnConfigSetTids, let cfgTarget = fnConfigSetTarget, let cfgGfx = fnConfigSetGraphics {
                let cfg = cfgNew()
                if cfg != 0 {
                    try {
                        var createdSession nint = 0
                        if cfgTids(cfg, tids, count) == 0 && cfgTarget(cfg, clampedTarget) == 0 {
                            let _ = cfgGfx(cfg, uint8(1))
                            if createCfg(manager, cfg, &createdSession) == 0 && createdSession != 0 {
                                session = createdSession
                            }
                        }
                    } finally { cfgFree(cfg) }
                }
            }
            if session == 0 {
                session = create(manager, tids, count, clampedTarget)
            }
            if session != 0 {
                lastTargetNanos = clampedTarget
                lastExtraTid = count == nuint(2) ? extraTid : 0
            }
        } else {
            if clampedTarget != lastTargetNanos {
                if let update = fnUpdateTarget {
                    let _ = update(session, clampedTarget)
                }
                lastTargetNanos = clampedTarget
            }
            if extraTid > 0 && extraTid != lastExtraTid {
                let uiTid = GetTid()
                if uiTid > 0 && extraTid != uiTid {
                    if let setThreads = fnSetThreads {
                        let tids *int32 = stackalloc[2]int32
                        tids[0] = uiTid
                        tids[1] = extraTid
                        if setThreads(session, tids, nuint(2)) == 0 {
                            lastExtraTid = extraTid
                        }
                    }
                }
            }
        }
    }

    internal func ReportWorkDuration(workStartTicks int64, actualCpuNanos int64, targetDurationNanos int64, extraTid int32 = 0, actualGpuNanos int64 = 0L) {
        if disposed || !available { return }
        EnsureSession(targetDurationNanos, extraTid)
        if session == 0 { return }
        let clampedCpu = Math.Clamp(actualCpuNanos, 100_000L, 1_000_000_000L)
        if workDuration != 0 && actualGpuNanos > 0L {
            if let rep2 = fnReportActual2, let setStart = fnWorkSetStart,
                let setTot = fnWorkSetTotal, let setCpu = fnWorkSetCpu, let setGpu = fnWorkSetGpu {
                let clampedGpu = Math.Clamp(actualGpuNanos, 100_000L, 1_000_000_000L)
                let totalNs = Math.Max(clampedCpu, clampedGpu)
                let startNs = Stopwatch.Frequency == 1_000_000_000L
                    ? Math.Max(1L, workStartTicks)
                    : Math.Max(1L, int64(float64(workStartTicks) * (1_000_000_000.0 / float64(Stopwatch.Frequency))))
                setStart(workDuration, startNs)
                setCpu(workDuration, clampedCpu)
                setGpu(workDuration, clampedGpu)
                setTot(workDuration, totalNs)
                if rep2(session, workDuration) == 0 { return }
            }
        }
        if let report = fnReportActual {
            let _ = report(session, clampedCpu)
        }
    }

    internal func CloseSession() {
        if session != 0 {
            if let close = fnCloseSession {
                close(session)
            }
            session = 0
            lastTargetNanos = 0
            lastExtraTid = 0
        }
    }

    public func Dispose() {
        if disposed { return }
        disposed = true
        CloseSession()
        if workDuration != 0 {
            if let rel = fnWorkRelease { rel(workDuration) }
            workDuration = 0
        }
        if androidLib != 0 {
            NativeLibrary.Free(androidLib)
            androidLib = 0
        }
        manager = 0
        available = false
    }

    shared {
        @DllImport("libc.so", EntryPoint = "gettid")
        private func GetTid() int32;
    }
}
