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
[[vk::push_constant]] ConstantBuffer<BatchedPrimitivePassConstants> gooPassConstants;
#endif
