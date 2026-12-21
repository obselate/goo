#include "primitive_record.slang"
#include "batched_transform.slang"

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
    uint drawOrdinal = (vertexIndex >> 2u) + instanceIndex;
    uint primitiveSlot = gooPrimitiveOrderBuffer[drawOrdinal];
    GooPrimitiveRecord rec = gooPrimitiveBuffer[primitiveSlot];
    GooTransformRecord tr = gooTransformBuffer[rec.packedColors.w];
    float2 minimum = rec.rect.xy;
    float2 maximum = rec.rect.zw;
    bool stroked = rec.packedColors.z != 0u;
    float2 origin = stroked ? float2(0.0) : minimum;
    float2 inflation = abs(rec.radii.zw);
    float2 path = lerp(minimum - origin - inflation, maximum - origin + inflation, positions[vertexIndex & 3u]);
    float2 contentPixel;
    if (stroked)
    {
        float3 globalPath = float3(path, 1.0);
        contentPixel = float2(dot(rec.transform0.xyz, globalPath), dot(rec.transform1.xyz, globalPath));
    }
    else
    {
        float3 anchor = float3(origin, 1.0);
        contentPixel = float2(dot(rec.transform0.xyz, anchor), dot(rec.transform1.xyz, anchor))
            + float2(dot(rec.transform0.xy, path), dot(rec.transform1.xy, path));
    }
    float3 contentH = float3(contentPixel, 1.0);
    float2 worldPixel = float2(dot(tr.row0.xyz, contentH), dot(tr.row1.xyz, contentH));
    float2 clip = (worldPixel - gooPassConstants.targetTransform.xy) * gooPassConstants.targetTransform.zw - 1.0;
    PathBandVertexOutput output;
#if defined(GOO_WEBGPU) || defined(GOO_METAL)
    clip.y = -clip.y;
#else
    clip = gooApplyPreTransform(clip, gooPassConstants.ditherOffset.z);
#endif
    output.position = float4(clip, 0.0, 1.0);
    output.pathPosition = path;
    output.clipDrawOrdinal = asuint(rec.transform0.w);
    output.primitiveRecordOrdinal = primitiveSlot;
    return output;
}
