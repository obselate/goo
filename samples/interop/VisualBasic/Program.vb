Option Strict On
Option Explicit On
Option Infer On

Imports System
Imports System.Collections.Generic
Imports System.Linq
Imports System.Threading.Tasks
Imports Goo

Module Program
    Sub Main(args As String())
        Dim sample = If(args.FirstOrDefault(), "counter")
        Dim window = New Window With {
            .Title = $"Visual Basic: {sample}",
            .Size = New LayoutSize(640, 480),
            .Root = New Examples(sample)
        }
        Dim focused As Action(Of Boolean) = Sub(value) Console.WriteLine($"Focused: {value}")
        AddHandler window.FocusChanged, focused
        RemoveHandler window.FocusChanged, focused
        If args.Contains("--check") Then
            Dim counter = New Counter()
            DirectCast(DirectCast(counter.RenderForCheck(), Container).Children(1), Button).OnClick.Invoke()
            If DirectCast(DirectCast(counter.RenderForCheck(), Container).Children(0), Text).Content <> "Count: 1" Then
                Throw New InvalidOperationException("Counter failed.")
            End If
            If Examples.ListView({"Ada", "Grace"}).Children.Count <> 4 Then
                Throw New InvalidOperationException("List composition failed.")
            End If
            If Microsoft.VisualBasic.Strings.StrReverse("ydaeR") <> "Ready" Then
                Throw New InvalidOperationException("Visual Basic runtime failed.")
            End If
            Console.WriteLine("VB interop checks passed.")
        Else
            Application.Run(window)
        End If
    End Sub
End Module

Public NotInheritable Class SampleTheme
    Public Const Spacing As Integer = 12
    Public Const SmallSpacing As Integer = 8
    Public Const DialogPadding As Integer = 20
    Public Const RowHeight As Integer = 28
    Public Shared ReadOnly Background As Color = Color.Rgb(24, 31, 43)
    Public Shared ReadOnly Surface As Color = Color.Rgb(34, 43, 59)
    Public Shared ReadOnly Foreground As Color = Color.Rgb(236, 240, 248)
    Public Shared ReadOnly Accent As Color = Color.Rgb(54, 100, 224)
    Public Shared ReadOnly ButtonStyle As New Style With {
        .Padding = 12, .BorderRadius = 8, .BackgroundColor = Accent, .Color = Foreground
    }
    Public Shared ReadOnly PageStyle As New Style With {
        .Width = Length.Percent(100), .Height = Length.Percent(100),
        .Padding = 24, .Gap = 12, .FontSize = 18,
        .BackgroundColor = Background, .Color = Foreground
    }
    Public Shared ReadOnly ScrollbarStyle As New Scrollbar With {
        .Visibility = ScrollbarVisibility.Always,
        .Thickness = 8, .ReserveSpace = True,
        .ThumbColor = Accent, .Radius = 4
    }
End Class

Public NotInheritable Class Counter
    Inherits Cell

    Private count As Integer
    Private ReadOnly buttonHandle As New ElementHandle()

    Friend Function RenderForCheck() As Blob
        Return Build()
    End Function

    Protected Overrides Function Build() As Blob
        Return New Container With {
            .Gap = SampleTheme.Spacing,
            .Children = New List(Of Blob) From {
                New Text With {.Content = $"Count: {count}"},
                New Button With {
                    .BasedOn = SampleTheme.ButtonStyle,
                    .Handle = buttonHandle,
                    .OnClick = New Callback(New Action(AddressOf Increment)),
                    .Children = New List(Of Blob) From {New Text With {.Content = "Add one"}}
                }
            }
        }
    End Function

    Protected Overrides Sub Mounted()
        buttonHandle.Focus()
    End Sub

    Private Sub Increment()
        count += 1
    End Sub
End Class

Public NotInheritable Class AccountInput
    Public ReadOnly Property Name As String

    Public Sub New(name As String)
        Me.Name = name
    End Sub
End Class

Public NotInheritable Class AccountCell
    Inherits Cell(Of AccountInput)

    Private edits As Integer

    Protected Overrides Function Build() As Blob
        Return New Button With {
            .BasedOn = SampleTheme.ButtonStyle,
            .OnClick = New Callback(New Action(AddressOf Edit)),
            .Children = New List(Of Blob) From {
                New Text With {.Content = $"{Props.Name}: {edits}"}
            }
        }
    End Function

    Private Sub Edit()
        edits += 1
    End Sub
End Class

Public NotInheritable Class AsyncStatus
    Inherits Cell

    Private status As String = "Idle"

    Protected Overrides Function Build() As Blob
        Return New Container With {
            .Gap = SampleTheme.Spacing,
            .Children = New List(Of Blob) From {
                New Text With {.Content = status},
                New Button With {
                    .BasedOn = SampleTheme.ButtonStyle,
                    .OnClick = New Callback(New Func(Of Task)(AddressOf RefreshAsync)),
                    .Children = New List(Of Blob) From {New Text With {.Content = "Refresh"}}
                }
            }
        }
    End Function

    Private Async Function RefreshAsync() As Task
        Dim token = Latest("refresh")
        status = "Loading"
        Rebuild()
        Try
            Await Task.Delay(500, token).ConfigureAwait(False)
            Post(Sub()
                     If token.IsCancellationRequested Then Return
                     status = Microsoft.VisualBasic.Strings.StrReverse("ydaeR")
                     Rebuild()
                 End Sub)
        Catch ex As OperationCanceledException When token.IsCancellationRequested
        End Try
    End Function
End Class

Public NotInheritable Class FixedRowsSource
    Implements VirtualSource

    Private ReadOnly items As IReadOnlyList(Of String)
    Private ReadOnly rowHeight As Double

    Public Sub New(items As IReadOnlyList(Of String), rowHeight As Double)
        Me.items = items
        Me.rowHeight = rowHeight
    End Sub

    Public Function State(current As VirtualState) As VirtualState Implements VirtualSource.State
        Dim stateInstance = TryCast(current, FixedRowsState)
        If stateInstance Is Nothing Then stateInstance = New FixedRowsState()
        stateInstance.Update(items, rowHeight)
        Return stateInstance
    End Function

    Private NotInheritable Class FixedRowsState
        Inherits VirtualState

        Private rows As IReadOnlyList(Of String) = Array.Empty(Of String)()
        Private height As Double = 28
        Private committedStart As Integer = -1
        Private committedEnd As Integer = -1
        Private committedWidth As Double

        Public Sub Update(nextRows As IReadOnlyList(Of String), nextHeight As Double)
            rows = nextRows
            height = nextHeight
        End Sub

        Private Sub VisibleRange(viewport As VirtualViewport, ByRef startIndex As Integer, ByRef endIndex As Integer)
            If rows.Count = 0 Then
                startIndex = 0
                endIndex = 0
                Return
            End If
            startIndex = Math.Max(0, CInt(Math.Floor(viewport.ScrollOffset.Y / height)) - 2)
            endIndex = Math.Min(rows.Count, CInt(Math.Ceiling((viewport.ScrollOffset.Y + viewport.Size.Height) / height)) + 2)
        End Sub

        Public Overrides Function NeedsRealize(viewport As VirtualViewport) As Boolean
            Dim startIndex As Integer
            Dim endIndex As Integer
            VisibleRange(viewport, startIndex, endIndex)
            Return startIndex <> committedStart OrElse endIndex <> committedEnd OrElse Math.Abs(viewport.Size.Width - committedWidth) > 0.5
        End Function

        Public Overrides Sub Realize(viewport As VirtualViewport, output As VirtualOutput)
            Dim startIndex As Integer
            Dim endIndex As Integer
            VisibleRange(viewport, startIndex, endIndex)
            output.ItemCount = rows.Count
            output.ContentSize = New LayoutSize(viewport.Size.Width, rows.Count * height)
            For i = startIndex To endIndex - 1
                Dim value = rows(i)
                output.Add(New VirtualItem(value, i, 0, i * height,
                    New Text With {.Content = value, .Height = height},
                    viewport.Size.Width, height))
            Next
            committedStart = startIndex
            committedEnd = endIndex
            committedWidth = viewport.Size.Width
        End Sub

        Public Overrides Function OffsetOf(viewport As VirtualViewport, key As String) As Point?
            For i = 0 To rows.Count - 1
                If rows(i) = key Then Return New Point(0, i * height)
            Next
            Return Nothing
        End Function
    End Class
End Class

Public NotInheritable Class Examples
    Inherits Cell

    Private ReadOnly sample As String
    Private isOpen As Boolean
    Private ReadOnly items As String()
    Private Shared ReadOnly account As New AccountInput("Ada")

    Public Sub New(sample As String)
        Me.sample = sample
        items = If(sample = "virtual",
            Enumerable.Range(0, 10000).Select(Function(i) $"Item {i:D5}").ToArray(),
            Array.Empty(Of String)())
    End Sub

    Public Shared Function ListView(data As IEnumerable(Of String)) As Container
        Dim rows = data.Select(Function(value) DirectCast(New Text With {.Key = value, .Content = value}, Blob))
        Dim children = New List(Of Blob) From {New Text With {.Content = "Account"}}
        children.AddRange(rows)
        children.Add(New Button With {
            .BasedOn = SampleTheme.ButtonStyle,
            .OnClick = New Callback(New Action(Sub() Console.WriteLine("Save"))),
            .Children = New List(Of Blob) From {New Text With {.Content = "Save"}}
        })
        Return New Container With {
            .Width = Length.Px(320), .MaxWidth = Length.Percent(100),
            .Padding = SampleTheme.Spacing, .Gap = SampleTheme.SmallSpacing, .Children = children
        }
    End Function

    Protected Overrides Function Build() As Blob
        Return New Container With {
            .BasedOn = SampleTheme.PageStyle,
            .Children = New List(Of Blob) From {
                New Text With {.Content = $"Visual Basic / {sample}"},
                BuildScene()
            }
        }
    End Function

    Private Function BuildScene() As Blob
        Select Case sample
            Case "list"
                Return ListView({"Ada", "Grace", "Linus"})
            Case "input"
                Return Cell.Mount(Of AccountInput, AccountCell)(account, "account")
            Case "virtual"
                Return New Virtual(New FixedRowsSource(items, SampleTheme.RowHeight)) With {
                    .FlexGrow = 1,
                    .MinHeight = 0,
                    .ScrollbarY = SampleTheme.ScrollbarStyle
                }
            Case "variants"
                Return New Container With {
                    .Gap = SampleTheme.Spacing,
                    .Children = New List(Of Blob) From {
                        New Button With {
                            .BasedOn = SampleTheme.ButtonStyle,
                            .Children = New List(Of Blob) From {New Text With {.Content = "Base"}}
                        },
                        New Button With {
                            .BasedOn = SampleTheme.ButtonStyle,
                            .BackgroundColor = SampleTheme.Background,
                            .Children = New List(Of Blob) From {New Text With {.Content = "Override"}}
                        }
                    }
                }
            Case "layout"
                Return New Container With {
                    .FlexDirection = FlexDirection.Row, .Gap = SampleTheme.Spacing,
                    .Children = New List(Of Blob) From {
                        New Text With {.Content = "One", .FlexGrow = 1, .MinWidth = 0},
                        New Text With {.Content = "Two", .FlexGrow = 1, .MinWidth = 0}
                    }
                }
            Case "dialog"
                Dim children = New List(Of Blob) From {
                    New Button With {
                        .BasedOn = SampleTheme.ButtonStyle,
                        .OnClick = New Callback(New Action(AddressOf OpenDialog)),
                        .Children = New List(Of Blob) From {New Text With {.Content = "Open dialog"}}
                    }
                }
                If isOpen Then
                    children.Add(New Portal With {
                        .FocusScope = New FocusScopeOptions(True),
                        .OnDismiss = New Callback(Of PopupDismissReason)(New Action(Of PopupDismissReason)(Sub(reason) CloseDialog())),
                        .Padding = SampleTheme.DialogPadding,
                        .Gap = SampleTheme.Spacing,
                        .BackgroundColor = SampleTheme.Surface,
                        .BorderRadius = 8,
                        .Children = New List(Of Blob) From {
                            New Text With {.Content = "Save account?"},
                            New Button With {
                                .BasedOn = SampleTheme.ButtonStyle,
                                .OnClick = New Callback(New Action(AddressOf CloseDialog)),
                                .Children = New List(Of Blob) From {New Text With {.Content = "Confirm"}}
                            }
                        }
                    })
                End If
                Return New Container With {.FlexGrow = 1, .Children = children}
            Case "async"
                Return Cell.Mount(Of AsyncStatus)("status")
            Case Else
                Return Cell.Mount(Of Counter)("counter")
        End Select
    End Function

    Private Sub OpenDialog()
        isOpen = True
    End Sub

    Private Sub CloseDialog()
        isOpen = False
    End Sub

    Public Shared Function HitTest(handle As ElementHandle, point As Point) As TextPosition?
        Dim position As TextPosition
        If handle.TryGetTextPositionAt(point, position, TextCoordinateSpace.Window) Then Return position
        Return Nothing
    End Function

    Public Shared Async Function PickFile(window As Window) As Task(Of FileDialogResult)
        Return Await window.ShowFileDialogAsync(FileDialogKind.OpenFile)
    End Function
End Class
