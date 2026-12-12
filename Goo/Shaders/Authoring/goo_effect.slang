#ifndef GOO_EFFECT_SLANG
#define GOO_EFFECT_SLANG

struct GooPrimitiveRecord
{
    float4 rect;
    float4 params;
};

#ifndef GOO_SOURCE_INDEPENDENT
[[vk::binding(0, 0)]] Sampler2D gooSourceTexture;
[[vk::binding(0, 1)]] Sampler2D gooBackdropTexture;
#endif
[[vk::binding(0, 2)]] StructuredBuffer<uint> gooEffectDataBuffer;

#ifdef GOO_WEBGPU
[[vk::binding(1, 2)]] cbuffer GooEffectParameters
#else
[[vk::push_constant]] cbuffer GooEffectParameters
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

static const uint GooEffectDataSlotCount = 4u;
static GooPrimitiveRecord gooActivePrimitive;
static float gooActiveElapsedSeconds;
static uint gooActiveDataBaseWord;

GooPrimitiveRecord gooPrimitive()
{
    return gooActivePrimitive;
}

float4 gooParameter(uint slot)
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

float gooElapsedSeconds()
{
    return gooActiveElapsedSeconds;
}

uint gooDataByteLength(uint slot)
{
    if (slot >= GooEffectDataSlotCount)
    {
        return 0u;
    }
    return gooEffectDataBuffer[gooActiveDataBaseWord + slot * 2u + 1u];
}

uint gooDataWord(uint slot, uint wordIndex)
{
    uint byteLength = gooDataByteLength(slot);
    if (wordIndex >= (byteLength + 3u) / 4u)
    {
        return 0u;
    }
    uint relativeWord = gooEffectDataBuffer[gooActiveDataBaseWord + slot * 2u];
    return gooEffectDataBuffer[gooActiveDataBaseWord + relativeWord + wordIndex];
}

struct GooEffectInput
{
    [[vk::location(0)]] float2 uv;
    [[vk::location(1)]] nointerpolation float4 rect;
    [[vk::location(2)]] nointerpolation float4 params;
    [[vk::location(3)]] nointerpolation float4 state;
    float4 position : SV_Position;
};

struct GooEffectOutput
{
    [[vk::location(0)]] float4 color : SV_Target0;
};

float4 gooEffect(float2 uv, float4 source, float4 backdrop);

[shader("fragment")]
GooEffectOutput main(GooEffectInput input)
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
#ifdef GOO_WEBGPU
    float4 source = gooSourceTexture.SampleLevel(sourceUv, 0.0);
    float4 backdrop = gooBackdropTexture.SampleLevel(sourceUv, 0.0);
#else
    float4 source = gooSourceTexture.Sample(sourceUv);
    float4 backdrop = gooBackdropTexture.Sample(sourceUv);
#endif
#endif
    float4 color = gooEffect(input.uv, source, backdrop);
    float coverage = clamp(input.state.y, 0.0, 1.0);
    GooEffectOutput output;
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
