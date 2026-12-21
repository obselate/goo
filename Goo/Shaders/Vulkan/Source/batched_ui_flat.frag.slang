#define GOO_SCISSOR_NO_PATH_BAND
#include "primitive_record.slang"

static float2 gooScrollDither;
#ifndef GOO_NO_CLIP_CHAIN
static uint gooClipDrawOrdinal;
#endif
static uint gooPrimitiveRecordOrdinal;
static float4 gooFragmentPosition;

#ifndef GOO_NO_CLIP_CHAIN
#include "clip_chain.slang"
#else
#include "rounded_rect.slang"
#endif

#define pc gooPrimitiveBuffer[gooPrimitiveRecordOrdinal]

static const uint GooUiKindSolid = 0u;
static const uint GooUiKindBorder = 2u;

float4 unpackColor(uint packedRgb, uint packedAlpha, uint alphaIndex)
{
    return float4(
        float(packedRgb & 0x7ffu) / 2047.0,
        float((packedRgb >> 11u) & 0x7ffu) / 2047.0,
        float((packedRgb >> 22u) & 0x3ffu) / 1023.0,
        float((packedAlpha >> (alphaIndex * 10u)) & 0x3ffu) / 1023.0);
}

float4 borderEdgeColor(uint edge)
{
    if (edge == 0u) return unpackColor(pc.packedColors.x, pc.packedColors.w, 0u);
    if (edge == 1u) return unpackColor(pc.packedColors.y, pc.packedColors.w, 1u);
    if (edge == 2u) return unpackColor(pc.packedColors.z, pc.packedColors.w, 2u);
    return unpackColor(pc.packedColorsExtra.x, pc.packedColorsExtra.y, 0u);
}

uint borderRoundedEdge(float2 point, float2 size)
{
    float top = min(max(pc.radii.x, 0.0), size.y);
    float right = min(max(pc.radii.y, 0.0), size.x);
    float bottom = min(max(pc.radii.z, 0.0), max(size.y - top, 0.0));
    float left = min(max(pc.radii.w, 0.0), max(size.x - right, 0.0));
    float best = 1000000.0;
    uint edge = 4u;
    float distance = point.y;
    if (top > 0.0 && distance < best) { best = distance; edge = 0u; }
    distance = size.x - point.x;
    if (right > 0.0 && distance < best) { best = distance; edge = 1u; }
    distance = size.y - point.y;
    if (bottom > 0.0 && distance < best) { best = distance; edge = 2u; }
    distance = point.x;
    if (left > 0.0 && distance < best) { edge = 3u; }
    return edge;
}

float4 ditherBatchedGradient(float4 color)
{
    if (color.a <= 0.0) return color;
    float noise = frac(52.9829189 * frac(dot(floor(gooFragmentPosition.xy + gooScrollDither),
        float2(0.06711056, 0.00583715))));
    float3 encoded = saturate(color.rgb / color.a);
    encoded = saturate(encoded + (noise - 0.5) / 255.0);
    return float4(encoded * color.a, color.a);
}

float4 shadeTwoStopLinearGradient(float2 uvCoord)
{
    float2 direction = pc.params.zw - pc.params.xy;
    float amount = clamp(dot(uvCoord - pc.params.xy, direction) / max(dot(direction, direction), 0.0001), 0.0, 1.0);
    float s0 = pc.stopPositions.x;
    float s1 = pc.stopPositions.y;
    float t = s1 > s0 ? clamp((amount - s0) / (s1 - s0), 0.0, 1.0) : (amount < s0 ? 0.0 : 1.0);
    float4 gradColor = lerp(
        unpackColor(pc.packedColors.x, pc.packedColors.w, 0u),
        unpackColor(pc.packedColors.y, pc.packedColors.w, 1u),
        t);
    return ditherBatchedGradient(gradColor);
}

struct BatchedUiFragmentInput
{
    [[vk::location(0)]] float2 uv;
    [[vk::location(1)]] nointerpolation float2 scrollDither;
#ifndef GOO_NO_CLIP_CHAIN
    [[vk::location(2)]] nointerpolation uint scissorChainId;
#endif
    [[vk::location(3)]] nointerpolation uint primitiveRecordOrdinal;
    float4 position : SV_Position;
};

struct BatchedUiFragmentOutput
{
    [[vk::location(0)]] float4 color : SV_Target0;
};

BatchedUiFragmentOutput makeOutput(float4 c)
{
    BatchedUiFragmentOutput output;
    output.color = c;
    return output;
}

[shader("fragment")]
BatchedUiFragmentOutput main(BatchedUiFragmentInput input)
{
    gooScrollDither = input.scrollDither;
#ifndef GOO_NO_CLIP_CHAIN
    gooClipDrawOrdinal = input.scissorChainId;
#endif
    gooPrimitiveRecordOrdinal = input.primitiveRecordOrdinal;
    gooFragmentPosition = input.position;

    float2 uvDx = ddx(input.uv);
    float2 uvDy = ddy(input.uv);
#ifndef GOO_NO_CLIP_CHAIN
    float clipCoverage = gooClipDrawOrdinal == 0u ? 1.0 : gooClipCoverage();
    if (clipCoverage <= 0.0)
    {
        return makeOutput(float4(0.0));
    }
#else
    float clipCoverage = 1.0;
#endif

    uint header = asuint(pc.transform1.w);
    uint kind = (header >> 1u) & 7u;
    float2 size = pc.rect.zw;
    float2 point = input.uv * size;
    float2 pointDx = uvDx * size;
    float2 pointDy = uvDy * size;

    bool axisAligned = abs(pointDx.y) + abs(pointDy.x) <= 0.0001 * (abs(pointDx.x) + abs(pointDy.y));
    if (axisAligned && kind != GooUiKindBorder)
    {
        float2 axisExtent = max(0.5 * abs(float2(pointDx.x, pointDy.y)), float2(0.0001));
        float maxR = max(max(pc.radii.x, pc.radii.y), max(pc.radii.z, pc.radii.w));
        float2 margin = (kind == GooUiKindSolid ? max(float2(maxR), pc.params.xy) : float2(maxR)) + axisExtent;
        if (all(point >= margin) && all(point <= size - margin))
        {
            float4 fastColor = kind == GooUiKindSolid
                ? unpackColor(pc.packedColors.x, pc.packedColors.w, 0u)
                : shadeTwoStopLinearGradient(input.uv);
            return makeOutput(fastColor * clipCoverage);
        }
    }

    float4 outerRadii = (kind == GooUiKindBorder || kind == GooUiKindSolid)
        ? gooNormalizeRadii(size, kind == GooUiKindBorder ? pc.stopPositions : pc.radii)
        : pc.radii;

    bool needInner = false;
    float2 innerInset = float2(0.0);
    float2 innerSize = float2(0.0);
    float4 innerRadii = float4(0.0);

    if (kind == GooUiKindBorder)
    {
        float2 footprint = abs(pointDx) + abs(pointDy);
        float top = min(max(pc.radii.x, 0.0), size.y);
        float right = min(max(pc.radii.y, 0.0), size.x);
        float bottom = min(max(pc.radii.z, 0.0), max(size.y - top, 0.0));
        float left = min(max(pc.radii.w, 0.0), max(size.x - right, 0.0));
        innerInset = float2(left, top);
        innerSize = max(size - float2(left + right, top + bottom), float2(0.0));
        needInner = innerSize.x > 0.0 && innerSize.y > 0.0;
        if (axisAligned)
        {
            float2 axisExtent = max(0.5 * abs(float2(pointDx.x, pointDy.y)), float2(0.0001));
            float leftZone = max(max(outerRadii.x, outerRadii.w), left) + axisExtent.x;
            float rightZone = max(max(outerRadii.y, outerRadii.z), right) + axisExtent.x;
            float topZone = max(max(outerRadii.x, outerRadii.y), top) + axisExtent.y;
            float bottomZone = max(max(outerRadii.w, outerRadii.z), bottom) + axisExtent.y;
            bool inHorizMid = point.x >= leftZone && point.x <= size.x - rightZone;
            bool inVertMid = point.y >= topZone && point.y <= size.y - bottomZone;
            if (inHorizMid != inVertMid)
            {
                float p = inHorizMid ? point.y : point.x;
                float s = inHorizMid ? size.y : size.x;
                float ex = inHorizMid ? axisExtent.y : axisExtent.x;
                float ins = inHorizMid ? top : left;
                float isz = inHorizMid ? innerSize.y : innerSize.x;
                float oc = min(saturate(0.5 + (s * 0.5 - abs(p - s * 0.5)) / (2.0 * ex)), s / (2.0 * ex));
                float ic = needInner ? min(saturate(0.5 + (isz * 0.5 - abs((p - ins) - isz * 0.5)) / (2.0 * ex)), isz / (2.0 * ex)) : 0.0;
                float cov = max(oc - ic, 0.0);
                if (pc.packedColorsExtra.z != 0u)
                {
                    float im = 1.0 - ic;
                    float cond = needInner && (abs((p - ins) - isz * 0.5) - isz * 0.5 > abs(p - s * 0.5) - s * 0.5) ? im : 0.0;
                    cov = oc > 0.0 ? cov / oc : cond;
                }
                if (cov <= 0.0)
                {
                    return makeOutput(float4(0.0));
                }
                uint edge = borderRoundedEdge(point, size);
                if (edge == 4u)
                {
                    return makeOutput(float4(0.0));
                }
                return makeOutput(borderEdgeColor(edge) * cov * clipCoverage);
            }
        }
        float diag = length(0.5 * footprint) + 0.001;
        innerRadii = max(outerRadii - float4(
            max(top, left), max(top, right), max(bottom, right), max(bottom, left)), float4(0.0));
        if (needInner)
        {
            innerRadii = gooNormalizeRadii(innerSize, innerRadii);
            if (gooRoundedRectDistance(point - innerInset, innerSize, innerRadii) <= -diag)
            {
                return makeOutput(float4(0.0));
            }
        }
        if (pc.packedColorsExtra.z == 0u && gooRoundedRectDistance(point, size, outerRadii) >= diag)
        {
            return makeOutput(float4(0.0));
        }
    }
    else if (kind == GooUiKindSolid && pc.params.x > 0.0 && pc.params.y > 0.0)
    {
        innerInset = pc.params.xy;
        innerSize = max(size - innerInset * 2.0, float2(0.0));
        needInner = innerSize.x > 0.0 && innerSize.y > 0.0;
        innerRadii = max(outerRadii - float4(max(innerInset.x, innerInset.y)), float4(0.0));
        if (needInner)
        {
            innerRadii = gooNormalizeRadii(innerSize, innerRadii);
        }
    }

    float outerCoverage = 0.0;
    float innerMask = 1.0;
    [loop]
    for (uint pass = 0u; pass < (needInner ? 2u : 1u); pass++)
    {
        float2 p = pass == 0u ? point : (point - innerInset);
        float2 s = pass == 0u ? size : innerSize;
        float4 r = pass == 0u ? outerRadii : innerRadii;
        float cov = gooRoundedRectCoverage(p, s, r, pointDx, pointDy);
        if (pass == 0u) { outerCoverage = cov; } else { innerMask = 1.0 - cov; }
    }

    float4 outColor;
    if (kind == GooUiKindSolid)
    {
        float backgroundCoverage = outerCoverage;
        if (pc.params.x > 0.0 && pc.params.y > 0.0)
        {
            float innerFill = min(1.0 - innerMask, outerCoverage);
            float borderCoverage = max(outerCoverage - innerFill, 0.0);
            float remaining = 1.0 - borderCoverage;
            backgroundCoverage = remaining > 0.00001 ? innerFill / remaining : 1.0;
        }
        outColor = unpackColor(pc.packedColors.x, pc.packedColors.w, 0u) * backgroundCoverage;
    }
    else if (kind == GooUiKindBorder)
    {
        float coverage = max(outerCoverage - (1.0 - innerMask), 0.0);
        if (pc.packedColorsExtra.z != 0u)
        {
            float conditionalCoverage = 1.0;
            if (needInner)
            {
                float outerDistance = gooRoundedRectDistance(point, size, outerRadii);
                float innerDistance = gooRoundedRectDistance(point - innerInset, innerSize, innerRadii);
                conditionalCoverage = innerDistance > outerDistance ? innerMask : 0.0;
            }
            coverage = outerCoverage > 0.0 ? coverage / outerCoverage : conditionalCoverage;
        }
        uint edge = borderRoundedEdge(point, size);
        if (edge == 4u)
        {
            return makeOutput(float4(0.0));
        }
        outColor = borderEdgeColor(edge) * coverage;
    }
    else
    {
        outColor = shadeTwoStopLinearGradient(input.uv) * outerCoverage;
    }

    return makeOutput(outColor * clipCoverage);
}
