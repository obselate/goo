package GooGallery

import Goo
import System

class NativeGlassCell : Cell {
    internal var Window Window?
    private var solid bool
    private var name string = "Untitled studio"

    protected override func Build() Blob -> Container{
        Width: Length.Percent(100),
        Height: Length.Percent(100),
        Padding: 28,
        Gap: 18,
        Color: Color.Parse("#eceded"),
        FontFamily: GalleryTheme.ElementFontFamily,
        FontSize: 14,
        Text{Content: "GOO / INK", Color: Color.Parse("#b8bfc9"), FontSize: 12},
        Text{Content: "Desktop glass", FontFamily: GalleryTheme.GalleryFontFamily, FontSize: 28},
        Text{Content: "Move this window over another app to see the native blur.", Color: Color.Parse("#b8bfc9")},
        Container{
            Padding: 20,
            Gap: 12,
            BorderRadius: 10,
            BorderWidth: 1,
            BorderColor: Color.Parse("#333947"),
            BackgroundColor: Color.Parse("#11141b").WithOpacity(0.92),
            Text{Content: "Workspace name", FontWeight: 500},
            TextEntry{
                Value: name,
                Height: 34,
                Padding: Edges{Left: 10, Right: 10},
                BackgroundColor: Color.Parse("#090b10"),
                BorderColor: Color.Parse("#6b7385"),
                BorderWidth: 1,
                BorderRadius: 6,
                FocusStyle: Style{BorderColor: Color.Parse("#6fa6de")},
                OnChange: (value string) -> {
                    name = value
                },
            },
            Text{
                Content: "Text and controls stay sharp over the desktop material.",
                Color: Color.Parse("#9099a8"),
                FontSize: 12
            },
        },
        Container{
            FlexDirection: FlexDirection.Row,
            Gap: 10,
            Button{
                Height: 34,
                Padding: Edges{Left: 14, Right: 14},
                BorderRadius: 6,
                BackgroundColor: Color.Parse("#478ad1"),
                Color: Color.Parse("#090b10"),
                OnClick: () -> SetSolid(false),
                Text{Content: "Native glass", FontWeight: 600},
            },
            Button{
                Height: 34,
                Padding: Edges{Left: 14, Right: 14},
                BorderRadius: 6,
                BorderWidth: 1,
                BorderColor: Color.Parse("#6b7385"),
                BackgroundColor: Color.Parse("#11141b"),
                OnClick: () -> SetSolid(true),
                Text{Content: "Solid surface", FontWeight: 600},
            },
        },
        Text{
            Content: solid ? "Solid Ink surface" : (
                Window?.BackdropAvailable == true ? "Native compositor blur available" : "Native blur unavailable. Solid fallback active."
            ),
            Color: Color.Parse("#b8bfc9"),
            FontSize: 12,
        },
    }

    internal func Refresh() {
        Rebuild()
    }

    private func SetSolid(value bool) {
        solid = value
        if let window = Window {
            window.Backdrop = value ? WindowBackdrop.Opaque : WindowBackdrop.Blurred
            window.Background = Color.Parse("#090b10").WithOpacity(value ? 1.0 : 0.78)
        }
    }
}

class NativeGlassWindow {
    shared {
        internal func Run() {
            let root = NativeGlassCell{}
            let window = Window{
                Title: "Goo Ink - native desktop glass",
                Size: LayoutSize(660, 430),
                MinSize: LayoutSize(520, 400),
                Backdrop: WindowBackdrop.Blurred,
                BackdropFallbackColor: Color.Parse("#090b10"),
                Background: Color.Parse("#090b10").WithOpacity(0.78),
                Root: root,
            }
            root.Window = window
            window.Open()
            root.Refresh()
            var available = window.BackdropAvailable
            window.Every(
                TimeSpan.FromMilliseconds(1000.0),
                () -> {
                    if available != window.BackdropAvailable {
                        available = window.BackdropAvailable
                        root.Refresh()
                    }
                }
            )
            Application.Run(window)
        }
    }
}
