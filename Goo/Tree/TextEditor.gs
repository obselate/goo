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
  private var declarationOnChange Action[TextDocumentChange]?
  private var declarationOnSubmit Action?
  private var controller TextEditorController?
  private var layers []TextPresentationLayer
  private var richTextLayer TextPresentationLayer?
  private var overscanLines int32

  internal override func coreBlob() { }

  /// Gets or sets the required per-view editing controller. Set it before mounting.
  public prop Controller TextEditorController {
    get -> controller ?? throw InvalidOperationException("TextEditor.Controller is required")
    set {
      CheckMutable()
      if value != nil {
        validateEditorLayers(value.Document, layers)
        if let rich = richTextLayer { validateEditorLayers(value.Document, []TextPresentationLayer{rich}) }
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
      if let current = controller { validateEditorLayers(current.Document, copied) }
      layers = copied
    }
  }

  /// Gets or sets the optional persistent presentation layer wired to rich HTML/RTF clipboard copy, cut, and paste.
  /// Automatically included in the editor's active layers if not already present in Layers.
  public prop RichTextLayer TextPresentationLayer? {
    get -> richTextLayer
    set {
      CheckMutable()
      if let current = controller, let layer = value {
        validateEditorLayers(current.Document, []TextPresentationLayer{layer})
      }
      richTextLayer = value
    }
  }

  internal prop LayerValues []TextPresentationLayer {
    get {
      guard let rich = richTextLayer else { return layers }
      for i in 0 ... layers.Length {
        if Object.ReferenceEquals(layers[i], rich) { return layers }
      }
      let combined = [layers.Length + 1]TextPresentationLayer
      Array.Copy(layers, combined, layers.Length)
      combined[layers.Length] = rich
      return combined
    }
  }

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
  public prop OnChange Action[TextDocumentChange]? {
    get -> declarationOnChange
    set {
      CheckMutable()
      declarationOnChange = value
    }
  }

  /// Gets or sets the callback invoked by an accepted submit command.
  public prop OnSubmit Action? {
    get -> declarationOnSubmit
    set {
      CheckMutable()
      declarationOnSubmit = value
    }
  }

  /// Gets or sets the selection highlight color for text elements.
  public prop SelectionColor Color? { get -> styleStorage.GetColor(StyleField.SelectionColor); set {
    styleStorage.SetColor(StyleField.SelectionColor, value)
    onEntriesMutated()
  } }
  /// Gets or sets the placeholder text color.
  public prop PlaceholderColor Color? { get -> styleStorage.GetColor(StyleField.PlaceholderColor); set {
    styleStorage.SetColor(StyleField.PlaceholderColor, value)
    onEntriesMutated()
  } }
  /// Gets or sets the editor caret color.
  public prop CaretColor Color? { get -> styleStorage.GetColor(StyleField.CaretColor); set {
    styleStorage.SetColor(StyleField.CaretColor, value)
    onEntriesMutated()
  } }
  /// Gets or sets the line-number gutter color for TextEditor.
  public prop LineNumberColor Color? { get -> styleStorage.GetColor(StyleField.LineNumberColor); set {
    styleStorage.SetColor(StyleField.LineNumberColor, value)
    onEntriesMutated()
  } }
  /// Gets or sets the current-line highlight color for TextEditor.
  public prop CurrentLineColor Color? { get -> styleStorage.GetColor(StyleField.CurrentLineColor); set {
    styleStorage.SetColor(StyleField.CurrentLineColor, value)
    onEntriesMutated()
  } }
  /// Gets or sets scrollbar presentation on both axes.
  public prop Scrollbar Scrollbar? { get -> styleStorage.GetScrollbarPair(); set {
    styleStorage.SetScrollbarPair(value)
    onEntriesMutated()
  } }
  /// Gets or sets horizontal scrollbar presentation.
  public prop ScrollbarX Scrollbar? { get -> styleStorage.GetScrollbar(StyleField.ScrollbarX); set {
    styleStorage.SetScrollbar(StyleField.ScrollbarX, value)
    onEntriesMutated()
  } }
  /// Gets or sets vertical scrollbar presentation.
  public prop ScrollbarY Scrollbar? { get -> styleStorage.GetScrollbar(StyleField.ScrollbarY); set {
    styleStorage.SetScrollbar(StyleField.ScrollbarY, value)
    onEntriesMutated()
  } }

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
