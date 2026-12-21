#ifndef GOO_BATCHED_TRANSFORM_SLANG
#define GOO_BATCHED_TRANSFORM_SLANG
struct GooTransformRecord
{
    float4 row0;
    float4 row1;
};
struct BatchedPrimitivePassConstants
{
    float4 targetTransform;
    float4 ditherOffset;
};
[[vk::binding(1, 2)]] StructuredBuffer<GooTransformRecord> gooTransformBuffer;
[[vk::binding(2, 2)]] StructuredBuffer<uint> gooPrimitiveOrderBuffer;
#if defined(GOO_WEBGPU) || defined(GOO_METAL)
[[vk::binding(3, 2)]] ConstantBuffer<BatchedPrimitivePassConstants> gooPassConstants;
#else
[[vk::push_constant]] ConstantBuffer<BatchedPrimitivePassConstants> gooPassConstants;
#endif
#if !defined(GOO_WEBGPU) && !defined(GOO_METAL)
float2 gooApplyPreTransform(float2 ndc, float mode)
{
    if (mode < 0.5) return ndc;
    if (mode < 1.5) return float2(ndc.y, -ndc.x);
    if (mode < 2.5) return float2(-ndc.x, -ndc.y);
    return float2(-ndc.y, ndc.x);
}
#endif
#endif
