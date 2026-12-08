package GooPackageSmoke

import Goo
import System

class NativePopupSmokeCell : Cell {
  internal var Host Window?
  internal var Attached Action[Window]?

  protected override func Build() Blob {
    Host = Window.Current
    let attached = Attached
    Attached = nil
    if let host = Host { attached?(host) }
    return Container{ Width: Length.Percent(100), Height: Length.Percent(100), BackgroundColor: Color.Rgb(40, 160, 80) }
  }
}

func RunNativePopupSmoke(kind PopupKind = PopupKind.Tooltip) {
  let owner = Window{ Title: "Native popup presentation", Size: LayoutSize(320, 200),  Root: EmptySmokeCell{} }.Open()
  let root = NativePopupSmokeCell{}
  using let popup = PopupWindow(owner, root, kind)
  var completed = false
  var opened = false
  popup.Dismissed += reason -> {
    if !completed {
      throw InvalidOperationException("Native popup was dismissed before presentation: " + reason.ToString())
    }
  }
  root.Attached = shown -> {
    shown.PresentationAccepted += _ -> {
      if shown.X + shown.NativeWidth <= owner.NativeWidth && shown.Y + shown.NativeHeight <= owner.NativeHeight {
        throw InvalidOperationException("The native popup did not extend outside its owner")
      }
      if kind == PopupKind.Menu && !shown.IsFocused {
        throw InvalidOperationException("The native popup menu did not receive keyboard focus")
      }
      if completed { return }
      completed = true
      popup.Close()
      owner.RequestClose()
    }
  }
  owner.PresentationAccepted += _ -> {
    if opened { return }
    opened = true
    let result = popup.Open(ElementRect{ X: 290.0, Y: 170.0, Width: 20.0, Height: 20.0 }, LayoutSize(120, 80))
    if result.Status != PopupStatus.Opened { throw InvalidOperationException("Native popup failed: " + result.Error) }
  }
  owner.After(15000.0, () -> { throw InvalidOperationException("Native popup presentation timed out") })
  Application.Run(owner)
  if !completed || popup.IsOpen { throw InvalidOperationException("Native popup did not present and retire") }
  Console.WriteLine("native-popup: owner_presented=passed popup_presented=passed outside_bounds=passed teardown=passed")
}
