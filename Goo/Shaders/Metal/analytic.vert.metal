#include <metal_stdlib>
#include <metal_math>
#include <metal_texture>
using namespace metal;

#line 20 "/work/Goo/Shaders/Vulkan/Source/analytic.vert.slang"
constant array<float2, int(4)> positions_0 = { float2(0.0f, 0.0f), float2(1.0f, 0.0f), float2(0.0f, 1.0f), float2(1.0f, 1.0f) };

#line 7
struct main_Result_0
{
    float4 position_0 [[position]];
    float2 uv_0 [[user(_SLANG_ATTR)]];
    uint clipDrawOrdinal_0 [[user(_SLANG_ATTR_2)]];
    uint primitiveRecordOrdinal_0 [[user(_SLANG_ATTR_3)]];
};


#line 7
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


#line 7
struct AnalyticVertexOutput_0
{
    float4 position_1;
    float2 uv_1;
    [[flat]] uint clipDrawOrdinal_1;
    [[flat]] uint primitiveRecordOrdinal_1;
};


#line 7
[[vertex]] main_Result_0 main_0(uint vertexIndex_0 [[vertex_id]], uint instanceIndex_0 [[instance_id]], GooPrimitiveRecord_natural_0 device* gooPrimitiveBuffer_0 [[buffer(0)]])
{

#line 26
    uint primitiveRecordOrdinal_2 = (vertexIndex_0 >> 2U) + instanceIndex_0;
    GooPrimitiveRecord_natural_0 primitive_0 = gooPrimitiveBuffer_0[primitiveRecordOrdinal_2];

#line 27
    float4 _S1 = float4(primitive_0.transform1_0) ;

#line 27
    float4 _S2 = float4(primitive_0.rect_0) ;

    float2 _S3 = _S2.zw;

#line 29
    float2 uvPadding_0 = float2(_S1.w)  / max(_S3, float2(0.00009999999747379f) );
    float2 expandedUv_0 = positions_0[vertexIndex_0 & 3U] * (float2(1.0f)  + uvPadding_0 * float2(2.0f) ) - uvPadding_0;

    float3 homogeneous_0 = float3(_S2.xy + expandedUv_0 * _S3, 1.0f);

#line 32
    float4 _S4 = float4(primitive_0.transform0_0) ;


    float _S5 = dot(_S1.xyz, homogeneous_0);

#line 33
    thread float2 position_2 = float2(dot(_S4.xyz, homogeneous_0), _S5);

#line 38
    position_2.y = - _S5;

#line 36
    thread AnalyticVertexOutput_0 output_0;



    (&output_0)->position_1 = float4(position_2, 0.0f, 1.0f);


    (&output_0)->uv_1 = expandedUv_0;
    (&output_0)->clipDrawOrdinal_1 = (as_type<uint>((_S4.w)));
    (&output_0)->primitiveRecordOrdinal_1 = primitiveRecordOrdinal_2;

#line 45
    thread main_Result_0 _S6;

#line 45
    (&_S6)->position_0 = output_0.position_1;

#line 45
    (&_S6)->uv_0 = output_0.uv_1;

#line 45
    (&_S6)->clipDrawOrdinal_0 = output_0.clipDrawOrdinal_1;

#line 45
    (&_S6)->primitiveRecordOrdinal_0 = output_0.primitiveRecordOrdinal_1;

#line 45
    return _S6;
}

