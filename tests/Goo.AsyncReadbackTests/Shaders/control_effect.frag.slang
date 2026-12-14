#include "goo.slang"

float4 gooShader(float2 uv, float4 source, float4 backdrop)
{
    float4 control = gooParam(0);
    float dataScale = gooDataLength(0) >= 4 ? gooDataFloat(0, 0) : 1.0;
    float3 tinted = source.rgb * control.rgb * dataScale;
    float3 refracted = gooSampleBackdrop(uv, gooParam(1).xy).rgb * source.a;
    return float4(lerp(tinted, refracted, clamp(control.w, 0.0, 1.0)), source.a);
}
