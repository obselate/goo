## Fixed

- Fix 144 Hz and 60 Hz live scroll, fling, and animation frame pacing when async Vulkan queue work is in flight by advancing deadlines on queued frames, polling scheduler queue completion, waking within a 1 ms lead window without `Math.Ceiling` sleep overshoot, and retrying transient swapchain timeouts after 1 ms.
