const uint GooScissorMaxDepth = 10u;
const uint GooScissorChainWords = 16u;
const uint GooScissorRecordWords = 24u;
const uint GooScissorKindZero = 0u;
const uint GooScissorKindRoundedBox = 1u;
const uint GooScissorKindLinearMask = 3u;
const float GooTextMsaaCutoffPpem = 16.0;
const float GooTextMsaaFullPpem = 8.0;

float gooSlugSampleHoisted(
    vec2 renderCoord,
    vec2 pixelsPerEm,
    int glyphLoc,
    int bandBase,
    int numHBands,
    int numVBands,
    vec2 bandScale,
    vec2 bandOffset,
    inout int cachedHBand,
    inout ivec4 hbandData,
    inout int cachedVBand,
    inout ivec4 vbandData)
{
    ivec2 bandIndex = clamp(
        ivec2(renderCoord * bandScale + bandOffset),
        ivec2(0, 0),
        ivec2(numVBands - 1, numHBands - 1));

    if (bandIndex.y != cachedHBand)
    {
        hbandData = hb_gpu_fetch(bandBase + bandIndex.y);
        cachedHBand = bandIndex.y;
    }

    float xcov = 0.0;
    float xwgt = 0.0;
    int hCurveCount = hbandData.r;
    float hSplit = float(hbandData.a) * HB_GPU_INV_UNITS;
    bool hLeftRay = (renderCoord.x < hSplit);
    int hDataOffset = (hLeftRay ? hbandData.b : hbandData.g) + 32768;

    for (int ci = 0; ci < hCurveCount; ci++)
    {
        int curveOffset = hb_gpu_fetch(glyphLoc + hDataOffset + ci).r + 32768;
        ivec4 raw12 = hb_gpu_fetch(glyphLoc + curveOffset);
        ivec4 raw3 = hb_gpu_fetch(glyphLoc + curveOffset + 1);
        vec4 q12 = vec4(raw12) * HB_GPU_INV_UNITS;
        vec2 q3 = vec2(raw3.rg) * HB_GPU_INV_UNITS;
        vec4 p12 = q12 - vec4(renderCoord, renderCoord);
        vec2 p3 = q3 - renderCoord;
        if (hLeftRay)
        {
            if (min(min(p12.x, p12.z), p3.x) * pixelsPerEm.x > 0.5) break;
        }
        else
        {
            if (max(max(p12.x, p12.z), p3.x) * pixelsPerEm.x < -0.5) break;
        }
        uint code = _hb_gpu_calc_root_code(p12.y, p12.w, p3.y);
        if (code != 0u)
        {
            vec2 a = q12.xy - q12.zw * 2.0 + q3;
            vec2 b = q12.xy - q12.zw;
            vec2 r = _hb_gpu_solve_horiz_poly(a, b, p12.xy) * pixelsPerEm.x;
            vec2 cov = hLeftRay ? clamp(vec2(0.5) - r, 0.0, 1.0) : clamp(r + vec2(0.5), 0.0, 1.0);
            if ((code & 1u) != 0u)
            {
                xcov += cov.x;
                xwgt = max(xwgt, clamp(1.0 - abs(r.x) * 2.0, 0.0, 1.0));
            }
            if (code > 1u)
            {
                xcov -= cov.y;
                xwgt = max(xwgt, clamp(1.0 - abs(r.y) * 2.0, 0.0, 1.0));
            }
        }
    }
    if (hLeftRay) xcov = -xcov;

    if (bandIndex.x != cachedVBand)
    {
        vbandData = hb_gpu_fetch(bandBase + numHBands + bandIndex.x);
        cachedVBand = bandIndex.x;
    }

    float ycov = 0.0;
    float ywgt = 0.0;
    int vCurveCount = vbandData.r;
    float vSplit = float(vbandData.a) * HB_GPU_INV_UNITS;
    bool vLeftRay = (renderCoord.y < vSplit);
    int vDataOffset = (vLeftRay ? vbandData.b : vbandData.g) + 32768;

    for (int ci = 0; ci < vCurveCount; ci++)
    {
        int curveOffset = hb_gpu_fetch(glyphLoc + vDataOffset + ci).r + 32768;
        ivec4 raw12 = hb_gpu_fetch(glyphLoc + curveOffset);
        ivec4 raw3 = hb_gpu_fetch(glyphLoc + curveOffset + 1);
        vec4 q12 = vec4(raw12) * HB_GPU_INV_UNITS;
        vec2 q3 = vec2(raw3.rg) * HB_GPU_INV_UNITS;
        vec4 p12 = q12 - vec4(renderCoord, renderCoord);
        vec2 p3 = q3 - renderCoord;
        if (vLeftRay)
        {
            if (min(min(p12.y, p12.w), p3.y) * pixelsPerEm.y > 0.5) break;
        }
        else
        {
            if (max(max(p12.y, p12.w), p3.y) * pixelsPerEm.y < -0.5) break;
        }
        uint code = _hb_gpu_calc_root_code(p12.x, p12.z, p3.x);
        if (code != 0u)
        {
            vec2 a = q12.xy - q12.zw * 2.0 + q3;
            vec2 b = q12.xy - q12.zw;
            vec2 r = _hb_gpu_solve_vert_poly(a, b, p12.xy) * pixelsPerEm.y;
            vec2 cov = vLeftRay ? clamp(vec2(0.5) - r, 0.0, 1.0) : clamp(r + vec2(0.5), 0.0, 1.0);
            if ((code & 1u) != 0u)
            {
                ycov -= cov.x;
                ywgt = max(ywgt, clamp(1.0 - abs(r.x) * 2.0, 0.0, 1.0));
            }
            if (code > 1u)
            {
                ycov += cov.y;
                ywgt = max(ywgt, clamp(1.0 - abs(r.y) * 2.0, 0.0, 1.0));
            }
        }
    }
    if (vLeftRay) ycov = -ycov;

    return _hb_gpu_calc_coverage(xcov, ycov, xwgt, ywgt);
}

float gooEvaluateSlugGlyph(
    vec2 texcoord,
    vec2 emsPerPixel,
    vec2 pixelsPerEm,
    vec2 dx,
    vec2 dy,
    uint glyphLocU,
    out bool discarded)
{
    discarded = false;
    int glyphLoc = int(glyphLocU);
    ivec4 header0 = hb_gpu_fetch(glyphLoc);
    ivec4 header1 = hb_gpu_fetch(glyphLoc + 1);
    vec4 ext = vec4(header0) * HB_GPU_INV_UNITS;
    vec2 pad = abs(dx) + abs(dy) + 0.5 / max(pixelsPerEm, vec2(0.0001));
    int numHBands = header1.r;
    int numVBands = header1.g;
    if (numHBands <= 0 || numVBands <= 0
        || texcoord.x + pad.x < ext.x || texcoord.x - pad.x > ext.z
        || texcoord.y + pad.y < ext.y || texcoord.y - pad.y > ext.w)
    {
        discarded = true;
        return 0.0;
    }

    vec2 extSize = ext.zw - ext.xy;
    vec2 bandScale = vec2(float(numVBands), float(numHBands)) / max(extSize, vec2(1.0 / 65536.0));
    vec2 bandOffset = -ext.xy * bandScale;
    int bandBase = glyphLoc + 2;
    int cachedHBand = -1;
    int cachedVBand = -1;
    ivec4 hbandData = ivec4(0);
    ivec4 vbandData = ivec4(0);

    float ppem = min(float(header1.b), float(header1.a)) / max(max(emsPerPixel.x, emsPerPixel.y), 0.000001);
    int sampleCount = ppem >= GooTextMsaaCutoffPpem ? 1 : (ppem <= GooTextMsaaFullPpem ? 4 : 5);
    vec2 subpixelScale = pixelsPerEm * 2.0;
    const vec2 offsets[4] = vec2[4](
        vec2(-1.0, -1.0),
        vec2( 1.0, -1.0),
        vec2( 1.0,  1.0),
        vec2(-1.0,  1.0));
    float single = 0.0;
    float msaa = 0.0;
    for (int sampleIndex = 0; sampleIndex < sampleCount; sampleIndex++)
    {
        bool isCenter = (sampleIndex == 0 && sampleCount != 4);
        int oi = sampleCount == 5 ? sampleIndex - 1 : sampleIndex;
        vec2 sc = isCenter ? texcoord : (texcoord + offsets[oi].x * dx + offsets[oi].y * dy);
        vec2 sp = isCenter ? pixelsPerEm : subpixelScale;
        float v = gooSlugSampleHoisted(
            sc, sp, glyphLoc, bandBase, numHBands, numVBands,
            bandScale, bandOffset, cachedHBand, hbandData, cachedVBand, vbandData);
        if (isCenter) single = v; else msaa += v;
    }
    if (sampleCount == 1)
    {
        return single;
    }
    msaa *= 0.25;
    if (sampleCount == 4)
    {
        return msaa;
    }
    return mix(single, msaa, smoothstep(GooTextMsaaCutoffPpem, GooTextMsaaFullPpem, ppem));
}

#ifndef GOO_TEXT_NO_CLIP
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
    vec2 halfSize = size * 0.5;
    vec2 cornerLimit = halfSize - vec2(maxRadius) - extent;
    float baseCov = clamp(overlap.x * overlap.y, 0.0, 1.0);
    if (maxRadius <= 0.0 || baseCov <= 0.0 || abs(centered.x) <= cornerLimit.x || abs(centered.y) <= cornerLimit.y)
    {
        return baseCov;
    }
    float cut = 0.0;
    bool singleCorner = cornerLimit.x >= 0.0 && cornerLimit.y >= 0.0;
    int startCorner = singleCorner ? (centered.y < 0.0 ? (centered.x < 0.0 ? 0 : 1) : (centered.x < 0.0 ? 3 : 2)) : 0;
    int endCorner = singleCorner ? startCorner + 1 : 4;
    for (int corner = startCorner; corner < endCorner; corner++)
    {
        float r = corner == 0 ? cornerRadii.x : (corner == 1 ? cornerRadii.y : (corner == 2 ? cornerRadii.z : cornerRadii.w));
        if (r > 0.0)
        {
            vec2 s = vec2((corner == 1 || corner == 2) ? 1.0 : -1.0, corner >= 2 ? 1.0 : -1.0);
            cut += gooTextCornerCut(centered * s - halfSize, r, extent);
        }
    }
    return clamp(baseCov - cut / (4.0 * extent.x * extent.y), 0.0, 1.0);
}
#endif
