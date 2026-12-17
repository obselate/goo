package GooGallery

import Goo
import System
import System.Collections.Generic

internal class GalleryNavigationView {
    shared {
        internal func TopBar(
            catalog GalleryCatalog,
            currentShowcase int32,
            compact bool,
            window Window?,
            onSelect Action[int32]
        ) Row {
            let curCh = catalog.Showcases[currentShowcase].Chapter
            let ov = catalog.FirstShowcase(-1)
            let tab = (lbl string, idx int32, on bool) -> {
                let b = GalleryTheme.ClickBtn(
                    on ? GalleryTheme.SurfaceRaised : Color.Transparent,
                    GalleryTheme.SurfaceRaised,
                    () -> onSelect(idx),
                    Text{
                        Content: lbl,
                        FontSize: 11,
                        FontWeight: on ? 700 : 500,
                        Color: on ? GalleryTheme.Ink : GalleryTheme.InkMuted,
                        TextAlign: TextAlign.Center,
                    },
                    border: on ? GalleryTheme.BorderStrong : Color.Transparent,
                    hoverBorder: GalleryTheme.Border,
                    radius: 6,
                    height: 28,
                    padX: 10
                )
                b.Key = "chapter-tab-$idx"
                return b
            }
            let tabs = List[Blob](){tab("Overview", ov, currentShowcase == ov)}
            for i in 0 ... catalog.Chapters.Length {
                tabs.Add(tab(catalog.Chapters[i].TabLabel, catalog.FirstShowcase(i), curCh == i))
            }
            let winBtn = (icon string, lbl string, danger bool, fn Action) -> Button{
                Key: "window-control-$lbl",
                Width: 30,
                Height: 30,
                BackgroundColor: Color.Transparent,
                BorderWidth: 1,
                BorderColor: Color.Transparent,
                BorderRadius: 4,
                Cursor: Cursor.Pointer,
                Focusable: true,
                AlignItems: AlignItems.Center,
                JustifyContent: JustifyContent.Center,
                TransitionDuration: TimeSpan.FromMilliseconds(80),
                HoverStyle: Style{
                    BackgroundColor: danger ? rgb(127, 29, 29) : GalleryTheme.SurfaceRaised,
                    BorderColor: danger ? rgb(185, 28, 28) : GalleryTheme.Border,
                },
                Accessibility: Accessibility{Role: AccessibilityRole.Button, Name: lbl},
                OnClick: fn,
                GalleryTheme.Icon(icon, 17, danger ? rgb(248, 113, 113) : GalleryTheme.InkMuted),
            }
            return Row{
                Key: "gallery-top-bar",
                Width: GalleryTheme.Full,
                Height: 48,
                MinHeight: 48,
                DragsWindow: true,
                Padding: Edges{Left: compact ? 16 : 20, Right: 6},
                AlignItems: AlignItems.Center,
                JustifyContent: JustifyContent.SpaceBetween,
                BackgroundColor: GalleryTheme.Surface,
                BorderWidth: Edges{Bottom: 1},
                BorderColor: GalleryTheme.Border,
                Row{
                    Key: "gallery-brand",
                    AlignItems: AlignItems.Center,
                    GalleryTheme.Txt("Goo UI gallery", 13, GalleryTheme.Ink, 700)
                },
                Row{Key: "gallery-tabs", AlignItems: AlignItems.Center, Gap: 4, Children: tabs},
                Row{
                    Key: "gallery-window-controls",
                    AlignItems: AlignItems.Center,
                    Gap: 2,
                    winBtn(
                        GalleryTheme.IconMinimize,
                        "Minimize",
                        false,
                        () -> {
                            if let t = window {
                                t.State = WindowState.Minimized
                            }
                        }
                    ),
                    winBtn(
                        GalleryTheme.IconMaximize,
                        "Maximize or restore",
                        false,
                        () -> {
                            if let t = window {
                                t.State = t.State == WindowState.Maximized ? WindowState.Normal : WindowState.Maximized
                            }
                        }
                    ),
                    winBtn(
                        GalleryTheme.IconClose,
                        "Close",
                        true,
                        () -> {
                            window?.RequestClose()
                        }
                    ),
                },
            }
        }

        internal func Rail(catalog GalleryCatalog, currentShowcase int32, compact bool, onSelect Action[int32]) Column {
            let hdr = (title string, key string) -> Container{
                Key: key,
                Width: GalleryTheme.Full,
                Padding: Edges{Top: 10, Bottom: 4, Left: 8},
                Text{Content: title, FontSize: 9, FontWeight: 800, LetterSpacing: 1.2, Color: GalleryTheme.InkSubtle},
            }
            let item = (idx int32) -> {
                let on = currentShowcase == idx
                return Button{
                    Key: "rail-item-$idx",
                    Width: GalleryTheme.Full,
                    Height: 30,
                    Padding: hEdges(8),
                    FlexDirection: FlexDirection.Row,
                    AlignItems: AlignItems.Center,
                    JustifyContent: JustifyContent.Start,
                    Position: PositionType.Relative,
                    BackgroundColor: on ? GalleryTheme.SurfaceRaised : Color.Transparent,
                    BorderRadius: 4,
                    Cursor: Cursor.Pointer,
                    Focusable: true,
                    TransitionDuration: GalleryTheme.FastTransition,
                    HoverStyle: Style{BackgroundColor: GalleryTheme.SurfaceRaised},
                    OnClick: () -> onSelect(idx),
                    Container{
                        Key: "active-marker",
                        Display: on ? Display.Flex : Display.None,
                        Position: PositionType.Absolute,
                        Left: 0,
                        Top: 5,
                        Bottom: 5,
                        Width: 2,
                        BorderRadius: 1,
                        BackgroundColor: GalleryTheme.Accent,
                        HitTestSelf: false,
                    },
                    Text{
                        Key: "index",
                        Content: (idx + 1).ToString("D2"),
                        FlexShrink: 0,
                        FontSize: 10,
                        FontWeight: 700,
                        Color: on ? GalleryTheme.AccentStrong : GalleryTheme.InkSubtle,
                        Margin: Edges{Right: 8},
                    },
                    Text{
                        Key: "title",
                        Content: catalog.Showcases[idx].Title,
                        MinWidth: 0,
                        FlexGrow: 1,
                        FlexShrink: 1,
                        FontSize: 11,
                        FontWeight: on ? 650 : 450,
                        Color: on ? GalleryTheme.Ink : GalleryTheme.InkMuted,
                        TextTrimming: TextTrimming.Ellipsis,
                        TextMaxLines: 1,
                    },
                }
            }
            let items = List[Blob](){hdr("OVERVIEW", "rail-section-overview"), item(catalog.FirstShowcase(-1))}
            for ch in 0 ... catalog.Chapters.Length {
                items.Add(hdr(catalog.Chapters[ch].RailLabel, "rail-section-$ch"))
                for sc in 0 ... catalog.Showcases.Length {
                    if catalog.Showcases[sc].Chapter == ch {
                        items.Add(item(sc))
                    }
                }
            }
            return Column{
                Key: "gallery-rail",
                Width: 220,
                Height: GalleryTheme.Full,
                Display: compact ? Display.None : Display.Flex,
                BackgroundColor: GalleryTheme.SidebarBackground,
                BorderWidth: Edges{Right: 1},
                BorderColor: GalleryTheme.Border,
                OverflowY: Overflow.Scroll,
                Padding: Edges{Top: 6, Bottom: 16, Left: 6, Right: 6},
                Gap: 1,
                Children: items,
            }
        }

        internal func StatusBar(catalog GalleryCatalog, currentShowcase int32, compact bool) Row {
            let ch = catalog.Showcases[currentShowcase].Chapter
            return Row{
                Key: "gallery-status-bar",
                Width: GalleryTheme.Full,
                Height: 26,
                MinHeight: 26,
                Padding: Edges{Left: compact ? 20 : 28, Right: compact ? 16 : 20},
                AlignItems: AlignItems.Center,
                JustifyContent: JustifyContent.Start,
                BackgroundColor: GalleryTheme.Surface,
                BorderWidth: Edges{Top: 1},
                BorderColor: GalleryTheme.Border,
                Text{
                    Content: ch >= 0 ? catalog.Chapters[ch].Sentence : catalog.OpeningSentence,
                    FontSize: 11,
                    Color: GalleryTheme.InkMuted,
                    TextTrimming: TextTrimming.Ellipsis,
                    TextMaxLines: 1,
                },
            }
        }
    }
}
