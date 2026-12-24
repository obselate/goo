## Fixed

- Use Segoe UI for default text at every weight on Windows. Semibold text was Arial Bold, and looking up any named font turned later default text into Arial.
- Find Windows fonts by their real names and styles. Fonts such as Georgia and Verdana ignored bold and italic, others such as Times New Roman weren't found, and normal Japanese text was bold.
- Keep default text in the system font on macOS when it isn't normal weight. It switched to Arial.
