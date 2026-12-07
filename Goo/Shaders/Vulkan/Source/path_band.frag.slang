#include "primitive_record.slang"

static float2 pathPosition;
static uint gooClipDrawOrdinal;
static float4 gooFragmentPosition;
static float4 outColor;
#include "clip_chain.slang"
#include "path_band_eval.slang"

#ifdef GOO_STROKE
[[vk::binding(0, 3)]] StructuredBuffer<uint> strokeDataBuffer;
#include "path_stroke_eval.slang"
#endif

struct PathBandFragmentInput
{
    [[vk::location(0)]] float2 pathPosition;
    [[vk::location(2)]] nointerpolation uint clipDrawOrdinal;
    [[vk::location(3)]] nointerpolation uint primitiveRecordOrdinal;
    float4 position : SV_Position;
};

struct PathBandFragmentOutput
{
    [[vk::location(0)]] float4 color : SV_Target0;
};

[shader("fragment")]
PathBandFragmentOutput main(PathBandFragmentInput input)
{
    PathBandFragmentOutput output;
    GooPrimitiveRecord rec = gooPrimitiveBuffer[input.primitiveRecordOrdinal];
    pathPosition = input.pathPosition;
    gooFragmentPosition = input.position;
    gooClipDrawOrdinal = input.clipDrawOrdinal;
#ifdef GOO_STROKE
    float2 stepX = ddx(input.pathPosition);
    float2 stepY = ddy(input.pathPosition);
    GooStrokeDiag strokeDiag;
    strokeDiag.bits = 0u;
    strokeDiag.firstBand = 0u;
    strokeDiag.lastBand = 0u;
    strokeDiag.firstIndex = 0u;
    strokeDiag.firstFlags = 0u;
    strokeDiag.firstH2X = 0.0;
    strokeDiag.firstHigh = 0.0;
    strokeDiag.firstCandCount = 0u;
    strokeDiag.firstNormalMask = 0u;
    strokeDiag.firstDistSq = 999.0;
    strokeDiag.halfWidth = 0.0;
    strokeDiag.trimStart = 0.0;
    strokeDiag.trimEnd = 0.0;
    float alpha = 0.0;
    if (rec.packedColors.z == 0u)
    {
        alpha = gooEvaluatePathCoverage(gooClipPathBuffer, rec.packedColors.x, rec.packedColors.y, pathPosition, rec.radii.xy, false);
    }
    else
    {
        alpha = gooEvaluatePathStrokeDiag(gooClipPathBuffer, strokeDataBuffer, rec.packedColors.x, rec.packedColors.z, rec.packedColors.y, pathPosition, stepX, stepY, abs(rec.radii.zw), strokeDiag);
    }
#else
    float alpha = gooEvaluatePathCoverage(gooClipPathBuffer, rec.packedColors.x, rec.packedColors.y, pathPosition, rec.radii.xy, false);
#endif
    float clip = gooClipCoverage();
    outColor = rec.params * alpha * clip;
#ifdef GOO_STROKE
    if (rec.packedColors.z != 0u && rec.params.x > 0.998 && rec.params.y > 0.990 && rec.params.y < 0.994)
    {
        int px = int(input.position.x);
        int py = int(input.position.y);
        int basePx = -1;
        if (rec.params.z > 0.986 && rec.params.z < 0.990 && py == 50) basePx = 40;
        else if (rec.params.z > 0.982 && rec.params.z < 0.986 && py == 20) basePx = 10;
        if (basePx >= 0)
        {
            if (px == basePx)
            {
                outColor = float4(float(strokeDiag.bits & 255u) / 255.0, float((strokeDiag.bits >> 8u) & 255u) / 255.0, float((strokeDiag.bits >> 16u) & 255u) / 255.0, 1.0);
            }
            else if (px == basePx + 2)
            {
                outColor = float4(clamp(strokeDiag.halfWidth * 0.1, 0.0, 1.0), clamp(strokeDiag.trimStart * 0.005, 0.0, 1.0), clamp(strokeDiag.trimEnd * 0.005, 0.0, 1.0), 1.0);
            }
            else if (px == basePx + 4)
            {
                outColor = float4(float(min(strokeDiag.firstBand + 10u, 255u)) / 255.0, float(min(strokeDiag.lastBand + 10u, 255u)) / 255.0, float(min(strokeDiag.firstIndex + 10u, 255u)) / 255.0, 1.0);
            }
            else if (px == basePx + 6)
            {
                outColor = float4(float(min(strokeDiag.firstFlags + 10u, 255u)) / 255.0, clamp(abs(strokeDiag.firstH2X) * 0.01, 0.0, 1.0), clamp(strokeDiag.firstHigh, 0.0, 1.0), 1.0);
            }
            else if (px == basePx + 8)
            {
                outColor = float4(float(min(strokeDiag.firstCandCount + 10u, 255u)) / 255.0, float(min(strokeDiag.firstNormalMask + 10u, 255u)) / 255.0, clamp(strokeDiag.firstDistSq * 0.05, 0.0, 1.0), 1.0);
            }
        }
    }
#endif
    output.color = outColor;
    return output;
}
