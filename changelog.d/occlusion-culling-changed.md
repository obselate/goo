## Changed

- Skip root-target Vulkan draws that a later opaque box fully covers or that lie outside their rectangle clips, draw large partly covered boxes and shadows only in scissor bands around the covering box, and draw outer box shadows only around their own box, with identical output.
- Treat the composite of a full-resolution, opaque, normal-blend layer whose content starts with an opaque box (such as a rounded-corner clip layer) as an occluder for the root-target draws beneath it.
- Fill the opaque interior of large root-target boxes, including boxes under rectangle and analytic rounded clips, with `vkCmdClearAttachments` and run the box shader only around it.
