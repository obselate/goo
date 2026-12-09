package Goo

import System
import Xunit

public class GradientFixtures {
    @Fact
    public func LongGradientsCompileWithoutUnsupportedFallback() -> UiTestThread.Check(
        check_LongGradientsCompileWithoutUnsupportedFallback
    )

    private func check_LongGradientsCompileWithoutUnsupportedFallback() bool {
        let stops = [257]GradientStop
        for index in 0 ... stops.Length {
            stops[index] = GradientStop{
                Offset: float64(index) / float64(stops.Length - 1),
                Color: if index % 2 == 0 {
                    Color.Rgb(255, 0, 0)
                } else {
                    Color.Rgb(0, 0, 255)
                }
            }
        }
        for radial in[]bool{false, true} {
            let gradient Gradient = if radial {
                RadialGradient(0.5, 0.5, 0.5, stops)
            } else {
                LinearGradient(90.0, stops)
            }
            let root = Reconciler{Res: Resolver{}}.Mount(
                Container{Width: 100, Height: 100, BackgroundGradient: gradient,}
            )
            Layout().Calculate(root, 100.0F, 100.0F)
            let compiler = VulkanSceneCompiler(64)
            let result = compiler.Compile(root, Color.Transparent, 100.0F, 100.0F)
            let frame = compiler.Frame
            if result.UnsupportedPrimitiveCount != 0 || frame.GradientStopCount != stops.Length {
                return false
            }
            if radial {
                if frame.RadialGradientCount != 1 || frame.RadialGradients[0].StopCount != stops.Length {
                    return false
                }
            } else {
                if frame.LinearGradientCount != 1 || frame.LinearGradients[0].StopCount != stops.Length {
                    return false
                }
            }
        }
        return true
    }

    @Fact
    public func GradientShaderEffectAndOffscreenOptionsContract() -> UiTestThread.Check(
        check_GradientShaderEffectAndOffscreenOptionsContract
    )

    private func check_GradientShaderEffectAndOffscreenOptionsContract() bool {
        let program = ShaderEffectProgram.LoadEmbedded("filtered_backdrop.goo-effect")
        let effect = ShaderEffect(program)
        if !effect.SetParameter(0, 1.5, 2.5, 3.5, 4.5) {
            return false
        }
        if effect.SetParameter(0, 1.5, 2.5, 3.5, 4.5) {
            return false
        }
        let p0 = effect.GetParameter(0)
        if p0.X != 1.5F || p0.Y != 2.5F || p0.Z != 3.5F || p0.W != 4.5F {
            return false
        }
        if effect.GetData(0) != nil {
            return false
        }
        let data = ShaderEffectData([]uint8{1, 2, 3, 4})
        let _ = effect.SetData(1, data)
        if !Object.ReferenceEquals(effect.GetData(1), data) {
            return false
        }
        var threwNonFinite = false
        try {
            let _ = effect.SetParameter(0, Double.NaN)
        } catch (e ArgumentOutOfRangeException) {
            threwNonFinite = true
        }
        if !threwNonFinite {
            return false
        }

        let opts = OffscreenRenderOptions(LayoutSize(320.0, 200.0), scale: 1.5)
        return opts.PixelWidth == 480u && opts.PixelHeight == 300u
        && opts.Background == Color.Transparent && opts.MaxBytes == 134_217_728L
    }
}
