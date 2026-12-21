#define GOO_SCISSOR_NO_PATH_BAND
#include "primitive_record.slang"

[[vk::binding(0, 0)]] Sampler2D imageTexture;

static float2 uv;
static float2 gooScrollDither;
static uint gooClipDrawOrdinal;
static uint gooPrimitiveRecordOrdinal;
static float4 gooFragmentPosition;
static float4 outColor;

#include "clip_chain.slang"

#define pc gooPrimitiveBuffer[gooPrimitiveRecordOrdinal]

static const uint GooUiKindSolid = 0u;
#if !defined(GOO_METAL) && !defined(GOO_WEBGPU)
static const uint GooUiKindShadow = 1u;
#endif
static const uint GooUiKindBorder = 2u;
static const uint GooUiKindLinearGradient = 3u;
static const uint GooUiKindRadialGradient = 4u;

float4 unpackColor(uint packedRgb, uint packedAlpha, uint alphaIndex)
{
    return float4(
        float(packedRgb & 0x7ffu) / 2047.0,
        float((packedRgb >> 11u) & 0x7ffu) / 2047.0,
        float((packedRgb >> 22u) & 0x3ffu) / 1023.0,
        float((packedAlpha >> (alphaIndex * 10u)) & 0x3ffu) / 1023.0);
}

#if !defined(GOO_METAL) && !defined(GOO_WEBGPU)
#include "box_shadow.slang"
#else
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
#endif

float4 gradientStopColor(uint index)
{
    GooPrimitiveRecord stops = pc;
    if (pc.packedColorsExtra.z > 4u)
    {
        stops = gooPrimitiveBuffer[pc.packedColorsExtra.w + index / 4u];
        index %= 4u;
    }
    if (index == 0u) return unpackColor(stops.packedColors.x, stops.packedColors.w, 0u);
    if (index == 1u) return unpackColor(stops.packedColors.y, stops.packedColors.w, 1u);
    if (index == 2u) return unpackColor(stops.packedColors.z, stops.packedColors.w, 2u);
    return unpackColor(stops.packedColorsExtra.x, stops.packedColorsExtra.y, 0u);
}

float gradientStopPosition(uint index)
{
    GooPrimitiveRecord stops = pc;
    if (pc.packedColorsExtra.z > 4u)
    {
        stops = gooPrimitiveBuffer[pc.packedColorsExtra.w + index / 4u];
        index %= 4u;
    }
    if (index == 0u) return stops.stopPositions.x;
    if (index == 1u) return stops.stopPositions.y;
    if (index == 2u) return stops.stopPositions.z;
    return stops.stopPositions.w;
}

float4 gradientInterpolateStops(float value)
{
    uint count = pc.packedColorsExtra.z;
    if (value < gradientStopPosition(0u)) return gradientStopColor(0u);
    uint low = 1u;
    uint high = count;
    while (low < high)
    {
        uint middle = low + (high - low) / 2u;
        if (gradientStopPosition(middle) <= value) low = middle + 1u;
        else high = middle;
    }
    if (low == count) return gradientStopColor(count - 1u);
    float left = gradientStopPosition(low - 1u);
    float right = gradientStopPosition(low);
    return lerp(gradientStopColor(low - 1u), gradientStopColor(low), clamp((value - left) / (right - left), 0.0, 1.0));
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

void shadeSampledImage(float2 uvDx, float2 uvDy)
{
    float2 sourceUv = pc.params.xy + uv * pc.params.zw;
    float2 uvScale = pc.params.zw;
    if (pc.radii.y > 0.5 && any(pc.stopPositions.xy != float2(1.0)))
    {
        float2 edge = asfloat(pc.packedColors.xy);
        sourceUv = clamp(sourceUv * pc.stopPositions.xy, edge, pc.stopPositions.xy - edge);
        uvScale *= pc.stopPositions.xy;
    }
    float4 sampleColor = imageTexture.SampleGrad(sourceUv, uvDx * uvScale, uvDy * uvScale);
    float opacity = clamp(pc.radii.x, 0.0, 1.0);
    float alpha = sampleColor.a * opacity;
    float colorScale = pc.radii.y > 0.5 ? opacity : alpha;
    outColor = float4(sampleColor.rgb * colorScale, alpha);
}

struct BatchedUiFragmentInput
{
    [[vk::location(0)]] float2 uv;
    [[vk::location(1)]] nointerpolation float2 scrollDither;
    [[vk::location(2)]] nointerpolation uint scissorChainId;
    [[vk::location(3)]] nointerpolation uint primitiveRecordOrdinal;
    float4 position : SV_Position;
};

struct BatchedUiFragmentOutput
{
    [[vk::location(0)]] float4 color : SV_Target0;
};

[shader("fragment")]
BatchedUiFragmentOutput main(BatchedUiFragmentInput input)
{
    uv = input.uv;
    gooScrollDither = input.scrollDither;
    gooClipDrawOrdinal = input.scissorChainId;
    gooPrimitiveRecordOrdinal = input.primitiveRecordOrdinal;
    gooFragmentPosition = input.position;

    float2 uvDx = ddx(input.uv);
    float2 uvDy = ddy(input.uv);
#if defined(GOO_METAL) || defined(GOO_WEBGPU)
    float clipCoverage = gooClipCoverage();
    if (clipCoverage <= 0.0)
    {
        discard;
    }
#else
    float clipCoverage = gooClipDrawOrdinal == 0u ? 1.0 : gooClipCoverage();
    if (clipCoverage <= 0.0)
    {
        BatchedUiFragmentOutput emptyOut;
        emptyOut.color = float4(0.0);
        return emptyOut;
    }
#endif

    uint header = asuint(pc.transform1.w);
    uint kind = (header >> 1u) & 7u;
    if (kind > GooUiKindRadialGradient)
    {
        shadeSampledImage(uvDx, uvDy);
    }
#if !defined(GOO_METAL) && !defined(GOO_WEBGPU)
    else if (kind == GooUiKindShadow)
    {
        float2 size = pc.rect.zw;
        shadeBoxShadow(input.uv * size, uvDx * size, uvDy * size);
    }
#endif
    else
    {
        float2 size = pc.rect.zw;
        float2 point = input.uv * size;
        float2 pointDx = uvDx * size;
        float2 pointDy = uvDy * size;
#if defined(GOO_METAL) || defined(GOO_WEBGPU)
        float4 outerRadii = kind == GooUiKindBorder
            ? gooNormalizeRadii(size, pc.stopPositions)
            : (kind == GooUiKindSolid ? gooNormalizeRadii(size, pc.radii) : pc.radii);

        float top = 0.0;
        float right = 0.0;
        float bottom = 0.0;
        float left = 0.0;
        bool needInner = false;
        float2 innerInset = float2(0.0);
        float2 innerSize = float2(0.0);
        float4 innerRadii = float4(0.0);

        if (kind == GooUiKindBorder)
        {
            float2 footprint = abs(pointDx) + abs(pointDy);
            top = min(max(pc.radii.x, 0.0), size.y);
            right = min(max(pc.radii.y, 0.0), size.x);
            bottom = min(max(pc.radii.z, 0.0), max(size.y - top, 0.0));
            left = min(max(pc.radii.w, 0.0), max(size.x - right, 0.0));
            float radius = max(max(outerRadii.x, outerRadii.y), max(outerRadii.z, outerRadii.w));
            float insetMax = max(max(top, right), max(bottom, left));
            float interior = max(radius, insetMax) + length(footprint);
            if (all(point > interior) && all(point < size - interior))
            {
                discard;
            }
            innerInset = float2(left, top);
            innerSize = max(size - float2(left + right, top + bottom), float2(0.0));
            needInner = innerSize.x > 0.0 && innerSize.y > 0.0;
            if (needInner)
            {
                innerRadii = gooNormalizeRadii(innerSize, max(outerRadii - float4(
                    max(top, left), max(top, right), max(bottom, right), max(bottom, left)), float4(0.0)));
            }
        }
        else if (kind == GooUiKindSolid && pc.params.x > 0.0 && pc.params.y > 0.0)
        {
            innerInset = pc.params.xy;
            innerSize = max(size - innerInset * 2.0, float2(0.0));
            needInner = innerSize.x > 0.0 && innerSize.y > 0.0;
            if (needInner)
            {
                innerRadii = gooNormalizeRadii(innerSize,
                    max(outerRadii - float4(max(innerInset.x, innerInset.y)), float4(0.0)));
            }
        }

        float outerCoverage = gooRoundedRectCoverage(point, size, outerRadii, pointDx, pointDy);
        float innerMask = needInner
            ? 1.0 - gooRoundedRectCoverage(point - innerInset, innerSize, innerRadii, pointDx, pointDy)
            : 1.0;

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
                discard;
            }
            outColor = borderEdgeColor(edge) * coverage;
        }
        else
        {
            float amount;
            if (kind == GooUiKindLinearGradient)
            {
                float2 direction = pc.params.zw - pc.params.xy;
                amount = dot(uv - pc.params.xy, direction) / max(dot(direction, direction), 0.0001);
            }
            else
            {
                float2 radius = max(pc.params.zw, float2(0.0001));
                amount = length((uv - pc.params.xy) / radius);
            }
            outColor = ditherBatchedGradient(gradientInterpolateStops(clamp(amount, 0.0, 1.0))) * outerCoverage;
        }
#else
        float outerCoverage = gooRoundedRectCoverage(point, size, pc.radii, pointDx, pointDy);
        float amount;
        if (kind == GooUiKindLinearGradient)
        {
            float2 direction = pc.params.zw - pc.params.xy;
            amount = dot(uv - pc.params.xy, direction) / max(dot(direction, direction), 0.0001);
        }
        else
        {
            float2 radius = max(pc.params.zw, float2(0.0001));
            amount = length((uv - pc.params.xy) / radius);
        }
        outColor = ditherBatchedGradient(gradientInterpolateStops(clamp(amount, 0.0, 1.0))) * outerCoverage;
#endif
    }

#if defined(GOO_METAL) || defined(GOO_WEBGPU)
    if (outColor.a <= 0.0 && all(outColor.rgb <= 0.0))
    {
        discard;
    }
#endif
    BatchedUiFragmentOutput output;
    output.color = outColor * clipCoverage;
    return output;
}
