package Goo.Embedding

import Goo
import System
import System.Collections.Generic
import System.Linq

/// Runs one window without a display and draws it on the CPU, so tests can use an app and check what it shows.
/// Create, use, and dispose it on one thread.
public sealed class HeadlessWindowHost : EmbeddedWindowHost {
  private let semantics HeadlessAccessibility = HeadlessAccessibility()

  /// Opens a window that shows a Cell and runs its first frame.
  /// @param root The unattached Cell to show.
  /// @param width The window width in logical units.
  /// @param height The window height in logical units.
  /// @param scale The number of pixels per logical unit.
  /// @exception ArgumentOutOfRangeException when the size or scale is not positive
  public init(root Cell, width int32 = 800, height int32 = 600, scale float64 = 1.0) {
    ArgumentNullException.ThrowIfNull(root, "root")
    ArgumentOutOfRangeException.ThrowIfNegativeOrZero(width, "width")
    ArgumentOutOfRangeException.ThrowIfNegativeOrZero(height, "height")
    if !Double.IsFinite(scale) || scale <= 0.0 { throw ArgumentOutOfRangeException("scale") }
    AccessibilityAdapter = semantics
    try {
      let _ = Goo.Window{ Root: root }.Attach(this)
      Resize(width, height, toPixels(width, scale), toPixels(height, scale))
      AttachPresentation()
      SetFocused(true)
      RenderFrame()
    } catch (_ Exception) {
      Dispose()
      rethrow
    }
  }

  /// Runs the next frame, 1/60 second after the last one.
  public func RenderFrame() -> RenderFrame(TimeSpan.FromSeconds(1.0 / 60.0))

  /// Finds the element with a role and label in the accessibility tree.
  /// @param role The element's accessibility role.
  /// @param label The accessible name, or the content of a Text without one. Nil matches any label.
  /// @returns The element, or nil when there is none.
  /// @exception InvalidOperationException when more than one element matches
  public func Find(role AccessibilityRole, label string? = nil) AccessibilityNode? {
    let found = nodes(semantics.Tree?.Root)
      .Where(n -> n.Role == role && (label == nil || labelOf(n) == label)).ToArray()
    if found.Length > 1 {
      throw InvalidOperationException("${found.Length} elements match ${describe(role, label)}")
    }
    return found.Length == 0 ? nil : found[0]
  }

  /// Clicks the element with a role and label, then runs a frame.
  /// @param role The element's accessibility role.
  /// @param label The accessible name, or the content of a Text without one. Nil matches any label.
  /// @exception InvalidOperationException unless exactly one element matches and it is visible
  public func Click(role AccessibilityRole, label string? = nil) {
    if let node = Find(role, label) {
      Click(node)
      return
    }
    let shown = string.Join(", ", nodes(semantics.Tree?.Root).Where(n -> labelOf(n) != "")
      .Select(n -> describe(n.Role, labelOf(n))))
    throw InvalidOperationException("No element matches ${describe(role, label)}. The window has: $shown")
  }

  /// Clicks the center of the visible part of an element, then runs a frame.
  /// @param node An element from this window's current accessibility tree.
  /// @exception InvalidOperationException when no part of the element is visible
  public func Click(node AccessibilityNode) {
    ArgumentNullException.ThrowIfNull(node, "node")
    guard let bounds = node.VisibleBounds else {
      throw InvalidOperationException("${describe(node.Role, labelOf(node))} is not visible")
    }
    let scale = Window!!.UiScale
    let x = (bounds.X + bounds.Width / 2.0) * scale
    let y = (bounds.Y + bounds.Height / 2.0) * scale
    Input.PointerPress(1L, PointerDevice.Mouse, x, y, PointerButton.Primary, KeyModifiers.None, 1.0F)
    Input.PointerRelease(1L, PointerDevice.Mouse, x, y, PointerButton.Primary, KeyModifiers.None, 0.0F)
    RenderFrame()
  }

  /// Types into the focused text field, then runs a frame.
  /// @exception InvalidOperationException when no text field accepts the text
  public func TypeText(text string) {
    if !Input.CommitText(text) { throw InvalidOperationException("No focused text field accepts text") }
    RenderFrame()
  }

  /// Runs a frame without advancing time, then copies what the window shows.
  public func Capture() WindowCapture {
    RenderFrame(TimeSpan.Zero)
    let window = Window!!
    if window.requestCaptureInternal(nil) == WindowReadbackRequestStatus.Accepted {
      if let capture = window.pollCaptureInternal() { return capture }
    }
    throw InvalidOperationException("The window could not be captured")
  }

  internal override func CreateRenderTarget(bridge EmbeddedWindowBridge) WindowRenderTarget ->
    SoftwareWindowTarget(HeadlessSurface())

  protected override func RequestFrame() { }

  shared {
    private func toPixels(size int32, scale float64) int32 ->
      Math.Max(1, checked(int32(Math.Round(size * scale, MidpointRounding.AwayFromZero))))

    private func nodes(node AccessibilityNode?) IEnumerable[AccessibilityNode] ->
      node == nil ? Array.Empty[AccessibilityNode]() : node.Children.SelectMany(nodes).Prepend(node)

    private func labelOf(node AccessibilityNode) string ->
      node.Name == "" && node.Role == AccessibilityRole.Text ? node.Value : node.Name

    private func describe(role AccessibilityRole, label string?) string ->
      label == nil ? role.ToString() : "$role '$label'"
  }
}

internal sealed class HeadlessAccessibility : AccessibilityAdapter {
  internal var Tree AccessibilityTree?

  public func Update(tree AccessibilityTree) { Tree = tree }
}

/// Accepts frames that nothing displays.
internal sealed class HeadlessSurface : SoftwareSurfaceHost, SoftwarePresenter {
  public prop SupportsPerPixelAlpha bool { get -> false }

  public func CreateSoftwarePresenter() SoftwarePresenter -> this
  public func Present(pixels ReadOnlySpan[uint32], width int32, height int32, damage VulkanDamageRegion) bool -> true
  public func Dispose() { }
}
