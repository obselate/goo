#include "slang_compat.slang"

struct GooPrimitiveRecord
{
    float4 rect;
    float4 transform0;
    float4 transform1;
    float4 radii;
    float4 params;
    float4 stopPositions;
    uint4 packedColors;
    uint4 packedColorsExtra;
};

[[vk::binding(0, 3)]] StructuredBuffer<GooPrimitiveRecord> gooPrimitiveBuffer;

struct ShaderEffectVertexOutput
{
    float4 position : SV_Position;
    [[vk::location(0)]] float2 uv;
    [[vk::location(1)]] nointerpolation float4 rect;
    [[vk::location(2)]] nointerpolation float4 params;
    [[vk::location(3)]] nointerpolation float4 state;
};

[shader("vertex")]
ShaderEffectVertexOutput main(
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
    ShaderEffectVertexOutput output;
#if defined(GOO_WEBGPU) || defined(GOO_METAL)
    position.y = -position.y;
#endif
    output.position = float4(position, 0.0, 1.0);
    float2 effectUvOffset = primitive.stopPositions.yz;
    float2 effectUvScale = float2(primitive.stopPositions.w, primitive.radii.y);
    output.uv = effectUvOffset + expandedUv * effectUvScale;
    output.rect = primitive.rect;
    output.params = primitive.params;
    output.state = float4(primitive.stopPositions.x, primitive.radii.x, asfloat(primitive.packedColorsExtra.w), 0.0);
    return output;
}
