## Changed

- Skip root-target Vulkan draws that a later opaque box or opaque full-resolution layer completely covers, draw large partly covered boxes and shadows only in scissor bands around the covering box, and cut out outer box shadow interiors using scissor bands with identical output.
