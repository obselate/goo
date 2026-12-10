using Goo;

Application.Configure("Goo starter", "1.0.0", "com.example.goostarter");
Application.Run(new Window { Title = "Goo starter", Size = new LayoutSize(360, 220), Root = new Counter() });

sealed class Counter : Cell
{
    private int count;

    protected override Blob Build() => new Column
    {
        Width = Length.Percent(100),
        Height = Length.Percent(100),
        Padding = 24,
        Gap = 12,
        BackgroundColor = Color.Rgb(24, 31, 43),
        Children =
        [
            new Text { Content = $"Count: {count}", FontSize = 24, Color = Color.White },
            new Button
            {
                Padding = 10,
                BorderRadius = 10,
                BackgroundColor = Color.Rgb(54, 100, 224),
                OnClick = (Action)(() => count++),
                Children = [new Text { Content = "Add one", Color = Color.White }]
            }
        ]
    };
}
