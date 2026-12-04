package Goo.Svg

import Goo
import System
import System.IO

// Internal bridge for precompiled Goo.Widgets 0.23.2 used by Goo.DevTools until Goo.Widgets upgrades to Goo.Svg in package Goo.
internal class Svg {
    private init() { }

    shared {
        internal func Parse(source string) VectorAsset {
            ArgumentNullException.ThrowIfNull(source, paramName: "source")
            return SvgParser.ParseText(source)
        }

        internal func Load(stream Stream) VectorAsset {
            ArgumentNullException.ThrowIfNull(stream, paramName: "stream")
            return SvgParser.LoadStream(stream, "<stream>")
        }

        internal func Load(path string) VectorAsset {
            ArgumentException.ThrowIfNullOrWhiteSpace(path, paramName: "path")
            return SvgParser.LoadFile(path)
        }
    }
}
