package Goo.Android

import Android.Content
import Android.Graphics
import Android.Graphics.Drawables
import Android.Util
import Android.Views
import Android.Widget
import AndroidCanvas = Android.Graphics.Canvas
import AndroidPaint = Android.Graphics.Paint
import AndroidPopupWindow = Android.Widget.PopupWindow
import AndroidView = Android.Views.View
import Goo
import System
import SystemMath = System.Math

internal sealed class AndroidSelectionHandles {
    private let owner GooView
    private let startView SelectionHandleView
    private let endView SelectionHandleView
    private let startPopup AndroidPopupWindow
    private let endPopup AndroidPopupWindow
    private let viewLoc []int32 = [2]int32
    private var dragging bool
    private var visible bool

    internal prop IsDragging bool { get -> dragging }

    internal init(owner GooView, context Context) {
        this.owner = owner
        let accent = ResolveAccentColor(context)
        let startDrawable = ResolveHandleDrawable(context, Android.Resource.Attribute.TextSelectHandleLeft)
        let endDrawable = ResolveHandleDrawable(context, Android.Resource.Attribute.TextSelectHandleRight)
        let minTouch = SystemMath.Max(1, int32(SystemMath.Round(36.0 * float64(owner.Density))))
        startView = SelectionHandleView(context, this, true, startDrawable, accent, owner.Density, minTouch)
        endView = SelectionHandleView(context, this, false, endDrawable, accent, owner.Density, minTouch)
        startPopup = CreatePopup(startView, startView.PopupWidth, startView.PopupHeight)
        endPopup = CreatePopup(endView, endView.PopupWidth, endView.PopupHeight)
    }

    internal func SetTint(color Android.Graphics.Color?) {
        startView.SetTint(color)
        endView.SetTint(color)
    }

    internal func Update(startRect Android.Graphics.Rect, endRect Android.Graphics.Rect, show bool) {
        if !show || !owner.IsAttachedToWindow || owner.WindowToken == nil {
            Hide()
            return
        }
        owner.GetLocationInWindow(viewLoc)
        let maxSize = SystemMath.Max(startPopup.Width, endPopup.Width)
        let startVisible = startRect.Left >= -maxSize && startRect.Left <= owner.Width + maxSize
            && startRect.Bottom >= 0 && startRect.Bottom <= owner.Height + maxSize
        let endVisible = endRect.Right >= -maxSize && endRect.Right <= owner.Width + maxSize
            && endRect.Bottom >= 0 && endRect.Bottom <= owner.Height + maxSize
        if !startVisible && !endVisible {
            Hide()
            return
        }
        visible = true
        let sx = viewLoc[0] + startRect.Left - startView.HotspotX
        let sy = viewLoc[1] + startRect.Bottom - startView.HotspotY
        let ex = viewLoc[0] + endRect.Right - endView.HotspotX
        let ey = viewLoc[1] + endRect.Bottom - endView.HotspotY
        PositionPopup(startPopup, sx, sy, startVisible)
        PositionPopup(endPopup, ex, ey, endVisible)
    }

    internal func Hide() {
        visible = false
        if startPopup.IsShowing {
            startPopup.Dismiss()
        }
        if endPopup.IsShowing {
            endPopup.Dismiss()
        }
    }

    internal func Dispose() {
        dragging = false
        Hide()
        startPopup.Dispose()
        endPopup.Dispose()
        IDisposable(startView).Dispose()
        IDisposable(endView).Dispose()
    }

    internal func BeginDrag(isStart bool) (int32, int32, int32) {
        dragging = true
        owner.OnSelectionHandleDragStarted()
        guard let editor = owner.Input.Editor else { return (-1, -1, -1) }
        let lo = SystemMath.Min(editor.SelectionStart, editor.SelectionEnd)
        let hi = SystemMath.Max(editor.SelectionStart, editor.SelectionEnd)
        let fixedOffset = isStart ? hi : lo
        let activeOffset = isStart ? lo : hi
        return (fixedOffset, activeOffset, editor.Text.Length)
    }

    internal func DragTo(rawX float32, rawY float32, tipOffsetX float32, tipOffsetY float32,
        fixedOffset int32, ref lastOffset int32, textLen int32, view AndroidView) {
        if fixedOffset < 0 { return }
        owner.GetLocationInWindow(viewLoc)
        let vx = rawX - float32(viewLoc[0]) + tipOffsetX
        let vy = rawY - float32(viewLoc[1]) + tipOffsetY
        let (lx, ly) = owner.ViewPixelsToLogical(vx, vy)
        let hit = owner.Window.HitTestFocusedTextOffset(lx, ly)
        if hit < 0 || hit == lastOffset { return }
        var next = SystemMath.Clamp(hit, 0, textLen)
        if next == fixedOffset && textLen > 0 {
            next = lastOffset < fixedOffset
                ? SystemMath.Max(0, fixedOffset - 1)
                : SystemMath.Min(textLen, fixedOffset + 1)
            if next == fixedOffset || next == lastOffset { return }
        }
        lastOffset = next
        let selStart = SystemMath.Min(fixedOffset, next)
        let selEnd = SystemMath.Max(fixedOffset, next)
        if owner.Window.Input.SetSelection(selStart, selEnd) {
            let _ = view.PerformHapticFeedback(FeedbackConstants.TextHandleMove)
        }
    }

    internal func EndDrag() {
        if !dragging { return }
        dragging = false
        owner.OnSelectionHandleDragEnded()
    }

    private func PositionPopup(popup AndroidPopupWindow, x int32, y int32, show bool) {
        if !show {
            if popup.IsShowing { popup.Dismiss() }
            return
        }
        if popup.IsShowing {
            popup.Update(x, y, -1, -1)
        } else {
            popup.ShowAtLocation(owner, GravityFlags.NoGravity, x, y)
        }
    }

    shared {
        private func CreatePopup(content AndroidView, widthPx int32, heightPx int32) AndroidPopupWindow {
            let popup = AndroidPopupWindow(content, widthPx, heightPx, false)
            popup.Touchable = true
            popup.OutsideTouchable = false
            popup.ClippingEnabled = false
            popup.SetBackgroundDrawable(ColorDrawable(Android.Graphics.Color.Transparent))
            return popup
        }

        private func ResolveHandleDrawable(context Context, attr int32) Drawable? {
            let attrs = []int32{ attr }
            using let ta = context.ObtainStyledAttributes(attrs)
            return ta.GetDrawable(0)?.Mutate()
        }

        private func ResolveAccentColor(context Context) Android.Graphics.Color {
            let tv = TypedValue()
            if let theme = context.Theme && theme.ResolveAttribute(Android.Resource.Attribute.ColorAccent, tv, true) {
                if tv.Type >= DataType.FirstColorInt && tv.Type <= DataType.LastColorInt {
                    return Android.Graphics.Color(tv.Data)
                }
            }
            return Android.Graphics.Color.Rgb(64, 128, 255)
        }
    }
}

internal sealed class SelectionHandleView : AndroidView {
    private let handles AndroidSelectionHandles
    private let isStart bool
    private let nativeDrawable Drawable?
    private let defaultAccent Android.Graphics.Color
    private let drawWidth int32
    private let drawHeight int32
    private let drawLeft int32
    private let drawTop int32
    private let density float32
    private let fillPaint AndroidPaint?
    private let strokePaint AndroidPaint?
    private let teardropPath Android.Graphics.Path?
    private let arcRect RectF?
    private var appliedTint int32
    private var hasAppliedTint bool
    private var fixedOffset int32 = -1
    private var lastOffset int32 = -1
    private var textLen int32
    private var grabOffsetX float32
    private var grabOffsetY float32

    internal prop PopupWidth int32 { get }
    internal prop PopupHeight int32 { get }
    internal prop HotspotX int32 { get }
    internal prop HotspotY int32 { get }

    internal init(context Context, handles AndroidSelectionHandles, isStart bool,
        nativeDrawable Drawable?, accent Android.Graphics.Color, density float32, minTouch int32) : base(context) {
        this.handles = handles
        this.isStart = isStart
        this.nativeDrawable = nativeDrawable
        this.defaultAccent = accent
        this.density = density
        if let dr = nativeDrawable {
            let iw = dr.IntrinsicWidth > 0 ? dr.IntrinsicWidth : int32(SystemMath.Round(24.0 * float64(density)))
            let ih = dr.IntrinsicHeight > 0 ? dr.IntrinsicHeight : int32(SystemMath.Round(24.0 * float64(density)))
            drawWidth = iw
            drawHeight = ih
            PopupWidth = SystemMath.Max(minTouch, iw)
            PopupHeight = SystemMath.Max(minTouch, ih)
            drawLeft = (PopupWidth - iw) / 2
            drawTop = 0
            // Android Editor.java convention: left handle tip is at 3/4 width, right handle tip is at 1/4 width.
            HotspotX = drawLeft + (isStart ? (iw * 3) / 4 : iw / 4)
            HotspotY = drawTop
            dr.SetBounds(drawLeft, drawTop, drawLeft + iw, drawTop + ih)
        } else {
            PopupWidth = minTouch
            PopupHeight = minTouch
            let tipInset = int32(SystemMath.Round(6.0 * float64(density)))
            HotspotX = isStart ? PopupWidth - tipInset : tipInset
            HotspotY = tipInset
            let fp = AndroidPaint(PaintFlags.AntiAlias)
            fp.SetStyle(AndroidPaint.Style.Fill)
            fp.Color = accent
            fillPaint = fp
            let sp = AndroidPaint(PaintFlags.AntiAlias)
            sp.SetStyle(AndroidPaint.Style.Stroke)
            sp.StrokeWidth = SystemMath.Max(1f, density)
            sp.Color = Android.Graphics.Color.Argb(180, 255, 255, 255)
            strokePaint = sp
            teardropPath = Android.Graphics.Path()
            arcRect = RectF()
        }
        Clickable = true
    }

    internal func SetTint(color Android.Graphics.Color?) {
        let has = color != nil
        let argb = if let c = color { c.ToArgb() } else { 0 }
        if has == hasAppliedTint && (!has || argb == appliedTint) { return }
        hasAppliedTint = has
        appliedTint = argb
        if let dr = nativeDrawable {
            if let c = color {
                dr.SetColorFilter(BlendModeColorFilter(c, Android.Graphics.BlendMode.SrcIn!!))
            } else {
                dr.ClearColorFilter()
            }
        } else if let fp = fillPaint {
            fp.Color = color ?? defaultAccent
        }
        Invalidate()
    }

    protected override func OnDraw(canvas AndroidCanvas) {
        base.OnDraw(canvas)
        if let dr = nativeDrawable {
            dr.SetBounds(drawLeft, drawTop, drawLeft + drawWidth, drawTop + drawHeight)
            dr.Draw(canvas)
            return
        }
        guard let path = teardropPath, let rect = arcRect, let fp = fillPaint, let sp = strokePaint else { return }
        let r = 10f * density
        let pad = 6f * density
        let cx = isStart ? float32(Width) - pad - r : pad + r
        let cy = pad + r
        path.Reset()
        rect.Set(cx - r, cy - r, cx + r, cy + r)
        if isStart {
            path.MoveTo(cx + r, cy - r)
            path.LineTo(cx + r, cy)
            path.ArcTo(rect, 0f, 270f, false)
            path.Close()
        } else {
            path.MoveTo(cx - r, cy - r)
            path.LineTo(cx, cy - r)
            path.ArcTo(rect, 270f, 270f, false)
            path.Close()
        }
        canvas.DrawPath(path, fp)
        canvas.DrawPath(path, sp)
    }

    public override func OnTouchEvent(e MotionEvent?) bool {
        guard let ev = e else { return false }
        let action = ev.ActionMasked
        if action == MotionEventActions.Down {
            let (f, a, len) = handles.BeginDrag(isStart)
            fixedOffset = f
            lastOffset = a
            textLen = len
            grabOffsetX = float32(HotspotX) - ev.GetX()
            grabOffsetY = float32(HotspotY) - ev.GetY() - 12f * density
            return true
        }
        if action == MotionEventActions.Move {
            handles.DragTo(ev.RawX, ev.RawY, grabOffsetX, grabOffsetY, fixedOffset, ref lastOffset, textLen, this)
            return true
        }
        if action == MotionEventActions.Up || action == MotionEventActions.Cancel {
            fixedOffset = -1
            handles.EndDrag()
            return true
        }
        return base.OnTouchEvent(ev)
    }

    protected override func Dispose(disposing bool) {
        if disposing {
            nativeDrawable?.Dispose()
            fillPaint?.Dispose()
            strokePaint?.Dispose()
            teardropPath?.Dispose()
            arcRect?.Dispose()
        }
        base.Dispose(disposing)
    }
}
