#ifndef GOO_EFFECT_GLSL
#define GOO_EFFECT_GLSL

struct GooPrimitiveRecord
{
    vec4 rect;
    vec4 params;
};

#ifndef GOO_SOURCE_INDEPENDENT
layout(set = 0, binding = 0) uniform sampler2D gooSourceTexture;
layout(set = 1, binding = 0) uniform sampler2D gooBackdropTexture;
#endif

layout(set = 2, binding = 0, std430) readonly buffer GooEffectDataBuffer
{
    uint words[];
} gooEffectDataBuffer;

#ifdef GOO_WEBGPU
layout(set = 2, binding = 1, std140) uniform GooEffectParameters
#else
layout(push_constant) uniform GooEffectParameters
#endif
{
    vec4 values[8];
} gooParameters;

layout(location = 0) in vec2 gooUv;
layout(location = 1) flat in vec4 gooRect;
layout(location = 2) flat in vec4 gooParams;
layout(location = 3) flat in vec4 gooState;
layout(location = 0) out vec4 gooOutputColor;

const uint GooEffectDataSlotCount = 4u;
GooPrimitiveRecord gooActivePrimitive;
float gooActiveElapsedSeconds;
uint gooActiveDataBaseWord;

GooPrimitiveRecord gooPrimitive()
{
    return gooActivePrimitive;
}

vec4 gooParameter(uint slot)
{
    return gooParameters.values[min(slot, 7u)];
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
    return gooEffectDataBuffer.words[gooActiveDataBaseWord + slot * 2u + 1u];
}

uint gooDataWord(uint slot, uint wordIndex)
{
    uint byteLength = gooDataByteLength(slot);
    if (wordIndex >= (byteLength + 3u) / 4u)
    {
        return 0u;
    }
    uint relativeWord = gooEffectDataBuffer.words[gooActiveDataBaseWord + slot * 2u];
    return gooEffectDataBuffer.words[gooActiveDataBaseWord + relativeWord + wordIndex];
}

vec4 gooEffect(vec2 uv, vec4 source, vec4 backdrop);

void main()
{
    gooActivePrimitive.rect = gooRect;
    gooActivePrimitive.params = gooParams;
    gooActiveElapsedSeconds = gooState.x;
    gooActiveDataBaseWord = floatBitsToUint(gooState.z);
#ifdef GOO_SOURCE_INDEPENDENT
    vec4 source = vec4(0.0);
    vec4 backdrop = vec4(0.0);
#else
    vec2 sourceUv = gooParams.xy + gooUv * gooParams.zw;
#ifdef GOO_WEBGPU
    vec4 source = textureLod(gooSourceTexture, sourceUv, 0.0);
    vec4 backdrop = textureLod(gooBackdropTexture, sourceUv, 0.0);
#else
    vec4 source = texture(gooSourceTexture, sourceUv);
    vec4 backdrop = texture(gooBackdropTexture, sourceUv);
#endif
#endif
    vec4 color = gooEffect(gooUv, source, backdrop);
    float coverage = clamp(gooState.y, 0.0, 1.0);
#ifdef GOO_REPLACES_BACKDROP
    if (coverage <= 0.0)
    {
        discard;
    }
    gooOutputColor = mix(backdrop, color, coverage);
#else
    gooOutputColor = color * coverage;
#endif
}

#endif
