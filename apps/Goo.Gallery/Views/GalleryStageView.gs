package GooGallery

import Goo

internal class GalleryStageView {
    shared {
        internal func Build(
            catalog GalleryCatalog,
            currentShowcase int32,
            compact bool,
            assets GalleryMathAssets,
            programs GalleryShaderPrograms,
            window Window?
        ) Blob {
            let s = catalog.Showcases[currentShowcase]
            let surfacesActive = s.Chapter == 1
            let host = (key string, visible bool, child Blob) -> Container{
                Key: key,
                Display: visible ? Display.Flex : Display.None,
                Position: PositionType.Absolute,
                Left: 0,
                Top: 0,
                Right: 0,
                Bottom: 0,
                AlignItems: AlignItems.Center,
                JustifyContent: JustifyContent.Center,
                child,
            }
            let transient Blob = currentShowcase == 0
            ? Cell.Mount[Hero, HeroCell](Hero(programs, compact, true), "showcase-hero")
            : switch s.Chapter {
                case 0: Cell.Mount[ComposeChapter, ComposeChapterCell](
                    ComposeChapter(s.Local, window),
                    "showcase-compose"
                )
                case 1: Container{Key: "showcase-surfaces-placeholder", Display: Display.None}
                case 2: Cell.Mount[MotionChapter, MotionChapterCell](
                    MotionChapter(assets, programs, compact, s.Local, true),
                    "showcase-motion"
                )
                case 3: Cell.Mount[ShaderLab, ShaderLabCell](
                    ShaderLab(programs, false, s.Local, true),
                    "showcase-shaders"
                )
                default: Container{Key: "showcase-empty", Display: Display.None}
            }
            return Container{
                Key: "gallery-stage",
                Width: GalleryTheme.Full,
                Height: GalleryTheme.Full,
                MinWidth: 0,
                MinHeight: 0,
                Position: PositionType.Relative,
                host(
                    "persistent-surfaces-host",
                    surfacesActive,
                    Cell.Mount[StateSurfacesChapter, StateSurfacesChapterCell](
                        StateSurfacesChapter(compact, surfacesActive),
                        "showcase-surfaces"
                    )
                ),
                host("transient-showcase-host", !surfacesActive, transient),
            }
        }
    }
}
