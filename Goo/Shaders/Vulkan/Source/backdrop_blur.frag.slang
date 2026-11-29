#include "primitive_record.slang"
[[vk::binding(0, 0)]] Sampler2D backdropPyramid;
static float2 uv;
static uint gooClipDrawOrdinal;
static uint gooPrimitiveRecordOrdinal;
static float4 gooFragmentPosition;
static float4 outColor;
#include "clip_chain.slang"

struct BackdropBlurPushConstants
{
    float4 grabRect;
    float4 pyramidScale;
};
[[vk::push_constant]] ConstantBuffer<BackdropBlurPushConstants> blurPc;

#define pc gooPrimitiveBuffer[gooPrimitiveRecordOrdinal]

void computeAxisKernel(
    float sigma,
    out float offsets[5],
    out float weights[5],
    out int count)
{
    offsets[0] = 0.0;
    weights[0] = 1.0;
    count = 1;
    if (sigma <= 0.05)
    {
        return;
    }
    float ratio = exp(-0.5 / (sigma * sigma));
    float ratioStep = ratio * ratio;
    float sampleWeight = 1.0;
    float limit = min(sigma * 3.0, 8.0);
    for (int near = 1; float(near) <= limit && count < 5; near += 2)
    {
        float far = float(near + 1);
        sampleWeight *= ratio;
        ratio *= ratioStep;
        float nearWeight = sampleWeight;
        sampleWeight *= ratio;
        ratio *= ratioStep;
        float farWeight = sampleWeight;
        float pairWeight = nearWeight + farWeight;
        if (pairWeight <= 0.0)
        {
            break;
        }
        offsets[count] = (float(near) * nearWeight + far * farWeight) / pairWeight;
        weights[count] = pairWeight;
        count++;
    }
}

void shade()
{
    float mask = saturate(pc.radii.x * gooClipCoverage());
    float2 contentScale = blurPc.pyramidScale.xy;
    float2 invBacking0 = blurPc.pyramidScale.zw;
    float2 edge0 = 0.5 * invBacking0;
    float2 maxUv0 = max(edge0, contentScale - edge0);
    float2 targetPos = (pc.stopPositions.zw + uv * pc.rect.zw) * pc.stopPositions.xy;
    float2 baseUv = (targetPos - blurPc.grabRect.xy) * blurPc.grabRect.zw;
    float sigmaX = pc.radii.y;
    float sigmaY = pc.radii.z;
    float maxLevel = pc.radii.w;
    if (mask <= 0.0 || (sigmaX <= 0.05 && sigmaY <= 0.05))
    {
        outColor = backdropPyramid.SampleLevel(clamp(baseUv, edge0, maxUv0), 0.0);
        return;
    }

    int level = 0;
    float varX = 0.0;
    float varY = 0.0;
    float scale = 1.0;
    [loop]
    while (float(level) < maxLevel)
    {
        float resX = sqrt(max(0.0, sigmaX * sigmaX - varX)) / scale;
        float resY = sqrt(max(0.0, sigmaY * sigmaY - varY)) / scale;
        if (max(resX, resY) <= 2.25)
        {
            break;
        }
        float stepVar = 0.75 * scale * scale;
        float nextVarX = varX + stepVar;
        float nextVarY = varY + stepVar;
        if (nextVarX > sigmaX * sigmaX && nextVarY > sigmaY * sigmaY)
        {
            break;
        }
        varX = min(nextVarX, sigmaX * sigmaX);
        varY = min(nextVarY, sigmaY * sigmaY);
        level++;
        scale *= 2.0;
    }

    float residualX = sqrt(max(0.0, sigmaX * sigmaX - varX)) / scale;
    float residualY = sqrt(max(0.0, sigmaY * sigmaY - varY)) / scale;

    float2 texelL = invBacking0 * scale;
    float2 edgeL = 0.5 * texelL;
    float2 maxUvL = max(edgeL, contentScale - edgeL);
    float mipLod = float(level);

    float offsetsX[5];
    float weightsX[5];
    int countX;
    computeAxisKernel(residualX, offsetsX, weightsX, countX);

    float offsetsY[5];
    float weightsY[5];
    int countY;
    computeAxisKernel(residualY, offsetsY, weightsY, countY);

    float4 total = float4(0.0);
    float totalWeight = 0.0;
    [loop]
    for (int iy = 0; iy < countY; iy++)
    {
        float dy = offsetsY[iy] * texelL.y;
        float wy = weightsY[iy];
        int signYEnd = iy == 0 ? 1 : 2;
        [loop]
        for (int sy = 0; sy < signYEnd; sy++)
        {
            float yOff = sy == 0 ? dy : -dy;
            float4 rowSum = float4(0.0);
            float rowWeight = 0.0;
            [loop]
            for (int ix = 0; ix < countX; ix++)
            {
                float dx = offsetsX[ix] * texelL.x;
                float wx = weightsX[ix];
                if (ix == 0)
                {
                    rowSum += backdropPyramid.SampleLevel(
                        clamp(baseUv + float2(0.0, yOff), edgeL, maxUvL), mipLod) * wx;
                    rowWeight += wx;
                }
                else
                {
                    rowSum += (backdropPyramid.SampleLevel(
                        clamp(baseUv + float2(dx, yOff), edgeL, maxUvL), mipLod)
                        + backdropPyramid.SampleLevel(
                        clamp(baseUv + float2(-dx, yOff), edgeL, maxUvL), mipLod)) * wx;
                    rowWeight += 2.0 * wx;
                }
            }
            total += rowSum * wy;
            totalWeight += rowWeight * wy;
        }
    }
    float4 blurred = total / max(totalWeight, 1e-6);
    if (mask >= 0.9999)
    {
        outColor = blurred;
    }
    else
    {
        float4 unblurred = backdropPyramid.SampleLevel(clamp(baseUv, edge0, maxUv0), 0.0);
        outColor = lerp(unblurred, blurred, mask);
    }
}

#include "analytic_fragment_entry.slang"
