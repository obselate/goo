package GooGallery

import Goo

internal class GalleryStageView {
    shared {
        private func Transient(
            catalog GalleryCatalog,
            currentShowcase int32,
            compact bool,
            assets GalleryMathAssets,
            programs GalleryShaderPrograms,
            window Window?
        ) Blob {
            if currentShowcase == 0 {
                return Cell.Mount[Hero, HeroCell](
                    Hero(){Programs = programs, Compact = compact, Active = true},
                    "showcase-hero"
                )
            }
            let showcase = catalog.Showcases[currentShowcase]
            return switch showcase.Chapter {
                case 0: Cell.Mount[ComposeChapter, ComposeChapterCell](
                    ComposeChapter(){Showcase = showcase.Local, Window = window},
                    "showcase-compose"
                )
                case 1: Container{Key: "showcase-surfaces-placeholder", Display: Display.None}
                case 2: Cell.Mount[MotionChapter, MotionChapterCell](
                    MotionChapter(){
                        Assets = assets,
                        Programs = programs,
                        Compact = compact,
                        Showcase = showcase.Local,
                        Active = true
                    },
                    "showcase-motion"
                )
                case 3: Cell.Mount[ShaderLab, ShaderLabCell](
                    ShaderLab(){Programs = programs, Compact = false, Showcase = showcase.Local, Active = true},
                    "showcase-shaders"
                )
                default: Container{Key: "showcase-empty", Display: Display.None}
            }
        }

        internal func Build(
            catalog GalleryCatalog,
            currentShowcase int32,
            compact bool,
            assets GalleryMathAssets,
            programs GalleryShaderPrograms,
            window Window?
        ) Blob {
            let showcase = catalog.Showcases[currentShowcase]
            let surfacesActive = showcase.Chapter == 1
            let transient = Transient(catalog, currentShowcase, compact, assets, programs, window)
            return Container{
                Key: "gallery-stage",
                Width: Length.Percent(100),
                Height: Length.Percent(100),
                MinWidth: 0,
                MinHeight: 0,
                Position: PositionType.Relative,
                Container{
                    Key: "persistent-surfaces-host",
                    Display: if surfacesActive {
                        Display.Flex
                    } else {
                        Display.None
                    },
                    Position: PositionType.Absolute,
                    Left: 0,
                    Top: 0,
                    Right: 0,
                    Bottom: 0,
                    AlignItems: AlignItems.Center,
                    JustifyContent: JustifyContent.Center,
                    Cell.Mount[StateSurfacesChapter, StateSurfacesChapterCell](
                        StateSurfacesChapter(){Compact = compact, Active = surfacesActive},
                        "showcase-surfaces"
                    ),
                },
                Container{
                    Key: "transient-showcase-host",
                    Display: if surfacesActive {
                        Display.None
                    } else {
                        Display.Flex
                    },
                    Position: PositionType.Absolute,
                    Left: 0,
                    Top: 0,
                    Right: 0,
                    Bottom: 0,
                    AlignItems: AlignItems.Center,
                    JustifyContent: JustifyContent.Center,
                    transient,
                },
            }
        }
    }
}
