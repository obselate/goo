## Fixed

- Wait for in-flight Metal command buffers to complete before destroying macOS persistent color targets and window resources when closing secondary or popup windows or retiring resized swapchains.
- Fix `ObjectDisposedException` during macOS window disposal on non-backdrop windows and `ArgumentNullException` in `Window.Show(activate: false)` when `SDL_WINDOW_ACTIVATE_WHEN_SHOWN` is unset.
