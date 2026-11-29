layout(location = 0) in vec2 v_texcoord;
layout(location = 1) flat in uint v_glyphLoc;
layout(location = 4) flat in vec4 v_foreground;
layout(location = 0) out vec4 outColor;

float gooTextContrast(float coverage, vec3 foreground)
{
    const vec4 gammaRatios = vec4(0.14805442, -0.89459451, 1.47590801, -0.32466824);
    float brightness = dot(foreground, vec3(0.30, 0.59, 0.11));
    float contrast = clamp(4.0 * (0.75 - brightness), 0.0, 1.0);
    float alpha = coverage * (contrast + 1.0) / (coverage * contrast + 1.0);
    float correction = (gammaRatios.x * brightness + gammaRatios.y) * alpha + gammaRatios.z * brightness + gammaRatios.w;
    return alpha + alpha * (1.0 - alpha) * correction;
}

void main()
{
    vec2 pixelsPerEm = 1.0 / fwidth(v_texcoord);
    vec2 dx = dFdx(v_texcoord) * 0.25;
    vec2 dy = dFdy(v_texcoord) * 0.25;
    float clipCoverage = gooClipCoverage();
    if (clipCoverage <= 0.0)
    {
        discard;
    }
    vec4 ext = vec4(hb_gpu_fetch(int(v_glyphLoc))) * HB_GPU_INV_UNITS;
    vec2 pad = abs(dx) + abs(dy) + 0.5 / max(pixelsPerEm, vec2(0.0001));
    if (v_texcoord.x + pad.x < ext.x || v_texcoord.x - pad.x > ext.z
        || v_texcoord.y + pad.y < ext.y || v_texcoord.y - pad.y > ext.w)
    {
        discard;
    }
    vec2 subpixelScale = pixelsPerEm * 2.0;
    const vec2 offsets[4] = vec2[4](
        vec2(-1.0, -1.0),
        vec2( 1.0, -1.0),
        vec2(-1.0,  1.0),
        vec2( 1.0,  1.0));
    float coverage = 0.0;
    for (int sampleIndex = 0; sampleIndex < 4; sampleIndex++)
    {
        coverage += _hb_gpu_slug_single(
            v_texcoord + offsets[sampleIndex].x * dx + offsets[sampleIndex].y * dy,
            subpixelScale,
            v_glyphLoc);
    }
    coverage *= 0.25;
    if (coverage <= 0.0)
    {
        discard;
    }
    float alpha = clamp(v_foreground.a, 0.0, 1.0);
    vec3 foreground = alpha > 0.0 ? clamp(v_foreground.rgb / alpha, 0.0, 1.0) : vec3(0.0);
    float adjusted = gooTextContrast(clamp(coverage, 0.0, 1.0), foreground) * clipCoverage;
    outColor = v_foreground * adjusted;
}
