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
#ifdef GOO_STROKE
    if (rec.params.x > 0.998 && rec.params.y > 0.990 && rec.params.y < 0.994 && rec.params.z > 0.986 && rec.params.z < 0.990 && int(input.position.y) == 50)
    {
        int px = int(input.position.x);
        uint baseWord = rec.packedColors.x;
        uint fillRule = rec.packedColors.y;
        uint strokeOff = rec.packedColors.z;
        GooPathContext dctx;
        dctx.baseWord = baseWord;
        dctx.fillRule = fillRule;
        dctx.origin = float2(0.0);
        dctx.extent = float2(gooPathFloat(gooClipPathBuffer, baseWord, 10u) - gooPathFloat(gooClipPathBuffer, baseWord, 8u),
            gooPathFloat(gooClipPathBuffer, baseWord, 11u) - gooPathFloat(gooClipPathBuffer, baseWord, 9u));
        if (px == 26)
        {
            outColor = float4(1.0, float(min(strokeOff, 255u)) / 255.0, gooValidPathHeader(gooClipPathBuffer, baseWord, fillRule) ? 0.8 : 0.1, 1.0);
        }
        else if (px == 28 && strokeOff > 0u)
        {
            uint st = strokeOff - 1u;
            uint rq = strokeDataBuffer[st];
            outColor = float4(float(min(rq + 10u, 255u)) / 255.0, clamp(asfloat(strokeDataBuffer[rq + 4u]) * 0.1, 0.0, 1.0), clamp(asfloat(strokeDataBuffer[st + 4u]) * 0.1, 0.0, 1.0), 1.0);
        }
        else if (px == 30)
        {
            outColor = float4(clamp(input.pathPosition.x * 0.05, 0.0, 1.0), clamp(input.pathPosition.y * 0.05, 0.0, 1.0), clamp(abs(rec.radii.z) * 0.5, 0.0, 1.0), 1.0);
        }
        else if (px == 32)
        {
            outColor = float4(clamp(stepX.x + 0.5, 0.0, 1.0), clamp(stepY.y + 0.5, 0.0, 1.0), clamp(clip, 0.0, 1.0), 1.0);
        }
        else if (px == 34)
        {
            uint fb = gooBandIndexAt(gooClipPathBuffer, dctx, pathPosition.y - abs(rec.radii.w), false, 0.0);
            uint lb = gooBandIndexAt(gooClipPathBuffer, dctx, pathPosition.y + abs(rec.radii.w), false, 0.0);
            GooAnalyticBand b0 = gooReadBand(gooClipPathBuffer, dctx, gooPathBandBase(gooClipPathBuffer, baseWord, false) + fb * PathBandWordCount);
            outColor = float4(float(min(fb + 10u, 255u)) / 255.0, float(min(lb + 10u, 255u)) / 255.0, float(min(b0.forwardCount + 10u, 255u)) / 255.0, 1.0);
        }
        else if (px == 36)
        {
            GooQuadraticCurve c0 = gooCurveAt(gooClipPathBuffer, dctx, 0u);
            outColor = float4(clamp(c0.start.x * 0.05, 0.0, 1.0), clamp(c0.start.y * 0.05, 0.0, 1.0), clamp(c0.finish.x * 0.05, 0.0, 1.0), 1.0);
        }
        else if (px == 38 && strokeOff > 0u)
        {
            uint st = strokeOff - 1u;
            uint rq = strokeDataBuffer[st];
            float4 m = float4(asfloat(strokeDataBuffer[rq + 4u]), asfloat(strokeDataBuffer[rq + 5u]), asfloat(strokeDataBuffer[rq + 6u]), asfloat(strokeDataBuffer[rq + 7u]));
            GooQuadraticCurve c0 = gooCurveAt(gooClipPathBuffer, dctx, 0u);
            float2 da = c0.start - pathPosition;
            float2 db = c0.control - pathPosition;
            float2 dc = c0.finish - pathPosition;
            float2 ha = float2(dot(m.xy, da), dot(m.zw, da));
            float2 hb = float2(dot(m.xy, db), dot(m.zw, db));
            float2 hc = float2(dot(m.xy, dc), dot(m.zw, dc));
            GooStrokeCandidates cand = strokeParameters(ha, hb, hc, 0.0, 1.0);
            outColor = float4(float(min(cand.count + 10u, 255u)) / 255.0, float(min(cand.normalMask + 10u, 255u)) / 255.0, clamp(gooStrokeCandidateGet(cand, 2u), 0.0, 1.0), 1.0);
        }
        else if (px == 40)
        {
            outColor = float4(clamp(alpha, 0.0, 1.0), clamp(clip, 0.0, 1.0), 0.5, 1.0);
        }
    }
#endif
    output.color = outColor;
    return output;
}
