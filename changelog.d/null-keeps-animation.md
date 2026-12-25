## Fixed

- Setting a style property to null after `Animated` keeps the animation. Before, `panel.Animated = a` followed by `panel.Opacity = null` dropped the opacity animation.
- `Animated = null` keeps the values you set. Before, it also removed `Opacity = 0.5` when the animation used `Opacity`.
