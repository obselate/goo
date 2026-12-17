package GooGallery

import Goo
import System
import System.Collections.Generic

class GallerySurfaceLetter {
    internal let Id int32
    internal let SourceIndex int32
    internal let Character char
    internal var Magnet Point
    internal var MagnetRotation float64
    internal var RestoreFrom Point
    internal var RestoreRotation float64
    internal var DrawerTarget Point
    internal var DrawerRotation float64
    internal var DrawerRank int32
    internal var TransitionFrom Point
    internal var TransitionRotation float64
    internal var TransitionScale float64 = 1.0

    internal init(id int32, sourceIndex int32, character char, magnet Point, rotation float64) {
        Id = id
        SourceIndex = sourceIndex
        Character = character
        Magnet = magnet
        MagnetRotation = rotation
        RestoreFrom = magnet
        RestoreRotation = rotation
        DrawerTarget = magnet
        DrawerRotation = rotation
        DrawerRank = id
        TransitionFrom = magnet
        TransitionRotation = rotation
    }
}

internal data struct GalleryCipherStep(
    BeforeSlots[]int32,
    AfterSlots[]int32,
    MovingId int32,
    FromSlot int32,
    ToSlot int32
) { }

class GalleryHandGlyph {
    internal let RevealBias float64
    internal let PenPoints[]Point

    internal init(length float64, penPoints[]Point) {
        RevealBias = Math.Clamp(length / 180.0, 0.72, 1.18)
        PenPoints = penPoints
    }

    internal func Reveal(progress float64) float64 -> Math.Pow(Math.Clamp(progress, 0.0, 1.0), RevealBias)

    internal func Pen(progress float64) Point {
        if PenPoints.Length == 0 {
            return Point{X: 50.0, Y: 50.0}
        }
        if PenPoints.Length == 1 {
            return PenPoints[0]
        }
        let scaled = Math.Clamp(progress, 0.0, 1.0) * float64(PenPoints.Length - 1)
        let index = int32(Math.Floor(scaled))
        if index >= PenPoints.Length - 1 {
            return PenPoints[PenPoints.Length - 1]
        }
        return GalleryTheme.LerpPt(PenPoints[index], PenPoints[index + 1], scaled - float64(index))
    }
}

class GalleryHandAlphabet {
    private let glyphs Dictionary[char, GalleryHandGlyph] = Dictionary[char, GalleryHandGlyph]()

    internal init() {
        for spec in[]string{
            "S 220 82 18 52 7 20 30 48 49 77 68 55 93 16 81",
            "t 160 56 10 54 45 53 78 73 82 27 37 78 37",
            "a 190 77 76 71 42 50 36 22 65 47 84 76 58 76 88",
            "e 180 23 61 42 35 78 55 23 64 48 91 80 76",
            "c 140 79 45 52 31 22 62 48 93 81 76",
            "r 120 28 88 29 38 29 51 52 34 77 44",
            "o 170 74 48 50 30 22 61 52 94 75 77 74 48",
            "s 160 75 43 48 32 26 52 53 66 73 77 48 94 22 84",
            "u 170 25 39 25 70 46 91 75 70 76 39 76 88",
            "f 150 65 13 38 18 36 88 18 39 76 39",
        } {
            let tok = spec.Split(' ')
            let pts = [(tok.Length - 2) / 2]Point
            for i in 0 ... pts.Length {
                pts[i] = Point{X: float64(Int32.Parse(tok[2 + i * 2])), Y: float64(Int32.Parse(tok[3 + i * 2]))}
            }
            glyphs[tok[0][0]] = GalleryHandGlyph(float64(Int32.Parse(tok[1])), pts)
        }
    }

    internal func Glyph(value char) GalleryHandGlyph -> glyphs[value]
}
