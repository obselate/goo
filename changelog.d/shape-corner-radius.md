## Fixed

- Round `Shape` corners with circle arcs of the given `CornerRadius`, as `BorderRadius` does, and shrink the radius evenly when a side is too short. `Shape.Capsule` is now a pill at any size. It was an ellipse unless its box was square.
