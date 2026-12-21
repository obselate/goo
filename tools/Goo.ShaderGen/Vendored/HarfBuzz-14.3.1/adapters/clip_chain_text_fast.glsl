layout(set = 1, binding = 0, std430) readonly buffer GooScissorBuffer
{
    uint words[];
} gooScissorBuffer;

layout(location = 2) flat in uvec2 v_clipChains;

float gooScissorRecordCoverage(uint recordIndex, vec2 screen)
{
    uint recordCount = gooScissorBuffer.words[2u];
    uint recordTableBase = gooScissorBuffer.words[3u];
    if (recordIndex >= recordCount) return 0.0;
    uint entryBase = recordTableBase + recordIndex * GooScissorRecordWords;
    uint kind = gooScissorBuffer.words[entryBase + 20u];
    if (kind == GooScissorKindZero) return 0.0;
    vec4 screenBounds = vec4(
        uintBitsToFloat(gooScissorBuffer.words[entryBase + 0u]),
        uintBitsToFloat(gooScissorBuffer.words[entryBase + 1u]),
        uintBitsToFloat(gooScissorBuffer.words[entryBase + 2u]),
        uintBitsToFloat(gooScissorBuffer.words[entryBase + 3u]));
    if (screen.x < screenBounds.x || screen.y < screenBounds.y
        || screen.x >= screenBounds.z || screen.y >= screenBounds.w)
    {
        return 0.0;
    }
    if (kind != GooScissorKindRoundedBox && kind != GooScissorKindLinearMask) return 1.0;
    vec4 innerBounds = vec4(
        uintBitsToFloat(gooScissorBuffer.words[entryBase + 16u]),
        uintBitsToFloat(gooScissorBuffer.words[entryBase + 17u]),
        uintBitsToFloat(gooScissorBuffer.words[entryBase + 18u]),
        uintBitsToFloat(gooScissorBuffer.words[entryBase + 19u]));
    if (screen.x >= innerBounds.x && screen.y >= innerBounds.y
        && screen.x <= innerBounds.z && screen.y <= innerBounds.w)
    {
        return 1.0;
    }
    vec4 local0 = vec4(
        uintBitsToFloat(gooScissorBuffer.words[entryBase + 4u]),
        uintBitsToFloat(gooScissorBuffer.words[entryBase + 5u]),
        uintBitsToFloat(gooScissorBuffer.words[entryBase + 6u]),
        uintBitsToFloat(gooScissorBuffer.words[entryBase + 7u]));
    vec4 local1 = vec4(
        uintBitsToFloat(gooScissorBuffer.words[entryBase + 8u]),
        uintBitsToFloat(gooScissorBuffer.words[entryBase + 9u]),
        uintBitsToFloat(gooScissorBuffer.words[entryBase + 10u]),
        uintBitsToFloat(gooScissorBuffer.words[entryBase + 11u]));
    vec4 params = vec4(
        uintBitsToFloat(gooScissorBuffer.words[entryBase + 12u]),
        uintBitsToFloat(gooScissorBuffer.words[entryBase + 13u]),
        uintBitsToFloat(gooScissorBuffer.words[entryBase + 14u]),
        uintBitsToFloat(gooScissorBuffer.words[entryBase + 15u]));
    vec3 screenH = vec3(screen, 1.0);
    vec2 point = vec2(dot(local0.xyz, screenH), dot(local1.xyz, screenH));
    vec2 size = vec2(local0.w, local1.w);
    if (kind == GooScissorKindLinearMask)
    {
        float cov = 1.0;
        if (params.w > 0.0) cov *= clamp(point.x / params.w, 0.0, 1.0);
        if (params.x > 0.0) cov *= clamp(point.y / params.x, 0.0, 1.0);
        if (params.y > 0.0) cov *= clamp((size.x - point.x) / params.y, 0.0, 1.0);
        if (params.z > 0.0) cov *= clamp((size.y - point.y) / params.z, 0.0, 1.0);
        return cov;
    }
    return gooTextRoundedRectCoverage(point, size, gooTextNormalizeRadii(size, params),
        vec2(local0.x, local1.x), vec2(local0.y, local1.y));
}

float gooScissorChain(uint chainId)
{
    if (chainId == 0u) return 1.0;
    uint recordCount = gooScissorBuffer.words[2u];
    if (recordCount == 0u) return 1.0;
    uint chainCount = gooScissorBuffer.words[0u];
    uint chainTableBase = gooScissorBuffer.words[1u];
    if (chainId >= chainCount) return 0.0;
    uint chainBase = chainTableBase + chainId * GooScissorChainWords;
    uint flags = gooScissorBuffer.words[chainBase + 11u];
    if ((flags & 2u) != 0u) return 0.0;
    uint depth = min(gooScissorBuffer.words[chainBase], GooScissorMaxDepth);
    if (depth == 0u) return 1.0;
    vec2 layerScale = vec2(
        uintBitsToFloat(gooScissorBuffer.words[chainBase + 12u]),
        uintBitsToFloat(gooScissorBuffer.words[chainBase + 13u]));
    vec2 layerOrigin = vec2(
        uintBitsToFloat(gooScissorBuffer.words[chainBase + 14u]),
        uintBitsToFloat(gooScissorBuffer.words[chainBase + 15u]));
    uint pt = (flags >> 2u) & 3u;
    vec2 screen = pt == 0u ? (gl_FragCoord.xy * layerScale + layerOrigin)
        : (pt == 1u ? vec2(layerOrigin.x - gl_FragCoord.y * layerScale.x, gl_FragCoord.x * layerScale.y + layerOrigin.y)
        : (pt == 2u ? vec2(layerOrigin.x - gl_FragCoord.x * layerScale.x, layerOrigin.y - gl_FragCoord.y * layerScale.y)
        : vec2(gl_FragCoord.y * layerScale.x + layerOrigin.x, layerOrigin.y - gl_FragCoord.x * layerScale.y)));
    float coverage = 1.0;
    for (uint index = 0u; index < depth; index++)
    {
        uint recordIndex = gooScissorBuffer.words[chainBase + 1u + index];
        coverage *= gooScissorRecordCoverage(recordIndex, screen);
        if (coverage <= 0.0) return 0.0;
    }
    return coverage;
}

float gooClipCoverage()
{
    uint passCount = v_clipChains.y != 0u ? 2u : (v_clipChains.x != 0u ? 1u : 0u);
    float cov = 1.0;
    for (uint pass = 0u; pass < passCount; pass++)
    {
        uint cid = pass == 0u ? v_clipChains.x : v_clipChains.y;
        cov *= gooScissorChain(cid);
        if (cov <= 0.0) return 0.0;
    }
    return cov;
}
