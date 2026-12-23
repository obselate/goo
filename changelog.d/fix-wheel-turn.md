## Changed

- Keep a continuous wheel turn with the scroller that takes its first notch. The page no longer moves when an inner scroller reaches its edge during the turn, and a scroller that slides under the pointer no longer takes over. A pause of 400 ms or a pointer move of six logical window units starts a new turn, which scrolls the ancestors of a scroller at its edge.
