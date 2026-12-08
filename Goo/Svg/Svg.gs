package Goo

import System
import System.IO

/// Reports invalid or unsupported SVG content.
public class SvgParseException : FormatException {
    /// Creates an SVG parse failure with an optional inner exception.
    /// @param message The parse failure description.
    /// @param innerException The optional underlying failure.
    public init(message string, innerException Exception? = nil) : base(message, innerException) { }
}

/// Owns a parsed, immutable SVG document that can be displayed by Svg elements.
public class SvgSource {
    internal let Asset VectorAsset

    internal init(asset VectorAsset) {
        Asset = asset
    }

    /// Gets the view-box x origin.
    public prop ViewBoxX float64 { get -> Asset.ViewBoxX }
    /// Gets the view-box y origin.
    public prop ViewBoxY float64 { get -> Asset.ViewBoxY }
    /// Gets the view-box width.
    public prop ViewBoxWidth float64 { get -> Asset.ViewBoxWidth }
    /// Gets the view-box height.
    public prop ViewBoxHeight float64 { get -> Asset.ViewBoxHeight }

    internal prop HasPlaybackTracks bool { get -> Asset.HasPlaybackTracks }
    internal prop NodeCount int32 { get -> Asset.NodeCount }

    shared {
        /// Parses SVG text into a reusable SvgSource.
        /// @param source The SVG document text.
        /// @returns The reusable SVG source.
        /// @exception ArgumentNullException when source is nil.
        /// @exception SvgParseException when the SVG is invalid or unsupported.
        public func Parse(source string) SvgSource {
            ArgumentNullException.ThrowIfNull(source, paramName: "source")
            return SvgSource(SvgParser.ParseText(source))
        }

        /// Loads SVG from the current stream position and leaves the stream open.
        /// @param stream The readable SVG source.
        /// @returns The reusable SVG source.
        /// @exception ArgumentNullException when stream is nil.
        /// @exception SvgParseException when reading or parsing fails.
        public func Load(stream Stream) SvgSource {
            ArgumentNullException.ThrowIfNull(stream, paramName: "stream")
            return SvgSource(SvgParser.LoadStream(stream, "<stream>"))
        }

        /// Loads an SVG file into a reusable SvgSource.
        /// @param path The SVG file path.
        /// @returns The reusable SVG source.
        /// @exception ArgumentException when path is empty or whitespace.
        /// @exception ArgumentNullException when path is nil.
        /// @exception SvgParseException when reading or parsing fails.
        public func Load(path string) SvgSource {
            ArgumentException.ThrowIfNullOrWhiteSpace(path, paramName: "path")
            return SvgSource(SvgParser.LoadFile(path))
        }
    }
}
