package Goo

import System
import System.Collections.Generic

/// Defines a retained multiline text editor.
public class TextEditor : Element {
  private var declarationReadOnly bool
  private var declarationAcceptsTab bool = true
  private var declarationPlaceholder string
  private var declarationInputOptions TextInputOptions?
  private var declarationShowLineNumbers bool
  private var declarationOnChange Callback[TextDocumentChange]
  private var declarationOnSubmit Callback
  private var controller TextEditorController?
  private var layers []TextPresentationLayer
  private var overscanLines int32

  internal override func coreBlob() { }

  /// Gets or sets the required per-view editing controller. Set it before mounting.
  public prop Controller TextEditorController {
    get -> controller ?? throw InvalidOperationException("TextEditor.Controller is required")
    set {
      CheckMutable()
      if value != nil { validateEditorLayers(value.Document, layers) }
      controller = value
    }
  }

  /// Gets or sets the ordered presentation layers.
  public prop Layers IReadOnlyList[TextPresentationLayer] {
    get -> Array.AsReadOnly(layers)
    set {
      CheckMutable()
      let copied = copyEditorLayersList(value)
      if let current = controller { validateEditorLayers(current.Document, copied) }
      layers = copied
    }
  }

  internal prop LayerValues []TextPresentationLayer { get -> layers }

  /// Gets or sets whether editing commands are disabled.
  public prop ReadOnly bool {
    get -> declarationReadOnly
    set {
      CheckMutable()
      declarationReadOnly = value
    }
  }

  /// Gets or sets whether Tab and Shift+Tab edit indentation instead of moving focus. Defaults to true.
  public prop AcceptsTab bool {
    get -> declarationAcceptsTab
    set {
      CheckMutable()
      declarationAcceptsTab = value
    }
  }

  /// Gets or sets the placeholder shown for an empty document.
  public prop Placeholder string {
    get -> declarationPlaceholder
    set {
      CheckMutable()
      declarationPlaceholder = value ?? ""
    }
  }

  /// Gets or sets optional software keyboard and autofill hints.
  public prop InputOptions TextInputOptions? {
    get -> declarationInputOptions
    set {
      CheckMutable()
      declarationInputOptions = value
    }
  }

  /// Gets or sets whether logical line numbers are shown outside the document.
  public prop ShowLineNumbers bool {
    get -> declarationShowLineNumbers
    set {
      CheckMutable()
      declarationShowLineNumbers = value
    }
  }

  /// Gets or sets the logical-line overscan used by viewport layout.
  public prop OverscanLines int32 {
    get -> overscanLines
    set {
      CheckMutable()
      if value < 0 { throw ArgumentOutOfRangeException("OverscanLines") }
      overscanLines = value
    }
  }

  /// Gets or sets the callback that receives committed document changes.
  public prop OnChange Callback[TextDocumentChange] {
    get -> declarationOnChange
    set {
      CheckMutable()
      declarationOnChange = value
    }
  }

  /// Gets or sets the callback invoked by an accepted submit command.
  public prop OnSubmit Callback {
    get -> declarationOnSubmit
    set {
      CheckMutable()
      declarationOnSubmit = value
    }
  }

  /// Creates an editor. Controller must be set before mounting.
  public init() : base(BlobKind.TextEditor) {
    layers = Array.Empty[TextPresentationLayer]()
    declarationPlaceholder = ""
    overscanLines = 3
    Focusable = true
  }

  /// Creates an editor bound to controller.
  public init(controller TextEditorController) : base(BlobKind.TextEditor) {
    if controller == nil { throw ArgumentNullException("controller") }
    this.controller = controller
    layers = Array.Empty[TextPresentationLayer]()
    declarationPlaceholder = ""
    overscanLines = 3
    Focusable = true
  }
}

internal func copyEditorLayersList(values IReadOnlyList[TextPresentationLayer]?) []TextPresentationLayer {
  if values == nil || values.Count == 0 { return Array.Empty[TextPresentationLayer]() }
  let result = [values.Count]TextPresentationLayer
  for i in 0 ... values.Count {
    let item = values[i]
    if item == nil { throw ArgumentNullException("Layers") }
    result[i] = item
  }
  return result
}

internal func validateEditorLayers(document TextDocument, values []TextPresentationLayer) {
  for i in 0 ... values.Length {
    if values[i] == nil { throw ArgumentNullException("layers") }
    if values[i].Document != document {
      throw ArgumentException("Every presentation layer must use the editor document", "layers")
    }
  }
}

internal func validateEditorLayerOverlaps(values []TextPresentationLayer) {
  for i in 0 ... values.Length {
    for projection in values[i].ReadProjections() {
      for priorLayer in 0 ... i {
        for prior in values[priorLayer].ReadProjections() {
          if rangesEditorOverlap(projection.Range, prior.Range) {
            throw ArgumentException("Layout-affecting projections cannot overlap", "layers")
          }
        }
      }
    }
  }
}

internal func rangesEditorOverlap(left TextRange, right TextRange) bool {
  if left.Length == 0 || right.Length == 0 { return false }
  return left.Start < right.Start + right.Length && right.Start < left.Start + left.Length
}
