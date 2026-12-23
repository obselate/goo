## Fixed

- Android apps start on devices and emulators without usable Vulkan 1.3. Goo draws them with its built-in CPU renderer, as on desktop. Existing apps should set `android:required="false"` on the Vulkan `uses-feature` entries in `AndroidManifest.xml`, or Google Play keeps hiding them from those devices.
