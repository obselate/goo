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
