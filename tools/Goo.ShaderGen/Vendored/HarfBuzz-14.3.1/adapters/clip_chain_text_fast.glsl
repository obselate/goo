layout(set = 1, binding = 0, std430) readonly buffer GooScissorBuffer
{
    uint words[];
} gooScissorBuffer;

layout(location = 2) flat in uvec2 v_clipChains;

const uint GooScissorMaxDepth = 10u;
const uint GooScissorChainWords = 16u;
const uint GooScissorRecordWords = 24u;
const uint GooScissorKindZero = 0u;
const uint GooScissorKindRoundedBox = 1u;

vec4 gooTextNormalizeRadii(vec2 size, vec4 source)
{
    if (all(lessThanEqual(source, vec4(0.0)))) return vec4(0.0);
    vec4 result = max(source, vec4(0.0));
    float scale = 1.0;
    float sum = result.x + result.y;
    if (sum > size.x && sum > 0.0) scale = min(scale, size.x / sum);
    sum = result.w + result.z;
    if (sum > size.x && sum > 0.0) scale = min(scale, size.x / sum);
    sum = result.x + result.w;
    if (sum > size.y && sum > 0.0) scale = min(scale, size.y / sum);
    sum = result.y + result.z;
    if (sum > size.y && sum > 0.0) scale = min(scale, size.y / sum);
    return result * scale;
}

float gooTextCornerCut(vec2 offset, float radius, vec2 extent)
{
    vec2 low = clamp(offset + radius - extent, 0.0, radius);
    vec2 high = clamp(offset + radius + extent, 0.0, radius);
    if (any(lessThanEqual(high, low))) return 0.0;
    float first = clamp(sqrt((radius - high.y) * (radius + high.y)), low.x, high.x);
    float second = clamp(sqrt((radius - low.y) * (radius + low.y)), low.x, high.x);
    float firstHeight = sqrt((radius - first) * (radius + first));
    float secondHeight = sqrt((radius - second) * (radius + second));
    float angle = 2.0 * asin(min(length(vec2(second - first, firstHeight - secondHeight)) / max(2.0 * radius, 0.000001), 1.0));
    float angleSquared = angle * angle;
    float segment = radius * radius * angle * angleSquared / 12.0 * (1.0 - angleSquared / 20.0 + angleSquared * angleSquared / 840.0);
    float inside = (high.y - low.y) * (first - low.x) + (second - first) * ((firstHeight + secondHeight) * 0.5 - low.y) + segment;
    return (high.x - low.x) * (high.y - low.y) - inside;
}

float gooTextTransformedEdgeCoverage(vec2 point, vec2 size, vec4 cornerRadii, vec2 pointDx, vec2 pointDy)
{
    vec2 centered = point - size * 0.5;
    float radius = centered.x < 0.0
        ? (centered.y < 0.0 ? cornerRadii.x : cornerRadii.w)
        : (centered.y < 0.0 ? cornerRadii.y : cornerRadii.z);
    vec2 q = abs(centered) - size * 0.5 + radius;
    vec2 normal = max(q, vec2(0.0));
    normal = dot(normal, normal) > 0.0
        ? normalize(normal)
        : (q.x > q.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0));
    normal *= vec2(centered.x < 0.0 ? -1.0 : 1.0, centered.y < 0.0 ? -1.0 : 1.0);
    vec2 gradient = abs(vec2(dot(normal, pointDx), dot(normal, pointDy)));
    float width = length(gradient);
    float distance = radius - length(max(q, vec2(0.0))) - min(max(q.x, q.y), 0.0);
    if (width < 0.0001) return distance >= 0.0 ? 1.0 : 0.0;
    vec2 span = vec2(max(gradient.x, gradient.y), max(min(gradient.x, gradient.y), 0.000001 * width)) / width;
    float offset = distance / width;
    float tail = max((span.x + span.y) * 0.5 - abs(offset), 0.0);
    tail = tail * tail / (2.0 * span.x * span.y);
    return abs(offset) <= (span.x - span.y) * 0.5 ? 0.5 + offset / span.x : (offset > 0.0 ? 1.0 - tail : tail);
}

float gooTextRoundedRectCoverage(vec2 point, vec2 size, vec4 cornerRadii, vec2 pointDx, vec2 pointDy)
{
    if (abs(pointDx.y) + abs(pointDy.x) > 0.0001 * (abs(pointDx.x) + abs(pointDy.y)))
    {
        return gooTextTransformedEdgeCoverage(point, size, cornerRadii, pointDx, pointDy);
    }
    vec2 extent = max(0.5 * vec2(length(vec2(pointDx.x, pointDy.x)), length(vec2(pointDx.y, pointDy.y))), vec2(0.0001));
    float maxRadius = max(max(cornerRadii.x, cornerRadii.y), max(cornerRadii.z, cornerRadii.w));
    vec2 interiorMargin = vec2(maxRadius) + extent;
    if (all(greaterThanEqual(point, interiorMargin)) && all(lessThanEqual(point, size - interiorMargin)))
    {
        return 1.0;
    }
    vec2 centered = point - size * 0.5;
    vec2 overlap = min(clamp(0.5 + (size * 0.5 - abs(centered)) / (2.0 * extent), 0.0, 1.0), size / (2.0 * extent));
    if (maxRadius <= 0.0)
    {
        return clamp(overlap.x * overlap.y, 0.0, 1.0);
    }
    float cut = 0.0;
    vec2 halfSize = size * 0.5;
    vec2 offsets[4] = vec2[4](
        -centered - halfSize,
        vec2(centered.x, -centered.y) - halfSize,
        centered - halfSize,
        vec2(-centered.x, centered.y) - halfSize);
    float cornerList[4] = float[4](cornerRadii.x, cornerRadii.y, cornerRadii.z, cornerRadii.w);
    for (int corner = 0; corner < 4; corner++)
    {
        float r = cornerList[corner];
        if (r > 0.0) cut += gooTextCornerCut(offsets[corner], r, extent);
    }
    return clamp(overlap.x * overlap.y - cut / (4.0 * extent.x * extent.y), 0.0, 1.0);
}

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
    if (kind != GooScissorKindRoundedBox) return 1.0;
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
    vec4 radii = vec4(
        uintBitsToFloat(gooScissorBuffer.words[entryBase + 12u]),
        uintBitsToFloat(gooScissorBuffer.words[entryBase + 13u]),
        uintBitsToFloat(gooScissorBuffer.words[entryBase + 14u]),
        uintBitsToFloat(gooScissorBuffer.words[entryBase + 15u]));
    vec3 screenH = vec3(screen, 1.0);
    vec2 point = vec2(dot(local0.xyz, screenH), dot(local1.xyz, screenH));
    vec2 size = vec2(local0.w, local1.w);
    return gooTextRoundedRectCoverage(point, size, gooTextNormalizeRadii(size, radii),
        vec2(local0.x, local1.x), vec2(local0.y, local1.y));
}

float gooScissorChain(uint chainId)
{
    uint recordCount = gooScissorBuffer.words[2u];
    if (recordCount == 0u || chainId == 0u) return 1.0;
    uint chainCount = gooScissorBuffer.words[0u];
    uint chainTableBase = gooScissorBuffer.words[1u];
    if (chainId >= chainCount) return 0.0;
    uint chainBase = chainTableBase + chainId * GooScissorChainWords;
    if (gooScissorBuffer.words[chainBase + 11u] == 2u) return 0.0;
    uint depth = min(gooScissorBuffer.words[chainBase], GooScissorMaxDepth);
    if (depth == 0u) return 1.0;
    vec2 layerScale = vec2(
        uintBitsToFloat(gooScissorBuffer.words[chainBase + 12u]),
        uintBitsToFloat(gooScissorBuffer.words[chainBase + 13u]));
    vec2 layerOrigin = vec2(
        uintBitsToFloat(gooScissorBuffer.words[chainBase + 14u]),
        uintBitsToFloat(gooScissorBuffer.words[chainBase + 15u]));
    vec2 screen = gl_FragCoord.xy * layerScale + layerOrigin;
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
