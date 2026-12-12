#include "goo_effect.slang"

float4 gooEffect(float2 uv, float4 source, float4 backdrop)
{
    uint packed = gooDataWord(0u, 0u);
    float r = float(packed & 0xFFu) / 255.0;
    float g = float((packed >> 8u) & 0xFFu) / 255.0;
    float b = float((packed >> 16u) & 0xFFu) / 255.0;
    float4 tint = gooParameter(0u);
    float3 rgb = lerp(float3(r, g, b), tint.rgb, clamp(uv.x * 0.25, 0.0, 0.25));
    return float4(rgb, 1.0);
}
