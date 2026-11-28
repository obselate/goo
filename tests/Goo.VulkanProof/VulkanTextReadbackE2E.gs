package Goo.VulkanProof

import Goo
import System
import System.IO

internal class VulkanCaptionTextCell : Cell {
  override func Build() Blob -> Container{
    Width: 64, Height: 64, BackgroundColor: Color.Black,
    Text{Content: "T7", FontFamily: "Caption proof", FontSize: 12, Color: Color.White},
  }
}

internal class VulkanColorEmojiTextCell : Cell {
  override func Build() Blob -> Container{
    Width: 96, Height: 96, BackgroundColor: Color.Black,
    Text{Content: "😀", FontFamily: "Color emoji proof", FontSize: 48, Color: Color.White},
  }
}

internal class VulkanTextReadbackContract {
  const Width uint32 = 64u
  const Height uint32 = 64u
  const PixelHeight uint32 = 32u
  const MinInkPixels uint32 = 350u
  const MaxInkPixels uint32 = 650u
  const MinInkX uint32 = 9u
  const MaxInkX uint32 = 13u
  const MinInkY uint32 = 12u
  const MaxInkY uint32 = 17u
  const MinInkRight uint32 = 41u
  const MaxInkRight uint32 = 47u
  const MinInkBottom uint32 = 53u
  const MaxInkBottom uint32 = 58u
}

internal data struct VulkanTextReadbackResult {
  var Digest uint64
  var InkPixels uint32
  var BackgroundPixels uint32
  var OpaquePixels uint32
  var NonGrayPixels uint32
  var RedDominantPixels uint32
  var GreenDominantPixels uint32
  var GrayInkPixels uint32
  var MinInkX uint32
  var MinInkY uint32
  var MaxInkX uint32
  var MaxInkY uint32
}

internal unsafe sealed class VulkanTextReadbackFixture : IDisposable {
  private var font VulkanTextFont? = nil
  private let atlasId ResourceId
  private let atlasGeneration uint64
  private var frame SceneFrame? = nil
  private var encoding VulkanTextGlyphEncoding
  private var disposed bool

  internal prop Frame SceneFrame{ get -> frame!! }

  internal init(
    nativeAtlas VulkanTextAtlas,
    nativeAtlasId ResourceId,
    nativeAtlasGeneration uint64,
    effects bool) {
      atlasId = nativeAtlasId
      atlasGeneration = nativeAtlasGeneration
      try {
        let fontPath = Path.Combine(AppContext.BaseDirectory, "VendSans-VariableFont_wght.ttf")
        if !File.Exists(fontPath) {
          throw FileNotFoundException("VendSans proof font is missing", fontPath)
        }
        font = LoadVulkanTextFont(fontPath, VulkanTextReadbackContract.PixelHeight)
        let options = VulkanTextShapingOptions{
          Direction: 4u,
          Script: VulkanTextTag("Latn"),
          Language: "en",
          ClusterLevel: 0u,
          Flags: 0u,
          Features: nil,
        }
        let run = font!!.Shape("A", options)
        if run.Count != 1 {
          throw InvalidOperationException("Vulkan text readback shaping did not produce one glyph")
        }
        let glyph = run.GlyphAt(0)
        if glyph.GlyphId == 0u {
          throw InvalidOperationException("Vulkan text readback shaped a missing glyph")
        }
        encoding = font!!.EncodeGlyph(glyph.GlyphId)
        if encoding.Bytes.Length == 0 || (encoding.Bytes.Length & 7) != 0 {
          throw InvalidOperationException("Vulkan text readback glyph blob is not 8-byte aligned")
        }
        QueueVulkanTextAtlasUpload(nativeAtlas, encoding.Bytes)
        frame = SceneFrame(1)
        frame!!.ResetForReuse()
        BuildFrame(frame!!, effects)
      } catch (error Exception) {
        Dispose()
        throw error
      }
    }

  public func Dispose() {
    if disposed {
      return
    }
    var firstError Exception? = nil
    if font != nil {
      try {
        font!!.Dispose()
        font = nil
      } catch (error Exception) {
        firstError = error
      }
    }
    frame = nil
    if firstError != nil {
      throw firstError
    }
    disposed = true
  }

  deinit{
    try {
      Dispose()
    } catch (error Exception) {
    }
  }

  private func BuildFrame(target SceneFrame, effects bool) {
    let extents = encoding.Extents
    let minX = float32(extents.XBearing)
    let minY = float32(extents.YBearing + extents.Height)
    let maxX = float32(extents.XBearing + extents.Width)
    let maxY = float32(extents.YBearing)
    let bounds = ConservativeBounds{
      X: minX,
      Y: minY,
      Width: maxX - minX,
      Height: maxY - minY,
    }
    let chunkBounds = if effects { ConservativeBounds{
      X: 0.0F, Y: 0.0F, Width: 64.0F, Height: 64.0F,
    } } else { bounds }
    target.BeginChunk(0x5445585452454144uL, 1uL, chunkBounds, true)
    let transform = TransformRecord{
      A: 0.06F,
      B: 0.0F,
      C: 0.0F,
      D: -0.06F,
      TX: 8.0F,
      TY: 56.0F,
      ParentIndex: -1,
    }
    if effects {
      let shadowTransform = TransformRecord{
        A: 0.06F,
        B: 0.0F,
        C: 0.0F,
        D: -0.06F,
        TX: 11.0F,
        TY: 58.0F,
        ParentIndex: -1,
      }
      let strokeRadius = 2.0F / 0.06F * 0.5F
      AppendVulkanProofGlyph(target, 9603uL, atlasId, atlasGeneration,
        shadowTransform, minX, minY, maxX, maxY, 0u,
        uint32(encoding.Bytes.Length / 8), 0x00FF00FFu, 2u, 1u, 0.0F)
      AppendVulkanProofGlyph(target, 9604uL, atlasId, atlasGeneration,
        transform, minX - strokeRadius, minY - strokeRadius,
        maxX + strokeRadius, maxY + strokeRadius, 0u,
        uint32(encoding.Bytes.Length / 8), 0xFF0000FFu, 2u, 2u, strokeRadius)
    }
    AppendVulkanProofGlyph(target, 9605uL, atlasId, atlasGeneration,
      transform, minX, minY, maxX, maxY, 0u,
      uint32(encoding.Bytes.Length / 8), 0xFFFFFFFFu, 2u, 0u, 0.0F)
    target.EndChunk()
  }

  internal func AlignmentFrame(x float32, y float32, identity uint64) SceneFrame {
    let target = SceneFrame(1)
    target.ResetForReuse()
    target.BeginChunk(identity, 1uL, ConservativeBounds{X: 0, Y: 0, Width: 64, Height: 64}, true)
    let extents = encoding.Extents
    for index in 0 ... 2 {
      let transform = TransformRecord{
        A: 0.018F, D: -0.018F, TX: x + float32(index) * 14.3F, TY: y, ParentIndex: -1,
      }
      AppendVulkanProofGlyph(target, identity + uint64(index), atlasId, atlasGeneration,
        transform, float32(extents.XBearing), float32(extents.YBearing + extents.Height),
        float32(extents.XBearing + extents.Width), float32(extents.YBearing), 0u,
        uint32(encoding.Bytes.Length / 8), 0xFFFFFFFFu, 2u, 0u, 0.0F, x, y)
    }
    target.EndChunk()
    return target
  }
}

internal unsafe func QueueVulkanTextAtlasUpload(atlas VulkanTextAtlas, bytes []uint8) {
  fixed source * uint8 = bytes{
    if !atlas.QueueUpload(source, 0uL, VkDeviceSize(bytes.Length)) {
      throw InvalidOperationException("Vulkan text readback glyph upload did not queue")
    }
  }
}

internal unsafe func AnalyzeVulkanTextReadback(
  readback * uint8,
  width uint32,
  height uint32) VulkanTextReadbackResult{
    if readback == nil || width < VulkanTextReadbackContract.Width
      || height < VulkanTextReadbackContract.Height{
        throw ArgumentException("invalid Vulkan text readback")
      }
    var hash uint64 = 14695981039346656037uL
    var inkPixels uint32 = 0u
    var backgroundPixels uint32 = 0u
    var opaquePixels uint32 = 0u
    var nonGrayPixels uint32 = 0u
    var redDominantPixels uint32 = 0u
    var greenDominantPixels uint32 = 0u
    var grayInkPixels uint32 = 0u
    var minInkX uint32 = width
    var minInkY uint32 = height
    var maxInkX uint32 = 0u
    var maxInkY uint32 = 0u
    var y uint32 = 0u
    while y < VulkanTextReadbackContract.Height {
      var x uint32 = 0u
      while x < VulkanTextReadbackContract.Width {
        let offset = uint64(y) * uint64(width) * 4uL + uint64(x) * 4uL
        let red = readback[offset]
        let green = readback[offset + 1uL]
        let blue = readback[offset + 2uL]
        let alpha = readback[offset + 3uL]
        hash = (hash ^ uint64(red)) * 1099511628211uL
        hash = (hash ^ uint64(green)) * 1099511628211uL
        hash = (hash ^ uint64(blue)) * 1099511628211uL
        hash = (hash ^ uint64(alpha)) * 1099511628211uL
        if alpha == 255u {
          opaquePixels++
        }
        if red != green || green != blue {
          nonGrayPixels++
        }
        if red > green && red > blue {
          redDominantPixels++
        } else if green > red && green > blue {
          greenDominantPixels++
        } else if red == green && green == blue && red != 0u {
          grayInkPixels++
        }
        if red == 0u && green == 0u && blue == 0u && alpha == 255u {
          backgroundPixels++
        }
        if red != 0u || green != 0u || blue != 0u {
          inkPixels++
          if x < minInkX { minInkX = x }
          if y < minInkY { minInkY = y }
          if x > maxInkX { maxInkX = x }
          if y > maxInkY { maxInkY = y }
        }
        x++
      }
      y++
    }
    return VulkanTextReadbackResult{
      Digest: hash,
      InkPixels: inkPixels,
      BackgroundPixels: backgroundPixels,
      OpaquePixels: opaquePixels,
      NonGrayPixels: nonGrayPixels,
      RedDominantPixels: redDominantPixels,
      GreenDominantPixels: greenDominantPixels,
      GrayInkPixels: grayInkPixels,
      MinInkX: minInkX,
      MinInkY: minInkY,
      MaxInkX: maxInkX,
      MaxInkY: maxInkY,
    }
  }

internal unsafe func VerifyVulkanTextReadback(
  readback * uint8,
  width uint32,
  height uint32,
  result VulkanTextReadbackResult) bool{
    if readback == nil || width < VulkanTextReadbackContract.Width
      || height < VulkanTextReadbackContract.Height{
        return false
      }
    let totalPixels = VulkanTextReadbackContract.Width * VulkanTextReadbackContract.Height
    if result.InkPixels < VulkanTextReadbackContract.MinInkPixels
      || result.InkPixels > VulkanTextReadbackContract.MaxInkPixels
      || result.BackgroundPixels == 0u
      || result.BackgroundPixels + result.InkPixels != totalPixels
      || result.OpaquePixels != totalPixels
      || result.NonGrayPixels != 0u {
        return false
      }
    return !(result.MinInkX < VulkanTextReadbackContract.MinInkX
      || result.MinInkX > VulkanTextReadbackContract.MaxInkX
      || result.MinInkY < VulkanTextReadbackContract.MinInkY
      || result.MinInkY > VulkanTextReadbackContract.MaxInkY
      || result.MaxInkX < VulkanTextReadbackContract.MinInkRight
      || result.MaxInkX > VulkanTextReadbackContract.MaxInkRight
      || result.MaxInkY < VulkanTextReadbackContract.MinInkBottom
      || result.MaxInkY > VulkanTextReadbackContract.MaxInkBottom)
  }

internal func VerifyVulkanTextEffectReadback(result VulkanTextReadbackResult) bool {
  if result.InkPixels <= VulkanTextReadbackContract.MinInkPixels
    || result.NonGrayPixels == 0u
    || result.RedDominantPixels == 0u
    || result.GreenDominantPixels == 0u
    || result.GrayInkPixels == 0u
    || result.MinInkX > 8u
    || result.MaxInkX < 46u
    || result.MinInkY > 13u
    || result.MaxInkY < 57u {
      return false
    }
  return result.BackgroundPixels != 0u
    && result.OpaquePixels == VulkanTextReadbackContract.Width * VulkanTextReadbackContract.Height
}

internal unsafe func RunDeferredTextRangeReadback() {
  using let source = FontSource.FromPath("Deferred text proof", 400, false,
    Path.Combine(AppContext.BaseDirectory, "VendSans-VariableFont_wght.ttf"), 0u,
    []FontVariation{FontVariation("wght", 400.0F)})
  source.Register()
  let window = OpenVulkanProductionProofWindow()
  let reconciler = Reconciler{Res: Resolver{}}
  let create = (content string) -> Container{
    Width: 64, Height: 64,
    Text{Content: content, FontFamily: "Deferred text proof", FontSize: 32, Color: Color.White},
  }
  let root = reconciler.Mount(create("A"))
  try {
    let atlases = VulkanProductionReadbackFixture.TextAtlases(window)!!
    let atlas = atlases.AtlasAt(atlases.CurrentAtlasIndex)
    let scene = VulkanTextScene(atlases)
    let compiler = VulkanSceneCompiler(64)
    compiler.SetTextScene(scene)
    Layout().Calculate(root, 64.0F, 64.0F)
    scene.BeginCompile(0uL, 1.0F)
    compiler.Compile(root, Color.Black, 64.0F, 64.0F)
    scene.PrepareUpload()
    reconciler.Diff(root, create("B"))
    Layout().Calculate(root, 64.0F, 64.0F)
    scene.BeginCompile(0uL, 1.0F)
    compiler.Compile(root, Color.Black, 64.0F, 64.0F)
    if !scene.ResourceDeferred || scene.RedrawRequired || compiler.Frame.CachedTextSegmentCount != 0 {
      throw InvalidOperationException("Text outside the pending upload did not defer")
    }
    if !atlas.AbortUpload(VkCommandBuffer.Null) {
      throw InvalidOperationException("Deferred text upload did not abort")
    }
    scene.BeginCompile(0uL, 1.0F)
    compiler.Compile(root, Color.Black, 64.0F, 64.0F)
    Console.WriteLine("Deferred text range: hits=${compiler.CacheHitCount} text=${compiler.Frame.CachedTextSegmentCount}")
    if scene.ResourceDeferred || compiler.Frame.CachedTextSegmentCount != 1 {
      throw InvalidOperationException("Deferred text range replay omitted the resident glyph")
    }
    scene.PrepareUpload()
    PublishVulkanProofTextAtlasUpload(window, atlases, atlas)
    scene.PublishCompletedUploads()
    scene.BeginCompile(0uL, 1.0F)
    compiler.Compile(root, Color.Black, 64.0F, 64.0F)
    if compiler.CacheCompileCount != 0 || compiler.CacheHitCount == 0 || compiler.Frame.CachedTextSegmentCount != 1 {
      throw InvalidOperationException("Complete text range did not replay")
    }
    using let capture = VulkanProductionReadbackFixture.Open(window, 64u, 64u)
    var clearColor = VkClearColorValue{}
    clearColor.float32.values[3] = 1.0F
    WarmVulkanProductionReadback(capture, compiler.Frame, clearColor)
    let result = RequestVulkanProductionReadback(capture, compiler.Frame, clearColor)
    fixed pixels * uint8 = result.Pixels {
      let analyzed = AnalyzeVulkanTextReadback(pixels, result.Width, result.Height)
      if analyzed.InkPixels == 0u {
        throw InvalidOperationException("Replayed resident text has no visible pixels")
      }
      Console.WriteLine("Deferred text range readback: ink=${analyzed.InkPixels}")
    }
  } finally {
    NodeLifecycle.DisposeTree(root)
    CloseVulkanProductionProofWindow(window)
  }
}

internal unsafe func RunProductionTextReadback(effects bool) {
  let window = OpenVulkanProductionProofWindow()
  var fixture VulkanTextReadbackFixture? = nil
  var capture VulkanProductionReadbackCapture? = nil
  try {
    guard let atlases = VulkanProductionReadbackFixture.TextAtlases(window) else {
      throw InvalidOperationException("Vulkan production text atlases are unavailable")
    }
    let atlasIndex = atlases.CurrentAtlasIndex
    let atlas = atlases.AtlasAt(atlasIndex)
    let activeFixture = VulkanTextReadbackFixture(
      atlas, atlases.IdentityAt(atlasIndex), atlases.Generation, effects)
    fixture = activeFixture
    PublishVulkanProofTextAtlasUpload(window, atlases, atlas)
    let activeCapture = VulkanProductionReadbackFixture.Open(window,
      VulkanTextReadbackContract.Width, VulkanTextReadbackContract.Height)
    capture = activeCapture
    var clearColor = VkClearColorValue{}
    clearColor.float32.values[3] = 1.0F
    let warmSubmit = activeCapture.Request(activeFixture.Frame, clearColor)
    if warmSubmit != VkConstants.VK_SUCCESS {
      throw InvalidOperationException("Vulkan production text warm submission failed: "
        +warmSubmit.ToString())
    }
    AwaitVulkanProductionReadback(activeCapture)
    let result = RequestVulkanProductionReadback(activeCapture, activeFixture.Frame, clearColor)
    fixed readback * uint8 = result.Pixels{
      let analyzed = AnalyzeVulkanTextReadback(readback, result.Width, result.Height)
      if effects {
        Console.WriteLine("Text effect readback: digest=${analyzed.Digest} ink=${analyzed.InkPixels} background=${analyzed.BackgroundPixels} bounds=${analyzed.MinInkX},${analyzed.MinInkY}-${analyzed.MaxInkX},${analyzed.MaxInkY} opaque=${analyzed.OpaquePixels} nongray=${analyzed.NonGrayPixels} red=${analyzed.RedDominantPixels} green=${analyzed.GreenDominantPixels} gray=${analyzed.GrayInkPixels} allocated=${activeCapture.LastRequestAllocatedBytes}")
        if !VerifyVulkanTextEffectReadback(analyzed) {
          throw InvalidOperationException("Vulkan text effect readback pixels are invalid")
        }
      } else {
        Console.WriteLine("Text readback: digest=${analyzed.Digest} ink=${analyzed.InkPixels} background=${analyzed.BackgroundPixels} bounds=${analyzed.MinInkX},${analyzed.MinInkY}-${analyzed.MaxInkX},${analyzed.MaxInkY} opaque=${analyzed.OpaquePixels} nongray=${analyzed.NonGrayPixels} allocated=${activeCapture.LastRequestAllocatedBytes}")
        if !VerifyVulkanTextReadback(readback, result.Width, result.Height, analyzed) {
          throw InvalidOperationException("Vulkan text readback ink or background pixels are invalid")
        }
      }
    }
    if !effects {
      for dpi in []float32{1.0F, 1.5F} {
        let x = if dpi == 1.0F { 8.2F } else { 8.4F }
        let y = x + 22.0F
        let identity = if dpi == 1.0F { 11000uL } else { 12000uL }
        let shifted = activeFixture.AlignmentFrame(x, y, identity)
        let aligned = activeFixture.AlignmentFrame(MathF.Round(x * dpi) / dpi,
          MathF.Round(y * dpi) / dpi, identity + 10uL)
        WarmVulkanProductionReadback(activeCapture, shifted, clearColor, dpi, dpi)
        let shiftedPixels = RequestVulkanProductionReadback(activeCapture, shifted, clearColor, dpi, dpi)
        let alignedPixels = RequestVulkanProductionReadback(activeCapture, aligned, clearColor, dpi, dpi)
        for index in 0 ... shiftedPixels.Pixels.Length {
          if Math.Abs(int32(shiftedPixels.Pixels[index]) - int32(alignedPixels.Pixels[index])) > 1 {
            throw InvalidOperationException("Text run origin is not device aligned or fractional advances changed")
          }
        }
        Console.WriteLine("Text run alignment: dpi=${dpi} fractionalAdvance=14.3 passed")
      }
    }
  } finally {
    if let active = capture {
      active.Dispose()
    }
    if let active = fixture {
      active.Dispose()
    }
    CloseVulkanProductionProofWindow(window)
  }
  if !effects {
    using let source = FontSource.FromPath("Caption proof", 400, false,
      Path.Combine(AppContext.BaseDirectory, "VendSans-VariableFont_wght.ttf"), 0u,
      []FontVariation{FontVariation("wght", 400.0F)})
    source.Register()
    let caption = Window{Title: "Goo caption stroke proof", Size: LayoutSize(64, 64),
      Root: VulkanCaptionTextCell{}}.Open()
    try {
      WindowReadbackTestFixture.ForceRender(caption, 0.0)
      WindowReadbackTestFixture.DrainWindowQueue(caption, 2000)
      if caption.RequestCapture() != WindowCaptureRequestStatus.Accepted {
        throw InvalidOperationException("Caption text capture was not accepted")
      }
      var pixels WindowCapture?
      let deadline = Environment.TickCount64 + 5000L
      while pixels == nil && Environment.TickCount64 < deadline {
        caption.Pump(0.0)
        pixels = caption.PollCapture()
      }
      guard let image = pixels else { throw TimeoutException("Caption text capture timed out") }
      var topCoverage int32 = 0
      for y in 0 ... int32(image.Height) {
        var rowCoverage int32 = 0
        for x in 0 ... int32(image.Width) {
          rowCoverage += int32(image.Pixels[y * int32(image.RowBytes) + x * 4])
        }
        topCoverage = Math.Max(topCoverage, rowCoverage)
      }
      if topCoverage < 8 * 255 {
        throw InvalidOperationException("Caption T and 7 top strokes disappeared: coverage=$topCoverage")
      }
      Console.WriteLine("Text caption top strokes: size=12 coverage=$topCoverage passed")
    } finally {
      CloseVulkanProductionProofWindow(caption)
    }
  }
  if !effects {
    RunTextAtlasOverflowReadback()
    RunColorBitmapEmojiReadback()
  }
}

internal unsafe func RunColorBitmapEmojiReadback() {
  let emojiPath = "/usr/share/fonts/noto/NotoColorEmoji.ttf"
  if !File.Exists(emojiPath) {
    return
  }
  using let emojiSource = FontSource.FromPath("Color emoji proof", 400, false, emojiPath)
  emojiSource.Register()
  let emojiWindow = Window{Title: "Goo color emoji proof", Size: LayoutSize(96, 96),
    Root: VulkanColorEmojiTextCell{}}.Open()
  try {
    WindowReadbackTestFixture.ForceRender(emojiWindow, 0.0)
    WindowReadbackTestFixture.DrainWindowQueue(emojiWindow, 2000)
    if emojiWindow.RequestCapture() != WindowCaptureRequestStatus.Accepted {
      throw InvalidOperationException("Color emoji capture was not accepted")
    }
    var pixels WindowCapture?
    let deadline = Environment.TickCount64 + 5000L
    while pixels == nil && Environment.TickCount64 < deadline {
      emojiWindow.Pump(0.0)
      pixels = emojiWindow.PollCapture()
    }
    guard let image = pixels else { throw TimeoutException("Color emoji capture timed out") }
    var coloredPixels uint32 = 0u
    for y in 0 ... int32(image.Height) {
      for x in 0 ... int32(image.Width) {
        let baseIdx = y * int32(image.RowBytes) + x * 4
        let r = image.Pixels[baseIdx]
        let g = image.Pixels[baseIdx + 1]
        let b = image.Pixels[baseIdx + 2]
        if r != g || g != b || r != b {
          coloredPixels = coloredPixels + 1u
        }
      }
    }
    if coloredPixels < 100u {
      throw InvalidOperationException("Color emoji GPU readback produced too few colored pixels: $coloredPixels")
    }
    Console.WriteLine("Text color bitmap emoji GPU readback: coloredPixels=$coloredPixels passed")
  } finally {
    CloseVulkanProductionProofWindow(emojiWindow)
  }
}

internal func PublishVulkanProofTextAtlasUpload(
  window Window,
  atlases VulkanTextAtlasSet,
  atlas VulkanTextAtlas) {
    let acceptedBefore = VulkanProductionReadbackFixture.AcceptedSubmissionSerial(window)
    WindowReadbackTestFixture.ForceRender(window, 0.0)
    WindowReadbackTestFixture.DrainWindowQueue(window, 2000)
    let accepted = VulkanProductionReadbackFixture.AcceptedSubmissionSerial(window)
    if accepted <= acceptedBefore {
      throw InvalidOperationException("Vulkan production text atlas upload was not submitted")
    }
    let completed = AwaitVulkanProductionSubmission(window, accepted)
    atlases.Collect(completed)
    if !atlas.IsUploaded {
      throw InvalidOperationException("Vulkan production text atlas upload did not publish")
    }
  }

internal class VulkanAtlasTextCell : Cell {
  internal var Phase int32
  internal var Animated bool
  internal var Compact bool

  override func Build() Blob {
    let root = Container{Width: 960, Height: 600, BackgroundColor: Color.Black,
      FlexDirection: FlexDirection.Column}
    if Compact {
      root.Children.Add(Text{Content: "A", FontFamily: "Atlas proof",
        FontSize: 12, Height: 24, Color: Color.White})
      return root
    }
    for face in 0 ... 3 {
      for size in 9 ... 17 {
        root.Children.Add(Text{
          Content: if face == 2 { "ΩβλЖДЩ Agjmpy" } else { "Agjmpy éç" },
          FontFamily: if face == 2 { "sans-serif" } else { "Atlas proof" },
          FontWeight: if face == 1 { 700 } else { 400 },
          FontSize: if Animated { 9.0F + 7.0F * float32(Phase % 60) / 59.0F }
            else { float32(9 + (size - 9 + Phase) % 8) },
          Height: 24,
          Color: Color.White,
        })
      }
    }
    return root
  }
}

internal func CaptureTextAtlasFrame(window Window) WindowCapture {
  WindowReadbackTestFixture.ForceRender(window, 0.0)
  WindowReadbackTestFixture.DrainWindowQueue(window, 5000)
  WindowReadbackTestFixture.ForceRender(window, 0.0)
  WindowReadbackTestFixture.DrainWindowQueue(window, 5000)
  if window.RequestCapture() != WindowCaptureRequestStatus.Accepted {
    throw InvalidOperationException("Text atlas capture was not accepted")
  }
  let deadline = Environment.TickCount64 + 5000L
  while Environment.TickCount64 < deadline {
    window.Pump(0.0)
    if let image = window.PollCapture() { return image }
  }
  throw TimeoutException("Text atlas capture timed out")
}

internal func RunTextAtlasOverflowReadback() {
  using let regular = FontSource.FromPath("Atlas proof", 400, false,
    Path.Combine(AppContext.BaseDirectory, "VendSans-VariableFont_wght.ttf"), 0u,
    []FontVariation{FontVariation("wght", 400.0F)})
  using let bold = FontSource.FromPath("Atlas proof", 700, false,
    Path.Combine(AppContext.BaseDirectory, "VendSans-VariableFont_wght.ttf"), 0u,
    []FontVariation{FontVariation("wght", 700.0F)})
  regular.Register()
  bold.Register()
  let previousDiagnostics = Environment.GetEnvironmentVariable("GOO_VK_DIAGNOSTICS")
  let previousSmoke = Environment.GetEnvironmentVariable("GOO_TEXT_ATLAS_SMOKE")
  let previousBytes = Environment.GetEnvironmentVariable("GOO_VK_TEXT_ATLAS_BYTES")
  let reference = [5]WindowCapture?
  try {
    Environment.SetEnvironmentVariable("GOO_VK_DIAGNOSTICS", "1")
    Environment.SetEnvironmentVariable("GOO_TEXT_ATLAS_SMOKE", "1")
    for variant in 0 ... 2 {
      Environment.SetEnvironmentVariable("GOO_VK_TEXT_ATLAS_BYTES", variant == 0 ? "262144" : "8192")
      let cell = VulkanAtlasTextCell{}
      let window = Window{Title: "Goo text atlas overflow", Size: LayoutSize(960, 600),
        VSync: false, Root: cell}.Open()
      try {
        for phase in 0 ... reference.Length {
          if phase >= 3 {
            if phase == 3 && variant == 1 {
              let animatedAtlases = VulkanProductionReadbackFixture.TextAtlases(window)!!
              let initialPages = animatedAtlases.AtlasCount
              var peakPages = initialPages
              cell.Animated = true
              for animationFrame in 0 ... 600 {
                cell.Phase = animationFrame
                cell.Rebuild()
                WindowReadbackTestFixture.ForceRender(window, 1.0 / 60.0)
                WindowReadbackTestFixture.DrainWindowQueue(window, 5000)
                peakPages = Math.Max(peakPages, animatedAtlases.AtlasCount)
                if animatedAtlases.AtlasCount > initialPages + VulkanTextAtlasSet.InitialAtlasSlotCount {
                  throw InvalidOperationException("Text atlas animation retained an unbounded page history")
                }
              }
              cell.Animated = false
              Console.WriteLine("Text atlas animation: frames=600 simulatedSeconds=10 initialPages=$initialPages peakPages=$peakPages finalAnimatedPages=${animatedAtlases.AtlasCount}")
            }
            cell.Compact = phase == 4
            cell.Animated = phase == 3
            cell.Phase = 0
            for settledFrame in 0 ... 6 {
              cell.Rebuild()
              WindowReadbackTestFixture.ForceRender(window, 1.0 / 60.0)
              WindowReadbackTestFixture.DrainWindowQueue(window, 5000)
            }
          }
          if phase < 3 { cell.Phase = phase }
          cell.Rebuild()
          let image = CaptureTextAtlasFrame(window)
          guard let atlases = VulkanProductionReadbackFixture.TextAtlases(window) else {
            throw InvalidOperationException("Text atlas set is unavailable")
          }
          if variant == 0 {
            reference[phase] = image
            var ink = 0
            for index in 0 ... image.Pixels.Length {
              if index % 4 != 3 && image.Pixels[index] != 0u { ink++ }
            }
            if ink < (if phase == 4 { 30 } else { 1000 }) {
              throw InvalidOperationException("Text atlas reference has no ink")
            }
          } else {
            let expected = reference[phase]!!
            if phase < 3 && atlases.AtlasCount <= VulkanTextAtlasSet.InitialAtlasSlotCount {
              throw InvalidOperationException("Text atlas proof did not exceed the initial page slots")
            }
            if image.Width != expected.Width || image.Height != expected.Height
              || image.Pixels.Length != expected.Pixels.Length {
              throw InvalidOperationException("Text atlas capture dimensions differ")
            }
            for index in 0 ... image.Pixels.Length {
              if image.Pixels[index] != expected.Pixels[index] {
                throw InvalidOperationException("Text atlas page batching changed pixel $index at phase $phase")
              }
            }
            if phase == 3 && atlases.AtlasCount > VulkanTextAtlasSet.InitialAtlasSlotCount {
              throw InvalidOperationException("Stopped text size animation retained its page history")
            }
            if phase == 4 && atlases.AtlasCount != 1 {
              throw InvalidOperationException("Text atlas did not settle to one page for one glyph")
            }
          }
          Console.WriteLine("Text atlas overflow: variant=$variant phase=$phase pages=${atlases.AtlasCount} bytes=${atlases.ResidentByteSize} passed")
          VulkanProductionReadbackFixture.ReportTextAtlasMemory(window)
        }
      } finally {
        CloseVulkanProductionProofWindow(window)
      }
    }
  } finally {
    Environment.SetEnvironmentVariable("GOO_VK_DIAGNOSTICS", previousDiagnostics)
    Environment.SetEnvironmentVariable("GOO_TEXT_ATLAS_SMOKE", previousSmoke)
    Environment.SetEnvironmentVariable("GOO_VK_TEXT_ATLAS_BYTES", previousBytes)
  }
}
