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
    vec2 emsPerPixel = fwidth(v_texcoord);
    vec2 pixelsPerEm = 1.0 / emsPerPixel;
    vec2 dx = dFdx(v_texcoord) * 0.25;
    vec2 dy = dFdy(v_texcoord) * 0.25;
    float clipCoverage = gooClipCoverage();
    if (clipCoverage <= 0.0)
    {
        outColor = vec4(0.0);
        return;
    }
    bool discarded = false;
    float coverage = gooEvaluateSlugGlyph(
        v_texcoord, emsPerPixel, pixelsPerEm, dx, dy, v_glyphLoc, discarded);
    if (discarded || coverage <= 0.0)
    {
        outColor = vec4(0.0);
        return;
    }
    float alpha = clamp(v_foreground.a, 0.0, 1.0);
    vec3 foreground = alpha > 0.0 ? clamp(v_foreground.rgb / alpha, 0.0, 1.0) : vec3(0.0);
    float adjusted = gooTextContrast(clamp(coverage, 0.0, 1.0), foreground) * clipCoverage;
    outColor = v_foreground * adjusted;
}
