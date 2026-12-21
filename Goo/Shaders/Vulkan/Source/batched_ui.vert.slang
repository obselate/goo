#include "primitive_record.slang"
#include "batched_transform.slang"
struct BatchedUiVertexOutput
{
    float4 position : SV_Position;
    [[vk::location(0)]] float2 uv;
    [[vk::location(1)]] nointerpolation float2 scrollDither;
    [[vk::location(2)]] nointerpolation uint scissorChainId;
    [[vk::location(3)]] nointerpolation uint primitiveRecordOrdinal;
};
[shader("vertex")]
BatchedUiVertexOutput main(
    uint vertexIndex : SV_VulkanVertexID,
    uint instanceIndex : SV_VulkanInstanceID)
{
    static const float2 positions[4] =
    {
        float2(0.0, 0.0),
        float2(1.0, 0.0),
        float2(0.0, 1.0),
        float2(1.0, 1.0)
    };
    uint drawOrdinal = (vertexIndex >> 2u) + instanceIndex;
    uint primitiveSlot = gooPrimitiveOrderBuffer[drawOrdinal];
    GooPrimitiveRecord primitive = gooPrimitiveBuffer[primitiveSlot];
    GooTransformRecord tr = gooTransformBuffer[asuint(primitive.rect.x)];
    uint quadVertex = vertexIndex & 3u;
    uint header = asuint(primitive.transform1.w);
    uint kind = (header >> 1u) & 7u;
    float2 expandedUv;
    if (kind == 2u && primitive.packedColorsExtra.w == 0u && primitive.params.z > primitive.params.x)
    {
#if defined(GOO_METAL) || defined(GOO_WEBGPU)
        expandedUv = lerp(primitive.params.xy, primitive.params.zw, positions[quadVertex]);
#else
        expandedUv = float2(
            positions[quadVertex].x == 0.0 ? primitive.params.x : primitive.params.z,
            positions[quadVertex].y == 0.0 ? primitive.params.y : primitive.params.w);
#endif
    }
#if !defined(GOO_METAL) && !defined(GOO_WEBGPU)
    else if ((kind == 0u || (kind == 1u && primitive.packedColorsExtra.y == 0u)) && primitive.stopPositions.z > primitive.stopPositions.x)
    {
        expandedUv = float2(
            positions[quadVertex].x == 0.0 ? primitive.stopPositions.x : primitive.stopPositions.z,
            positions[quadVertex].y == 0.0 ? primitive.stopPositions.y : primitive.stopPositions.w);
    }
    else if (kind == 3u && primitive.packedColorsExtra.z == 2u && primitive.packedColorsExtra.w == 1u)
    {
        float2 uvMin = primitive.stopPositions.zw;
        float2 uvMax = float2(asfloat(primitive.packedColorsExtra.x), asfloat(primitive.packedColorsExtra.y));
        expandedUv = float2(
            positions[quadVertex].x == 0.0 ? uvMin.x : uvMax.x,
            positions[quadVertex].y == 0.0 ? uvMin.y : uvMax.y);
    }
#endif
    else
    {
        float expandQuad = float(header & 1u);
        float2 uvPadding = expandQuad / max(primitive.rect.zw, float2(0.0001));
        expandedUv = positions[quadVertex] * (1.0 + uvPadding * 2.0) - uvPadding;
    }
    float2 local = expandedUv * primitive.rect.zw;
    float3 homogeneous = float3(local, 1.0);
    float2 contentPixel = float2(
        dot(primitive.transform0.xyz, homogeneous),
        dot(primitive.transform1.xyz, homogeneous));
    float3 contentH = float3(contentPixel, 1.0);
    float2 worldPixel = float2(
        dot(tr.row0.xyz, contentH),
        dot(tr.row1.xyz, contentH));
    float2 position = (worldPixel - gooPassConstants.targetTransform.xy) * gooPassConstants.targetTransform.zw - 1.0;
#if defined(GOO_WEBGPU) || defined(GOO_METAL)
    position.y = -position.y;
#else
    position = gooApplyPreTransform(position, gooPassConstants.ditherOffset.z);
#endif
    BatchedUiVertexOutput output;
    output.position = float4(position, 0.0, 1.0);
    output.uv = expandedUv;
    output.scrollDither = float2(tr.row0.w, tr.row1.w) + gooPassConstants.ditherOffset.xy;
    output.scissorChainId = asuint(primitive.transform0.w);
    output.primitiveRecordOrdinal = primitiveSlot;
    return output;
}
