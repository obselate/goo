#include "goo.slang"

float4 gooShader(float2 uv, float4 source, float4 backdrop)
{
    return gooSampleBackdrop(uv, gooParam(0).xy);
}
