package Goo

import System
import System.Collections.Generic

/// Defines a retained multiline text editor.
public class TextEditor : Element {
  private var readOnly bool
  private var acceptsTab bool = true
  private var placeholder string = ""
  private var inputOpts TextInputOptions?
  private var showNums bool
  private var onChange Action[TextDocumentChange]?
  private var onSubmit Action?
  private var onCommand Func[TextCommand, bool]?
  private var controller TextEditorController?
  private var layers []TextPresentationLayer = Array.Empty[TextPresentationLayer]()
  private var richLayer TextPresentationLayer?
  private var overscan int32 = 3

  internal override func coreBlob() { }

  /// Gets or sets the per-view editing controller. Without one, the editor keeps its own text while it is mounted.
  public prop Controller TextEditorController? {
    get -> controller
    set {
      CheckMutable()
      if value != nil {
        validateEditorLayers(value.Document, layers)
        if let rich = richLayer { validateEditorLayers(value.Document, []TextPresentationLayer{rich}) }
      }
      controller = value
    }
  }

  /// Gets or sets the ordered presentation layers.
  public prop Layers IReadOnlyList[TextPresentationLayer] {
    get -> Array.AsReadOnly(layers)
    set {
      CheckMutable()
      let copied = copyEditorLayersList(value)
      if let cur = controller { validateEditorLayers(cur.Document, copied) }
      layers = copied
    }
  }

  /// Gets or sets the optional persistent presentation layer wired to rich HTML/RTF clipboard copy, cut, and paste.
  /// Automatically included in the editor's active layers if not already present in Layers.
  public prop RichTextLayer TextPresentationLayer? {
    get -> richLayer
    set {
      CheckMutable()
      if let cur = controller, let layer = value { validateEditorLayers(cur.Document, []TextPresentationLayer{layer}) }
      richLayer = value
    }
  }

  internal func CanKeep(binding TextEditorBinding?) bool {
    guard let kept = binding else { return false }
    if controller != nil { return kept.Controller == controller }
    let used = LayerValues
    return kept.OwnsController && (used.Length == 0 || used[0].Document == kept.Controller.Document)
  }

  internal func OwnController() TextEditorController {
    let used = LayerValues
    let own = used.Length == 0 ? TextEditorController() : TextEditorController(used[0].Document)
    validateEditorLayers(own.Document, used)
    return own
  }

  internal prop LayerValues []TextPresentationLayer {
    get {
      guard let rich = richLayer else { return layers }
      for i in 0 ... layers.Length { if Object.ReferenceEquals(layers[i], rich) { return layers } }
      let combined = [layers.Length + 1]TextPresentationLayer
      Array.Copy(layers, combined, layers.Length)
      combined[layers.Length] = rich
      return combined
    }
  }

  /// Gets or sets whether editing commands are disabled.
  public prop ReadOnly bool { get -> readOnly set -> setMut(&readOnly, value) }
  /// Gets or sets whether Tab and Shift+Tab edit indentation instead of moving focus. Defaults to true.
  public prop AcceptsTab bool { get -> acceptsTab set -> setMut(&acceptsTab, value) }
  /// Gets or sets the placeholder shown for an empty document.
  public prop Placeholder string { get -> placeholder set -> setMut(&placeholder, value ?? "") }
  /// Gets or sets optional software keyboard and autofill hints.
  /// Throws ArgumentException for InputPurpose.Password, because a TextEditor cannot hide its text.
  public prop InputOptions TextInputOptions? {
    get -> inputOpts
    set {
      if value != nil && value.Purpose == InputPurpose.Password {
        throw ArgumentException("A TextEditor cannot hide its text. Use a TextEntry for a password.", "value")
      }
      setMut(&inputOpts, value)
    }
  }
  /// Gets or sets whether logical line numbers are shown outside the document.
  public prop ShowLineNumbers bool { get -> showNums set -> setMut(&showNums, value) }
  /// Gets or sets the logical-line overscan used by viewport layout.
  public prop OverscanLines int32 {
    get -> overscan
    set {
      CheckMutable()
      if value < 0 { throw ArgumentOutOfRangeException("OverscanLines") }
      overscan = value
    }
  }
  /// Gets or sets the callback that receives committed document changes.
  public prop OnChange Action[TextDocumentChange]? { get -> onChange set -> setMut(&onChange, value) }
  /// Gets or sets the callback invoked by an accepted submit command.
  public prop OnSubmit Action? { get -> onSubmit set -> setMut(&onSubmit, value) }
  /// Gets or sets the callback that runs before every command of the editor and its controller.
  /// Return true to handle the command and skip the default behavior, or false to run it.
  public prop OnCommand Func[TextCommand, bool]? { get -> onCommand set -> setMut(&onCommand, value) }

  /// Gets or sets the selection highlight color for text elements.
  public prop SelectionColor Color? { get -> getColor(StyleField.SelectionColor) set -> setColor(StyleField.SelectionColor, value) }
  /// Gets or sets the placeholder text color.
  public prop PlaceholderColor Color? { get -> getColor(StyleField.PlaceholderColor) set -> setColor(StyleField.PlaceholderColor, value) }
  /// Gets or sets the editor caret color.
  public prop CaretColor Color? { get -> getColor(StyleField.CaretColor) set -> setColor(StyleField.CaretColor, value) }
  /// Gets or sets the line-number gutter color for TextEditor.
  public prop LineNumberColor Color? { get -> getColor(StyleField.LineNumberColor) set -> setColor(StyleField.LineNumberColor, value) }
  /// Gets or sets the current-line highlight color for TextEditor.
  public prop CurrentLineColor Color? { get -> getColor(StyleField.CurrentLineColor) set -> setColor(StyleField.CurrentLineColor, value) }
  /// Gets or sets scrollbar presentation on both axes.
  public prop Scrollbar Scrollbar? { get -> elScroll set -> elScroll = value }
  /// Gets or sets horizontal scrollbar presentation.
  public prop ScrollbarX Scrollbar? { get -> elScrollX set -> elScrollX = value }
  /// Gets or sets vertical scrollbar presentation.
  public prop ScrollbarY Scrollbar? { get -> elScrollY set -> elScrollY = value }

  /// Creates an editor.
  public init() : base(BlobKind.TextEditor) { Focusable = true }

  /// Creates an editor bound to controller.
  public init(controller TextEditorController) : base(BlobKind.TextEditor) {
    if controller == nil { throw ArgumentNullException("controller") }
    this.controller = controller
    Focusable = true
  }
}

internal func copyEditorLayersList(values IReadOnlyList[TextPresentationLayer]?) []TextPresentationLayer {
  if values == nil || values.Count == 0 { return Array.Empty[TextPresentationLayer]() }
  let result = [values.Count]TextPresentationLayer
  for i in 0 ... values.Count { result[i] = values[i] ?? throw ArgumentNullException("Layers") }
  return result
}

internal func validateEditorLayers(document TextDocument, values []TextPresentationLayer) {
  for i in 0 ... values.Length {
    let layer = values[i] ?? throw ArgumentNullException("layers")
    if layer.Document != document {
      throw ArgumentException("Every presentation layer must use the editor document", "layers")
    }
  }
}

internal func validateEditorLayerOverlaps(values []TextPresentationLayer) {
  for i in 0 ... values.Length {
    for p in values[i].ReadProjections() {
      for priorLayer in 0 ... i {
        for prior in values[priorLayer].ReadProjections() {
          if rangesEditorOverlap(p.Range, prior.Range) {
            throw ArgumentException("Layout-affecting projections cannot overlap", "layers")
          }
        }
      }
    }
  }
}

internal func rangesEditorOverlap(l TextRange, r TextRange) bool ->
  l.Length != 0 && r.Length != 0 && l.Start < r.Start + r.Length && r.Start < l.Start + l.Length
