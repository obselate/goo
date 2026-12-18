#include "slang_compat.slang"
#include "batched_scissor.slang"

#define vec2 float2
#define vec3 float3
#define vec4 float4
#define ivec2 int2
#define ivec4 int4
#define floatBitsToUint asuint
#define mix lerp
#define uniform [[vk::binding(0, 0)]]
#define isamplerBuffer Texture2D<int4>
#define HB_GPU_NO_MSAA
int4 texelFetch(Texture2D<int4> atlas, int offset)
{
    return atlas.Load(int3(offset % 1024, offset / 1024, 0));
}
#include "../../../tools/Goo.ShaderGen/Vendored/HarfBuzz-14.3.1/src/hb-gpu-fragment.glsl"

static const float GooTextMsaaCutoffPpem = 16.0;
static const float GooTextMsaaFullPpem = 8.0;

float gooSlugSampleHoisted(
    float2 renderCoord,
    float2 pixelsPerEm,
    int glyphLoc,
    int bandBase,
    int numHBands,
    int numVBands,
    float2 bandScale,
    float2 bandOffset,
    inout int cachedHBand,
    inout int4 hbandData,
    inout int cachedVBand,
    inout int4 vbandData)
{
    int2 bandIndex = clamp(
        int2(renderCoord * bandScale + bandOffset),
        int2(0, 0),
        int2(numVBands - 1, numHBands - 1));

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
        int4 raw12 = hb_gpu_fetch(glyphLoc + curveOffset);
        int4 raw3 = hb_gpu_fetch(glyphLoc + curveOffset + 1);
        float4 q12 = float4(raw12) * HB_GPU_INV_UNITS;
        float2 q3 = float2(raw3.rg) * HB_GPU_INV_UNITS;
        float4 p12 = q12 - float4(renderCoord, renderCoord);
        float2 p3 = q3 - renderCoord;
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
            float2 a = q12.xy - q12.zw * 2.0 + q3;
            float2 b = q12.xy - q12.zw;
            float2 r = _hb_gpu_solve_horiz_poly(a, b, p12.xy) * pixelsPerEm.x;
            float2 cov = hLeftRay ? clamp(float2(0.5) - r, 0.0, 1.0) : clamp(r + float2(0.5), 0.0, 1.0);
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
        int4 raw12 = hb_gpu_fetch(glyphLoc + curveOffset);
        int4 raw3 = hb_gpu_fetch(glyphLoc + curveOffset + 1);
        float4 q12 = float4(raw12) * HB_GPU_INV_UNITS;
        float2 q3 = float2(raw3.rg) * HB_GPU_INV_UNITS;
        float4 p12 = q12 - float4(renderCoord, renderCoord);
        float2 p3 = q3 - renderCoord;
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
            float2 a = q12.xy - q12.zw * 2.0 + q3;
            float2 b = q12.xy - q12.zw;
            float2 r = _hb_gpu_solve_vert_poly(a, b, p12.xy) * pixelsPerEm.y;
            float2 cov = vLeftRay ? clamp(float2(0.5) - r, 0.0, 1.0) : clamp(r + float2(0.5), 0.0, 1.0);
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
    float2 texcoord,
    float2 emsPerPixel,
    float2 pixelsPerEm,
    float2 dx,
    float2 dy,
    uint glyphLocU,
    out bool discarded)
{
    discarded = false;
    int glyphLoc = int(glyphLocU);
    int4 header0 = hb_gpu_fetch(glyphLoc);
    int4 header1 = hb_gpu_fetch(glyphLoc + 1);
    float4 ext = float4(header0) * HB_GPU_INV_UNITS;
    float2 pad = abs(dx) + abs(dy) + 0.5 / max(pixelsPerEm, float2(0.0001));
    int numHBands = header1.r;
    int numVBands = header1.g;
    if (numHBands <= 0 || numVBands <= 0
        || texcoord.x + pad.x < ext.x || texcoord.x - pad.x > ext.z
        || texcoord.y + pad.y < ext.y || texcoord.y - pad.y > ext.w)
    {
        discarded = true;
        return 0.0;
    }

    float2 extSize = ext.zw - ext.xy;
    float2 bandScale = float2(float(numVBands), float(numHBands)) / max(extSize, float2(1.0 / 65536.0));
    float2 bandOffset = -ext.xy * bandScale;
    int bandBase = glyphLoc + 2;
    int cachedHBand = -1;
    int cachedVBand = -1;
    int4 hbandData = int4(0);
    int4 vbandData = int4(0);

    float ppem = min(float(header1.b), float(header1.a)) / max(max(emsPerPixel.x, emsPerPixel.y), 0.000001);
    if (ppem >= GooTextMsaaCutoffPpem)
    {
        return gooSlugSampleHoisted(
            texcoord, pixelsPerEm, glyphLoc, bandBase, numHBands, numVBands,
            bandScale, bandOffset, cachedHBand, hbandData, cachedVBand, vbandData);
    }

    float2 subpixelScale = pixelsPerEm * 2.0;
    static const float2 offsets[4] = {
        float2(-1.0, -1.0),
        float2( 1.0, -1.0),
        float2( 1.0,  1.0),
        float2(-1.0,  1.0)
    };
    float msaa = 0.0;
    for (int sampleIndex = 0; sampleIndex < 4; sampleIndex++)
    {
        msaa += gooSlugSampleHoisted(
            texcoord + offsets[sampleIndex].x * dx + offsets[sampleIndex].y * dy,
            subpixelScale, glyphLoc, bandBase, numHBands, numVBands,
            bandScale, bandOffset, cachedHBand, hbandData, cachedVBand, vbandData);
    }
    msaa *= 0.25;
    if (ppem <= GooTextMsaaFullPpem)
    {
        return msaa;
    }

    float single = gooSlugSampleHoisted(
        texcoord, pixelsPerEm, glyphLoc, bandBase, numHBands, numVBands,
        bandScale, bandOffset, cachedHBand, hbandData, cachedVBand, vbandData);
    return lerp(single, msaa, smoothstep(GooTextMsaaCutoffPpem, GooTextMsaaFullPpem, ppem));
}

float gooTextContrast(float coverage, float3 foreground)
{
    static const float4 gammaRatios = float4(0.14805442, -0.89459451, 1.47590801, -0.32466824);
    float brightness = dot(foreground, float3(0.30, 0.59, 0.11));
    float contrast = clamp(4.0 * (0.75 - brightness), 0.0, 1.0);
    float alpha = coverage * (contrast + 1.0) / (coverage * contrast + 1.0);
    float correction = (gammaRatios.x * brightness + gammaRatios.y) * alpha + gammaRatios.z * brightness + gammaRatios.w;
    return alpha + alpha * (1.0 - alpha) * correction;
}

[shader("fragment")]
float4 main(
    [[vk::location(0)]] float2 texcoord,
    [[vk::location(1)]] nointerpolation uint glyphLoc,
    [[vk::location(2)]] nointerpolation uint2 clipChains,
    [[vk::location(3)]] nointerpolation float4 effectAndOrigin,
    [[vk::location(4)]] nointerpolation float4 foreground,
    float4 fragPos : SV_Position) : SV_Target
{
    float2 emsPerPixel = fwidth(texcoord);
    float2 pixelsPerEm = 1.0 / emsPerPixel;
    float2 dx = ddx(texcoord) * 0.25;
    float2 dy = ddy(texcoord) * 0.25;

    float clipCoverage = 1.0;
    if (clipChains.x != 0u)
    {
        clipCoverage *= gooScissorChainCoverage(clipChains.x, fragPos.xy);
    }
    if (clipCoverage > 0.0 && clipChains.y != 0u)
    {
        clipCoverage *= gooScissorChainCoverage(clipChains.y, fragPos.xy);
    }
    if (clipCoverage <= 0.0)
    {
        discard;
    }

    uint effectMode = asuint(effectAndOrigin.y);
    float coverage;
    if (effectMode == 0u)
    {
        bool discarded = false;
        coverage = gooEvaluateSlugGlyph(
            texcoord, emsPerPixel, pixelsPerEm, dx, dy, glyphLoc, discarded);
        if (discarded)
        {
            discard;
        }
    }
    else
    {
        coverage = _hb_gpu_slug(texcoord, pixelsPerEm, glyphLoc);
    }
    if (effectMode == 2u && effectAndOrigin.x > 0.0)
    {
        static const float2 directions[8] = {
            float2(1.0, 0.0),
            float2(-1.0, 0.0),
            float2(0.0, 1.0),
            float2(0.0, -1.0),
            float2(0.70710678, 0.70710678),
            float2(-0.70710678, 0.70710678),
            float2(0.70710678, -0.70710678),
            float2(-0.70710678, -0.70710678)
        };
        for (int index = 0; index < 8; index++)
        {
            coverage = max(coverage, _hb_gpu_slug(
                texcoord + directions[index] * effectAndOrigin.x,
                pixelsPerEm,
                glyphLoc));
        }
    }
    else if (effectMode == 3u && effectAndOrigin.x > 0.0)
    {
        float sigma = max(effectAndOrigin.x * 0.5, 0.0001);
        float2 radius = sigma / max(pixelsPerEm, float2(0.0001));
        static const float2 directions[8] = {
            float2(1.0, 0.0),
            float2(-1.0, 0.0),
            float2(0.0, 1.0),
            float2(0.0, -1.0),
            float2(1.0, 1.0),
            float2(-1.0, 1.0),
            float2(1.0, -1.0),
            float2(-1.0, -1.0)
        };
        static const float weights[8] = {
            0.1238414,
            0.1238414,
            0.1238414,
            0.1238414,
            0.07511361,
            0.07511361,
            0.07511361,
            0.07511361
        };
        float blurred = coverage * 0.20417996;
        for (int index = 0; index < 8; index++)
        {
            blurred += _hb_gpu_slug(
                texcoord + directions[index] * radius,
                pixelsPerEm,
                glyphLoc) * weights[index];
        }
        coverage = blurred;
    }
    if (coverage <= 0.0)
    {
        discard;
    }
    if (effectMode != 3u && foreground.a > 0.0)
    {
        coverage = gooTextContrast(coverage, foreground.rgb / foreground.a);
    }
    return float4(foreground.rgb * coverage, foreground.a * coverage) * clipCoverage;
}
