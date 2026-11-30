## Fixed

- Fixed native popup menu focus-loss dismissal racing queued SDL focus events during live expose/resize event watches on macOS and Windows by checking synchronous native keyboard focus in `popupChainFocused`, skipping popup-menu focus-loss dismissal inside `SdlRuntime.WatchLiveWindowEvent`, and excluding non-resizable popups from live-expose servicing.
