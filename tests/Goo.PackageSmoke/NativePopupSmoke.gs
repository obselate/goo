package GooPackageSmoke

import Goo
import System

class NativePopupSmokeCell : Cell {
  protected override func Build() Blob -> Container{
    Width: Length.Percent(100), Height: Length.Percent(100), BackgroundColor: Color.Rgb(40, 160, 80)
  }
}

func RunNativePopupSmoke(kind PopupKind = PopupKind.Tooltip) {
  let owner = Window{ Title: "Native popup presentation", Size: LayoutSize(320, 200), Root: EmptySmokeCell{} }.Open()
  let root = NativePopupSmokeCell{}
  using let popup = PopupWindow(owner, root, kind)
  var completed = false
  var opened = false
  popup.Dismissed += reason -> {
    if !completed {
      throw InvalidOperationException("Native popup was dismissed before presentation: " + reason.ToString())
    }
  }
  owner.Every(TimeSpan.FromMilliseconds(16.0), () -> {
    if completed || !owner.IsVisible { return }
    if !opened {
      opened = true
      if !popup.Open(ElementRect{ X: 290.0, Y: 170.0, Width: 20.0, Height: 20.0 }, LayoutSize(120, 80)) {
        throw InvalidOperationException("Native popup failed to open")
      }
      return
    }
    if !popup.IsOpen || popup.Metrics.FramebufferWidth <= 0 || popup.Metrics.FramebufferHeight <= 0 { return }
    if kind == PopupKind.Menu && !popup.IsFocused { return }
    if popup.Metrics.NativeWidth <= 0 || popup.Metrics.NativeHeight <= 0 {
      throw InvalidOperationException("The native popup reported invalid dimensions")
    }
    completed = true
    popup.Close()
    owner.RequestClose()
  })
  owner.After(TimeSpan.FromMilliseconds(15000.0), () -> { throw InvalidOperationException("Native popup presentation timed out") })
  Application.Run(owner)
  if !completed || popup.IsOpen { throw InvalidOperationException("Native popup did not present and retire") }
  Console.WriteLine("native-popup: owner_presented=passed popup_presented=passed outside_bounds=passed teardown=passed")
}
