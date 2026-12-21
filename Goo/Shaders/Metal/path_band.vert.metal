#include <metal_stdlib>
#include <metal_math>
#include <metal_texture>
using namespace metal;

#line 18 "/work/Goo/Shaders/Vulkan/Source/path_band.vert.slang"
constant array<float2, int(4)> positions_0 = { float2(1.0f, 0.0f), float2(0.0f, 0.0f), float2(1.0f, 1.0f), float2(0.0f, 1.0f) };

#line 4
struct main_Result_0
{
    float4 position_0 [[position]];
    float2 pathPosition_0 [[user(_SLANG_ATTR)]];
    uint clipDrawOrdinal_0 [[user(_SLANG_ATTR_2)]];
    uint primitiveRecordOrdinal_0 [[user(_SLANG_ATTR_3)]];
};


#line 25
struct GooPrimitiveRecord_natural_0
{
    packed_float4 rect_0;
    packed_float4 transform0_0;
    packed_float4 transform1_0;
    packed_float4 radii_0;
    packed_float4 params_0;
    packed_float4 stopPositions_0;
    packed_uint4 packedColors_0;
    packed_uint4 packedColorsExtra_0;
};


#line 25
struct GooTransformRecord_natural_0
{
    packed_float4 row0_0;
    packed_float4 row1_0;
};


#line 8 "/work/Goo/Shaders/Vulkan/Source/batched_transform.slang"
struct BatchedPrimitivePassConstants_0
{
    float4 targetTransform_0;
    float4 ditherOffset_0;
};


#line 8
struct KernelContext_0
{
    uint device* gooPrimitiveOrderBuffer_0;
    GooPrimitiveRecord_natural_0 device* gooPrimitiveBuffer_0;
    GooTransformRecord_natural_0 device* gooTransformBuffer_0;
    BatchedPrimitivePassConstants_0 constant* gooPassConstants_0;
};


#line 4 "/work/Goo/Shaders/Vulkan/Source/path_band.vert.slang"
struct PathBandVertexOutput_0
{
    float4 position_1;
    float2 pathPosition_1;
    [[flat]] uint clipDrawOrdinal_1;
    [[flat]] uint primitiveRecordOrdinal_1;
};


#line 4
[[vertex]] main_Result_0 main_0(uint vertexIndex_0 [[vertex_id]], uint instanceIndex_0 [[instance_id]], uint device* gooPrimitiveOrderBuffer_1 [[buffer(2)]], GooPrimitiveRecord_natural_0 device* gooPrimitiveBuffer_1 [[buffer(0)]], GooTransformRecord_natural_0 device* gooTransformBuffer_1 [[buffer(1)]], BatchedPrimitivePassConstants_0 constant* gooPassConstants_1 [[buffer(3)]])
{

#line 4
    thread KernelContext_0 kernelContext_0;

#line 4
    (&kernelContext_0)->gooPrimitiveOrderBuffer_0 = gooPrimitiveOrderBuffer_1;

#line 4
    (&kernelContext_0)->gooPrimitiveBuffer_0 = gooPrimitiveBuffer_1;

#line 4
    (&kernelContext_0)->gooTransformBuffer_0 = gooTransformBuffer_1;

#line 4
    (&kernelContext_0)->gooPassConstants_0 = gooPassConstants_1;

#line 25
    uint primitiveSlot_0 = gooPrimitiveOrderBuffer_1[(vertexIndex_0 >> 2U) + instanceIndex_0];
    GooPrimitiveRecord_natural_0 rec_0 = gooPrimitiveBuffer_1[primitiveSlot_0];

#line 26
    uint4 _S1 = uint4(rec_0.packedColors_0) ;
    GooTransformRecord_natural_0 tr_0 = gooTransformBuffer_1[_S1.w];

#line 27
    float4 _S2 = float4(rec_0.rect_0) ;
    float2 minimum_0 = _S2.xy;
    float2 maximum_0 = _S2.zw;
    bool stroked_0 = (_S1.z) != 0U;

#line 30
    float2 origin_0;
    if(stroked_0)
    {

#line 31
        origin_0 = float2(0.0f) ;

#line 31
    }
    else
    {

#line 31
        origin_0 = minimum_0;

#line 31
    }
    float2 inflation_0 = abs((float4(rec_0.radii_0) ).zw);
    float2 path_0 = mix(minimum_0 - origin_0 - inflation_0, maximum_0 - origin_0 + inflation_0, positions_0[vertexIndex_0 & 3U]);

#line 33
    float2 contentPixel_0;

    if(stroked_0)
    {
        float3 globalPath_0 = float3(path_0, 1.0f);

#line 37
        contentPixel_0 = float2(dot((float4(rec_0.transform0_0) ).xyz, globalPath_0), dot((float4(rec_0.transform1_0) ).xyz, globalPath_0));

#line 35
    }
    else
    {

#line 42
        float3 anchor_0 = float3(origin_0, 1.0f);

#line 42
        float4 _S3 = float4(rec_0.transform0_0) ;

#line 42
        float4 _S4 = float4(rec_0.transform1_0) ;

#line 42
        contentPixel_0 = float2(dot(_S3.xyz, anchor_0), dot(_S4.xyz, anchor_0)) + float2(dot(_S3.xy, path_0), dot(_S4.xy, path_0));

#line 35
    }

#line 46
    float3 contentH_0 = float3(contentPixel_0, 1.0f);

    float2 _S5 = (float2(dot((float4(tr_0.row0_0) ).xyz, contentH_0), dot((float4(tr_0.row1_0) ).xyz, contentH_0)) - (&kernelContext_0)->gooPassConstants_0->targetTransform_0.xy) * (&kernelContext_0)->gooPassConstants_0->targetTransform_0.zw - float2(1.0f) ;

#line 48
    thread float2 clip_0 = _S5;


    clip_0.y = - _S5.y;

#line 49
    thread PathBandVertexOutput_0 output_0;

#line 55
    (&output_0)->position_1 = float4(clip_0, 0.0f, 1.0f);
    (&output_0)->pathPosition_1 = path_0;
    (&output_0)->clipDrawOrdinal_1 = (as_type<uint>(((float4(rec_0.transform0_0) ).w)));
    (&output_0)->primitiveRecordOrdinal_1 = primitiveSlot_0;
    PathBandVertexOutput_0 _S6 = output_0;

#line 59
    thread main_Result_0 _S7;

#line 59
    (&_S7)->position_0 = _S6.position_1;

#line 59
    (&_S7)->pathPosition_0 = _S6.pathPosition_1;

#line 59
    (&_S7)->clipDrawOrdinal_0 = _S6.clipDrawOrdinal_1;

#line 59
    (&_S7)->primitiveRecordOrdinal_0 = _S6.primitiveRecordOrdinal_1;

#line 59
    return _S7;
}

