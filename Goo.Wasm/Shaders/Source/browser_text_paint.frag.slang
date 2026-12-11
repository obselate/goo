#include "slang_compat.slang"
#include "batched_scissor.slang"

#define vec2 float2
#define vec3 float3
#define vec4 float4
#define ivec2 int2
#define ivec4 int4
#define floatBitsToUint asuint
#define mix lerp
#define uniform [[vk::binding(0, 0)]]
#define isamplerBuffer Texture2D<int4>
#define HB_GPU_NO_MSAA
int4 texelFetch(Texture2D<int4> atlas, int offset)
{
    return atlas.Load(int3(offset % 1024, offset / 1024, 0));
}
bool2 lessThan(float2 a, float2 b) { return a < b; }
bool2 greaterThan(float2 a, float2 b) { return a > b; }
float atan(float y, float x) { return atan2(y, x); }
#include "../../../tools/Goo.ShaderGen/Vendored/HarfBuzz-14.3.1/src/hb-gpu-fragment.glsl"
#include "../../../tools/Goo.ShaderGen/Vendored/HarfBuzz-14.3.1/src/hb-gpu-paint-fragment.glsl"

[shader("fragment")]
float4 main(
    [[vk::location(0)]] float2 texcoord,
    [[vk::location(1)]] nointerpolation uint glyphLoc,
    [[vk::location(2)]] nointerpolation uint2 clipChains,
    [[vk::location(3)]] nointerpolation float4 effectAndOrigin,
    [[vk::location(4)]] nointerpolation float4 foreground,
    float4 fragPos : SV_Position) : SV_Target
{
    float coverage;
    float4 color = hb_gpu_paint(texcoord, glyphLoc, foreground, coverage);
    float clipCoverage = 1.0;
    if (clipChains.x != 0u)
    {
        clipCoverage *= gooScissorChainCoverage(clipChains.x, fragPos.xy);
    }
    if (clipCoverage > 0.0 && clipChains.y != 0u)
    {
        clipCoverage *= gooScissorChainCoverage(clipChains.y, fragPos.xy);
    }
    return color * clipCoverage;
}
