#include <metal_stdlib>
#include <metal_math>
#include <metal_texture>
using namespace metal;

#line 32 "/work/Goo/Shaders/Vulkan/Source/shader_effect.vert.slang"
constant array<float2, int(4)> positions_0 = { float2(0.0f, 0.0f), float2(1.0f, 0.0f), float2(0.0f, 1.0f), float2(1.0f, 1.0f) };

#line 17
struct main_Result_0
{
    float4 position_0 [[position]];
    float2 uv_0 [[user(_SLANG_ATTR)]];
    float4 rect_0 [[user(_SLANG_ATTR_1)]];
    float4 params_0 [[user(_SLANG_ATTR_2)]];
    float4 state_0 [[user(_SLANG_ATTR_3)]];
};


#line 17
struct GooPrimitiveRecord_natural_0
{
    packed_float4 rect_1;
    packed_float4 transform0_0;
    packed_float4 transform1_0;
    packed_float4 radii_0;
    packed_float4 params_1;
    packed_float4 stopPositions_0;
    packed_uint4 packedColors_0;
    packed_uint4 packedColorsExtra_0;
};


#line 17
struct ShaderEffectVertexOutput_0
{
    float4 position_1;
    float2 uv_1;
    [[flat]] float4 rect_2;
    [[flat]] float4 params_2;
    [[flat]] float4 state_1;
};


#line 3
[[vertex]] main_Result_0 main_0(uint vertexIndex_0 [[vertex_id]], uint instanceIndex_0 [[instance_id]], GooPrimitiveRecord_natural_0 device* gooPrimitiveBuffer_0 [[buffer(0)]])
{

#line 39
    GooPrimitiveRecord_natural_0 primitive_0 = gooPrimitiveBuffer_0[(vertexIndex_0 >> 2U) + instanceIndex_0];

#line 39
    float4 _S1 = float4(primitive_0.transform1_0) ;

#line 39
    float4 _S2 = float4(primitive_0.rect_1) ;

    float2 _S3 = _S2.zw;

#line 41
    float2 uvPadding_0 = float2(_S1.w)  / max(_S3, float2(0.00009999999747379f) );
    float2 expandedUv_0 = positions_0[vertexIndex_0 & 3U] * (float2(1.0f)  + uvPadding_0 * float2(2.0f) ) - uvPadding_0;

    float3 homogeneous_0 = float3(_S2.xy + expandedUv_0 * _S3, 1.0f);


    float _S4 = dot(_S1.xyz, homogeneous_0);

#line 45
    thread float2 position_2 = float2(dot((float4(primitive_0.transform0_0) ).xyz, homogeneous_0), _S4);

#line 50
    position_2.y = - _S4;

#line 48
    thread ShaderEffectVertexOutput_0 output_0;



    (&output_0)->position_1 = float4(position_2, 0.0f, 1.0f);

#line 52
    float4 _S5 = float4(primitive_0.stopPositions_0) ;

#line 52
    float4 _S6 = float4(primitive_0.radii_0) ;


    (&output_0)->uv_1 = _S5.yz + expandedUv_0 * float2(_S5.w, _S6.y);
    (&output_0)->rect_2 = _S2;
    (&output_0)->params_2 = float4(primitive_0.params_1) ;
    (&output_0)->state_1 = float4(_S5.x, _S6.x, (as_type<float>(((uint4(primitive_0.packedColorsExtra_0) ).w))), 0.0f);

#line 58
    thread main_Result_0 _S7;

#line 58
    (&_S7)->position_0 = output_0.position_1;

#line 58
    (&_S7)->uv_0 = output_0.uv_1;

#line 58
    (&_S7)->rect_0 = output_0.rect_2;

#line 58
    (&_S7)->params_0 = output_0.params_2;

#line 58
    (&_S7)->state_0 = output_0.state_1;

#line 58
    return _S7;
}

