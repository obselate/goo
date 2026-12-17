package GooGallery

internal data struct GallerySpecimenTile(Index int32, Value int32) { }

internal data struct GalleryTileWorkerResult(Index int32, Rank int64) { }

internal data struct GalleryFibonacciPlacement(Left float64, Top float64, Size float64) { }

internal func galleryFibonacciPlacement(slot int32, orientation int32) GalleryFibonacciPlacement {
    let p = switch slot {
        case 0: GalleryFibonacciPlacement(24, 5, 1)
        case 1: GalleryFibonacciPlacement(25, 5, 1)
        case 2: GalleryFibonacciPlacement(24, 6, 2)
        case 3: GalleryFibonacciPlacement(21, 5, 3)
        case 4: GalleryFibonacciPlacement(21, 0, 5)
        case 5: GalleryFibonacciPlacement(26, 0, 8)
        case 6: GalleryFibonacciPlacement(21, 8, 13)
        default: GalleryFibonacciPlacement(0, 0, 21)
    }
    return switch orientation {
        case 1: GalleryFibonacciPlacement(21.0 - p.Top - p.Size, p.Left, p.Size)
        case 2: GalleryFibonacciPlacement(34.0 - p.Left - p.Size, 21.0 - p.Top - p.Size, p.Size)
        case 3: GalleryFibonacciPlacement(p.Top, 34.0 - p.Left - p.Size, p.Size)
        default: p
    }
}
