#ifndef GOO_SLANG
#define GOO_SLANG

struct GooPrimitiveRecord
{
    float4 rect;
    float4 params;
};

#ifndef GOO_SOURCE_INDEPENDENT
[[vk::binding(0, 0)]] Sampler2D gooSourceTexture;
[[vk::binding(0, 1)]] Sampler2D gooBackdropTexture;
#endif
[[vk::binding(0, 2)]] StructuredBuffer<uint> gooShaderDataBuffer;

#if defined(GOO_WEBGPU) || defined(GOO_METAL)
[[vk::binding(1, 2)]] cbuffer GooShaderParameters
#else
[[vk::push_constant]] cbuffer GooShaderParameters
#endif
{
    float4 gooParameter0;
    float4 gooParameter1;
    float4 gooParameter2;
    float4 gooParameter3;
    float4 gooParameter4;
    float4 gooParameter5;
    float4 gooParameter6;
    float4 gooParameter7;
};

static const uint GooShaderDataSlotCount = 4u;
static GooPrimitiveRecord gooActivePrimitive;
static float gooActiveElapsedSeconds;
static uint gooActiveDataBaseWord;

GooPrimitiveRecord gooPrimitive()
{
    return gooActivePrimitive;
}

float2 gooSize()
{
    return max(gooActivePrimitive.rect.zw, float2(1.0, 1.0));
}

float gooTime()
{
    return gooActiveElapsedSeconds;
}

float4 gooParam(uint slot)
{
    switch (slot)
    {
        case 0: return gooParameter0;
        case 1: return gooParameter1;
        case 2: return gooParameter2;
        case 3: return gooParameter3;
        case 4: return gooParameter4;
        case 5: return gooParameter5;
        case 6: return gooParameter6;
        default: return gooParameter7;
    }
}

float4 gooSampleSource(float2 uv, float2 pixelOffset = float2(0.0, 0.0))
{
#ifdef GOO_SOURCE_INDEPENDENT
    return float4(0.0, 0.0, 0.0, 0.0);
#else
    uint width;
    uint height;
    gooSourceTexture.GetDimensions(width, height);
    float2 texel = 1.0 / float2(max(width, 1u), max(height, 1u));
    float2 mapped = gooActivePrimitive.params.xy + uv * gooActivePrimitive.params.zw + pixelOffset * texel;
    return gooSourceTexture.SampleLevel(clamp(mapped, 0.5 * texel, 1.0 - 0.5 * texel), 0.0);
#endif
}

float4 gooSampleBackdrop(float2 uv, float2 pixelOffset = float2(0.0, 0.0))
{
#ifdef GOO_SOURCE_INDEPENDENT
    return float4(0.0, 0.0, 0.0, 0.0);
#else
    uint width;
    uint height;
    gooBackdropTexture.GetDimensions(width, height);
    float2 texel = 1.0 / float2(max(width, 1u), max(height, 1u));
    float2 mapped = gooActivePrimitive.params.xy + uv * gooActivePrimitive.params.zw + pixelOffset * texel;
    return gooBackdropTexture.SampleLevel(clamp(mapped, 0.5 * texel, 1.0 - 0.5 * texel), 0.0);
#endif
}

uint gooDataLength(uint slot)
{
    if (slot >= GooShaderDataSlotCount)
    {
        return 0u;
    }
    return gooShaderDataBuffer[gooActiveDataBaseWord + slot * 2u + 1u];
}

uint gooDataWord(uint slot, uint wordIndex)
{
    uint byteLength = gooDataLength(slot);
    if (wordIndex >= (byteLength + 3u) / 4u)
    {
        return 0u;
    }
    uint relativeWord = gooShaderDataBuffer[gooActiveDataBaseWord + slot * 2u];
    return gooShaderDataBuffer[gooActiveDataBaseWord + relativeWord + wordIndex];
}

float gooDataFloat(uint slot, uint floatIndex)
{
    return asfloat(gooDataWord(slot, floatIndex));
}

float4 gooDataFloat4(uint slot, uint vec4Index)
{
    uint baseWord = vec4Index * 4u;
    return float4(
        asfloat(gooDataWord(slot, baseWord)),
        asfloat(gooDataWord(slot, baseWord + 1u)),
        asfloat(gooDataWord(slot, baseWord + 2u)),
        asfloat(gooDataWord(slot, baseWord + 3u)));
}

struct GooShaderInput
{
    [[vk::location(0)]] float2 uv;
    [[vk::location(1)]] nointerpolation float4 rect;
    [[vk::location(2)]] nointerpolation float4 params;
    [[vk::location(3)]] nointerpolation float4 state;
    float4 position : SV_Position;
};

struct GooShaderOutput
{
    [[vk::location(0)]] float4 color : SV_Target0;
};

float4 gooShader(float2 uv, float4 source, float4 backdrop);

[shader("fragment")]
GooShaderOutput main(GooShaderInput input)
{
    gooActivePrimitive.rect = input.rect;
    gooActivePrimitive.params = input.params;
    gooActiveElapsedSeconds = input.state.x;
    gooActiveDataBaseWord = asuint(input.state.z);
#ifdef GOO_SOURCE_INDEPENDENT
    float4 source = float4(0.0, 0.0, 0.0, 0.0);
    float4 backdrop = source;
#else
    float2 sourceUv = input.params.xy + input.uv * input.params.zw;
    float4 source = gooSourceTexture.SampleLevel(sourceUv, 0.0);
    float4 backdrop = gooBackdropTexture.SampleLevel(sourceUv, 0.0);
#endif
    float4 color = gooShader(input.uv, source, backdrop);
    float coverage = clamp(input.state.y, 0.0, 1.0);
    GooShaderOutput output;
#ifdef GOO_REPLACES_BACKDROP
    if (coverage <= 0.0)
    {
        discard;
    }
    output.color = lerp(backdrop, color, coverage);
#else
    output.color = color * coverage;
#endif
    return output;
}

#endif
