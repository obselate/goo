#include "primitive_record.slang"
[[vk::binding(1, 1)]] StructuredBuffer<uint> gooClipPathBuffer;
#include "path_band_eval.slang"

struct PathBandFragmentInput
{
    [[vk::location(0)]] float2 pathPosition;
    [[vk::location(3)]] nointerpolation uint primitiveRecordOrdinal;
    float4 position : SV_Position;
};

struct PathBandFragmentOutput
{
    [[vk::location(0)]] float4 color : SV_Target0;
};

float2 gooFastNonZeroAxisCoverage(
    StructuredBuffer<uint> pathBuffer, GooPathContext ctx, float2 point, float2 pixelsPerPath,
    GooAnalyticBand band, bool vertical)
{
    float tolerance = gooEndpointTolerance(ctx, point, pixelsPerPath, vertical);
    float margin = tolerance * 2.0;
    float value = 0.0;
    float weight = 0.0;
    [loop] for (uint sample = 0u; sample < 3u; ++sample)
    {
        float offset = sample == 0u ? 0.0 : (sample == 1u ? -margin : margin);
        GooAnalyticBand sampleBand = sample == 0u ? band
            : gooBandAt(pathBuffer, ctx, gooSolveCoord(point, vertical), vertical, offset);
        bool nearEndpoint = false;
        float2 coverage = gooNonZeroAxisCoverage(
            pathBuffer, ctx, point, pixelsPerPath, sampleBand, vertical, offset, tolerance, nearEndpoint);
        if (sample == 0u)
        {
            if (!nearEndpoint) return coverage;
        }
        else
        {
            value += coverage.x * 0.5;
            weight = max(weight, coverage.y);
        }
    }
    return float2(value, weight);
}

float gooEvaluateFastNonZeroPathCoverage(
    StructuredBuffer<uint> pathBuffer, uint baseWord, float2 pathPos, float2 pixelsPerPath)
{
    if (!gooValidPathHeader(pathBuffer, baseWord, 0u)) return 0.0;
    float2 headerOrigin = float2(gooPathFloat(pathBuffer, baseWord, 8u), gooPathFloat(pathBuffer, baseWord, 9u));
    GooPathContext ctx;
    ctx.baseWord = baseWord;
    ctx.fillRule = 0u;
    ctx.origin = headerOrigin;
    ctx.extent = float2(gooPathFloat(pathBuffer, baseWord, 10u), gooPathFloat(pathBuffer, baseWord, 11u)) - headerOrigin;
    float2 pixels = max(pixelsPerPath, float2(PathMinPixelsPerUnit));
    float2 margin = 1.0 / pixels;
    if (pathPos.x < -margin.x || pathPos.y < -margin.y
        || pathPos.x > ctx.extent.x + margin.x || pathPos.y > ctx.extent.y + margin.y)
    {
        return 0.0;
    }
    GooAnalyticBand horizontalBand = gooBandAt(pathBuffer, ctx, pathPos.y, false, 0.0);
    GooAnalyticBand verticalBand = gooBandAt(pathBuffer, ctx, pathPos.x, true, 0.0);
    if (gooOutsideBand(pathBuffer, ctx, pathPos.x, 1.0 / pixels.x, horizontalBand, false)
        && gooOutsideBand(pathBuffer, ctx, pathPos.y, 1.0 / pixels.y, verticalBand, true))
    {
        return 0.0;
    }
    float2 horizontal = gooFastNonZeroAxisCoverage(pathBuffer, ctx, pathPos, pixels, horizontalBand, false);
    float2 vertical = gooFastNonZeroAxisCoverage(pathBuffer, ctx, pathPos, pixels, verticalBand, true);
    float weighted = abs(horizontal.x * horizontal.y + vertical.x * vertical.y)
        / max(horizontal.y + vertical.y, 1.0 / 65536.0);
    return clamp(max(weighted, min(abs(horizontal.x), abs(vertical.x))), 0.0, 1.0);
}

[shader("fragment")]
PathBandFragmentOutput main(PathBandFragmentInput input)
{
    PathBandFragmentOutput output;
    GooPrimitiveRecord rec = gooPrimitiveBuffer[input.primitiveRecordOrdinal];
    float alpha = gooEvaluateFastNonZeroPathCoverage(
        gooClipPathBuffer, rec.packedColors.x, input.pathPosition, rec.radii.xy);
    output.color = rec.params * alpha;
    return output;
}
