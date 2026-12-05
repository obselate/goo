#include "primitive_record.slang"

struct PathBandVertexOutput
{
    float4 position : SV_Position;
    [[vk::location(0)]] float2 pathPosition;
    [[vk::location(2)]] nointerpolation uint clipDrawOrdinal;
    [[vk::location(3)]] nointerpolation uint primitiveRecordOrdinal;
};

[shader("vertex")]
PathBandVertexOutput main(
    uint vertexIndex : SV_VulkanVertexID,
    uint instanceIndex : SV_VulkanInstanceID)
{
    static const float2 positions[4] =
    {
        float2(1.0, 0.0),
        float2(0.0, 0.0),
        float2(1.0, 1.0),
        float2(0.0, 1.0)
    };
    uint primitiveRecordOrdinal = (vertexIndex >> 2u) + instanceIndex;
    GooPrimitiveRecord rec = gooPrimitiveBuffer[primitiveRecordOrdinal];
    float2 minimum = rec.rect.xy;
    float2 maximum = rec.rect.zw;
    bool stroked = rec.packedColors.z != 0u;
    float2 origin = stroked ? float2(0.0) : minimum;
    float2 inflation = abs(rec.radii.zw);
    float2 path = lerp(minimum - origin - inflation, maximum - origin + inflation, positions[vertexIndex & 3u]);
    float2 clip;
    if (stroked)
    {
        float3 globalPath = float3(path, 1.0);
        clip = float2(dot(rec.transform0.xyz, globalPath), dot(rec.transform1.xyz, globalPath));
    }
    else
    {
        float3 anchor = float3(origin, 1.0);
        clip = float2(dot(rec.transform0.xyz, anchor), dot(rec.transform1.xyz, anchor))
            + float2(dot(rec.transform0.xy, path), dot(rec.transform1.xy, path));
    }
    PathBandVertexOutput output;
    output.position = float4(clip, 0.0, 1.0);
    output.pathPosition = path;
    output.clipDrawOrdinal = asuint(rec.transform0.w);
    output.primitiveRecordOrdinal = primitiveRecordOrdinal;
    return output;
}
