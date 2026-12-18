#include "slang_compat.slang"

[[vk::binding(0, 0)]] Sampler2D sourceMip;
#ifdef GOO_METAL
[[vk::binding(0, 1)]] WTexture2D<float4> destinationMip;
#else
[[vk::binding(0, 1)]] [[vk::image_format("rgba8")]] RWTexture2D<float4> destinationMip;
#endif

struct BackdropMipPushConstants
{
    uint2 dstSize;
    float2 invSrcSize;
    float2 srcMaxUv;
};
[[vk::push_constant]] ConstantBuffer<BackdropMipPushConstants> pc;

[shader("compute")]
[numthreads(8, 8, 1)]
void main(uint3 tid : SV_DispatchThreadID)
{
    if (tid.x >= pc.dstSize.x || tid.y >= pc.dstSize.y)
    {
        return;
    }
    float2 uv = (float2(tid.xy) + 0.5) / float2(pc.dstSize);
    float2 edge = 0.5 * pc.invSrcSize;
    float2 offset = 0.75 * pc.invSrcSize;
    float4 s0 = sourceMip.SampleLevel(clamp(uv + float2(-offset.x, -offset.y), edge, pc.srcMaxUv), 0.0);
    float4 s1 = sourceMip.SampleLevel(clamp(uv + float2(offset.x, -offset.y), edge, pc.srcMaxUv), 0.0);
    float4 s2 = sourceMip.SampleLevel(clamp(uv + float2(-offset.x, offset.y), edge, pc.srcMaxUv), 0.0);
    float4 s3 = sourceMip.SampleLevel(clamp(uv + float2(offset.x, offset.y), edge, pc.srcMaxUv), 0.0);
#ifdef GOO_METAL
    destinationMip.Store(tid.xy, (s0 + s1 + s2 + s3) * 0.25);
#else
    destinationMip[tid.xy] = (s0 + s1 + s2 + s3) * 0.25;
#endif
}
