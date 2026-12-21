float normalizedShadowRadiusScale(float2 size, float4 cornerRadii)
{
    float width = max(size.x, 0.0);
    float height = max(size.y, 0.0);
    float sx = max(cornerRadii.x + cornerRadii.y, cornerRadii.w + cornerRadii.z);
    float sy = max(cornerRadii.x + cornerRadii.w, cornerRadii.y + cornerRadii.z);
    float scale = min(
        sx > width && sx > 0.0 ? width / sx : 1.0,
        sy > height && sy > 0.0 ? height / sy : 1.0);
    return clamp(scale, 0.0, 1.0);
}

float shadowRoundedDistance(float2 point, float2 size, float4 cornerRadii)
{
    float2 centered = point - size * 0.5;
    bool left = centered.x < 0.0;
    bool top = centered.y < 0.0;
    float4 normalizedRadii = cornerRadii * normalizedShadowRadiusScale(size, cornerRadii);
    float radius = top ? (left ? normalizedRadii.x : normalizedRadii.y)
        : (left ? normalizedRadii.w : normalizedRadii.z);
    radius = clamp(radius, 0.0, min(size.x, size.y) * 0.5);
    float2 q = abs(centered) - size * 0.5 + float2(radius);
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
}

float shadowCanonicalEdge(float2 point, float2 size, float4 radii, float distance, float2 pointDx, float2 pointDy)
{
    int2 parity = int2(floor(gooFragmentPosition.xy + gooScrollDither)) & int2(1);
    float2 direction = 1.0 - 2.0 * float2(parity);
    float2 gradient = float2(
        (shadowRoundedDistance(point + pointDx * direction.x, size, radii) - distance) * direction.x,
        (shadowRoundedDistance(point + pointDy * direction.y, size, radii) - distance) * direction.y);
    return max(abs(gradient.x) + abs(gradient.y), min(length(pointDx), length(pointDy)));
}

float shadowGaussianCoverageInv(float distance, float invBlurSqrt2)
{
    float x = distance * invBlurSqrt2;
    if (x >= 3.2) return 0.0;
    if (x <= -3.2) return 1.0;
    float absoluteX = abs(x);
    float t = 1.0 / (1.0 + 0.3275911 * absoluteX);
    float polynomial = t * (0.254829592 + t * (-0.284496736
        + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
    float erfAbsoluteX = 1.0 - polynomial * exp(-absoluteX * absoluteX);
    float erfX = x < 0.0 ? -erfAbsoluteX : erfAbsoluteX;
    return 0.5 * (1.0 - erfX);
}

float shadowBlurredRowCoverage(float2 centered, float2 halfSize, float4 radii, float invBlurSqrt2)
{
    float2 corner = centered.y < 0.0 ? radii.xy : radii.wz;
    float2 delta = min(halfSize.y - corner - abs(centered.y), 0.0);
    float2 extent = halfSize.x - corner + sqrt(max(corner * corner - delta * delta, 0.0));
    return shadowGaussianCoverageInv(centered.x - extent.y, invBlurSqrt2)
        - shadowGaussianCoverageInv(centered.x + extent.x, invBlurSqrt2);
}

float shadowBlurredRoundedCoverage(float2 point, float2 size, float4 cornerRadii, float distance, float blur)
{
    float sigma = blur * 0.5;
    if (distance >= 2.9 * sigma) return 0.0;
    if (distance <= -3.6 * sigma) return 1.0;
    float invBlurSqrt2 = 1.41421356237 / blur;
    float2 halfSize = size * 0.5;
    float4 radii = min(cornerRadii * normalizedShadowRadiusScale(size, cornerRadii), min(halfSize.x, halfSize.y));
    float2 centered = point - halfSize;
    float rectangleRow = shadowGaussianCoverageInv(centered.x - halfSize.x, invBlurSqrt2)
        - shadowGaussianCoverageInv(centered.x + halfSize.x, invBlurSqrt2);
    float coverage = rectangleRow
        * (shadowGaussianCoverageInv(centered.y - halfSize.y, invBlurSqrt2)
            - shadowGaussianCoverageInv(centered.y + halfSize.y, invBlurSqrt2));
    float2 bands = float2(max(radii.x, radii.y), max(radii.z, radii.w));
    float maxBand = max(bands.x, bands.y);
    if (maxBand <= 0.0
        || abs(centered.x) + 3.0 * sigma < halfSize.x - maxBand
        || abs(centered.y) + 3.0 * sigma < halfSize.y - maxBand) return coverage;
    [loop]
    for (int band = 0; band < 2; band++)
    {
        float side = band == 0 ? -1.0 : 1.0;
        float pointDepth = halfSize.y - side * centered.y;
        float lowRoot = sqrt(clamp(pointDepth - 3.0 * sigma, 0.0, bands[band]));
        float highRoot = sqrt(clamp(pointDepth + 3.0 * sigma, 0.0, bands[band]));
        if (highRoot <= lowRoot) continue;
        int count = int(clamp(ceil((highRoot - lowRoot) * sqrt(2.0 * bands[band]) / sigma), 2.0, 8.0));
        float step = (highRoot - lowRoot) / float(count);
        float previous = shadowGaussianCoverageInv(lowRoot * lowRoot - pointDepth, invBlurSqrt2);
        [loop]
        for (int index = 0; index < count; index++)
        {
            float rowRoot = lowRoot + (float(index) + 0.5) * step;
            float boundaryRoot = lowRoot + float(index + 1) * step;
            float next = shadowGaussianCoverageInv(boundaryRoot * boundaryRoot - pointDepth, invBlurSqrt2);
            coverage += (shadowBlurredRowCoverage(float2(centered.x, side * (halfSize.y - rowRoot * rowRoot)),
                halfSize, radii, invBlurSqrt2) - rectangleRow) * (previous - next);
            previous = next;
        }
    }
    return coverage;
}

float shadowRoundedCoverage(float2 point, float2 size, float4 radii, float distance, float blur,
    float2 pointDx, float2 pointDy)
{
    if (blur <= 0.0) return gooEdgeCoverage(distance, shadowCanonicalEdge(point, size, radii, distance, pointDx, pointDy));
    return shadowBlurredRoundedCoverage(point, size, radii, distance, blur);
}

void shadeBoxShadow(float2 point, float2 pointDx, float2 pointDy)
{
    float spread = pc.params.x;
    float blur = pc.params.y;
    float offsetX = pc.params.z;
    float offsetY = pc.params.w;
    float blurExtent = blur > 0.0 ? blur * 2.0 + 2.0 : 0.0;
#ifdef GOO_SHADOW_OUTSET_ONLY
    float expansion = blurExtent + max(spread, 0.0);
    float exterior = 1.0;
    float2 baseOffset = float2(expansion - offsetX, expansion - offsetY);
    float2 boxSize = pc.rect.zw - float2(expansion * 2.0);
    float boxDistance = shadowRoundedDistance(point - baseOffset, boxSize, pc.radii);
    float step = length(pointDx) + length(pointDy);
    if (boxDistance < -1.55 * step)
    {
        outColor = float4(0.0);
        return;
    }
    if (boxDistance < 1.55 * step)
    {
        exterior = saturate(1.5 + boxDistance
            / shadowCanonicalEdge(point - baseOffset, boxSize, pc.radii, boxDistance, pointDx, pointDy));
        if (exterior <= 0.0)
        {
            outColor = float4(0.0);
            return;
        }
    }
    float2 shapeOffset = float2(expansion - spread);
    float2 shapeSize = pc.rect.zw - shapeOffset * 2.0;
    float shapeDistance = shadowRoundedDistance(point - shapeOffset, shapeSize, pc.radii);
    float coverage = shadowRoundedCoverage(point - shapeOffset, shapeSize, pc.radii, shapeDistance, blur,
        pointDx, pointDy);
#else
    bool inset = pc.packedColorsExtra.x == 1u;
    float expansion = inset
        ? max(blurExtent, max(abs(offsetX), abs(offsetY)))
        : blurExtent + max(spread, 0.0);
    float exterior = 1.0;
    float baseCoverage = 1.0;
    float2 baseOffset = float2(expansion - offsetX, expansion - offsetY);
    if (inset)
    {
        float2 baseSize = max(pc.rect.zw - float2(expansion * 2.0), float2(0.0001));
        float baseDistance = shadowRoundedDistance(point - baseOffset, baseSize, pc.radii);
        baseCoverage = gooEdgeCoverage(baseDistance,
            shadowCanonicalEdge(point - baseOffset, baseSize, pc.radii, baseDistance, pointDx, pointDy));
    }
    else
    {
        float2 boxSize = pc.rect.zw - float2(expansion * 2.0);
        float boxDistance = shadowRoundedDistance(point - baseOffset, boxSize, pc.radii);
        float step = length(pointDx) + length(pointDy);
        // Reject interior pixels before evaluating canonical edge or blur quadrature.
        if (boxDistance < -1.55 * step)
        {
            outColor = float4(0.0);
            return;
        }
        // Only evaluate canonical edge AA within the ~1.5px transition band; exterior is 1.0 beyond it.
        if (boxDistance < 1.55 * step)
        {
            exterior = saturate(1.5 + boxDistance
                / shadowCanonicalEdge(point - baseOffset, boxSize, pc.radii, boxDistance, pointDx, pointDy));
            if (exterior <= 0.0)
            {
                outColor = float4(0.0);
                return;
            }
        }
    }

    float coverage = 0.0;
    if (!inset || baseCoverage > 0.0)
    {
        float2 shapeOffset = float2(inset ? expansion + spread : expansion - spread);
        float2 shapeSize = pc.rect.zw - shapeOffset * 2.0;
        float4 shapeRadii = inset ? max(pc.radii - float4(spread), float4(0.0)) : pc.radii;
        if (!inset || (shapeSize.x > 0.0 && shapeSize.y > 0.0))
        {
            float shapeDistance = shadowRoundedDistance(point - shapeOffset, shapeSize, shapeRadii);
            coverage = shadowRoundedCoverage(point - shapeOffset, shapeSize, shapeRadii, shapeDistance, blur,
                pointDx, pointDy);
        }
        if (inset)
        {
            coverage = baseCoverage * (1.0 - coverage);
        }
    }
#endif
    if (coverage <= 0.0)
    {
        outColor = float4(0.0);
        return;
    }
    float4 color = unpackColor(pc.packedColors.x, pc.packedColors.w, 0u);
    float noise = frac(52.9829189 * frac(dot(floor(gooFragmentPosition.xy + gooScrollDither),
        float2(0.06711056, 0.00583715))));
    coverage = saturate(coverage + (noise - 0.5) / (255.0 * max(color.a, 0.004)));
    outColor = color * coverage * exterior;
}
