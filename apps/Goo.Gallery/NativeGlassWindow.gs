package GooGallery

import Goo
import System

class NativeGlassCell : Cell {
    internal var Window Window?
    private var solid bool
    private var name string = "Untitled studio"

    protected override func Build() Blob {
        let muted = Color.Parse("#b8bfc9")
        let setSolid = (v bool) -> {
            solid = v
            if let w = Window {
                w.Backdrop = v ? WindowBackdrop.Opaque : WindowBackdrop.Blurred
                w.Background = Color.Parse("#090b10").WithOpacity(v ? 1.0 : 0.78)
            }
        }
        let btn = (lbl string, prim bool, v bool) -> Button{
            Height: 34,
            Padding: hEdges(14),
            BorderRadius: 6,
            BorderWidth: prim ? 0 : 1,
            BorderColor: prim ? Color.Transparent : Color.Parse("#6b7385"),
            BackgroundColor: Color.Parse(prim ? "#478ad1" : "#11141b"),
            Color: Color.Parse(prim ? "#090b10" : "#eceded"),
            OnClick: () -> setSolid(v),
            Text{Content: lbl, FontWeight: 600},
        }
        let status = solid ? "Solid Ink surface"
        : Window?.BackdropAvailable == true ? "Native compositor blur available"
        : "Native blur unavailable. Solid fallback active."
        return Container{
            Width: GalleryTheme.Full,
            Height: GalleryTheme.Full,
            Padding: 28,
            Gap: 18,
            Color: Color.Parse("#eceded"),
            FontFamily: GalleryTheme.ElementFontFamily,
            FontSize: 14,
            GalleryTheme.Txt("GOO / INK", 12, muted),
            Text{Content: "Desktop glass", FontFamily: GalleryTheme.GalleryFontFamily, FontSize: 28},
            Text{Content: "Move this window over another app to see the native blur.", Color: muted},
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
                    Padding: hEdges(10),
                    BackgroundColor: Color.Parse("#090b10"),
                    BorderColor: Color.Parse("#6b7385"),
                    BorderWidth: 1,
                    BorderRadius: 6,
                    FocusStyle: Style{BorderColor: Color.Parse("#6fa6de")},
                    OnChange: (v string) -> {
                        name = v
                    },
                },
                GalleryTheme.Txt("Text and controls stay sharp over the desktop material.", 12, Color.Parse("#9099a8")),
            },
            Row{Gap: 10, btn("Native glass", true, false), btn("Solid surface", false, true)},
            GalleryTheme.Txt(status, 12, muted),
        }
    }

    internal func Refresh() {
        Rebuild()
    }
}

class NativeGlassWindow {
    shared {
        internal func Run() {
            let root = NativeGlassCell{}
            let bg = Color.Parse("#090b10")
            let w = Window{
                Title: "Goo Ink - native desktop glass",
                Size: LayoutSize(660, 430),
                MinSize: LayoutSize(520, 400),
                Backdrop: WindowBackdrop.Blurred,
                BackdropFallbackColor: bg,
                Background: bg.WithOpacity(0.78),
                Root: root,
            }
            root.Window = w
            w.Open()
            root.Refresh()
            var avail = w.BackdropAvailable
            w.Every(
                TimeSpan.FromMilliseconds(1000),
                () -> {
                    if avail != w.BackdropAvailable {
                        avail = w.BackdropAvailable
                        root.Refresh()
                    }
                }
            )
            Application.Run(w)
        }
    }
}
