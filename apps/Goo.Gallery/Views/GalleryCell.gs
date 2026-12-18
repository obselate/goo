package GooGallery

import Goo
import System

class GalleryCell : Cell, IDisposable {
    private let rootHandle ElementHandle = ElementHandle{}
    private let showcaseHandle ElementHandle = ElementHandle{}
    private let catalog GalleryCatalog = GalleryCatalog{}
    private let rootMetricsHandler Action[ElementMetrics]
    private let Assets GalleryMathAssets = GalleryMathAssets{}
    private let Programs GalleryShaderPrograms = GalleryShaderPrograms{}
    private var attachedWindow Window?
    private var Compact bool
    private var currentShowcase int32
    private var disposed bool

    public init() {
        rootMetricsHandler = (m ElementMetrics) -> {
            if m.IsMounted && m.BorderBox.Width > 0.0 {
                let next = m.BorderBox.Width < GalleryTheme.Breakpoint
                if next != Compact {
                    Compact = next
                    Rebuild()
                }
            }
        }
        rootHandle.MetricsChanged += rootMetricsHandler
    }

    internal func AttachWindow(window Window) {
        attachedWindow = window
    }

    /// Releases owned subscriptions and resources.
    public func Dispose() {
        if disposed {
            return
        }
        disposed = true
        rootHandle.MetricsChanged -= rootMetricsHandler
        Assets.Dispose()
    }

    /// Gets the element handle for the root layout container.
    public func RootView() ElementHandle -> rootHandle

    /// Gets the element handle for the current full-window showcase.
    public func ShowcaseView() ElementHandle -> showcaseHandle

    /// Gets the number of individually navigable showcases.
    public func ShowcaseCount() int32 -> catalog.Showcases.Length

    /// Gets the current showcase index.
    public func CurrentShowcase() int32 -> currentShowcase

    /// Opens the showcase at the specified index.
    public func OpenShowcase(index int32) bool {
        if index < 0 || index >= catalog.Showcases.Length {
            return false
        }
        if currentShowcase != index {
            currentShowcase = index
            Rebuild()
        }
        return true
    }

    /// Opens the next showcase.
    public func NextShowcase() bool -> OpenShowcase(currentShowcase + 1)

    /// Opens the previous showcase.
    public func PreviousShowcase() bool -> OpenShowcase(currentShowcase - 1)

    /// Opens the first showcase in the named chapter.
    public func OpenSection(name string) bool {
        let index = catalog.FirstShowcase(catalog.ChapterIndex(name))
        return index >= 0 && OpenShowcase(index)
    }

    /// Finds the chapter index by its route name.
    public func ChapterIndex(name string) int32 -> catalog.ChapterIndex(name)

    private func onKeyDown(e KeyEvent) bool {
        if e.TargetEditsText {
            return false
        }
        let delta = e.Key == Key.PageUp || e.Key == Key.Left ? -1
        : e.Key == Key.PageDown || e.Key == Key.Right ? 1 : 0
        if delta == 0 {
            return false
        }
        e.PreventDefault()
        let _ = OpenShowcase(currentShowcase + delta)
        return true
    }

    protected override func Build() Blob {
        let onSelect = (index int32) -> {
            let _ = OpenShowcase(index)
        }
        return Column{
            Key: "root",
            Width: GalleryTheme.Full,
            Height: GalleryTheme.Full,
            Handle: rootHandle,
            BackgroundColor: GalleryTheme.Background,
            FontFamily: GalleryTheme.GalleryFontFamily,
            BorderRadius: 8,
            OverflowX: Overflow.Hidden,
            OverflowY: Overflow.Hidden,
            Position: PositionType.Relative,
            OnKeyDown: onKeyDown,
            GalleryNavigationView.TopBar(catalog, currentShowcase, Compact, attachedWindow, onSelect),
            Row{
                Key: "gallery-showcase-region",
                Handle: showcaseHandle,
                Width: GalleryTheme.Full,
                MinHeight: 0,
                FlexGrow: 1.0,
                FlexShrink: 1.0,
                BackgroundColor: GalleryTheme.Background,
                GalleryNavigationView.Rail(catalog, currentShowcase, Compact, onSelect),
                Container{
                    Key: "gallery-content",
                    FlexGrow: 1.0,
                    FlexShrink: 1.0,
                    Height: GalleryTheme.Full,
                    Position: PositionType.Relative,
                    OverflowX: Overflow.Hidden,
                    OverflowY: Overflow.Hidden,
                    Padding: hEdges(Compact ? 20 : 36, 18),
                    AlignItems: AlignItems.Center,
                    JustifyContent: JustifyContent.Center,
                    GalleryStageView.Build(catalog, currentShowcase, Compact, Assets, Programs, attachedWindow),
                },
            },
            GalleryNavigationView.StatusBar(catalog, currentShowcase, Compact),
            Container{
                Key: "gallery-frame",
                Position: PositionType.Absolute,
                Left: 1,
                Top: 1,
                Right: 1,
                Bottom: 1,
                BorderWidth: 1,
                BorderColor: GalleryTheme.BorderStrong,
                BorderRadius: 7,
                HitTestSelf: false,
            },
        }
    }
}
