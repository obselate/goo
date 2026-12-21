#include <metal_stdlib>
#include <metal_math>
#include <metal_texture>
using namespace metal;

#line 17 "/work/Goo/Shaders/Vulkan/Source/batched_ui.vert.slang"
constant array<float2, int(4)> positions_0 = { float2(0.0f, 0.0f), float2(1.0f, 0.0f), float2(0.0f, 1.0f), float2(1.0f, 1.0f) };

#line 3
struct main_Result_0
{
    float4 position_0 [[position]];
    float2 uv_0 [[user(_SLANG_ATTR)]];
    float2 scrollDither_0 [[user(_SLANG_ATTR_1)]];
    uint scissorChainId_0 [[user(_SLANG_ATTR_2)]];
    uint primitiveRecordOrdinal_0 [[user(_SLANG_ATTR_3)]];
};


#line 24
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


#line 24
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


#line 3 "/work/Goo/Shaders/Vulkan/Source/batched_ui.vert.slang"
struct BatchedUiVertexOutput_0
{
    float4 position_1;
    float2 uv_1;
    [[flat]] float2 scrollDither_1;
    [[flat]] uint scissorChainId_1;
    [[flat]] uint primitiveRecordOrdinal_1;
};


#line 3
[[vertex]] main_Result_0 main_0(uint vertexIndex_0 [[vertex_id]], uint instanceIndex_0 [[instance_id]], uint device* gooPrimitiveOrderBuffer_1 [[buffer(2)]], GooPrimitiveRecord_natural_0 device* gooPrimitiveBuffer_1 [[buffer(0)]], GooTransformRecord_natural_0 device* gooTransformBuffer_1 [[buffer(1)]], BatchedPrimitivePassConstants_0 constant* gooPassConstants_1 [[buffer(3)]])
{

#line 3
    thread KernelContext_0 kernelContext_0;

#line 3
    (&kernelContext_0)->gooPrimitiveOrderBuffer_0 = gooPrimitiveOrderBuffer_1;

#line 3
    (&kernelContext_0)->gooPrimitiveBuffer_0 = gooPrimitiveBuffer_1;

#line 3
    (&kernelContext_0)->gooTransformBuffer_0 = gooTransformBuffer_1;

#line 3
    (&kernelContext_0)->gooPassConstants_0 = gooPassConstants_1;

#line 24
    uint primitiveSlot_0 = gooPrimitiveOrderBuffer_1[(vertexIndex_0 >> 2U) + instanceIndex_0];
    GooPrimitiveRecord_natural_0 primitive_0 = gooPrimitiveBuffer_1[primitiveSlot_0];

#line 25
    float4 _S1 = float4(primitive_0.rect_0) ;
    GooTransformRecord_natural_0 tr_0 = gooTransformBuffer_1[(as_type<uint>((_S1.x)))];
    uint quadVertex_0 = vertexIndex_0 & 3U;

#line 27
    float4 _S2 = float4(primitive_0.transform1_0) ;
    uint header_0 = (as_type<uint>((_S2.w)));

#line 28
    bool _S3;


    if(((header_0 >> 1U) & 7U) == 2U)
    {

#line 31
        _S3 = ((uint4(primitive_0.packedColorsExtra_0) ).w) == 0U;

#line 31
    }
    else
    {

#line 31
        _S3 = false;

#line 31
    }

#line 31
    if(_S3)
    {

#line 31
        float4 _S4 = float4(primitive_0.params_0) ;

#line 31
        _S3 = (_S4.z) > (_S4.x);

#line 31
    }
    else
    {

#line 31
        _S3 = false;

#line 31
    }

#line 31
    float2 expandedUv_0;

#line 31
    if(_S3)
    {

#line 31
        float4 _S5 = float4(primitive_0.params_0) ;

#line 31
        expandedUv_0 = mix(_S5.xy, _S5.zw, positions_0[quadVertex_0]);

#line 31
    }
    else
    {

#line 60
        float2 uvPadding_0 = float2(float(header_0 & 1U))  / max(_S1.zw, float2(0.00009999999747379f) );

#line 60
        expandedUv_0 = positions_0[quadVertex_0] * (float2(1.0f)  + uvPadding_0 * float2(2.0f) ) - uvPadding_0;

#line 31
    }

#line 64
    float3 homogeneous_0 = float3(expandedUv_0 * _S1.zw, 1.0f);

#line 64
    float4 _S6 = float4(primitive_0.transform0_0) ;



    float3 contentH_0 = float3(float2(dot(_S6.xyz, homogeneous_0), dot(_S2.xyz, homogeneous_0)), 1.0f);

#line 68
    float4 _S7 = float4(tr_0.row0_0) ;

#line 68
    float4 _S8 = float4(tr_0.row1_0) ;



    float2 _S9 = (float2(dot(_S7.xyz, contentH_0), dot(_S8.xyz, contentH_0)) - (&kernelContext_0)->gooPassConstants_0->targetTransform_0.xy) * (&kernelContext_0)->gooPassConstants_0->targetTransform_0.zw - float2(1.0f) ;

#line 72
    thread float2 position_2 = _S9;

    position_2.y = - _S9.y;



    thread BatchedUiVertexOutput_0 output_0;
    (&output_0)->position_1 = float4(position_2, 0.0f, 1.0f);
    (&output_0)->uv_1 = expandedUv_0;
    (&output_0)->scrollDither_1 = float2(_S7.w, _S8.w) + (&kernelContext_0)->gooPassConstants_0->ditherOffset_0.xy;
    (&output_0)->scissorChainId_1 = (as_type<uint>((_S6.w)));
    (&output_0)->primitiveRecordOrdinal_1 = primitiveSlot_0;
    BatchedUiVertexOutput_0 _S10 = output_0;

#line 84
    thread main_Result_0 _S11;

#line 84
    (&_S11)->position_0 = _S10.position_1;

#line 84
    (&_S11)->uv_0 = _S10.uv_1;

#line 84
    (&_S11)->scrollDither_0 = _S10.scrollDither_1;

#line 84
    (&_S11)->scissorChainId_0 = _S10.scissorChainId_1;

#line 84
    (&_S11)->primitiveRecordOrdinal_0 = _S10.primitiveRecordOrdinal_1;

#line 84
    return _S11;
}

