#define GOO_REPLACES_BACKDROP
#include "goo.slang"

float4 gooShader(float2 uv, float4 source, float4 backdrop)
{
    return lerp(backdrop, gooSampleSource(uv), gooParam(0).x);
}
