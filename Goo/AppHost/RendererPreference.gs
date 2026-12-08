package Goo

import Goo.Embedding

/// Selects the renderer for windows and offscreen sessions Goo creates.
/// A window attached to an EmbeddedWindowHost renders with the Vulkan device of its host.
public enum RendererPreference {
    /// Tries Vulkan first, then the built-in software renderer.
    Automatic;
    /// Uses the Vulkan renderer only. The built-in software renderer is not used.
    Vulkan;
    /// Uses the built-in software renderer only. Custom shader effects are not drawn.
    Software;
}
