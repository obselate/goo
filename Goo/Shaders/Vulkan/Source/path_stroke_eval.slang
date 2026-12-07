#ifndef GOO_PATH_STROKE_EVAL_SLANG
#define GOO_PATH_STROKE_EVAL_SLANG

#include "path_stroke_math.slang"
#include "path_band_eval.slang"

struct GooStrokeState
{
    float4 matrix;
    uint metrics;
    uint localMetrics;
    float metricScale;
    uint dashes;
    uint dashCount;
    uint cap;
    uint join;
    float halfWidth;
    float miterLimit;
    float trimStart;
    float trimEnd;
    float dashOffset;
    float dashTotal;
    bool measured;
};

float gooStrokeFloat(StructuredBuffer<uint> strokeBuffer, uint offset) { return asfloat(strokeBuffer[offset]); }
float gooStrokeCross(float2 a, float2 b) { return a.x * b.y - a.y * b.x; }
float2 gooStrokeHost(float2 point, GooStrokeState state) { return float2(dot(state.matrix.xy, point), dot(state.matrix.zw, point)); }

float gooStrokePrefix(StructuredBuffer<uint> pathBuffer, StructuredBuffer<uint> strokeBuffer, uint baseWord, GooStrokeState state, uint index)
{
    return state.localMetrics != 0u
        ? gooPathFloat(pathBuffer, baseWord, state.localMetrics + index * 2u) * state.metricScale
        : gooStrokeFloat(strokeBuffer, state.metrics + index * 2u);
}

float gooStrokeCurveLength(StructuredBuffer<uint> pathBuffer, StructuredBuffer<uint> strokeBuffer, uint baseWord, GooStrokeState state, uint index)
{
    return state.localMetrics != 0u
        ? gooPathFloat(pathBuffer, baseWord, state.localMetrics + index * 2u + 1u) * state.metricScale
        : gooStrokeFloat(strokeBuffer, state.metrics + index * 2u + 1u);
}

bool gooStrokeDash(StructuredBuffer<uint> strokeBuffer, GooStrokeState state, float distance, bool before, out float previous, out float next,
    out bool previousDot, out bool nextDot)
{
    previous = 0.0;
    next = 0.0;
    previousDot = false;
    nextDot = false;
    bool on = true;
    if (state.dashCount != 0u && state.dashTotal > 0.0)
    {
        float phase = distance + state.dashOffset;
        phase -= floor(phase / state.dashTotal) * state.dashTotal;
        if (before && phase == 0.0) phase = state.dashTotal;
        float cursor = 0.0;
        on = false;
        bool matched = false;
        for (uint index = 0u; index < state.dashCount && !matched; ++index)
        {
            float end = cursor + gooStrokeFloat(strokeBuffer, state.dashes + index);
            if (before ? phase > cursor && phase <= end : phase >= cursor && phase < end)
            {
                previous = phase - cursor;
                next = end - phase;
                on = (index & 1u) == 0u;
                if (!on)
                {
                    previousDot = gooStrokeFloat(strokeBuffer, state.dashes + (index + state.dashCount - 1u) % state.dashCount) == 0.0;
                    nextDot = gooStrokeFloat(strokeBuffer, state.dashes + (index + 1u) % state.dashCount) == 0.0;
                }
                matched = true;
            }
            cursor = end;
        }
    }
    return on;
}

bool gooStrokeDashOn(StructuredBuffer<uint> strokeBuffer, GooStrokeState state, float distance, bool before)
{
    float previous = 0.0, next = 0.0;
    bool previousDot = false, nextDot = false;
    return gooStrokeDash(strokeBuffer, state, distance, before, previous, next, previousDot, nextDot);
}

bool gooStrokeCap(float2 center, float2 outward, GooStrokeState state)
{
    float along = dot(-center, outward);
    bool hit = false;
    if (along >= 0.0)
    {
        if (state.cap == 1u)
        {
            hit = dot(center, center) <= state.halfWidth * state.halfWidth;
        }
        else
        {
            hit = state.cap == 2u && along <= state.halfWidth
                && abs(gooStrokeCross(outward, center)) <= state.halfWidth;
        }
    }
    return hit;
}

bool gooStrokeTriangle(float2 a, float2 b, float2 c)
{
    bool hit = false;
    if (abs(gooStrokeCross(b - a, c - a)) >= 1e-20)
    {
        float ab = gooStrokeCross(b - a, -a);
        float bc = gooStrokeCross(c - b, -b);
        float ca = gooStrokeCross(a - c, -c);
        hit = (ab >= 0.0 && bc >= 0.0 && ca >= 0.0) || (ab <= 0.0 && bc <= 0.0 && ca <= 0.0);
    }
    return hit;
}

bool gooStrokeJoin(float2 center, float2 before, float2 after, GooStrokeState state)
{
    bool hit = false;
    float turn = gooStrokeCross(before, after);
    if (abs(turn) < 1e-7)
    {
        hit = dot(before, after) < 0.0 && state.join == 1u && dot(-center, before) >= 0.0
            && dot(center, center) <= state.halfWidth * state.halfWidth;
    }
    else
    {
        float turnSign = turn < 0.0 ? -1.0 : 1.0;
        float2 n0 = float2(before.y, -before.x) * turnSign;
        float2 n1 = float2(after.y, -after.x) * turnSign;
        if (state.join == 1u)
        {
            hit = dot(center, center) <= state.halfWidth * state.halfWidth
                && gooStrokeCross(n0, -center) * turn >= 0.0 && gooStrokeCross(-center, n1) * turn >= 0.0;
        }
        else
        {
            float2 p0 = center + n0 * state.halfWidth;
            float2 p1 = center + n1 * state.halfWidth;
            float denominator = 1.0 + dot(n0, n1);
            bool mitered = false;
            if (state.join == 0u && denominator > 1e-10)
            {
                float2 miter = (n0 + n1) * state.halfWidth / denominator;
                if (length(miter) <= state.halfWidth * state.miterLimit)
                {
                    hit = gooStrokeTriangle(center, p0, center + miter) || gooStrokeTriangle(center, center + miter, p1);
                    mitered = true;
                }
            }
            if (!mitered) hit = gooStrokeTriangle(center, p0, p1);
        }
    }
    return hit;
}

bool gooStrokeDashCap(float2 a, float2 h1, float2 h2, float distance, float total, bool start, bool dotCap,
    float lowDistance, float highDistance, GooStrokeState state)
{
    bool hit = false;
    if (distance >= lowDistance && distance <= highDistance)
    {
        float t = strokeParameter(float2(0.0), h1, h2, distance, total);
        float2 point = a + strokePoint(float2(0.0), h1, h2, t);
        float2 tangent = strokeTangent(float2(0.0), h1, h2, t);
        hit = gooStrokeCap(point, start ? -tangent : tangent, state);
        if (!hit && dotCap) hit = gooStrokeCap(point, start ? tangent : -tangent, state);
    }
    return hit;
}

struct GooStrokeCurveSetup
{
    uint index;
    uint first;
    uint last;
    float prefix;
    float total;
    float dashStart;
    float lowDistance;
    float highDistance;
    float2 h1;
    float2 h2;
    float low;
    float high;
    bool hasStartCap;
    bool hasEndCap;
    bool hasJoin;
    float2 startCapOffset;
    float2 startCapOutward;
    float2 endCapOffset;
    float2 endCapOutward;
    float2 joinBefore;
    float2 joinAfter;
};

struct GooStrokeDiag
{
    uint bits;
    bool hasSample0;
    bool hasMask0;
    float matX;
    float matW;
    float pathX;
    float pathY;
    float stepYY;
    float firstAX;
    float firstAY;
    float firstCoeffZ;
    float firstCoeffW;
    float firstT;
    float firstPosX;
    float firstPosY;
};

bool gooPrepareStrokeCurve(
    StructuredBuffer<uint> pathBuffer,
    StructuredBuffer<uint> strokeBuffer,
    GooPathContext ctx,
    uint index,
    uint totalCurves,
    GooQuadraticCurve curve,
    GooStrokeState state,
    out GooStrokeCurveSetup setup,
    inout GooStrokeDiag diag)
{
    setup.index = index;
    setup.first = 0u;
    setup.last = 0u;
    setup.prefix = 0.0;
    setup.total = 0.0;
    setup.dashStart = 0.0;
    setup.lowDistance = 0.0;
    setup.highDistance = 0.0;
    setup.h1 = float2(0.0);
    setup.h2 = float2(0.0);
    setup.low = 0.0;
    setup.high = 1.0;
    setup.hasStartCap = false;
    setup.hasEndCap = false;
    setup.hasJoin = false;
    setup.startCapOffset = float2(0.0);
    setup.startCapOutward = float2(1.0, 0.0);
    setup.endCapOffset = float2(0.0);
    setup.endCapOutward = float2(1.0, 0.0);
    setup.joinBefore = float2(1.0, 0.0);
    setup.joinAfter = float2(1.0, 0.0);
    bool active = false;
    uint curveWords = gooPathCurveBase(pathBuffer, ctx.baseWord) + index * PathCurveWordCount;
    uint flags = gooPathWord(pathBuffer, ctx.baseWord, curveWords + 6u);
    if ((flags & 8u) == 0u)
    {
        diag.bits |= 1u << 10u;
        uint first = min(gooPathWord(pathBuffer, ctx.baseWord, curveWords + 7u), totalCurves - 1u);
        uint last = min(flags >> 4u, totalCurves - 1u);
        float prefix = 0.0, total = 0.0, contourStart = 0.0, contourEnd = 0.0;
        if (state.measured)
        {
            prefix = gooStrokePrefix(pathBuffer, strokeBuffer, ctx.baseWord, state, index);
            total = gooStrokeCurveLength(pathBuffer, strokeBuffer, ctx.baseWord, state, index);
            contourStart = gooStrokePrefix(pathBuffer, strokeBuffer, ctx.baseWord, state, first);
            contourEnd = gooStrokePrefix(pathBuffer, strokeBuffer, ctx.baseWord, state, last)
                + gooStrokeCurveLength(pathBuffer, strokeBuffer, ctx.baseWord, state, last);
        }
        float dashStart = max(contourStart, state.trimStart);
        float lowDistance = max(state.trimStart - prefix, 0.0);
        float highDistance = min(state.trimEnd - prefix, total);
        if (!(highDistance < lowDistance || (highDistance == lowDistance && total > 0.0)))
        {
            diag.bits |= 1u << 11u;
            bool closed = (flags & 4u) != 0u && state.trimStart <= contourStart && state.trimEnd >= contourEnd;
            if (closed && all(curve.start == curve.control) && all(curve.start == curve.finish))
            {
                uint local = gooPathWord(pathBuffer, ctx.baseWord, 7u) + 1u;
                closed = gooPathFloat(pathBuffer, ctx.baseWord, local + first * 2u)
                    != gooPathFloat(pathBuffer, ctx.baseWord, local + (last + 1u) * 2u);
            }
            float2 h1 = gooStrokeHost(curve.control - curve.start, state);
            float2 h2 = gooStrokeHost(curve.finish - curve.start, state);
            float low = state.measured ? strokeParameter(float2(0.0), h1, h2, lowDistance, total) : 0.0;
            float high = state.measured ? strokeParameter(float2(0.0), h1, h2, highDistance, total) : 1.0;
            float lowAlong = prefix + lowDistance - dashStart;
            float highAlong = prefix + highDistance - dashStart;
            bool lowAfter = gooStrokeDashOn(strokeBuffer, state, lowAlong, false);
            bool highBefore = gooStrokeDashOn(strokeBuffer, state, highAlong, true);
            bool startCap = lowDistance > 0.0 || (index == first && !closed)
                || (state.measured && state.trimStart == prefix && !(closed && index == first))
                || (lowAfter && !gooStrokeDashOn(strokeBuffer, state, lowAlong, true));
            bool endCap = highDistance < total || (index == last && !closed)
                || (state.measured && state.trimEnd == prefix + total && !(closed && index == last))
                || (highBefore && !gooStrokeDashOn(strokeBuffer, state, highAlong, false));
            bool closing = index == last;
            bool hasJoin = high == 1.0 && (!closing || closed)
                && (!state.measured || closing || !(state.trimEnd <= prefix + total))
                && highBefore && gooStrokeDashOn(strokeBuffer, state, closing ? 0.0 : highAlong, false);
            setup.first = first;
            setup.last = last;
            setup.prefix = prefix;
            setup.total = total;
            setup.dashStart = dashStart;
            setup.lowDistance = lowDistance;
            setup.highDistance = highDistance;
            setup.h1 = h1;
            setup.h2 = h2;
            setup.low = low;
            setup.high = high;
            setup.hasStartCap = startCap && lowAfter;
            setup.hasEndCap = endCap && highBefore;
            setup.hasJoin = hasJoin;
            if (setup.hasStartCap)
            {
                setup.startCapOffset = strokePoint(float2(0.0), h1, h2, low);
                setup.startCapOutward = -strokeTangent(float2(0.0), h1, h2, low);
            }
            if (setup.hasEndCap)
            {
                setup.endCapOffset = strokePoint(float2(0.0), h1, h2, high);
                setup.endCapOutward = strokeTangent(float2(0.0), h1, h2, high);
            }
            if (hasJoin)
            {
                uint nextIndex = closing ? first : index + 1u;
                GooQuadraticCurve nextCurve = gooCurveAt(pathBuffer, ctx, nextIndex);
                setup.joinBefore = strokeTangent(float2(0.0), h1, h2, 1.0);
                setup.joinAfter = strokeTangent(float2(0.0),
                    gooStrokeHost(nextCurve.control - nextCurve.start, state),
                    gooStrokeHost(nextCurve.finish - nextCurve.start, state), 0.0);
            }
            active = true;
        }
    }
    return active;
}

bool gooStrokeSampleHit(StructuredBuffer<uint> strokeBuffer, GooStrokeCurveSetup setup, float2 a, GooStrokeState state, inout GooStrokeDiag diag)
{
    bool hit = false;
    float2 b = a + setup.h1;
    float2 c = a + setup.h2;
    GooStrokeCandidates candidates = strokeParameters(a, b, c, setup.low, setup.high);
    if (!diag.hasSample0)
    {
        diag.hasSample0 = true;
        diag.firstAX = a.x;
        diag.firstAY = a.y;
        diag.firstCoeffZ = candidates.debugCoeffZW.x;
        diag.firstCoeffW = candidates.debugCoeffZW.y;
    }
    if (candidates.count > 2u) diag.bits |= 1u << 13u;
    if (candidates.normalMask != 0u) diag.bits |= 1u << 14u;
    for (uint slot = 0u; slot < candidates.count && !hit; ++slot)
    {
        float t = gooStrokeCandidateGet(candidates, slot);
        float2 position = strokePoint(a, b, c, t);
        bool inMask = (candidates.normalMask & (1u << slot)) != 0u;
        if (inMask)
        {
            diag.bits |= 1u << 15u;
            if (!diag.hasMask0)
            {
                diag.hasMask0 = true;
                diag.firstT = t;
                diag.firstPosX = position.x;
                diag.firstPosY = position.y;
            }
        }
        bool normalHit = inMask
            && dot(position, position) <= state.halfWidth * state.halfWidth;
        if (normalHit) diag.bits |= 1u << 16u;
        if (!state.measured)
        {
            hit = normalHit;
        }
        else
        {
            float distance = strokeLength(float2(0.0), setup.h1, setup.h2, t);
            float along = setup.prefix + distance - setup.dashStart;
            float previous = 0.0, next = 0.0;
            bool previousDot = false, nextDot = false;
            bool on = gooStrokeDash(strokeBuffer, state, along, false, previous, next, previousDot, nextDot);
            if (on) diag.bits |= 1u << 17u;
            if (on && normalHit)
            {
                hit = true;
            }
            else if ((!on && state.cap != 0u) || state.cap == 2u)
            {
                float endDistance = distance - previous;
                float startDistance = distance + next;
                if ((endDistance > 0.0 || setup.index == setup.first)
                    && gooStrokeDashCap(a, setup.h1, setup.h2, endDistance, setup.total, on, previousDot,
                        setup.lowDistance, setup.highDistance, state))
                {
                    hit = true;
                }
                else if ((startDistance < setup.total || setup.index == setup.last)
                    && gooStrokeDashCap(a, setup.h1, setup.h2, startDistance, setup.total, !on, nextDot,
                        setup.lowDistance, setup.highDistance, state))
                {
                    hit = true;
                }
            }
        }
    }
    if (!hit)
    {
        if (setup.hasStartCap && gooStrokeCap(a + setup.startCapOffset, setup.startCapOutward, state))
        {
            hit = true;
        }
        else if (setup.hasEndCap && gooStrokeCap(a + setup.endCapOffset, setup.endCapOutward, state))
        {
            hit = true;
        }
        else if (setup.hasJoin)
        {
            hit = gooStrokeJoin(c, setup.joinBefore, setup.joinAfter, state);
        }
    }
    if (hit) diag.bits |= 1u << 18u;
    return hit;
}

float gooStrokeMinimumY(GooQuadraticCurve curve)
{
    float result = min(curve.start.y, curve.finish.y);
    float denominator = curve.start.y - 2.0 * curve.control.y + curve.finish.y;
    if (abs(denominator) > 1e-20)
    {
        float t = (curve.start.y - curve.control.y) / denominator;
        if (t > 0.0 && t < 1.0) result = min(result, strokePoint(curve.start, curve.control, curve.finish, t).y);
    }
    return result;
}

float gooEvaluatePathStrokeDiag(
    StructuredBuffer<uint> pathBuffer,
    StructuredBuffer<uint> strokeBuffer,
    uint baseWord,
    uint strokeOffset,
    uint fillRule,
    float2 pathPos,
    float2 stepX,
    float2 stepY,
    float2 sampleWindow,
    out GooStrokeDiag diag)
{
    diag.bits = 0u;
    diag.hasSample0 = false;
    diag.hasMask0 = false;
    diag.matX = 0.0;
    diag.matW = 0.0;
    diag.pathX = 0.0;
    diag.pathY = 0.0;
    diag.stepYY = 0.0;
    diag.firstAX = 0.0;
    diag.firstAY = 0.0;
    diag.firstCoeffZ = 0.0;
    diag.firstCoeffW = 0.0;
    diag.firstT = 0.0;
    diag.firstPosX = 0.0;
    diag.firstPosY = 0.0;
    uint coverage = 0u;
    if (gooValidPathHeader(pathBuffer, baseWord, fillRule) && strokeOffset != 0u)
    {
        diag.bits |= 1u << 0u;
        GooPathContext ctx;
        ctx.baseWord = baseWord;
        ctx.fillRule = fillRule;
        ctx.origin = float2(0.0);
        ctx.extent = float2(gooPathFloat(pathBuffer, baseWord, 10u), gooPathFloat(pathBuffer, baseWord, 11u))
            - float2(gooPathFloat(pathBuffer, baseWord, 8u), gooPathFloat(pathBuffer, baseWord, 9u));
        uint style = strokeOffset - 1u;
        uint request = strokeBuffer[style];
        GooStrokeState state;
        state.matrix = float4(gooStrokeFloat(strokeBuffer, request + 4u), gooStrokeFloat(strokeBuffer, request + 5u),
            gooStrokeFloat(strokeBuffer, request + 6u), gooStrokeFloat(strokeBuffer, request + 7u));
        diag.matX = state.matrix.x;
        diag.matW = state.matrix.w;
        diag.pathX = pathPos.x;
        diag.pathY = pathPos.y;
        diag.stepYY = stepY.y;
        state.metrics = strokeBuffer[request + 2u];
        state.localMetrics = 0u;
        state.metricScale = gooStrokeFloat(strokeBuffer, request + 3u);
        state.dashes = strokeBuffer[style + 1u];
        state.dashCount = strokeBuffer[style + 2u];
        state.cap = strokeBuffer[style + 3u];
        state.halfWidth = gooStrokeFloat(strokeBuffer, style + 4u) * 0.5;
        state.miterLimit = gooStrokeFloat(strokeBuffer, style + 5u);
        state.trimStart = gooStrokeFloat(strokeBuffer, style + 6u);
        state.trimEnd = gooStrokeFloat(strokeBuffer, style + 7u);
        state.measured = state.dashCount != 0u || state.trimStart != 0.0 || state.trimEnd != 1.0;
        if (!state.measured) diag.bits |= 1u << 1u;
        uint totalCurves = gooPathCurveCount(pathBuffer, baseWord);
        if (totalCurves > 0u) diag.bits |= 1u << 2u;
        if (state.measured)
        {
            if (state.metricScale > 0.0)
            {
                uint local = gooPathWord(pathBuffer, baseWord, 7u);
                state.localMetrics = local + 1u;
                state.metricScale *= gooPathFloat(pathBuffer, baseWord, local);
            }
            float total = gooStrokePrefix(pathBuffer, strokeBuffer, baseWord, state, totalCurves);
            state.trimStart *= total;
            state.trimEnd *= total;
        }
        else state.trimStart = state.trimEnd = 0.0;
        state.dashOffset = gooStrokeFloat(strokeBuffer, style + 8u);
        state.dashTotal = gooStrokeFloat(strokeBuffer, style + 9u);
        state.join = strokeBuffer[style + 10u];
        uint firstBand = gooBandIndexAt(pathBuffer, ctx, pathPos.y - abs(sampleWindow.y), false, 0.0);
        uint lastBand = gooBandIndexAt(pathBuffer, ctx, pathPos.y + abs(sampleWindow.y), false, 0.0);
        if (firstBand <= lastBand) diag.bits |= 1u << 3u;
        for (uint bandIndex = firstBand; bandIndex <= lastBand && coverage != 255u; ++bandIndex)
        {
            diag.bits |= 1u << 4u;
            GooAnalyticBand band = gooReadBand(pathBuffer, ctx, gooPathBandBase(pathBuffer, baseWord, false) + bandIndex * PathBandWordCount);
            if (!(band.maximum < pathPos.y - abs(sampleWindow.y)
                || band.minimum > pathPos.y + abs(sampleWindow.y)))
            {
                diag.bits |= 1u << 5u;
                for (uint candidate = 0u; candidate < band.forwardCount && coverage != 255u; ++candidate)
                {
                    diag.bits |= 1u << 6u;
                    uint index = gooPathWord(pathBuffer, baseWord, gooPathIndexBase(pathBuffer, baseWord, false) + band.forwardStart + candidate);
                    if (index < totalCurves)
                    {
                        diag.bits |= 1u << 7u;
                        GooQuadraticCurve curve = gooCurveAt(pathBuffer, ctx, index);
                        bool duplicateBand = bandIndex > firstBand
                            && gooStrokeMinimumY(curve) <= gooReadBand(pathBuffer, ctx, gooPathBandBase(pathBuffer, baseWord, false) + (bandIndex - 1u) * PathBandWordCount).maximum;
                        if (!duplicateBand)
                        {
                            diag.bits |= 1u << 8u;
                            float minimumX = min(min(curve.start.x, curve.control.x), curve.finish.x);
                            float maximumX = max(max(curve.start.x, curve.control.x), curve.finish.x);
                            if (!(pathPos.x < minimumX - abs(sampleWindow.x)
                                || pathPos.x > maximumX + abs(sampleWindow.x)))
                            {
                                diag.bits |= 1u << 9u;
                                GooStrokeCurveSetup setup;
                                if (gooPrepareStrokeCurve(pathBuffer, strokeBuffer, ctx, index, totalCurves, curve, state, setup, diag))
                                {
                                    for (uint sample = 0u; sample < 8u; ++sample)
                                    {
                                        diag.bits |= 1u << 12u;
                                        uint bit = 1u << sample;
                                        if ((coverage & bit) == 0u)
                                        {
                                            float x = (float(sample & 3u) + 0.5) * 0.25 - 0.5;
                                            float y = (float(sample >> 2u) + 0.5) * 0.5 - 0.5;
                                            float2 a = gooStrokeHost(curve.start - (pathPos + stepX * x + stepY * y), state);
                                            if (gooStrokeSampleHit(strokeBuffer, setup, a, state, diag))
                                            {
                                                diag.bits |= 1u << 19u;
                                                coverage |= bit;
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    if (coverage != 0u) diag.bits |= 1u << 20u;
    uint bits = coverage - ((coverage >> 1u) & 0x55u);
    bits = (bits & 0x33u) + ((bits >> 2u) & 0x33u);
    bits = (bits + (bits >> 4u)) & 0x0Fu;
    if (bits != 0u) diag.bits |= 1u << 21u;
    return float(bits) * 0.125;
}

float gooEvaluatePathStroke(
    StructuredBuffer<uint> pathBuffer,
    StructuredBuffer<uint> strokeBuffer,
    uint baseWord,
    uint strokeOffset,
    uint fillRule,
    float2 pathPos,
    float2 stepX,
    float2 stepY,
    float2 sampleWindow)
{
    GooStrokeDiag unusedDiag;
    return gooEvaluatePathStrokeDiag(pathBuffer, strokeBuffer, baseWord, strokeOffset, fillRule, pathPos, stepX, stepY, sampleWindow, unusedDiag);
}

#endif
