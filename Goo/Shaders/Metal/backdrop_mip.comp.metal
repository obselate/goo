#include <metal_stdlib>
#include <metal_math>
#include <metal_texture>
using namespace metal;

#line 10 "/work/Goo/Shaders/Vulkan/Source/backdrop_mip.comp.slang"
struct BackdropMipPushConstants_0
{
    uint2 dstSize_0;
    float2 invSrcSize_0;
    float2 srcMaxUv_0;
};


#line 5243 "hlsl.meta.slang"
struct KernelContext_0
{
    BackdropMipPushConstants_0 constant* pc_0;
    texture2d<float, access::sample> sourceMip_texture_0;
    sampler sourceMip_sampler_0;
    texture2d<float, access::write> destinationMip_0;
};


#line 20 "/work/Goo/Shaders/Vulkan/Source/backdrop_mip.comp.slang"
[[kernel]] void main_0(uint3 tid_0 [[thread_position_in_grid]], BackdropMipPushConstants_0 constant* pc_1 [[buffer(0)]], texture2d<float, access::sample> sourceMip_texture_1 [[texture(0)]], sampler sourceMip_sampler_1 [[sampler(0)]], texture2d<float, access::write> destinationMip_1 [[texture(1)]])
{

#line 20
    thread KernelContext_0 kernelContext_0;

#line 20
    (&kernelContext_0)->pc_0 = pc_1;

#line 20
    (&kernelContext_0)->sourceMip_texture_0 = sourceMip_texture_1;

#line 20
    (&kernelContext_0)->sourceMip_sampler_0 = sourceMip_sampler_1;

#line 20
    (&kernelContext_0)->destinationMip_0 = destinationMip_1;

#line 20
    bool _S1;

    if((tid_0.x) >= (pc_1->dstSize_0.x))
    {

#line 22
        _S1 = true;

#line 22
    }
    else
    {

#line 22
        _S1 = (tid_0.y) >= (pc_1->dstSize_0.y);

#line 22
    }

#line 22
    if(_S1)
    {
        return;
    }
    uint2 _S2 = tid_0.xy;

#line 26
    float2 _S3 = float2(0.5f) ;

#line 26
    float2 uv_0 = (float2(_S2) + _S3) / float2(pc_1->dstSize_0);
    float2 edge_0 = _S3 * (&kernelContext_0)->pc_0->invSrcSize_0;
    float2 offset_0 = float2(0.75f)  * (&kernelContext_0)->pc_0->invSrcSize_0;
    float _S4 = offset_0.x;

#line 29
    float _S5 = - _S4;

#line 29
    float _S6 = offset_0.y;

#line 29
    float _S7 = - _S6;

#line 34
    (&kernelContext_0)->destinationMip_0.write(((((&kernelContext_0)->sourceMip_texture_0).sample(((&kernelContext_0)->sourceMip_sampler_0), (clamp(uv_0 + float2(_S5, _S7), edge_0, (&kernelContext_0)->pc_0->srcMaxUv_0)), level((0.0f)))) + (((&kernelContext_0)->sourceMip_texture_0).sample(((&kernelContext_0)->sourceMip_sampler_0), (clamp(uv_0 + float2(_S4, _S7), edge_0, (&kernelContext_0)->pc_0->srcMaxUv_0)), level((0.0f)))) + (((&kernelContext_0)->sourceMip_texture_0).sample(((&kernelContext_0)->sourceMip_sampler_0), (clamp(uv_0 + float2(_S5, _S6), edge_0, (&kernelContext_0)->pc_0->srcMaxUv_0)), level((0.0f)))) + (((&kernelContext_0)->sourceMip_texture_0).sample(((&kernelContext_0)->sourceMip_sampler_0), (clamp(uv_0 + float2(_S4, _S6), edge_0, (&kernelContext_0)->pc_0->srcMaxUv_0)), level((0.0f))))) * float4(0.25f) ,_S2);



    return;
}

