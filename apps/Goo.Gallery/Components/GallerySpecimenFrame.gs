package GooGallery

import Goo
import System.Collections.Generic

func GallerySpecimen(name string, hint string, content Blob) Container -> Container{
    Width: Length.Percent(100),
    Height: Length.Percent(100),
    FlexGrow: 1.0,
    FlexShrink: 1.0,
    MinHeight: 0,
    MinWidth: 0,
    GalleryTheme.Frame(
        List[Blob](){
            Container{Key: "spec-name", Width: Length.Percent(100), FlexShrink: 0.0, GalleryTheme.SpecimenName(name)},
            Container{
                Key: "spec-content",
                Width: Length.Percent(100),
                FontFamily: GalleryTheme.ElementFontFamily,
                FlexGrow: 1.0,
                FlexShrink: 1.0,
                MinHeight: 0,
                MinWidth: 0,
                OverflowX: Overflow.Hidden,
                OverflowY: Overflow.Hidden,
                content,
            },
            Container{Key: "spec-hint-host", Width: Length.Percent(100), FlexShrink: 0.0, GalleryTheme.Hint(hint)},
        }
    ),
}
