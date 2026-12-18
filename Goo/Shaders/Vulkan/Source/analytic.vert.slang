#include "primitive_record.slang"
#if defined(GOO_WEBGPU) || defined(GOO_METAL)
static const bool gooEffectCoordinates = false;
#else
[[vk::constant_id(0)]] const bool gooEffectCoordinates = false;
#endif
struct AnalyticVertexOutput
{
    float4 position : SV_Position;
    [[vk::location(0)]] float2 uv;
    [[vk::location(2)]] nointerpolation uint clipDrawOrdinal;
    [[vk::location(3)]] nointerpolation uint primitiveRecordOrdinal;
};
[shader("vertex")]
AnalyticVertexOutput main(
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
    uint primitiveRecordOrdinal = (vertexIndex >> 2u) + instanceIndex;
    GooPrimitiveRecord primitive = gooPrimitiveBuffer[primitiveRecordOrdinal];
    uint quadVertex = vertexIndex & 3u;
    float2 uvPadding = primitive.transform1.w / max(primitive.rect.zw, float2(0.0001));
    float2 expandedUv = positions[quadVertex] * (1.0 + uvPadding * 2.0) - uvPadding;
    float2 local = primitive.rect.xy + expandedUv * primitive.rect.zw;
    float3 homogeneous = float3(local, 1.0);
    float2 position = float2(
        dot(primitive.transform0.xyz, homogeneous),
        dot(primitive.transform1.xyz, homogeneous));
    AnalyticVertexOutput output;
#if defined(GOO_WEBGPU) || defined(GOO_METAL)
    position.y = -position.y;
#endif
    output.position = float4(position, 0.0, 1.0);
    float2 effectUvOffset = primitive.stopPositions.yz;
    float2 effectUvScale = float2(primitive.stopPositions.w, primitive.radii.y);
    output.uv = gooEffectCoordinates ? effectUvOffset + expandedUv * effectUvScale : expandedUv;
    output.clipDrawOrdinal = asuint(primitive.transform0.w);
    output.primitiveRecordOrdinal = primitiveRecordOrdinal;
    return output;
}
