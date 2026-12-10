using namespace System
using namespace Goo

class Counter : Goo.Cell {
    [int] $Count = 0
    [Action] $Increment

    Counter() {
        $self = $this
        $this.Increment = { $self.Count += 1 }.GetNewClosure()
    }

    [Goo.Blob] Build() {
        $col = [Column]@{
            Width = [Length]::Percent(100)
            Height = [Length]::Percent(100)
            Padding = 24
            Gap = 12
            BackgroundColor = [Color]::Rgb(24, 31, 43)
        }
        $col.Children.Add([Text]@{ Content = "Count: $($this.Count)"; FontSize = 24; Color = [Color]::White })
        $btn = [Button]@{
            Padding = 10
            BorderRadius = 10
            BackgroundColor = [Color]::Rgb(54, 100, 224)
            OnClick = [Callback]::new($this.Increment)
        }
        $btn.Children.Add([Text]@{ Content = 'Add one'; Color = [Color]::White })
        $col.Children.Add($btn)
        return $col
    }
}

function Show-GooApp {
    [Application]::Configure('Goo starter', '1.0.0', 'com.example.goostarter')
    [Application]::Run([Window]@{ Title = 'Goo starter'; Size = [LayoutSize]::new(360, 220); Root = [Counter]::new() })
}
