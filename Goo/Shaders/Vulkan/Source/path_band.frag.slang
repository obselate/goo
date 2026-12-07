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

float4 gooDiagPackFloat(float v)
{
    uint u = asuint(v);
    return float4(float((u >> 24u) & 255u) / 255.0, float((u >> 16u) & 255u) / 255.0, float((u >> 8u) & 255u) / 255.0, 1.0);
}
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
    strokeDiag.hasSample0 = false;
    strokeDiag.hasMask0 = false;
    strokeDiag.matX = 0.0;
    strokeDiag.matW = 0.0;
    strokeDiag.pathX = 0.0;
    strokeDiag.pathY = 0.0;
    strokeDiag.stepYY = 0.0;
    strokeDiag.firstAX = 0.0;
    strokeDiag.firstAY = 0.0;
    strokeDiag.firstCoeffZ = 0.0;
    strokeDiag.firstCoeffW = 0.0;
    strokeDiag.firstT = 0.0;
    strokeDiag.firstPosX = 0.0;
    strokeDiag.firstPosY = 0.0;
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
        if (rec.params.z > 0.986 && rec.params.z < 0.990 && py == 50)
        {
            if (px == 26) outColor = gooDiagPackFloat(strokeDiag.matX);
            else if (px == 28) outColor = gooDiagPackFloat(strokeDiag.matW);
            else if (px == 30) outColor = gooDiagPackFloat(strokeDiag.pathX);
            else if (px == 32) outColor = gooDiagPackFloat(strokeDiag.pathY);
            else if (px == 34) outColor = gooDiagPackFloat(strokeDiag.stepYY);
            else if (px == 36) outColor = gooDiagPackFloat(strokeDiag.firstAX);
            else if (px == 38) outColor = gooDiagPackFloat(strokeDiag.firstAY);
            else if (px == 40) outColor = float4(float(strokeDiag.bits & 255u) / 255.0, float((strokeDiag.bits >> 8u) & 255u) / 255.0, float((strokeDiag.bits >> 16u) & 255u) / 255.0, 1.0);
            else if (px == 42) outColor = gooDiagPackFloat(strokeDiag.firstCoeffZ);
            else if (px == 44) outColor = gooDiagPackFloat(strokeDiag.firstCoeffW);
            else if (px == 46) outColor = gooDiagPackFloat(strokeDiag.firstT);
            else if (px == 48) outColor = gooDiagPackFloat(strokeDiag.firstPosX);
            else if (px == 49) outColor = gooDiagPackFloat(strokeDiag.firstPosY);
        }
        else if (rec.params.z > 0.982 && rec.params.z < 0.986 && py == 20)
        {
            if (px == 10) outColor = float4(float(strokeDiag.bits & 255u) / 255.0, float((strokeDiag.bits >> 8u) & 255u) / 255.0, float((strokeDiag.bits >> 16u) & 255u) / 255.0, 1.0);
            else if (px == 12) outColor = gooDiagPackFloat(strokeDiag.matW);
            else if (px == 14) outColor = gooDiagPackFloat(strokeDiag.firstAX);
            else if (px == 16) outColor = gooDiagPackFloat(strokeDiag.firstAY);
            else if (px == 18) outColor = gooDiagPackFloat(strokeDiag.firstT);
            else if (px == 20) outColor = gooDiagPackFloat(strokeDiag.firstPosX);
            else if (px == 22) outColor = gooDiagPackFloat(strokeDiag.firstPosY);
        }
    }
#endif
    output.color = outColor;
    return output;
}
