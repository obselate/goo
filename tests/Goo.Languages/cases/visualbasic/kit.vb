Imports System.Globalization
Imports System.Threading

' A Cell that builds what a case passes and lets the case call the protected members.
Class Page
    Inherits Cell

    Private ReadOnly content As Func(Of Blob)
    Public Builds As Integer
    Public OnMounted, OnUnmounting As Action
    Public OnFailed As Func(Of Exception, Blob)

    Sub New(Optional content As Func(Of Blob) = Nothing)
        Me.content = content
    End Sub

    Protected Overrides Function Build() As Blob
        Builds += 1
        Return If(content Is Nothing, New Container(), content())
    End Function

    Protected Overrides Sub Mounted()
        If OnMounted Is Nothing Then SkipRebuild() Else OnMounted()
    End Sub

    Protected Overrides Sub Unmounting()
        OnUnmounting?.Invoke()
    End Sub

    Protected Overrides Function OnError([error] As Exception, source As Cell) As Blob
        Return OnFailed?.Invoke([error])
    End Function

    Public ReadOnly Property Window As Window
        Get
            Return Host
        End Get
    End Property

    Public ReadOnly Property Life As CancellationToken
        Get
            Return Lifetime
        End Get
    End Property

    Public Sub Redraw()
        Rebuild()
    End Sub

    Public Sub Skip()
        SkipRebuild()
    End Sub

    Public Sub TryAgain()
        Retry()
    End Sub

    Public Function Later(action As Action) As Boolean
        Return Post(action)
    End Function

    Public Function Once(milliseconds As Double, action As Action) As WindowTimer
        Return After(TimeSpan.FromMilliseconds(milliseconds), action)
    End Function

    Public Function Repeat(milliseconds As Double, action As Action) As WindowTimer
        Return Every(TimeSpan.FromMilliseconds(milliseconds), action)
    End Function

    Public Sub Work(action As Func(Of CancellationToken, Task), Optional latest As String = Nothing)
        Run(action, latest)
    End Sub

    Public Sub Background(action As Action(Of CancellationToken))
        RunBackground(action)
    End Sub

    Public Function Newest(name As String) As CancellationToken
        Return Latest(name)
    End Function

    Public Sub [Call](callback As Action)
        Dispatch(callback)
    End Sub

    Public Function Move(Of T)(initial As T, Optional onChange As Action(Of T) = Nothing) As Anim(Of T)
        Return Animate(initial, onChange)
    End Function
End Class

Module Kit
    Private ReadOnly hosts As New List(Of HeadlessWindowHost)

    Public Function Show(build As Func(Of Blob), Optional width As Integer = 400, Optional height As Integer = 300) As HeadlessWindowHost
        Return Show(New Page(build), width, height)
    End Function

    Public Function Show(cell As Cell, Optional width As Integer = 400, Optional height As Integer = 300, Optional scale As Double = 1) As HeadlessWindowHost
        Dim host = New HeadlessWindowHost(cell, width, height, scale)
        hosts.Add(host)
        Return host
    End Function

    Public Sub CloseAll()
        For Each host In hosts
            host.Dispose()
        Next
        hosts.Clear()
    End Sub

    Public Function N(value As Double) As String
        Return (Math.Round(value, 2) + 0).ToString(CultureInfo.InvariantCulture)
    End Function

    Public Function Join(ParamArray parts As Object()) As String
        Return String.Join(" ", parts)
    End Function

    ' The place and size of each element: "x,y,width,height".
    Public Function Box(handle As ElementHandle) As String
        Return $"{N(handle.BorderBox.X)},{N(handle.BorderBox.Y)},{N(handle.BorderBox.Width)},{N(handle.BorderBox.Height)}"
    End Function

    Public Function Boxes(build As Func(Of Blob), ParamArray elements As ElementHandle()) As String
        Show(build)
        Return String.Join(" ", elements.Select(AddressOf Box))
    End Function

    Public Function MakeHandles(count As Integer) As ElementHandle()
        Return Enumerable.Range(0, count).Select(Function(i) New ElementHandle()).ToArray()
    End Function

    Public Function Pixel(picture As WindowCapture, x As Integer, y As Integer) As String
        Dim at = y * picture.RowBytes + x * 4
        Return $"{picture.Pixels(at):x2}{picture.Pixels(at + 1):x2}{picture.Pixels(at + 2):x2}"
    End Function

    ' The colors at points of the picture that a case draws on white.
    Public Function Colors(build As Func(Of Blob), ParamArray points As Integer()) As String
        Dim picture = Show(Function() New Container(build()) With {.Width = 400, .Height = 300, .BackgroundColor = Color.White}).Capture()
        Return String.Join(" ", points.Chunk(2).Select(Function(p) Pixel(picture, p(0), p(1))))
    End Function

    Public Function Shown(host As HeadlessWindowHost) As String
        Return If(host.Find(AccessibilityRole.Text)?.Value, "nothing")
    End Function

    ' A picture of one color.
    Public Function Fill(color As Color, Optional width As Integer = 4, Optional height As Integer = 4) As ImageSource
        Dim pixels(width * height * 4 - 1) As Byte
        For i = 0 To pixels.Length - 1 Step 4
            Dim bytes = {color.R, color.G, color.B, color.A}
            bytes.CopyTo(pixels, i)
        Next
        Return New ImageSource(width, height, pixels)
    End Function

    Public Function ErrorOf(action As Action) As String
        Try
            action()
            Return "None"
        Catch problem As Exception
            Return problem.GetType().Name
        End Try
    End Function

    Public Sub Press(host As HeadlessWindowHost, key As Key, Optional modifiers As KeyModifiers = Nothing)
        host.Input.KeyPress(key, modifiers)
        host.Input.KeyRelease(key, modifiers)
        host.RenderFrame()
    End Sub

    Public Sub Move(host As HeadlessWindowHost, x As Double, y As Double, Optional device As PointerDevice = PointerDevice.Mouse)
        host.Input.PointerMove(1, device, x, y, KeyModifiers.None, 1)
        host.RenderFrame()
    End Sub

    Public Sub Down(host As HeadlessWindowHost, x As Double, y As Double, Optional device As PointerDevice = PointerDevice.Mouse,
                    Optional button As PointerButton = PointerButton.Primary)
        host.Input.PointerPress(1, device, x, y, button, KeyModifiers.None, 1)
        host.RenderFrame()
    End Sub

    Public Sub Up(host As HeadlessWindowHost, x As Double, y As Double, Optional device As PointerDevice = PointerDevice.Mouse,
                  Optional button As PointerButton = PointerButton.Primary)
        host.Input.PointerRelease(1, device, x, y, button, KeyModifiers.None, 0)
        host.RenderFrame()
    End Sub

    Public Sub Click(host As HeadlessWindowHost, x As Double, y As Double, Optional device As PointerDevice = PointerDevice.Mouse)
        Move(host, x, y, device)
        Down(host, x, y, device)
        Up(host, x, y, device)
    End Sub

    Public Sub Wheel(host As HeadlessWindowHost, x As Double, y As Double, deltaX As Double, deltaY As Double)
        host.Input.PointerWheel(x, y, deltaX, deltaY, KeyModifiers.None)
        Frames(host, 60)
    End Sub

    Public Sub Frames(host As HeadlessWindowHost, count As Integer)
        For i = 1 To count
            host.RenderFrame()
        Next
    End Sub

    ' Runs frames until work on other threads or timers is done.
    Public Function Wait(host As HeadlessWindowHost, done As Func(Of Boolean)) As Boolean
        Return SpinWait.SpinUntil(
            Function()
                host.RenderFrame()
                Return done()
            End Function, TimeSpan.FromSeconds(5))
    End Function
End Module
