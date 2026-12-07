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
    float alpha = rec.packedColors.z == 0u
        ? gooEvaluatePathCoverage(gooClipPathBuffer, rec.packedColors.x, rec.packedColors.y, pathPosition, rec.radii.xy, false)
        : gooEvaluatePathStroke(gooClipPathBuffer, strokeDataBuffer, rec.packedColors.x, rec.packedColors.z, rec.packedColors.y, pathPosition, stepX, stepY, abs(rec.radii.zw));
#else
    float alpha = gooEvaluatePathCoverage(gooClipPathBuffer, rec.packedColors.x, rec.packedColors.y, pathPosition, rec.radii.xy, false);
#endif
    float clip = gooClipCoverage();
    outColor = rec.params * alpha * clip;
    output.color = outColor;
    return output;
}
