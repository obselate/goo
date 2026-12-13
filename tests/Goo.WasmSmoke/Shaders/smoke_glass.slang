#include "goo.slang"

float4 gooShader(float2 uv, float4 source, float4 backdrop)
{
    float4 tint = gooParam(0u);
    float3 swapped = float3(backdrop.b, backdrop.r, backdrop.g);
    float3 mixed = lerp(swapped, tint.rgb, 0.25) + source.rgb * 0.2;
    return float4(saturate(mixed), 1.0);
}
