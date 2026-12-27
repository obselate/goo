Module Program
    Sub Main(args As String())
        Application.Renderer = RendererPreference.Software
        FontSource.FromPath("Test", "../../../Goo.Tests/Assets/VendSans-VariableFont_wght.ttf").Register()
        If args.Length = 3 AndAlso args(0) = "performance" Then
            Measure(args(1), Integer.Parse(args(2)))
            Return
        End If

        Dim cases = {Values.Cases, Cells.Cases, Styles.Cases, Layouts.Cases, Elements.Cases, Painting.Cases, Inputs.Cases, Texts.Cases, Motions.Cases, Access.Cases, Windows.Cases, Members.Cases, Details.Cases, Trees.Cases, Editing.Cases, Formats.Cases, Pixels.Cases, Ways.Cases, Limits.Cases}.SelectMany(Function(area) area).ToArray()
        Dim first = If(args.Length = 2 AndAlso args(0) = "--after", Array.FindIndex(cases, Function(c) c.Id = args(1)) + 1, 0)
        For Each test In cases.Skip(first)
            ' The name comes first, so that a report can tell which case ended the program.
            Console.Write($"{test.Id}{vbTab}")
            Console.WriteLine($"{Result(test.Run)}{vbTab}{Bytes(test.Run)}")
        Next
    End Sub

    ' Prints the bytes and the time of a performance case, after three runs to warm up.
    Private Sub Measure(id As String, count As Integer)
        Dim work = Performance.Cases.Single(Function(c) c.Id = id).Open()
        For i = 1 To 3
            work()
        Next
        Dim bytes = GC.GetTotalAllocatedBytes(True)
        Dim start = Stopwatch.GetTimestamp()
        For i = 1 To count
            work()
        Next
        Dim time = Stopwatch.GetElapsedTime(start)
        Console.WriteLine($"{GC.GetTotalAllocatedBytes(True) - bytes}{vbTab}{time.Ticks}")
    End Sub

    Private Function Result(run As Func(Of String)) As String
        Try
            Return run()
        Catch problem As Exception
            Return $"{problem.GetType().Name}: {problem.Message.ReplaceLineEndings(" ")}"
        Finally
            CloseAll()
        End Try
    End Function

    ' The second run shows what the case costs when everything is warm.
    Private Function Bytes(run As Func(Of String)) As Long
        Dim before = GC.GetAllocatedBytesForCurrentThread()
        Result(run)
        Return GC.GetAllocatedBytesForCurrentThread() - before
    End Function
End Module
