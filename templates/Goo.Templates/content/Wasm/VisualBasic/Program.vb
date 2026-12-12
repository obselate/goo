Imports Goo
Imports Goo.Wasm
Imports System
Imports System.Collections.Generic

Public NotInheritable Class Counter
    Inherits Cell

    Private count As Integer

    Private Sub Increment()
        count += 1
    End Sub

    Protected Overrides Function Build() As Blob
        Return New Column With {
            .Width = Length.Percent(100),
            .Height = Length.Percent(100),
            .Padding = 24,
            .Gap = 12,
            .BackgroundColor = Color.Rgb(24, 31, 43),
            .Children = New List(Of Blob) From {
                New Text With {.Content = $"Count: {count}", .FontSize = 24, .Color = Color.White},
                New Button With {
                    .Padding = 10,
                    .BorderRadius = 10,
                    .BackgroundColor = Color.Rgb(54, 100, 224),
                    .OnClick = New Callback(New Action(AddressOf Increment)),
                    .Children = New List(Of Blob) From {New Text With {.Content = "Add one", .Color = Color.White}}
                }
            }
        }
    End Function
End Class

Module Program
    Sub Main()
        If OperatingSystem.IsBrowser() Then
            BrowserWindowHost.Configure()
        End If
        Application.Run(New Window With {
            .Title = "Goo starter",
            .Root = New Counter()
        })
    End Sub
End Module
