struct HbGpuTextInstance
{
    mat4 transform;
    vec4 glyphBounds;
    uvec4 glyphInput;
    vec4 foreground;
    vec2 runOrigin;
};

layout(set = 2, binding = 0, std430) readonly buffer HbGpuTextInstanceBuffer
{
    HbGpuTextInstance records[];
} hbGpuTextInstances;

layout(set = 2, binding = 1, std430) readonly buffer HbGpuTextOrderBuffer
{
    uint indices[];
} hbGpuTextOrder;

layout(push_constant) uniform HbGpuTextFramePushBlock
{
    vec4 viewport;
    vec4 origin;
    uvec4 scissor;
} frameConstants;

layout(location = 0) out vec2 v_texcoord;
layout(location = 1) flat out uint v_glyphLoc;
layout(location = 2) flat out uvec2 v_clipChains;
layout(location = 3) flat out vec4 v_effectAndOrigin;
layout(location = 4) flat out vec4 v_foreground;

void main()
{
    const vec2 corners[6] = vec2[6](
        vec2(0.0, 0.0),
        vec2(1.0, 0.0),
        vec2(1.0, 1.0),
        vec2(0.0, 0.0),
        vec2(1.0, 1.0),
        vec2(0.0, 1.0));
    const vec2 normals[6] = vec2[6](
        vec2(-1.0, -1.0),
        vec2(1.0, -1.0),
        vec2(1.0, 1.0),
        vec2(-1.0, -1.0),
        vec2(1.0, 1.0),
        vec2(-1.0, 1.0));

    HbGpuTextInstance instance = hbGpuTextInstances.records[hbGpuTextOrder.indices[gl_InstanceIndex]];
    mat4 transform = mat4(
        vec4(
            frameConstants.viewport.z,
            0.0,
            0.0,
            0.0),
        vec4(
            0.0,
            frameConstants.viewport.w,
            0.0,
            0.0),
        vec4(0.0, 0.0, 1.0, 0.0),
        vec4(
            -frameConstants.origin.x,
            -frameConstants.origin.y,
            0.0,
            1.0)) * instance.transform;
    if (instance.transform[0].y == 0.0 && instance.transform[1].x == 0.0)
    {
        vec2 origin = round(instance.runOrigin * frameConstants.viewport.zw);
        origin.y = floor(instance.runOrigin.y * frameConstants.viewport.w + 0.5);
        vec2 offset = (instance.transform[3].xy - instance.runOrigin) * frameConstants.viewport.zw;
        transform[3].xy = origin + offset - frameConstants.origin.xy;
    }
    transform[3].xy += frameConstants.origin.zw;
    transform[0].xy *= 2.0 / frameConstants.viewport.xy;
    transform[1].xy *= 2.0 / frameConstants.viewport.xy;
    transform[3].xy = 2.0 * transform[3].xy / frameConstants.viewport.xy - 1.0;
    vec2 position = mix(
        instance.glyphBounds.xy,
        instance.glyphBounds.zw,
        corners[gl_VertexIndex]);
    vec2 texcoord = position;
    vec4 jac = vec4(1.0, 0.0, 0.0, 1.0);
    hb_gpu_dilate(
        position,
        texcoord,
        normals[gl_VertexIndex],
        jac,
        transform,
        frameConstants.viewport.xy);

    vec4 clip = transform * vec4(position, 0.0, 1.0);
    uint pt = frameConstants.scissor.y;
    if (pt == 1u) clip.xy = vec2(clip.y, -clip.x);
    else if (pt == 2u) clip.xy = -clip.xy;
    else if (pt == 3u) clip.xy = vec2(-clip.y, clip.x);
    gl_Position = clip;
    v_texcoord = texcoord;
    v_glyphLoc = instance.glyphInput.x;
    v_clipChains = uvec2(instance.glyphInput.z, frameConstants.scissor.x);
    v_effectAndOrigin = vec4(
        uintBitsToFloat(instance.glyphInput.w),
        uintBitsToFloat(instance.glyphInput.y),
        frameConstants.origin.xy);
    v_foreground = instance.foreground;
}
