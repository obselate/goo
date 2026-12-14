#include "goo.slang"

float4 gooShader(float2 uv, float4 source, float4 backdrop)
{
    float red = gooDataFloat(0, 0) * gooParam(0).x;
    float green = gooDataFloat(0, 1);
    return float4(red, green, 0.0, 1.0);
}
