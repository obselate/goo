#include <metal_stdlib>
#include <metal_math>
#include <metal_texture>
using namespace metal;

#line 33 "/work/Goo.Wasm/Shaders/Source/browser_text.vert.slang"
constant array<float2, int(6)> corners_0 = { float2(0.0f, 0.0f), float2(1.0f, 0.0f), float2(1.0f, 1.0f), float2(0.0f, 0.0f), float2(1.0f, 1.0f), float2(0.0f, 1.0f) };

#line 21
struct main_Result_0
{
    float4 position_0 [[position]];
    float2 texcoord_0 [[user(_SLANG_ATTR)]];
    uint glyphLoc_0 [[user(_SLANG_ATTR_1)]];
    uint2 clipChains_0 [[user(_SLANG_ATTR_2)]];
    float4 effectAndOrigin_0 [[user(_SLANG_ATTR_3)]];
    float4 foreground_0 [[user(_SLANG_ATTR_4)]];
};


#line 21
struct TextInstance_natural_0
{
    packed_float4 transform0_0;
    packed_float4 transform1_0;
    packed_float4 transform2_0;
    packed_float4 transform3_0;
    packed_float4 glyphBounds_0;
    packed_uint4 glyphInput_0;
    packed_float4 foreground_1;
    packed_float2 runOrigin_0;
    packed_float2 _pad_0;
};


#line 13
struct TextFrameConstants_0
{
    float4 viewport_0;
    float4 origin_0;
    uint4 scissor_0;
};


#line 13
struct KernelContext_0
{
    TextInstance_natural_0 device* instances_0;
    TextFrameConstants_0 constant* frameConstants_0;
};



struct TextVertex_0
{
    float4 position_1;
    float2 texcoord_1;
    [[flat]] uint glyphLoc_1;
    [[flat]] uint2 clipChains_1;
    [[flat]] float4 effectAndOrigin_1;
    [[flat]] float4 foreground_2;
};


#line 21
[[vertex]] main_Result_0 main_0(uint vertexIndex_0 [[vertex_id]], uint instanceIndex_0 [[instance_id]], TextInstance_natural_0 device* instances_1 [[buffer(0)]], TextFrameConstants_0 constant* frameConstants_1 [[buffer(1)]])
{

#line 21
    thread KernelContext_0 kernelContext_0;

#line 21
    (&kernelContext_0)->instances_0 = instances_1;

#line 21
    (&kernelContext_0)->frameConstants_0 = frameConstants_1;

#line 37
    TextInstance_natural_0 instance_0 = instances_1[instanceIndex_0];

    float2 normal_0 = corners_0[vertexIndex_0] * float2(2.0f)  - float2(1.0f) ;
    float2 n_0 = normalize(normal_0);

#line 40
    float4 _S1 = float4(instance_0.transform0_0) ;
    float2 axis0_0 = _S1.xy * frameConstants_1->viewport_0.zw;

#line 41
    float4 _S2 = float4(instance_0.transform1_0) ;
    float2 axis1_0 = _S2.xy * frameConstants_1->viewport_0.zw;
    float2 _S3 = (float4(instance_0.transform3_0) ).xy;

#line 43
    float2 _S4 = _S3 * frameConstants_1->viewport_0.zw - frameConstants_1->origin_0.xy;

#line 43
    bool _S5;
    if((_S1.y) == 0.0f)
    {

#line 44
        _S5 = (_S2.x) == 0.0f;

#line 44
    }
    else
    {

#line 44
        _S5 = false;

#line 44
    }

#line 44
    float2 origin_1;

#line 44
    if(_S5)
    {

#line 44
        float2 _S6 = float2(instance_0.runOrigin_0) ;

        float2 runOrigin_1 = _S6 * frameConstants_1->viewport_0.zw;

#line 46
        origin_1 = float2(round(runOrigin_1.x), floor(runOrigin_1.y + 0.5f)) + (_S3 - _S6) * frameConstants_1->viewport_0.zw - frameConstants_1->origin_0.xy;

#line 44
    }
    else
    {

#line 44
        origin_1 = _S4;

#line 44
    }

#line 44
    float4 _S7 = float4(instance_0.glyphBounds_0) ;

#line 52
    float2 position_2 = mix(_S7.xy, _S7.zw, corners_0[vertexIndex_0]) + normal_0 * float2((0.5f / max(length(axis0_0 * float2(n_0.x)  + axis1_0 * float2(n_0.y) ), 0.00009999999747379f))) ;
    float2 pixel_0 = axis0_0 * float2(position_2.x)  + axis1_0 * float2(position_2.y)  + (origin_1 + frameConstants_1->origin_0.zw);
    thread TextVertex_0 output_0;
    (&output_0)->position_1 = float4(pixel_0.x * 2.0f / frameConstants_1->viewport_0.x - 1.0f, 1.0f - pixel_0.y * 2.0f / frameConstants_1->viewport_0.y, 0.0f, 1.0f);

#line 60
    (&output_0)->texcoord_1 = position_2;

#line 60
    uint4 _S8 = uint4(instance_0.glyphInput_0) ;
    (&output_0)->glyphLoc_1 = _S8.x;
    (&output_0)->clipChains_1 = uint2(_S8.z, (&kernelContext_0)->frameConstants_0->scissor_0.x);
    (&output_0)->effectAndOrigin_1 = float4((as_type<float>((_S8.w))), (as_type<float>((_S8.y))), frameConstants_1->origin_0.xy);



    (&output_0)->foreground_2 = float4(instance_0.foreground_1) ;
    TextVertex_0 _S9 = output_0;

#line 68
    thread main_Result_0 _S10;

#line 68
    (&_S10)->position_0 = _S9.position_1;

#line 68
    (&_S10)->texcoord_0 = _S9.texcoord_1;

#line 68
    (&_S10)->glyphLoc_0 = _S9.glyphLoc_1;

#line 68
    (&_S10)->clipChains_0 = _S9.clipChains_1;

#line 68
    (&_S10)->effectAndOrigin_0 = _S9.effectAndOrigin_1;

#line 68
    (&_S10)->foreground_0 = _S9.foreground_2;

#line 68
    return _S10;
}

