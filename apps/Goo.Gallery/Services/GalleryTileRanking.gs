package GooGallery

import Gsharp.Extensions.Go

func GalleryRankTile(index int32, value int32, generation int32, output chan[GalleryTileWorkerResult]) {
    var rank = int64(index + 1) * 104729 + int64(value + generation) * 13007
    for i in 0 ... 4096 {
        rank = (rank * 48271 + int64(value * 97 + i)) % 2147483629
    }
    output <- GalleryTileWorkerResult(index, rank)
}
