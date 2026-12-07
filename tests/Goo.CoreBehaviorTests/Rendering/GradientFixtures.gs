package Goo

import System

internal class GradientFixtures {
  func LongGradientsCompileWithoutUnsupportedFallback() bool {
    let stops = [257]GradientStop
    for index in 0 ... stops.Length {
      stops[index] = GradientStop{ Offset: float64(index) / float64(stops.Length - 1),
        Color: if index % 2 == 0 { Color.Rgb(255, 0, 0) } else { Color.Rgb(0, 0, 255) } }
    }
    for radial in []bool { false, true } {
      let gradient Gradient = if radial { RadialGradient(0.5, 0.5, 0.5, stops) } else { LinearGradient(90.0, stops) }
      let root = Reconciler{ Res: Resolver{} }.Mount(Container{
        Width: 100, Height: 100, BackgroundGradient: gradient,
      })
      Layout().Calculate(root, 100.0F, 100.0F)
      let compiler = VulkanSceneCompiler(64)
      let result = compiler.Compile(root, Color.Transparent, 100.0F, 100.0F)
      let frame = compiler.Frame
      if result.UnsupportedPrimitiveCount != 0 || frame.GradientStopCount != stops.Length { return false }
      if radial {
        if frame.RadialGradientCount != 1 || frame.RadialGradients[0].StopCount != stops.Length { return false }
      } else {
        if frame.LinearGradientCount != 1 || frame.LinearGradients[0].StopCount != stops.Length { return false }
      }
    }
    return true
  }

  func GradientShaderEffectAndOffscreenOptionsContract() bool {
    let red = Color.Rgb(255, 0, 0)
    let blue = Color.Rgb(0, 0, 255)
    let s0 = GradientStop(0.0, red)
    let s1 = GradientStop(0.75, blue)
    if s0.Offset != 0.0 || s0.Color != red || s1.Offset != 0.75 || s1.Color != blue { return false }
    let linear = LinearGradient(s0, s1)
    if linear.Angle != 180.0 || linear.Stops.Count != 2 || linear.Stops[1].Offset != 0.75 { return false }
    let angled = LinearGradient(45.0, s0, s1)
    if angled.Angle != 45.0 || angled.Stops.Count != 2 { return false }
    let radialStops = RadialGradient(s0, s1)
    if radialStops.CenterX != 0.5 || radialStops.CenterY != 0.5 || radialStops.Radius != 0.5
      || radialStops.Stops.Count != 2 { return false }
    let radialColors = RadialGradient(0.2, 0.3, 0.4, red, blue)
    if radialColors.CenterX != 0.2 || radialColors.CenterY != 0.3 || radialColors.Radius != 0.4
      || radialColors.Stops.Count != 2 || radialColors.Stops[0].Color != red { return false }

    let program = ShaderEffectProgram.LoadEmbedded("filtered_backdrop.goo-effect")
    let effect = ShaderEffect(program)
    if !effect.SetParameter(0, 1.5, 2.5, 3.5, 4.5) { return false }
    if effect.SetParameter(0, 1.5, 2.5, 3.5, 4.5) { return false }
    let p0 = effect.GetParameter(0)
    if p0.X != 1.5F || p0.Y != 2.5F || p0.Z != 3.5F || p0.W != 4.5F { return false }
    if effect.GetData(0) != nil { return false }
    let data = ShaderEffectData([]uint8{ 1, 2, 3, 4 })
    let _ = effect.SetData(1, data)
    if !Object.ReferenceEquals(effect.GetData(1), data) { return false }
    var threwNonFinite = false
    try { let _ = effect.SetParameter(0, Double.NaN) } catch (e ArgumentOutOfRangeException) { threwNonFinite = true }
    if !threwNonFinite { return false }

    let opts = OffscreenRenderOptions(LayoutSize(320.0, 200.0), scale: 1.5)
    if opts.PixelWidth != 480u || opts.PixelHeight != 300u
      || opts.Background != Color.Transparent || opts.MaxBytes != 134_217_728L { return false }
    let renderMethod = typeof(Window).GetMethod("RenderOffscreenAsync")!!
    let sessionMethod = typeof(OffscreenRenderSession).GetMethod("RenderAsync")!!
    if !renderMethod.GetParameters()[2].HasDefaultValue || !sessionMethod.GetParameters()[2].HasDefaultValue {
      return false
    }
    return true
  }
}
