package GooGallery

internal data struct GalleryChapter(Name string, TabLabel string, Title string, Sentence string, RailLabel string) { }

internal data struct GalleryShowcase(Chapter int32, Local int32, Title string) { }

internal class GalleryCatalog {
    internal let Chapters[]GalleryChapter = []GalleryChapter{
        GalleryChapter(
            "compose",
            "Compose",
            "Compose and Layout",
            "Retained identity through keyed children, flex composition, "
            + "and a poster stage that answers its constraints.",
            "LAYOUT & FLEX"
        ),
        GalleryChapter(
            "surfaces",
            "Surfaces",
            "One State, Many Surfaces",
            "One retained phrase travels through a tactile fridge, drawn ink, and a deterministic cipher.",
            "RETAINED SURFACES"
        ),
        GalleryChapter(
            "motion",
            "Motion",
            "Motion & Dynamics",
            "Closed-form physical simulations, continuous velocity retargeting, "
            + "and a comprehensive gallery of interactive UI controls.",
            "MOTION & DYNAMICS"
        ),
        GalleryChapter(
            "shaders",
            "Shaders",
            "Shader Lab",
            "Three native fragment programs: procedural raycasting, radial light, and dither.",
            "VULKAN SHADERS"
        ),
    }
    internal let Showcases[]GalleryShowcase = []GalleryShowcase{
        GalleryShowcase(-1, 0, "Goo"),
        GalleryShowcase(0, 0, "Keyed Fibonacci tiles"),
        GalleryShowcase(0, 1, "Live modular poster"),
        GalleryShowcase(1, 0, "One State, Many Surfaces"),
        GalleryShowcase(2, 0, "Kinetic Physics & UI Dynamics"),
        GalleryShowcase(2, 1, "UI Component Gallery"),
        GalleryShowcase(3, 0, "3D World"),
        GalleryShowcase(3, 1, "Radial Light"),
        GalleryShowcase(3, 2, "Dither"),
    }
    internal let OpeningSentence string =
    "A retained interface rendered as one focused, interactive exhibit at a time."

    internal func ChapterIndex(name string) int32 {
        for i in 0 ... Chapters.Length {
            if Chapters[i].Name == name {
                return i
            }
        }
        return -1
    }

    internal func FirstShowcase(chapter int32) int32 {
        for i in 0 ... Showcases.Length {
            if Showcases[i].Chapter == chapter {
                return i
            }
        }
        return -1
    }
}
