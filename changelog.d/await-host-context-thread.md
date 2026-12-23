## Fixed

- Async handlers in embedded windows resume on the window's thread when the host's `SynchronizationContext` runs posts on other threads. Tests that await a handler under xUnit or NUnit no longer resume off the window thread or throw `Cell.Rebuild ran on thread 5 instead of window owner thread 2`.
