#include <metal_stdlib>
#include <metal_math>
#include <metal_texture>
using namespace metal;

#line 391 "/work/Goo/Shaders/Vulkan/Source/path_stroke_eval.slang"
constant array<float2, int(8)> gooStrokeSampleOffsets_0 = { float2(-0.375f, -0.25f), float2(-0.125f, -0.25f), float2(0.125f, -0.25f), float2(0.375f, -0.25f), float2(-0.375f, 0.25f), float2(-0.125f, 0.25f), float2(0.125f, 0.25f), float2(0.375f, 0.25f) };

#line 56 "/work/Goo/Shaders/Vulkan/Source/path_band_eval.slang"
uint gooPathWord_0(uint device* pathBuffer_0, uint baseWord_0, uint relativeWord_0)
{
    return pathBuffer_0[baseWord_0 + relativeWord_0];
}


#line 66
uint gooPathHBandCount_0(uint device* pathBuffer_1, uint baseWord_1)
{

#line 66
    return gooPathWord_0(pathBuffer_1, baseWord_1, 2U);
}


#line 67
uint gooPathVBandCount_0(uint device* pathBuffer_2, uint baseWord_2)
{

#line 67
    return gooPathWord_0(pathBuffer_2, baseWord_2, 3U);
}

uint gooPathCurveCount_0(uint device* pathBuffer_3, uint baseWord_3)
{

#line 70
    return gooPathWord_0(pathBuffer_3, baseWord_3, 6U);
}


#line 613
bool gooValidPathHeader_0(uint device* pathBuffer_4, uint baseWord_4, uint fillRule_0)
{

#line 613
    uint requiredRule_0;

    if(fillRule_0 == 1U)
    {

#line 615
        requiredRule_0 = 2U;

#line 615
    }
    else
    {

#line 615
        requiredRule_0 = 1U;

#line 615
    }

#line 615
    bool _S1;

    if(((gooPathWord_0(pathBuffer_4, baseWord_4, 1U)) & requiredRule_0) != 0U)
    {

#line 617
        _S1 = (gooPathHBandCount_0(pathBuffer_4, baseWord_4)) != 0U;

#line 617
    }
    else
    {

#line 617
        _S1 = false;

#line 617
    }
    if(_S1)
    {

#line 618
        _S1 = (gooPathVBandCount_0(pathBuffer_4, baseWord_4)) != 0U;

#line 618
    }
    else
    {

#line 618
        _S1 = false;

#line 618
    }
    if(_S1)
    {

#line 619
        _S1 = (gooPathCurveCount_0(pathBuffer_4, baseWord_4)) != 0U;

#line 619
    }
    else
    {

#line 619
        _S1 = false;

#line 619
    }

#line 616
    return _S1;
}


#line 61
float gooPathFloat_0(uint device* pathBuffer_5, uint baseWord_5, uint index_0)
{
    return (as_type<float>((gooPathWord_0(pathBuffer_5, baseWord_5, index_0))));
}


#line 71
uint gooPathHBandBase_0()
{

#line 71
    return 12U;
}


#line 72
uint gooPathVBandBase_0(uint device* pathBuffer_6, uint baseWord_6)
{

#line 72
    return gooPathHBandBase_0() + gooPathHBandCount_0(pathBuffer_6, baseWord_6) * 8U;
}


#line 82
uint gooPathBandBase_0(uint device* pathBuffer_7, uint baseWord_7, bool vertical_0)
{

#line 82
    uint _S2;

    if(vertical_0)
    {

#line 84
        _S2 = gooPathVBandBase_0(pathBuffer_7, baseWord_7);

#line 84
    }
    else
    {

#line 84
        _S2 = gooPathHBandBase_0();

#line 84
    }

#line 84
    return _S2;
}


#line 77
uint gooPathBandCount_0(uint device* pathBuffer_8, uint baseWord_8, bool vertical_1)
{

#line 77
    uint _S3;

    if(vertical_1)
    {

#line 79
        _S3 = gooPathVBandCount_0(pathBuffer_8, baseWord_8);

#line 79
    }
    else
    {

#line 79
        _S3 = gooPathHBandCount_0(pathBuffer_8, baseWord_8);

#line 79
    }

#line 79
    return _S3;
}


#line 92
float gooSolveCoord_0(float2 value_0, bool vertical_2)
{

#line 92
    float _S4;

#line 92
    if(vertical_2)
    {

#line 92
        _S4 = value_0.x;

#line 92
    }
    else
    {

#line 92
        _S4 = value_0.y;

#line 92
    }

#line 92
    return _S4;
}


#line 93
float gooRayCoord_0(float2 value_1, bool vertical_3)
{

#line 93
    float _S5;

#line 93
    if(vertical_3)
    {

#line 93
        _S5 = value_1.y;

#line 93
    }
    else
    {

#line 93
        _S5 = value_1.x;

#line 93
    }

#line 93
    return _S5;
}


#line 21
struct GooAnalyticBand_0
{
    float minimum_0;
    float maximum_0;
    float split_0;
    uint forwardStart_0;
    uint forwardCount_0;
    uint reverseStart_0;
    uint reverseCount_0;
    uint flags_0;
};


#line 13
struct GooPathContext_0
{
    uint baseWord_9;
    uint fillRule_1;
    float2 origin_0;
    float2 extent_0;
};


#line 95
GooAnalyticBand_0 gooReadBand_0(uint device* pathBuffer_9, const GooPathContext_0 thread* ctx_0, uint base_0)
{

#line 95
    uint _S6 = ctx_0->baseWord_9;


    bool vertical_4 = base_0 >= (gooPathVBandBase_0(pathBuffer_9, ctx_0->baseWord_9));

#line 98
    float2 _S7 = ctx_0->origin_0;
    float origin_1 = gooSolveCoord_0(ctx_0->origin_0, vertical_4);

#line 97
    thread GooAnalyticBand_0 result_0;


    (&result_0)->minimum_0 = gooPathFloat_0(pathBuffer_9, _S6, base_0) - origin_1;
    (&result_0)->maximum_0 = gooPathFloat_0(pathBuffer_9, _S6, base_0 + 1U) - origin_1;
    (&result_0)->split_0 = gooPathFloat_0(pathBuffer_9, _S6, base_0 + 2U) - gooRayCoord_0(_S7, vertical_4);
    (&result_0)->forwardStart_0 = gooPathWord_0(pathBuffer_9, _S6, base_0 + 3U);
    (&result_0)->forwardCount_0 = gooPathWord_0(pathBuffer_9, _S6, base_0 + 4U);
    (&result_0)->reverseStart_0 = gooPathWord_0(pathBuffer_9, _S6, base_0 + 5U);
    (&result_0)->reverseCount_0 = gooPathWord_0(pathBuffer_9, _S6, base_0 + 6U);
    (&result_0)->flags_0 = gooPathWord_0(pathBuffer_9, _S6, base_0 + 7U);
    return result_0;
}


#line 250
uint gooBandIndexAt_0(uint device* pathBuffer_10, const GooPathContext_0 thread* ctx_1, float coordinate_0, bool vertical_5, float offset_0)
{
    uint count_0 = gooPathBandCount_0(pathBuffer_10, ctx_1->baseWord_9, vertical_5);
    uint _S8 = gooPathBandBase_0(pathBuffer_10, ctx_1->baseWord_9, vertical_5);

#line 253
    uint low_0 = 0U;

#line 253
    uint high_0 = count_0;


    for(;;)
    {

#line 256
        if(low_0 < high_0)
        {
        }
        else
        {

#line 256
            break;
        }
        uint middle_0 = low_0 + (high_0 - low_0) / 2U;

#line 258
        GooAnalyticBand_0 _S9 = gooReadBand_0(pathBuffer_10, ctx_1, _S8 + middle_0 * 8U);

        if((_S9.maximum_0 - coordinate_0) >= offset_0)
        {

#line 260
            high_0 = middle_0;

#line 260
        }
        else
        {

#line 260
            low_0 = middle_0 + 1U;

#line 260
        }

#line 256
    }

#line 263
    if(count_0 == 0U)
    {

#line 263
        low_0 = 0U;

#line 263
    }
    else
    {

#line 263
        if(low_0 < count_0)
        {
        }
        else
        {

#line 263
            low_0 = count_0 - 1U;

#line 263
        }

#line 263
    }

#line 263
    return low_0;
}

GooAnalyticBand_0 gooBandAt_0(uint device* pathBuffer_11, const GooPathContext_0 thread* ctx_2, float coordinate_1, bool vertical_6, float offset_1)
{
    uint _S10 = gooPathBandBase_0(pathBuffer_11, ctx_2->baseWord_9, vertical_6);

#line 268
    uint _S11 = gooBandIndexAt_0(pathBuffer_11, ctx_2, coordinate_1, vertical_6, offset_1);

#line 268
    GooAnalyticBand_0 _S12 = gooReadBand_0(pathBuffer_11, ctx_2, _S10 + _S11 * 8U);

#line 268
    return _S12;
}


#line 73
uint gooPathHIndexBase_0(uint device* pathBuffer_12, uint baseWord_10)
{

#line 73
    return gooPathVBandBase_0(pathBuffer_12, baseWord_10) + gooPathVBandCount_0(pathBuffer_12, baseWord_10) * 8U;
}


#line 68
uint gooPathHIndexCount_0(uint device* pathBuffer_13, uint baseWord_11)
{

#line 68
    return gooPathWord_0(pathBuffer_13, baseWord_11, 4U);
}




uint gooPathVIndexBase_0(uint device* pathBuffer_14, uint baseWord_12)
{

#line 74
    return gooPathHIndexBase_0(pathBuffer_14, baseWord_12) + gooPathHIndexCount_0(pathBuffer_14, baseWord_12);
}


#line 69
uint gooPathVIndexCount_0(uint device* pathBuffer_15, uint baseWord_13)
{

#line 69
    return gooPathWord_0(pathBuffer_15, baseWord_13, 5U);
}




uint gooPathCurveBase_0(uint device* pathBuffer_16, uint baseWord_14)
{

#line 75
    return gooPathVIndexBase_0(pathBuffer_16, baseWord_14) + gooPathVIndexCount_0(pathBuffer_16, baseWord_14);
}


#line 33
struct GooQuadraticCurve_0
{
    float2 start_0;
    float2 control_0;
    float2 finish_0;
};


#line 111
GooQuadraticCurve_0 gooCurveAt_0(uint device* pathBuffer_17, const GooPathContext_0 thread* ctx_3, uint index_1)
{

#line 111
    uint _S13 = ctx_3->baseWord_9;

    uint base_1 = gooPathCurveBase_0(pathBuffer_17, ctx_3->baseWord_9) + index_1 * 8U;
    thread GooQuadraticCurve_0 result_1;

#line 114
    float2 _S14 = ctx_3->origin_0;
    (&result_1)->start_0 = float2(gooPathFloat_0(pathBuffer_17, _S13, base_1), gooPathFloat_0(pathBuffer_17, _S13, base_1 + 1U)) - ctx_3->origin_0;
    (&result_1)->control_0 = float2(gooPathFloat_0(pathBuffer_17, _S13, base_1 + 2U), gooPathFloat_0(pathBuffer_17, _S13, base_1 + 3U)) - _S14;
    (&result_1)->finish_0 = float2(gooPathFloat_0(pathBuffer_17, _S13, base_1 + 4U), gooPathFloat_0(pathBuffer_17, _S13, base_1 + 5U)) - _S14;
    return result_1;
}


#line 599
bool gooOutsideBand_0(uint device* pathBuffer_18, const GooPathContext_0 thread* ctx_4, float coordinate_2, float margin_0, const GooAnalyticBand_0 thread* band_0, bool vertical_7)
{
    if((band_0->forwardCount_0) == 0U)
    {

#line 601
        return true;
    }

#line 601
    uint indices_0;
    if(vertical_7)
    {

#line 602
        indices_0 = gooPathVIndexBase_0(pathBuffer_18, ctx_4->baseWord_9);

#line 602
    }
    else
    {

#line 602
        indices_0 = gooPathHIndexBase_0(pathBuffer_18, ctx_4->baseWord_9);

#line 602
    }

#line 602
    uint _S15 = ctx_4->baseWord_9;

#line 602
    GooQuadraticCurve_0 _S16 = gooCurveAt_0(pathBuffer_18, ctx_4, gooPathWord_0(pathBuffer_18, ctx_4->baseWord_9, indices_0 + band_0->forwardStart_0));

#line 602
    GooQuadraticCurve_0 _S17 = gooCurveAt_0(pathBuffer_18, ctx_4, gooPathWord_0(pathBuffer_18, _S15, indices_0 + band_0->reverseStart_0));

#line 602
    float3 near_0;


    if(vertical_7)
    {

#line 605
        near_0 = float3(_S16.start_0.y, _S16.control_0.y, _S16.finish_0.y);

#line 605
    }
    else
    {

#line 605
        near_0 = float3(_S16.start_0.x, _S16.control_0.x, _S16.finish_0.x);

#line 605
    }

#line 605
    float3 far_0;

    if(vertical_7)
    {

#line 607
        far_0 = float3(_S17.start_0.y, _S17.control_0.y, _S17.finish_0.y);

#line 607
    }
    else
    {

#line 607
        far_0 = float3(_S17.start_0.x, _S17.control_0.x, _S17.finish_0.x);

#line 607
    }

#line 607
    bool _S18;


    if(coordinate_2 < (min(min(near_0.x, near_0.y), near_0.z) - margin_0))
    {

#line 610
        _S18 = true;

#line 610
    }
    else
    {

#line 610
        _S18 = coordinate_2 > (max(max(far_0.x, far_0.y), far_0.z) + margin_0);

#line 610
    }

#line 609
    return _S18;
}


#line 311
float gooEndpointTolerance_0(const GooPathContext_0 thread* ctx_5, float2 point_0, float2 pixelsPerPath_0, bool vertical_8)
{


    return min(max(1.00000001168609742e-07f, max(abs(gooSolveCoord_0(point_0, vertical_8)), gooSolveCoord_0(ctx_5->extent_0, vertical_8)) * 9.99999997475242708e-07f), 1.0f / (2048.0f * gooSolveCoord_0(pixelsPerPath_0, vertical_8)));
}


#line 87
uint gooPathIndexBase_0(uint device* pathBuffer_19, uint baseWord_15, bool vertical_9)
{

#line 87
    uint _S19;

    if(vertical_9)
    {

#line 89
        _S19 = gooPathVIndexBase_0(pathBuffer_19, baseWord_15);

#line 89
    }
    else
    {

#line 89
        _S19 = gooPathHIndexBase_0(pathBuffer_19, baseWord_15);

#line 89
    }

#line 89
    return _S19;
}


#line 141
float gooDirTolerance_0(const GooQuadraticCurve_0 thread* curve_0, bool vertical_10)
{

#line 141
    float first_0;

    if(vertical_10)
    {

#line 143
        first_0 = abs(curve_0->control_0.x - curve_0->start_0.x);

#line 143
    }
    else
    {

#line 143
        first_0 = abs(curve_0->control_0.y - curve_0->start_0.y);

#line 143
    }

#line 143
    float second_0;
    if(vertical_10)
    {

#line 144
        second_0 = abs(curve_0->finish_0.x - curve_0->control_0.x);

#line 144
    }
    else
    {

#line 144
        second_0 = abs(curve_0->finish_0.y - curve_0->control_0.y);

#line 144
    }
    return max(1.00000001168609742e-07f, max(first_0, second_0) * 9.99999997475242708e-07f);
}


#line 141
float gooDirTolerance_1(const GooQuadraticCurve_0 thread* curve_1, bool vertical_11)
{

#line 141
    float first_1;

    if(vertical_11)
    {

#line 143
        first_1 = abs(curve_1->control_0.x - curve_1->start_0.x);

#line 143
    }
    else
    {

#line 143
        first_1 = abs(curve_1->control_0.y - curve_1->start_0.y);

#line 143
    }

#line 143
    float second_1;
    if(vertical_11)
    {

#line 144
        second_1 = abs(curve_1->finish_0.x - curve_1->control_0.x);

#line 144
    }
    else
    {

#line 144
        second_1 = abs(curve_1->finish_0.y - curve_1->control_0.y);

#line 144
    }
    return max(1.00000001168609742e-07f, max(first_1, second_1) * 9.99999997475242708e-07f);
}


#line 129
float gooCurveDeriv_0(const GooQuadraticCurve_0 thread* curve_2, float t_0, bool vertical_12)
{
    float _S20 = gooSolveCoord_0(curve_2->control_0, vertical_12);

#line 131
    return 2.0f * ((1.0f - t_0) * (_S20 - gooSolveCoord_0(curve_2->start_0, vertical_12)) + t_0 * (gooSolveCoord_0(curve_2->finish_0, vertical_12) - _S20));
}


#line 129
float gooCurveDeriv_1(const GooQuadraticCurve_0 thread* curve_3, float t_1, bool vertical_13)
{
    float _S21 = gooSolveCoord_0(curve_3->control_0, vertical_13);

#line 131
    return 2.0f * ((1.0f - t_1) * (_S21 - gooSolveCoord_0(curve_3->start_0, vertical_13)) + t_1 * (gooSolveCoord_0(curve_3->finish_0, vertical_13) - _S21));
}


#line 318
bool gooNearContourEndpoint_0(const GooQuadraticCurve_0 thread* curve_4, float2 point_1, float2 pixelsPerPath_1, bool vertical_14, float tolerance_0, bool thread* tangent_0)
{


    float2 first_2 = curve_4->start_0 - point_1;
    float2 last_0 = curve_4->finish_0 - point_1;
    float pixels_0 = gooRayCoord_0(pixelsPerPath_1, vertical_14);

#line 324
    bool firstNear_0;

    if((abs(gooSolveCoord_0(first_2, vertical_14))) <= tolerance_0)
    {

#line 326
        firstNear_0 = (abs(gooRayCoord_0(first_2, vertical_14)) * pixels_0) <= 0.5f;

#line 326
    }
    else
    {

#line 326
        firstNear_0 = false;

#line 326
    }

#line 326
    bool lastNear_0;

    if((abs(gooSolveCoord_0(last_0, vertical_14))) <= tolerance_0)
    {

#line 328
        lastNear_0 = (abs(gooRayCoord_0(last_0, vertical_14)) * pixels_0) <= 0.5f;

#line 328
    }
    else
    {

#line 328
        lastNear_0 = false;

#line 328
    }

#line 328
    float _S22 = gooDirTolerance_0(curve_4, vertical_14);

#line 328
    float _S23 = gooCurveDeriv_0(curve_4, 0.0f, vertical_14);

    bool firstTangent_0 = (abs(_S23)) <= _S22;

#line 330
    float _S24 = gooCurveDeriv_0(curve_4, 1.0f, vertical_14);
    bool lastTangent_0 = (abs(_S24)) <= _S22;

#line 331
    bool _S25;
    if(firstNear_0)
    {

#line 332
        _S25 = firstTangent_0;

#line 332
    }
    else
    {

#line 332
        _S25 = false;

#line 332
    }

#line 332
    if(_S25)
    {

#line 332
        _S25 = true;

#line 332
    }
    else
    {

#line 332
        if(lastNear_0)
        {

#line 332
            _S25 = lastTangent_0;

#line 332
        }
        else
        {

#line 332
            _S25 = false;

#line 332
        }

#line 332
    }

#line 332
    *tangent_0 = _S25;
    if(firstNear_0)
    {

#line 333
        firstNear_0 = !firstTangent_0;

#line 333
    }
    else
    {

#line 333
        firstNear_0 = false;

#line 333
    }

#line 333
    if(firstNear_0)
    {

#line 333
        firstNear_0 = true;

#line 333
    }
    else
    {

#line 333
        if(lastNear_0)
        {

#line 333
            firstNear_0 = !lastTangent_0;

#line 333
        }
        else
        {

#line 333
            firstNear_0 = false;

#line 333
        }

#line 333
    }

#line 333
    return firstNear_0;
}


#line 148
uint gooRootCode_0(float first_3, float second_2, float third_0)
{

#line 155
    return (11892U >> ((((as_type<uint>((third_0))) >> 29U) & 4U) | (((((as_type<uint>((second_2))) >> 30U) & 2U) | (((as_type<uint>((first_3))) >> 31U) & 4294967293U)) & 4294967291U))) & 257U;
}


#line 135
float gooCoeffTolerance_0(float first_4, float second_3, float quadratic_0)
{

    return max(1.00000001168609742e-07f, max(max(abs(first_4), abs(2.0f * second_3)), abs(quadratic_0)) * 9.99999997475242708e-07f);
}


#line 40
struct GooAxisRoots_0
{
    float first_5;
    float second_4;
    uint code_0;
};


#line 158
GooAxisRoots_0 gooSolveRoots_0(const GooQuadraticCurve_0 thread* curve_5, float2 point_2, bool vertical_15, float offset_2)
{
    float first_6 = gooSolveCoord_0(curve_5->start_0 - point_2, vertical_15) - offset_2;
    float second_5 = gooSolveCoord_0(curve_5->control_0 - point_2, vertical_15) - offset_2;
    float third_1 = gooSolveCoord_0(curve_5->finish_0 - point_2, vertical_15) - offset_2;
    thread GooAxisRoots_0 result_2;
    uint _S26 = gooRootCode_0(first_6, second_5, third_1);

#line 164
    (&result_2)->code_0 = _S26;
    (&result_2)->second_4 = -1.0f;

#line 165
    (&result_2)->first_5 = -1.0f;
    if(_S26 == 0U)
    {

#line 166
        return result_2;
    }

#line 167
    float a_0 = first_6 - second_5 * 2.0f + third_1;
    float b_0 = first_6 - second_5;
    float tolerance_1 = gooCoeffTolerance_0(first_6, b_0, a_0);
    if((abs(a_0)) > tolerance_1)
    {
        float discriminant_0 = b_0 * b_0 - a_0 * first_6;
        if(discriminant_0 < 0.0f)
        {
            (&result_2)->code_0 = 0U;
            return result_2;
        }
        float root_0 = sqrt(discriminant_0);
        bool _S27 = b_0 < 0.0f;

#line 179
        float nearRoot_0;

#line 179
        if(_S27)
        {

#line 179
            nearRoot_0 = - root_0;

#line 179
        }
        else
        {

#line 179
            nearRoot_0 = root_0;

#line 179
        }

#line 179
        float q_0 = b_0 + nearRoot_0;
        if(q_0 == 0.0f)
        {

#line 180
            nearRoot_0 = 0.0f;

#line 180
        }
        else
        {

#line 180
            nearRoot_0 = first_6 / q_0;

#line 180
        }
        float farRoot_0 = q_0 / a_0;

#line 181
        float _S28;
        if(_S27)
        {

#line 182
            _S28 = farRoot_0;

#line 182
        }
        else
        {

#line 182
            _S28 = nearRoot_0;

#line 182
        }

#line 182
        (&result_2)->first_5 = _S28;
        if(_S27)
        {
        }
        else
        {

#line 183
            nearRoot_0 = farRoot_0;

#line 183
        }

#line 183
        (&result_2)->second_4 = nearRoot_0;

#line 170
    }
    else
    {

#line 185
        if((abs(b_0)) > tolerance_1)
        {
            float _S29 = 0.5f * first_6 / b_0;

#line 187
            (&result_2)->second_4 = _S29;

#line 187
            (&result_2)->first_5 = _S29;

#line 185
        }
        else
        {



            (&result_2)->code_0 = 0U;

#line 185
        }

#line 170
    }

#line 193
    return result_2;
}


#line 215
bool gooRootAt_0(const GooAxisRoots_0 thread* roots_0, uint slot_0, float thread* root_1)
{
    *root_1 = 0.0f;

#line 217
    uint _S30 = roots_0->code_0;
    if((roots_0->code_0) == 0U)
    {

#line 218
        return false;
    }

#line 219
    if(slot_0 == 0U)
    {
        if((_S30 & 1U) == 0U)
        {

#line 221
            return false;
        }

#line 222
        *root_1 = roots_0->first_5;
        return true;
    }
    if(_S30 <= 1U)
    {

#line 225
        return false;
    }

#line 226
    *root_1 = roots_0->second_4;
    return true;
}


#line 196
float gooEndpointDirection_0(const GooQuadraticCurve_0 thread* curve_6, float root_2, bool vertical_16)
{
    float parameter_0 = clamp(root_2, 0.0f, 1.0f);

#line 198
    float _S31 = gooCurveDeriv_1(curve_6, parameter_0, vertical_16);


    float _S32 = abs(_S31);

#line 201
    float _S33 = gooDirTolerance_1(curve_6, vertical_16);

#line 201
    bool _S34;

#line 201
    if(_S32 <= _S33)
    {

#line 201
        if(parameter_0 <= 0.0f)
        {

#line 201
            _S34 = true;

#line 201
        }
        else
        {

#line 201
            _S34 = parameter_0 >= 1.0f;

#line 201
        }

#line 201
    }
    else
    {

#line 201
        _S34 = false;

#line 201
    }

#line 201
    float direction_0;

#line 201
    if(_S34)
    {

#line 201
        float _S35 = gooCurveDeriv_1(curve_6, abs(parameter_0 - 0.00009999999747379f), vertical_16);

#line 201
        direction_0 = _S35;

#line 201
    }
    else
    {

#line 201
        direction_0 = _S31;

#line 201
    }

    return direction_0;
}


#line 196
float gooEndpointDirection_1(const GooQuadraticCurve_0 thread* curve_7, float root_3, bool vertical_17)
{
    float parameter_1 = clamp(root_3, 0.0f, 1.0f);

#line 198
    float _S36 = gooCurveDeriv_1(curve_7, parameter_1, vertical_17);


    float _S37 = abs(_S36);

#line 201
    float _S38 = gooDirTolerance_1(curve_7, vertical_17);

#line 201
    bool _S39;

#line 201
    if(_S37 <= _S38)
    {

#line 201
        if(parameter_1 <= 0.0f)
        {

#line 201
            _S39 = true;

#line 201
        }
        else
        {

#line 201
            _S39 = parameter_1 >= 1.0f;

#line 201
        }

#line 201
    }
    else
    {

#line 201
        _S39 = false;

#line 201
    }

#line 201
    float direction_1;

#line 201
    if(_S39)
    {

#line 201
        float _S40 = gooCurveDeriv_1(curve_7, abs(parameter_1 - 0.00009999999747379f), vertical_17);

#line 201
        direction_1 = _S40;

#line 201
    }
    else
    {

#line 201
        direction_1 = _S36;

#line 201
    }

    return direction_1;
}


#line 121
float gooCurveCoord_0(const GooQuadraticCurve_0 thread* curve_8, float t_2, bool vertical_18)
{
    float inverseT_0 = 1.0f - t_2;
    return inverseT_0 * inverseT_0 * gooRayCoord_0(curve_8->start_0, vertical_18) + 2.0f * inverseT_0 * t_2 * gooRayCoord_0(curve_8->control_0, vertical_18) + t_2 * t_2 * gooRayCoord_0(curve_8->finish_0, vertical_18);
}


#line 206
float gooRayDistance_0(const GooQuadraticCurve_0 thread* curve_9, float2 point_3, float root_4, bool forward_0, bool vertical_19)
{

#line 206
    thread GooQuadraticCurve_0 _S41 = *curve_9;

    (&_S41)->start_0 = (&_S41)->start_0 - point_3;
    (&_S41)->control_0 = (&_S41)->control_0 - point_3;
    (&_S41)->finish_0 = (&_S41)->finish_0 - point_3;
    float _S42 = clamp(root_4, 0.0f, 1.0f);

#line 211
    thread GooQuadraticCurve_0 _S43 = _S41;

#line 211
    float _S44 = gooCurveCoord_0(&_S43, _S42, vertical_19);

#line 211
    float _S45;
    if(forward_0)
    {

#line 212
        _S45 = _S44;

#line 212
    }
    else
    {

#line 212
        _S45 = - _S44;

#line 212
    }

#line 212
    return _S45;
}


#line 206
float gooRayDistance_1(const GooQuadraticCurve_0 thread* curve_10, float2 point_4, float root_5, bool forward_1, bool vertical_20)
{

#line 206
    thread GooQuadraticCurve_0 _S46 = *curve_10;

    (&_S46)->start_0 = (&_S46)->start_0 - point_4;
    (&_S46)->control_0 = (&_S46)->control_0 - point_4;
    (&_S46)->finish_0 = (&_S46)->finish_0 - point_4;
    float _S47 = clamp(root_5, 0.0f, 1.0f);

#line 211
    thread GooQuadraticCurve_0 _S48 = _S46;

#line 211
    float _S49 = gooCurveCoord_0(&_S48, _S47, vertical_20);

#line 211
    float _S50;
    if(forward_1)
    {

#line 212
        _S50 = _S49;

#line 212
    }
    else
    {

#line 212
        _S50 = - _S49;

#line 212
    }

#line 212
    return _S50;
}


#line 292
void gooAccumulateRootDirections_0(float distancePixels_0, float rootSign_0, bool includeWeight_0, float thread* value_2, float thread* weight_0, float thread* oppositeValue_0, float thread* oppositeWeight_0)
{
    bool _S51;

    if(isnan(distancePixels_0))
    {

#line 296
        _S51 = true;

#line 296
    }
    else
    {

#line 296
        _S51 = isinf(distancePixels_0);

#line 296
    }

#line 296
    if(_S51)
    {

#line 296
        return;
    }

#line 296
    float rootWeight_0;
    if(includeWeight_0)
    {

#line 297
        rootWeight_0 = clamp(1.0f - abs(distancePixels_0) * 2.0f, 0.0f, 1.0f);

#line 297
    }
    else
    {

#line 297
        rootWeight_0 = 0.0f;

#line 297
    }
    if(distancePixels_0 >= -0.5f)
    {
        *value_2 = *value_2 + rootSign_0 * clamp(distancePixels_0 + 0.5f, 0.0f, 1.0f);
        *weight_0 = max(*weight_0, rootWeight_0);

#line 298
    }

#line 303
    float oppositeDistance_0 = - distancePixels_0;
    if(oppositeDistance_0 >= -0.5f)
    {
        *oppositeValue_0 = *oppositeValue_0 + rootSign_0 * clamp(oppositeDistance_0 + 0.5f, 0.0f, 1.0f);
        *oppositeWeight_0 = max(*oppositeWeight_0, rootWeight_0);

#line 304
    }

#line 309
    return;
}


#line 405
float2 gooNonZeroAxisCoverage_0(uint device* pathBuffer_20, const GooPathContext_0 thread* ctx_6, float2 point_5, float2 pixelsPerPath_2, const GooAnalyticBand_0 thread* band_1, bool vertical_21, float solveOffset_0, float tolerance_2, bool thread* nearEndpoint_0)
{
    float _S52;

#line 407
    bool _S53;

    *nearEndpoint_0 = false;
    bool forward_2 = (gooRayCoord_0(point_5, vertical_21)) < (band_1->split_0);

#line 410
    uint _S54 = ctx_6->baseWord_9;
    uint _S55 = gooPathIndexBase_0(pathBuffer_20, ctx_6->baseWord_9, vertical_21);

#line 411
    uint _S56;
    if(forward_2)
    {

#line 412
        _S56 = band_1->forwardStart_0;

#line 412
    }
    else
    {

#line 412
        _S56 = band_1->reverseStart_0;

#line 412
    }

#line 412
    uint _S57;
    if(forward_2)
    {

#line 413
        _S57 = band_1->forwardCount_0;

#line 413
    }
    else
    {

#line 413
        _S57 = band_1->reverseCount_0;

#line 413
    }
    uint _S58 = gooPathCurveCount_0(pathBuffer_20, _S54);
    thread float value_3 = 0.0f;
    thread float weight_1 = 0.0f;
    thread float oppositeValue_1 = 0.0f;
    thread float oppositeWeight_1 = 0.0f;

#line 418
    uint index_2 = 0U;
    for(;;)
    {

#line 419
        if(index_2 < _S57)
        {
        }
        else
        {

#line 419
            break;
        }
        uint curveIndex_0 = gooPathWord_0(pathBuffer_20, _S54, _S55 + _S56 + index_2);
        if(curveIndex_0 >= _S58)
        {

#line 422
            index_2 = index_2 + 1U;

#line 419
            continue;
        }

#line 419
        GooQuadraticCurve_0 _S59 = gooCurveAt_0(pathBuffer_20, ctx_6, curveIndex_0);

#line 419
        thread GooQuadraticCurve_0 _S60 = _S59;

#line 424
        thread bool tangent_1;

#line 424
        bool _S61 = gooNearContourEndpoint_0(&_S60, point_5, pixelsPerPath_2, vertical_21, tolerance_2, &tangent_1);

        if(*nearEndpoint_0)
        {

#line 426
            _S53 = true;

#line 426
        }
        else
        {

#line 426
            if(solveOffset_0 == 0.0f)
            {

#line 426
                _S53 = _S61;

#line 426
            }
            else
            {

#line 426
                _S53 = false;

#line 426
            }

#line 426
        }

#line 426
        *nearEndpoint_0 = _S53;

#line 426
        thread GooQuadraticCurve_0 _S62 = _S59;

#line 426
        GooAxisRoots_0 _S63 = gooSolveRoots_0(&_S62, point_5, vertical_21, solveOffset_0);

#line 426
        uint slot_1 = 0U;


        for(;;)
        {

#line 429
            if(slot_1 < 2U)
            {
            }
            else
            {

#line 429
                break;
            }

#line 429
            thread GooAxisRoots_0 _S64 = _S63;

            thread float root_6;

#line 431
            bool _S65 = gooRootAt_0(&_S64, slot_1, &root_6);

#line 431
            bool _S66;
            if(_S65)
            {

#line 432
                _S66 = isfinite(root_6);

#line 432
            }
            else
            {

#line 432
                _S66 = false;

#line 432
            }

#line 432
            if(_S66)
            {

#line 432
                thread GooQuadraticCurve_0 _S67 = _S59;

#line 432
                float _S68 = gooEndpointDirection_0(&_S67, root_6, vertical_21);


                float _S69 = abs(_S68);

#line 435
                thread GooQuadraticCurve_0 _S70 = _S59;

#line 435
                float _S71 = gooDirTolerance_0(&_S70, vertical_21);

#line 435
                if(!(_S69 <= _S71))
                {

#line 435
                    thread GooQuadraticCurve_0 _S72 = _S59;

#line 435
                    float _S73 = gooRayDistance_0(&_S72, point_5, root_6, forward_2, vertical_21);


                    float _S74 = _S73 * gooRayCoord_0(pixelsPerPath_2, vertical_21);

#line 438
                    bool _S75;
                    if(vertical_21)
                    {

#line 439
                        _S75 = _S68 < 0.0f;

#line 439
                    }
                    else
                    {

#line 439
                        _S75 = _S68 > 0.0f;

#line 439
                    }

#line 439
                    if(_S75)
                    {

#line 439
                        _S52 = 1.0f;

#line 439
                    }
                    else
                    {

#line 439
                        _S52 = -1.0f;

#line 439
                    }

#line 437
                    gooAccumulateRootDirections_0(_S74, _S52, !tangent_1, &value_3, &weight_1, &oppositeValue_1, &oppositeWeight_1);

#line 435
                }

#line 432
            }

#line 429
            slot_1 = slot_1 + 1U;

#line 429
        }

#line 419
        index_2 = index_2 + 1U;

#line 419
    }

#line 446
    if(forward_2)
    {

#line 446
        _S52 = value_3;

#line 446
    }
    else
    {

#line 446
        _S52 = - value_3;

#line 446
    }

#line 446
    float _S76 = weight_1;

#line 446
    float _S77;
    if(forward_2)
    {

#line 447
        _S77 = - oppositeValue_1;

#line 447
    }
    else
    {

#line 447
        _S77 = oppositeValue_1;

#line 447
    }

#line 447
    float _S78 = oppositeWeight_1;
    if(oppositeWeight_1 > _S76)
    {

#line 448
        _S53 = true;

#line 448
    }
    else
    {

#line 448
        if(_S78 == _S76)
        {

#line 448
            _S53 = (abs(_S77)) > (abs(_S52));

#line 448
        }
        else
        {

#line 448
            _S53 = false;

#line 448
        }

#line 448
    }

#line 448
    if(_S53)
    {
        return float2(_S77, max(_S76, _S78));
    }
    return float2(_S52, max(_S76, _S78));
}


#line 47
struct GooRayAccumulator_0
{
    float value_4;
    float weight_2;
    uint count_1;
    uint parity_0;
    bool overflow_0;
};


#line 47
GooRayAccumulator_0 GooRayAccumulator_x24init_0(float value_5, float weight_3, uint count_2, uint parity_1, bool overflow_1)
{

#line 47
    thread GooRayAccumulator_0 _S79;

    (&_S79)->value_4 = value_5;
    (&_S79)->weight_2 = weight_3;
    (&_S79)->count_1 = count_2;
    (&_S79)->parity_0 = parity_1;
    (&_S79)->overflow_0 = overflow_1;

#line 47
    return _S79;
}


#line 230
bool gooRootHit_0(float2 point_6, const GooQuadraticCurve_0 thread* curve_11, float root_7, bool forward_3, float2 pixelsPerPath_3, bool vertical_22, float thread* distancePixels_1, float thread* direction_2)
{

#line 240
    *distancePixels_1 = 0.0f;
    *direction_2 = 0.0f;
    if(!isfinite(root_7))
    {

#line 242
        return false;
    }

#line 242
    float _S80 = gooEndpointDirection_1(curve_11, root_7, vertical_22);
    *direction_2 = _S80;
    float _S81 = abs(_S80);

#line 244
    float _S82 = gooDirTolerance_1(curve_11, vertical_22);

#line 244
    if(_S81 <= _S82)
    {

#line 244
        return false;
    }

#line 244
    float _S83 = gooRayDistance_1(curve_11, point_6, root_7, forward_3, vertical_22);
    float _S84 = _S83 * gooRayCoord_0(pixelsPerPath_3, vertical_22);

#line 245
    *distancePixels_1 = _S84;

#line 245
    bool _S85;
    if(_S84 < -0.5f)
    {

#line 246
        _S85 = true;

#line 246
    }
    else
    {

#line 246
        _S85 = isnan(*distancePixels_1);

#line 246
    }

#line 246
    if(_S85)
    {

#line 246
        _S85 = true;

#line 246
    }
    else
    {

#line 246
        _S85 = isinf(*distancePixels_1);

#line 246
    }

#line 246
    if(_S85)
    {

#line 246
        return false;
    }

#line 247
    return true;
}


#line 282
bool gooRootFollows_0(float distance_0, uint curveIndex_1, uint slot_2, bool hasLast_0, float lastDistance_0, uint lastCurve_0, uint lastSlot_0)
{

#line 283
    bool _S86;

    if(!hasLast_0)
    {

#line 285
        _S86 = true;

#line 285
    }
    else
    {

#line 285
        _S86 = distance_0 > lastDistance_0;

#line 285
    }

#line 285
    if(_S86)
    {

#line 285
        return true;
    }

#line 286
    if(distance_0 < lastDistance_0)
    {

#line 286
        return false;
    }

#line 287
    if(curveIndex_1 > lastCurve_0)
    {

#line 287
        return true;
    }

#line 288
    if(curveIndex_1 < lastCurve_0)
    {

#line 288
        return false;
    }

#line 289
    return slot_2 > lastSlot_0;
}


#line 272
bool gooRootPrecedes_0(float distance_1, uint curveIndex_2, uint slot_3, bool found_0, float bestDistance_0, uint bestCurve_0, uint bestSlot_0)
{

#line 273
    bool _S87;

    if(!found_0)
    {

#line 275
        _S87 = true;

#line 275
    }
    else
    {

#line 275
        _S87 = distance_1 < bestDistance_0;

#line 275
    }

#line 275
    if(_S87)
    {

#line 275
        return true;
    }

#line 276
    if(distance_1 > bestDistance_0)
    {

#line 276
        return false;
    }

#line 277
    if(curveIndex_2 < bestCurve_0)
    {

#line 277
        return true;
    }

#line 278
    if(curveIndex_2 > bestCurve_0)
    {

#line 278
        return false;
    }

#line 279
    return slot_3 < bestSlot_0;
}


#line 336
void gooAccumulateEvenOddOrdered_0(uint device* pathBuffer_21, const GooPathContext_0 thread* ctx_7, float2 point_7, uint indices_1, uint start_1, uint count_3, bool forward_4, float2 pixelsPerPath_4, bool vertical_23, float solveOffset_1, uint totalParity_0, float thread* value_6, float thread* weight_4)
{

    float bestDistance_1;

#line 339
    float bestDistance_2;

#line 346
    uint _S88 = count_3 * 2U;

#line 346
    uint _S89 = ctx_7->baseWord_9;
    uint _S90 = gooPathCurveCount_0(pathBuffer_21, ctx_7->baseWord_9);

#line 347
    bool hasLast_1 = false;

#line 347
    float lastDistance_1 = 0.0f;

#line 347
    uint lastCurve_1 = 0U;

#line 347
    uint lastSlot_1 = 0U;

#line 347
    uint iteration_0 = 0U;

#line 347
    uint fractionalCount_0 = 0U;
    for(;;)
    {

#line 348
        if(iteration_0 < _S88)
        {
        }
        else
        {

#line 348
            break;
        }

#line 348
        bool found_1 = false;

#line 348
        float bestDistance_3 = 0.0f;

#line 348
        uint bestCurve_1 = 0U;

#line 348
        uint bestSlot_1 = 0U;

#line 348
        bool bestTangent_0 = false;

#line 348
        uint index_3 = 0U;

#line 355
        for(;;)
        {

#line 355
            if(index_3 < count_3)
            {
            }
            else
            {

#line 355
                break;
            }
            uint curveIndex_3 = gooPathWord_0(pathBuffer_21, _S89, indices_1 + start_1 + index_3);

#line 357
            bool found_2;

#line 357
            bool bestTangent_1;

#line 357
            uint bestCurve_2;

#line 357
            uint bestSlot_2;
            if(curveIndex_3 >= _S90)
            {

#line 358
                found_2 = found_1;

#line 358
                bestDistance_1 = bestDistance_3;

#line 358
                bestCurve_2 = bestCurve_1;

#line 358
                bestSlot_2 = bestSlot_1;

#line 358
                bestTangent_1 = bestTangent_0;

#line 355
                uint index_4 = index_3 + 1U;

#line 355
                found_1 = found_2;

#line 355
                bestDistance_3 = bestDistance_1;

#line 355
                bestCurve_1 = bestCurve_2;

#line 355
                bestSlot_1 = bestSlot_2;

#line 355
                bestTangent_0 = bestTangent_1;

#line 355
                index_3 = index_4;

#line 355
                continue;
            }

#line 355
            GooQuadraticCurve_0 _S91 = gooCurveAt_0(pathBuffer_21, ctx_7, curveIndex_3);

#line 355
            float _S92 = gooEndpointTolerance_0(ctx_7, point_7, pixelsPerPath_4, vertical_23);

#line 355
            thread GooQuadraticCurve_0 _S93 = _S91;

#line 360
            thread bool tangent_2;

#line 360
            bool _S94 = gooNearContourEndpoint_0(&_S93, point_7, pixelsPerPath_4, vertical_23, _S92, &tangent_2);

#line 360
            thread GooQuadraticCurve_0 _S95 = _S91;

#line 360
            GooAxisRoots_0 _S96 = gooSolveRoots_0(&_S95, point_7, vertical_23, solveOffset_1);

#line 360
            found_2 = found_1;

#line 360
            bestDistance_1 = bestDistance_3;

#line 360
            bestCurve_2 = bestCurve_1;

#line 360
            bestSlot_2 = bestSlot_1;

#line 360
            bestTangent_1 = bestTangent_0;

#line 360
            uint slot_4 = 0U;

#line 365
            for(;;)
            {

#line 365
                if(slot_4 < 2U)
                {
                }
                else
                {

#line 365
                    break;
                }

#line 365
                thread GooAxisRoots_0 _S97 = _S96;

                thread float root_8;

#line 367
                bool _S98 = gooRootAt_0(&_S97, slot_4, &root_8);
                if(!_S98)
                {

#line 368
                    slot_4 = slot_4 + 1U;

#line 365
                    continue;
                }

#line 365
                thread GooQuadraticCurve_0 _S99 = _S91;



                thread float distancePixels_2;
                thread float direction_3;

#line 370
                bool _S100 = gooRootHit_0(point_7, &_S99, root_8, forward_4, pixelsPerPath_4, vertical_23, &distancePixels_2, &direction_3);

#line 370
                bool _S101;


                if(!_S100)
                {

#line 373
                    _S101 = true;

#line 373
                }
                else
                {

#line 373
                    _S101 = distancePixels_2 >= 0.5f;

#line 373
                }

#line 373
                bool _S102;
                if(_S101)
                {

#line 374
                    _S102 = true;

#line 374
                }
                else
                {

#line 374
                    _S102 = !gooRootFollows_0(distancePixels_2, curveIndex_3, slot_4, hasLast_1, lastDistance_1, lastCurve_1, lastSlot_1);

#line 374
                }

#line 371
                if(_S102)
                {

#line 377
                    slot_4 = slot_4 + 1U;

#line 365
                    continue;
                }

#line 365
                bool found_3;

#line 365
                bool bestTangent_2;

#line 365
                uint bestCurve_3;

#line 365
                uint bestSlot_3;

#line 379
                if(gooRootPrecedes_0(distancePixels_2, curveIndex_3, slot_4, found_2, bestDistance_1, bestCurve_2, bestSlot_2))
                {

#line 379
                    found_3 = true;

#line 379
                    bestDistance_2 = distancePixels_2;

#line 379
                    bestCurve_3 = curveIndex_3;

#line 379
                    bestSlot_3 = slot_4;

#line 379
                    bestTangent_2 = tangent_2;

#line 379
                }
                else
                {

#line 379
                    found_3 = found_2;

#line 379
                    bestDistance_2 = bestDistance_1;

#line 379
                    bestCurve_3 = bestCurve_2;

#line 379
                    bestSlot_3 = bestSlot_2;

#line 379
                    bestTangent_2 = bestTangent_1;

#line 379
                }

#line 379
                found_2 = found_3;

#line 379
                bestDistance_1 = bestDistance_2;

#line 379
                bestCurve_2 = bestCurve_3;

#line 379
                bestSlot_2 = bestSlot_3;

#line 379
                bestTangent_1 = bestTangent_2;

#line 365
                slot_4 = slot_4 + 1U;

#line 365
            }

#line 355
            uint index_4 = index_3 + 1U;

#line 355
            found_1 = found_2;

#line 355
            bestDistance_3 = bestDistance_1;

#line 355
            bestCurve_1 = bestCurve_2;

#line 355
            bestSlot_1 = bestSlot_2;

#line 355
            bestTangent_0 = bestTangent_1;

#line 355
            index_3 = index_4;

#line 355
        }

#line 390
        if(!found_1)
        {

#line 390
            break;
        }

#line 391
        float amount_0 = clamp(bestDistance_3 + 0.5f, 0.0f, 1.0f);
        if((fractionalCount_0 & 1U) == 0U)
        {

#line 392
            bestDistance_1 = 1.0f;

#line 392
        }
        else
        {

#line 392
            bestDistance_1 = -1.0f;

#line 392
        }
        *value_6 = *value_6 + bestDistance_1 * amount_0;
        float _S103 = *weight_4;

#line 394
        if(bestTangent_0)
        {

#line 394
            bestDistance_2 = 0.0f;

#line 394
        }
        else
        {

#line 394
            bestDistance_2 = clamp(1.0f - abs(bestDistance_3) * 2.0f, 0.0f, 1.0f);

#line 394
        }

#line 394
        *weight_4 = max(_S103, bestDistance_2);
        uint _S104 = fractionalCount_0 + 1U;

#line 348
        uint iteration_1 = iteration_0 + 1U;

#line 348
        hasLast_1 = true;

#line 348
        lastDistance_1 = bestDistance_3;

#line 348
        lastCurve_1 = bestCurve_1;

#line 348
        lastSlot_1 = bestSlot_1;

#line 348
        iteration_0 = iteration_1;

#line 348
        fractionalCount_0 = _S104;

#line 348
    }

#line 401
    uint _S105 = fractionalCount_0 & 1U;
    if((totalParity_0 ^ _S105) != 0U)
    {

#line 402
        if(_S105 == 0U)
        {

#line 402
            lastDistance_1 = 1.0f;

#line 402
        }
        else
        {

#line 402
            lastDistance_1 = -1.0f;

#line 402
        }

#line 402
        *value_6 = *value_6 + lastDistance_1;

#line 402
    }
    return;
}


#line 455
float2 gooAxisCoverageAt_0(uint device* pathBuffer_22, const GooPathContext_0 thread* ctx_8, float2 point_8, float2 pixelsPerPath_5, const GooAnalyticBand_0 thread* band_2, bool vertical_24, float solveOffset_2, bool thread* nearEndpoint_1)
{
    GooRayAccumulator_0 forwardRay_0;

#line 457
    uint slot_5;

#line 457
    uint side_0;

#line 457
    bool _S106;

#line 457
    float _S107;

#line 457
    uint insert_0;

    *nearEndpoint_1 = false;

#line 459
    float _S108 = gooEndpointTolerance_0(ctx_8, point_8, pixelsPerPath_5, vertical_24);

    if((ctx_8->fillRule_1) != 1U)
    {

#line 461
        float2 _S109 = gooNonZeroAxisCoverage_0(pathBuffer_22, ctx_8, point_8, pixelsPerPath_5, band_2, vertical_24, solveOffset_2, _S108, nearEndpoint_1);

        return _S109;
    }

    bool forward_5 = (gooRayCoord_0(point_8, vertical_24)) < (band_2->split_0);

#line 466
    uint _S110 = ctx_8->baseWord_9;
    uint _S111 = gooPathIndexBase_0(pathBuffer_22, ctx_8->baseWord_9, vertical_24);
    uint _S112 = gooPathCurveCount_0(pathBuffer_22, _S110);
    thread array<float, int(64)> distances_0;

#line 469
    distances_0[int(0)] = 0.0f;

#line 469
    distances_0[int(1)] = 0.0f;

#line 469
    distances_0[int(2)] = 0.0f;

#line 469
    distances_0[int(3)] = 0.0f;

#line 469
    distances_0[int(4)] = 0.0f;

#line 469
    distances_0[int(5)] = 0.0f;

#line 469
    distances_0[int(6)] = 0.0f;

#line 469
    distances_0[int(7)] = 0.0f;

#line 469
    distances_0[int(8)] = 0.0f;

#line 469
    distances_0[int(9)] = 0.0f;

#line 469
    distances_0[int(10)] = 0.0f;

#line 469
    distances_0[int(11)] = 0.0f;

#line 469
    distances_0[int(12)] = 0.0f;

#line 469
    distances_0[int(13)] = 0.0f;

#line 469
    distances_0[int(14)] = 0.0f;

#line 469
    distances_0[int(15)] = 0.0f;

#line 469
    distances_0[int(16)] = 0.0f;

#line 469
    distances_0[int(17)] = 0.0f;

#line 469
    distances_0[int(18)] = 0.0f;

#line 469
    distances_0[int(19)] = 0.0f;

#line 469
    distances_0[int(20)] = 0.0f;

#line 469
    distances_0[int(21)] = 0.0f;

#line 469
    distances_0[int(22)] = 0.0f;

#line 469
    distances_0[int(23)] = 0.0f;

#line 469
    distances_0[int(24)] = 0.0f;

#line 469
    distances_0[int(25)] = 0.0f;

#line 469
    distances_0[int(26)] = 0.0f;

#line 469
    distances_0[int(27)] = 0.0f;

#line 469
    distances_0[int(28)] = 0.0f;

#line 469
    distances_0[int(29)] = 0.0f;

#line 469
    distances_0[int(30)] = 0.0f;

#line 469
    distances_0[int(31)] = 0.0f;

#line 469
    distances_0[int(32)] = 0.0f;

#line 469
    distances_0[int(33)] = 0.0f;

#line 469
    distances_0[int(34)] = 0.0f;

#line 469
    distances_0[int(35)] = 0.0f;

#line 469
    distances_0[int(36)] = 0.0f;

#line 469
    distances_0[int(37)] = 0.0f;

#line 469
    distances_0[int(38)] = 0.0f;

#line 469
    distances_0[int(39)] = 0.0f;

#line 469
    distances_0[int(40)] = 0.0f;

#line 469
    distances_0[int(41)] = 0.0f;

#line 469
    distances_0[int(42)] = 0.0f;

#line 469
    distances_0[int(43)] = 0.0f;

#line 469
    distances_0[int(44)] = 0.0f;

#line 469
    distances_0[int(45)] = 0.0f;

#line 469
    distances_0[int(46)] = 0.0f;

#line 469
    distances_0[int(47)] = 0.0f;

#line 469
    distances_0[int(48)] = 0.0f;

#line 469
    distances_0[int(49)] = 0.0f;

#line 469
    distances_0[int(50)] = 0.0f;

#line 469
    distances_0[int(51)] = 0.0f;

#line 469
    distances_0[int(52)] = 0.0f;

#line 469
    distances_0[int(53)] = 0.0f;

#line 469
    distances_0[int(54)] = 0.0f;

#line 469
    distances_0[int(55)] = 0.0f;

#line 469
    distances_0[int(56)] = 0.0f;

#line 469
    distances_0[int(57)] = 0.0f;

#line 469
    distances_0[int(58)] = 0.0f;

#line 469
    distances_0[int(59)] = 0.0f;

#line 469
    distances_0[int(60)] = 0.0f;

#line 469
    distances_0[int(61)] = 0.0f;

#line 469
    distances_0[int(62)] = 0.0f;

#line 469
    distances_0[int(63)] = 0.0f;
    GooRayAccumulator_0 _S113 = GooRayAccumulator_x24init_0(0.0f, 0.0f, 0U, 0U, false);

#line 470
    uint _S114 = band_2->forwardStart_0;

#line 470
    uint _S115 = band_2->forwardCount_0;

#line 470
    GooRayAccumulator_0 forwardRay_1 = _S113;

#line 470
    GooRayAccumulator_0 reverseRay_0 = _S113;

#line 470
    uint index_5 = 0U;



    for(;;)
    {

#line 474
        if(index_5 < _S115)
        {
        }
        else
        {

#line 474
            break;
        }
        uint curveIndex_4 = gooPathWord_0(pathBuffer_22, _S110, _S111 + _S114 + index_5);
        if(curveIndex_4 >= _S112)
        {

#line 477
            index_5 = index_5 + 1U;

#line 474
            continue;
        }

#line 474
        GooQuadraticCurve_0 _S116 = gooCurveAt_0(pathBuffer_22, ctx_8, curveIndex_4);

#line 474
        thread GooQuadraticCurve_0 _S117 = _S116;

#line 479
        thread bool tangent_3;

#line 479
        bool _S118 = gooNearContourEndpoint_0(&_S117, point_8, pixelsPerPath_5, vertical_24, _S108, &tangent_3);

        if(*nearEndpoint_1)
        {

#line 481
            _S106 = true;

#line 481
        }
        else
        {

#line 481
            if(solveOffset_2 == 0.0f)
            {

#line 481
                _S106 = _S118;

#line 481
            }
            else
            {

#line 481
                _S106 = false;

#line 481
            }

#line 481
        }

#line 481
        *nearEndpoint_1 = _S106;

#line 481
        thread GooQuadraticCurve_0 _S119 = _S116;

#line 481
        GooAxisRoots_0 _S120 = gooSolveRoots_0(&_S119, point_8, vertical_24, solveOffset_2);

#line 481
        forwardRay_0 = forwardRay_1;

#line 481
        GooRayAccumulator_0 reverseRay_1 = reverseRay_0;

#line 481
        slot_5 = 0U;


        for(;;)
        {

#line 484
            if(slot_5 < 2U)
            {
            }
            else
            {

#line 484
                break;
            }

#line 484
            thread GooAxisRoots_0 _S121 = _S120;

            thread float root_9;

#line 486
            bool _S122 = gooRootAt_0(&_S121, slot_5, &root_9);

#line 486
            GooRayAccumulator_0 forwardRay_2;

#line 486
            GooRayAccumulator_0 reverseRay_2;
            if(!_S122)
            {

#line 487
                forwardRay_2 = forwardRay_0;

#line 487
                reverseRay_2 = reverseRay_1;

#line 484
                uint slot_6 = slot_5 + 1U;

#line 484
                forwardRay_0 = forwardRay_2;

#line 484
                reverseRay_1 = reverseRay_2;

#line 484
                slot_5 = slot_6;

#line 484
                continue;
            }

#line 484
            forwardRay_2 = forwardRay_0;

#line 484
            reverseRay_2 = reverseRay_1;

#line 484
            side_0 = 0U;

#line 489
            for(;;)
            {

#line 489
                if(side_0 < 2U)
                {
                }
                else
                {

#line 489
                    break;
                }
                bool forwardSide_0 = side_0 == 0U;

#line 491
                thread GooQuadraticCurve_0 _S123 = _S116;
                thread float distancePixels_3;
                thread float direction_4;

#line 493
                bool _S124 = gooRootHit_0(point_8, &_S123, root_9, forwardSide_0, pixelsPerPath_5, vertical_24, &distancePixels_3, &direction_4);
                if(!_S124)
                {

                    side_0 = side_0 + 1U;

#line 489
                    continue;
                }

#line 499
                thread GooRayAccumulator_0 ray_0;

#line 499
                GooRayAccumulator_0 _S125;

#line 499
                if(forwardSide_0)
                {

#line 499
                    _S125 = forwardRay_2;

#line 499
                }
                else
                {

#line 499
                    _S125 = reverseRay_2;

#line 499
                }

#line 499
                ray_0 = _S125;
                float _S126 = (&ray_0)->weight_2;

#line 500
                if(tangent_3)
                {

#line 500
                    _S107 = 0.0f;

#line 500
                }
                else
                {

#line 500
                    _S107 = clamp(1.0f - abs(distancePixels_3) * 2.0f, 0.0f, 1.0f);

#line 500
                }

#line 500
                (&ray_0)->weight_2 = max(_S126, _S107);
                (&ray_0)->parity_0 = ((&ray_0)->parity_0) ^ 1U;
                if(distancePixels_3 < 0.5f)
                {
                    if(((&ray_0)->count_1) == 32U)
                    {
                        (&ray_0)->overflow_0 = true;

#line 504
                    }
                    else
                    {

#line 504
                        uint base_2;

#line 510
                        if(forwardSide_0)
                        {

#line 510
                            base_2 = 0U;

#line 510
                        }
                        else
                        {

#line 510
                            base_2 = 32U;

#line 510
                        }
                        uint _S127 = (&ray_0)->count_1;

#line 511
                        uint existing_0 = 0U;
                        for(;;)
                        {

#line 512
                            if(existing_0 < ((&ray_0)->count_1))
                            {
                            }
                            else
                            {

#line 512
                                insert_0 = _S127;

#line 512
                                break;
                            }
                            if(distancePixels_3 < distances_0[base_2 + existing_0])
                            {

#line 514
                                insert_0 = existing_0;


                                break;
                            }

#line 512
                            existing_0 = existing_0 + 1U;

#line 512
                        }

#line 512
                        uint move_0 = (&ray_0)->count_1;

#line 520
                        for(;;)
                        {

#line 520
                            if(move_0 > insert_0)
                            {
                            }
                            else
                            {

#line 520
                                break;
                            }
                            uint _S128 = base_2 + move_0;

#line 522
                            distances_0[_S128] = distances_0[_S128 - 1U];

#line 520
                            move_0 = move_0 - 1U;

#line 520
                        }



                        distances_0[base_2 + insert_0] = distancePixels_3;
                        (&ray_0)->count_1 = (&ray_0)->count_1 + 1U;

#line 504
                    }

#line 502
                }

#line 502
                GooRayAccumulator_0 forwardRay_3;

#line 502
                GooRayAccumulator_0 reverseRay_3;

#line 528
                if(forwardSide_0)
                {

#line 528
                    forwardRay_3 = ray_0;

#line 528
                    reverseRay_3 = reverseRay_2;

#line 528
                }
                else
                {

#line 528
                    forwardRay_3 = forwardRay_2;

#line 528
                    reverseRay_3 = ray_0;

#line 528
                }

#line 528
                forwardRay_2 = forwardRay_3;

#line 528
                reverseRay_2 = reverseRay_3;

#line 489
                side_0 = side_0 + 1U;

#line 489
            }

#line 484
            uint slot_6 = slot_5 + 1U;

#line 484
            forwardRay_0 = forwardRay_2;

#line 484
            reverseRay_1 = reverseRay_2;

#line 484
            slot_5 = slot_6;

#line 484
        }

#line 484
        forwardRay_1 = forwardRay_0;

#line 484
        reverseRay_0 = reverseRay_1;

#line 474
        index_5 = index_5 + 1U;

#line 474
    }

#line 474
    slot_5 = 0U;

#line 535
    for(;;)
    {

#line 535
        if(slot_5 < 2U)
        {
        }
        else
        {

#line 535
            break;
        }
        bool forwardSide_1 = slot_5 == 0U;
        thread GooRayAccumulator_0 ray_1;

#line 538
        if(forwardSide_1)
        {

#line 538
            forwardRay_0 = forwardRay_1;

#line 538
        }
        else
        {

#line 538
            forwardRay_0 = reverseRay_0;

#line 538
        }

#line 538
        ray_1 = forwardRay_0;
        if((&ray_1)->overflow_0)
        {
            (&ray_1)->weight_2 = 0.0f;

            if(forwardSide_1)
            {

#line 543
                index_5 = _S114;

#line 543
            }
            else
            {

#line 543
                index_5 = band_2->reverseStart_0;

#line 543
            }
            if(forwardSide_1)
            {

#line 544
                side_0 = _S115;

#line 544
            }
            else
            {

#line 544
                side_0 = band_2->reverseCount_0;

#line 544
            }

#line 544
            gooAccumulateEvenOddOrdered_0(pathBuffer_22, ctx_8, point_8, _S111, index_5, side_0, forwardSide_1, pixelsPerPath_5, vertical_24, solveOffset_2, (&ray_1)->parity_0, &(&ray_1)->value_4, &(&ray_1)->weight_2);

#line 539
        }
        else
        {

#line 550
            if(forwardSide_1)
            {

#line 550
                index_5 = 0U;

#line 550
            }
            else
            {

#line 550
                index_5 = 32U;

#line 550
            }

#line 550
            side_0 = 0U;
            for(;;)
            {

#line 551
                if(side_0 < ((&ray_1)->count_1))
                {
                }
                else
                {

#line 551
                    break;
                }
                float amount_1 = clamp(distances_0[index_5 + side_0] + 0.5f, 0.0f, 1.0f);
                if((side_0 & 1U) == 0U)
                {

#line 554
                    _S107 = amount_1;

#line 554
                }
                else
                {

#line 554
                    _S107 = - amount_1;

#line 554
                }

#line 554
                (&ray_1)->value_4 = (&ray_1)->value_4 + _S107;

#line 551
                side_0 = side_0 + 1U;

#line 551
            }

#line 557
            if((((&ray_1)->parity_0) ^ (((&ray_1)->count_1) & 1U)) != 0U)
            {

#line 557
                if((((&ray_1)->count_1) & 1U) == 0U)
                {

#line 557
                    _S107 = 1.0f;

#line 557
                }
                else
                {

#line 557
                    _S107 = -1.0f;

#line 557
                }

#line 557
                (&ray_1)->value_4 = (&ray_1)->value_4 + _S107;

#line 557
            }

#line 539
        }

#line 559
        if(forwardSide_1)
        {

#line 559
            forwardRay_1 = ray_1;

#line 559
        }
        else
        {

#line 559
            reverseRay_0 = ray_1;

#line 559
        }

#line 535
        slot_5 = slot_5 + 1U;

#line 535
    }

#line 563
    float2 forwardCoverage_0 = float2(forwardRay_1.value_4, forwardRay_1.weight_2);
    float2 reverseCoverage_0 = float2(- reverseRay_0.value_4, reverseRay_0.weight_2);

#line 564
    float2 primary_0;
    if(forward_5)
    {

#line 565
        primary_0 = forwardCoverage_0;

#line 565
    }
    else
    {

#line 565
        primary_0 = reverseCoverage_0;

#line 565
    }

#line 565
    float2 opposite_0;
    if(forward_5)
    {

#line 566
        opposite_0 = reverseCoverage_0;

#line 566
    }
    else
    {

#line 566
        opposite_0 = forwardCoverage_0;

#line 566
    }
    float _S129 = opposite_0.y;

#line 567
    float _S130 = primary_0.y;

#line 567
    if(_S129 > _S130)
    {

#line 567
        _S106 = true;

#line 567
    }
    else
    {

#line 567
        if(_S129 == _S130)
        {

#line 567
            _S106 = (abs(opposite_0.x)) > (abs(primary_0.x));

#line 567
        }
        else
        {

#line 567
            _S106 = false;

#line 567
        }

#line 567
    }

#line 567
    if(_S106)
    {
        return float2(opposite_0.x, max(_S130, _S129));
    }
    return float2(primary_0.x, max(_S130, _S129));
}

float2 gooAxisCoverage_0(uint device* pathBuffer_23, const GooPathContext_0 thread* ctx_9, float2 point_9, float2 pixelsPerPath_6, const GooAnalyticBand_0 thread* band_3, bool vertical_25)
{

#line 574
    float _S131 = gooEndpointTolerance_0(ctx_9, point_9, pixelsPerPath_6, vertical_25);

    float _S132 = _S131 * 2.0f;

#line 576
    float weight_5 = 0.0f;

#line 576
    uint sample_0 = 0U;

#line 576
    float value_7 = 0.0f;


    for(;;)
    {

#line 579
        if(sample_0 < 3U)
        {
        }
        else
        {

#line 579
            break;
        }
        bool _S133 = sample_0 == 0U;

#line 581
        float offset_3;

#line 581
        if(_S133)
        {

#line 581
            offset_3 = 0.0f;

#line 581
        }
        else
        {

#line 581
            if(sample_0 == 1U)
            {

#line 581
                offset_3 = - _S132;

#line 581
            }
            else
            {

#line 581
                offset_3 = _S132;

#line 581
            }

#line 581
        }

#line 581
        GooAnalyticBand_0 sampleBand_0;
        if(_S133)
        {

#line 582
            sampleBand_0 = *band_3;

#line 582
        }
        else
        {

#line 582
            GooAnalyticBand_0 _S134 = gooBandAt_0(pathBuffer_23, ctx_9, gooSolveCoord_0(point_9, vertical_25), vertical_25, offset_3);

#line 582
            sampleBand_0 = _S134;

#line 582
        }

#line 582
        thread GooAnalyticBand_0 _S135 = sampleBand_0;

        thread bool nearEndpoint_2;

#line 584
        float2 _S136 = gooAxisCoverageAt_0(pathBuffer_23, ctx_9, point_9, pixelsPerPath_6, &_S135, vertical_25, offset_3, &nearEndpoint_2);

        if(_S133)
        {
            if(!nearEndpoint_2)
            {

#line 588
                return _S136;
            }

#line 586
        }
        else
        {



            float value_8 = value_7 + _S136.x * 0.5f;

#line 592
            weight_5 = max(weight_5, _S136.y);

#line 592
            value_7 = value_8;

#line 586
        }

#line 579
        sample_0 = sample_0 + 1U;

#line 579
    }

#line 596
    return float2(value_7, weight_5);
}


#line 622
float gooEvaluatePathCoverage_0(uint device* pathBuffer_24, uint baseWord_16, uint fillRule_2, float2 pathPos_0, float2 pixelsPerPath_7, bool subtractHeaderOrigin_0)
{

    if(!gooValidPathHeader_0(pathBuffer_24, baseWord_16, fillRule_2))
    {

#line 625
        return 0.0f;
    }

#line 626
    float2 headerOrigin_0 = float2(gooPathFloat_0(pathBuffer_24, baseWord_16, 8U), gooPathFloat_0(pathBuffer_24, baseWord_16, 9U));
    thread GooPathContext_0 ctx_10;
    (&ctx_10)->baseWord_9 = baseWord_16;
    (&ctx_10)->fillRule_1 = fillRule_2;
    (&ctx_10)->origin_0 = headerOrigin_0;
    (&ctx_10)->extent_0 = float2(gooPathFloat_0(pathBuffer_24, baseWord_16, 10U), gooPathFloat_0(pathBuffer_24, baseWord_16, 11U)) - headerOrigin_0;

#line 631
    float2 point_10;
    if(subtractHeaderOrigin_0)
    {

#line 632
        point_10 = pathPos_0 - headerOrigin_0;

#line 632
    }
    else
    {

#line 632
        point_10 = pathPos_0;

#line 632
    }
    float2 pixels_1 = max(pixelsPerPath_7, float2(0.0000152587890625f) );
    float2 margin_1 = float2(1.0f)  / pixels_1;
    float _S137 = point_10.x;

#line 635
    float _S138 = margin_1.x;

#line 635
    bool _S139;

#line 635
    if(_S137 < (- _S138))
    {

#line 635
        _S139 = true;

#line 635
    }
    else
    {

#line 635
        _S139 = (point_10.y) < (- margin_1.y);

#line 635
    }
    if(_S139)
    {

#line 636
        _S139 = true;

#line 636
    }
    else
    {

#line 636
        _S139 = _S137 > ((&ctx_10)->extent_0.x + _S138);

#line 636
    }

#line 636
    if(_S139)
    {

#line 636
        _S139 = true;

#line 636
    }
    else
    {

#line 636
        _S139 = (point_10.y) > ((&ctx_10)->extent_0.y + margin_1.y);

#line 636
    }

#line 635
    if(_S139)
    {

        return 0.0f;
    }
    float _S140 = point_10.y;

#line 640
    thread GooPathContext_0 _S141 = ctx_10;

#line 640
    GooAnalyticBand_0 _S142 = gooBandAt_0(pathBuffer_24, &_S141, _S140, false, 0.0f);

#line 640
    thread GooPathContext_0 _S143 = ctx_10;

#line 640
    GooAnalyticBand_0 _S144 = gooBandAt_0(pathBuffer_24, &_S143, _S137, true, 0.0f);

    float _S145 = 1.0f / pixels_1.x;

#line 642
    thread GooPathContext_0 _S146 = ctx_10;

#line 642
    thread GooAnalyticBand_0 _S147 = _S142;

#line 642
    bool _S148 = gooOutsideBand_0(pathBuffer_24, &_S146, _S137, _S145, &_S147, false);
    if(_S148)
    {

#line 643
        float _S149 = 1.0f / pixels_1.y;

#line 643
        thread GooPathContext_0 _S150 = ctx_10;

#line 643
        thread GooAnalyticBand_0 _S151 = _S144;

#line 643
        bool _S152 = gooOutsideBand_0(pathBuffer_24, &_S150, _S140, _S149, &_S151, true);

#line 643
        _S139 = _S152;

#line 643
    }
    else
    {

#line 643
        _S139 = false;

#line 643
    }

#line 642
    if(_S139)
    {

        return 0.0f;
    }
    thread array<float2, int(2)> axes_0;

#line 647
    uint axis_0 = 0U;

    for(;;)
    {

#line 649
        if(axis_0 < 2U)
        {
        }
        else
        {

#line 649
            break;
        }
        bool vertical_26 = axis_0 == 1U;

#line 651
        GooAnalyticBand_0 band_4;
        if(vertical_26)
        {

#line 652
            band_4 = _S144;

#line 652
        }
        else
        {

#line 652
            band_4 = _S142;

#line 652
        }

#line 652
        thread GooPathContext_0 _S153 = ctx_10;

#line 652
        thread GooAnalyticBand_0 _S154 = band_4;

#line 652
        float2 _S155 = gooAxisCoverage_0(pathBuffer_24, &_S153, point_10, pixels_1, &_S154, vertical_26);
        axes_0[axis_0] = _S155;

#line 649
        axis_0 = axis_0 + 1U;

#line 649
    }

#line 657
    float _S156 = axes_0[int(0)].x;

#line 657
    float _S157 = axes_0[int(0)].y;

#line 657
    float _S158 = axes_0[int(1)].x;

#line 657
    float _S159 = axes_0[int(1)].y;

    return clamp(max(abs(_S156 * _S157 + _S158 * _S159) / max(_S157 + _S159, 0.0000152587890625f), min(abs(_S156), abs(_S158))), 0.0f, 1.0f);
}


#line 26 "/work/Goo/Shaders/Vulkan/Source/path_stroke_eval.slang"
float gooStrokeFloat_0(uint device* strokeBuffer_0, uint offset_4)
{

#line 26
    return (as_type<float>((strokeBuffer_0[offset_4])));
}


#line 7
struct GooStrokeState_0
{
    float4 matrix_0;
    uint metrics_0;
    uint localMetrics_0;
    float metricScale_0;
    uint dashes_0;
    uint dashCount_0;
    uint cap_0;
    uint join_0;
    float halfWidth_0;
    float miterLimit_0;
    float trimStart_0;
    float trimEnd_0;
    float dashOffset_0;
    float dashTotal_0;
    bool measured_0;
};


#line 30
float gooStrokePrefix_0(uint device* pathBuffer_25, uint device* strokeBuffer_1, uint baseWord_17, const GooStrokeState_0 thread* state_0, uint index_6)
{

#line 30
    uint _S160 = state_0->localMetrics_0;

#line 30
    float _S161;


    if((state_0->localMetrics_0) != 0U)
    {

#line 33
        _S161 = gooPathFloat_0(pathBuffer_25, baseWord_17, _S160 + index_6 * 2U) * state_0->metricScale_0;

#line 33
    }
    else
    {

#line 33
        _S161 = gooStrokeFloat_0(strokeBuffer_1, state_0->metrics_0 + index_6 * 2U);

#line 33
    }

#line 32
    return _S161;
}


#line 1 "/work/Goo/Shaders/Vulkan/Source/path_stroke_math.slang"
float2 strokePoint_0(float2 a_1, float2 b_1, float2 c_0, float t_3)
{
    float2 _S162 = float2(t_3) ;

#line 3
    return mix(mix(a_1, b_1, _S162), mix(b_1, c_0, _S162), _S162);
}


#line 378 "/work/Goo/Shaders/Vulkan/Source/path_stroke_eval.slang"
float gooStrokeMinimumY_0(const GooQuadraticCurve_0 thread* curve_12)
{

#line 378
    float2 _S163 = curve_12->start_0;

    float _S164 = curve_12->start_0.y;

#line 380
    float2 _S165 = curve_12->finish_0;

#line 380
    float _S166 = curve_12->finish_0.y;

#line 380
    float _S167 = min(_S164, _S166);

#line 380
    float2 _S168 = curve_12->control_0;
    float _S169 = curve_12->control_0.y;

#line 381
    float denominator_0 = _S164 - 2.0f * _S169 + _S166;

#line 381
    float result_3;
    if((abs(denominator_0)) > 9.99999968265522539e-21f)
    {
        float t_4 = (_S164 - _S169) / denominator_0;

#line 384
        bool _S170;
        if(t_4 > 0.0f)
        {

#line 385
            _S170 = t_4 < 1.0f;

#line 385
        }
        else
        {

#line 385
            _S170 = false;

#line 385
        }

#line 385
        if(_S170)
        {

#line 385
            result_3 = min(_S167, strokePoint_0(_S163, _S168, _S165, t_4).y);

#line 385
        }
        else
        {

#line 385
            result_3 = _S167;

#line 385
        }

#line 382
    }
    else
    {

#line 382
        result_3 = _S167;

#line 382
    }

#line 387
    return result_3;
}


#line 37
float gooStrokeCurveLength_0(uint device* pathBuffer_26, uint device* strokeBuffer_2, uint baseWord_18, const GooStrokeState_0 thread* state_1, uint index_7)
{

#line 37
    uint _S171 = state_1->localMetrics_0;

#line 37
    float _S172;


    if((state_1->localMetrics_0) != 0U)
    {

#line 40
        _S172 = gooPathFloat_0(pathBuffer_26, baseWord_18, _S171 + index_7 * 2U + 1U) * state_1->metricScale_0;

#line 40
    }
    else
    {

#line 40
        _S172 = gooStrokeFloat_0(strokeBuffer_2, state_1->metrics_0 + index_7 * 2U + 1U);

#line 40
    }

#line 39
    return _S172;
}


#line 28
float2 gooStrokeHost_0(float2 point_11, const GooStrokeState_0 thread* state_2)
{

#line 28
    return float2(dot(state_2->matrix_0.xy, point_11), dot(state_2->matrix_0.zw, point_11));
}


#line 15 "/work/Goo/Shaders/Vulkan/Source/path_stroke_math.slang"
float strokeLengthPrimitive_0(float a_2, float b_2, float c_1, float t_5)
{
    float _S173 = a_2 * t_5;

#line 17
    float x_0 = _S173 + b_2;

    float _S174 = max(a_2 * c_1 - b_2 * b_2, 0.0f);
    float _S175 = 2.0f * a_2;

#line 20
    float value_9 = x_0 * sqrt(max(_S173 * t_5 + 2.0f * b_2 * t_5 + c_1, 0.0f)) / _S175;

#line 20
    float value_10;
    if(_S174 > 1.00000001335143196e-10f)
    {
        float ratio_0 = x_0 / sqrt(_S174);
        if(ratio_0 < 0.0f)
        {

#line 24
            value_10 = -1.0f;

#line 24
        }
        else
        {

#line 24
            value_10 = 1.0f;

#line 24
        }

#line 24
        value_10 = value_9 + _S174 * (value_10 * log(abs(ratio_0) + sqrt(ratio_0 * ratio_0 + 1.0f))) / (_S175 * sqrt(a_2));

#line 21
    }
    else
    {

#line 21
        value_10 = value_9;

#line 21
    }

#line 28
    return value_10;
}

float strokeLength_0(float2 p0_0, float2 p1_0, float2 p2_0, float t_6)
{

#line 31
    float2 _S176 = float2(2.0f) ;

    float2 linear_0 = _S176 * (p1_0 - p0_0);
    float2 quadratic_1 = _S176 * (p0_0 - _S176 * p1_0 + p2_0);
    float _S177 = max(max(abs(linear_0.x), abs(linear_0.y)), max(abs(quadratic_1.x), abs(quadratic_1.y)));

#line 35
    float result_4;

    if(_S177 >= 9.99999968265522539e-21f)
    {

#line 37
        float2 _S178 = float2(_S177) ;

        float2 linear_1 = linear_0 / _S178;
        float2 quadratic_2 = quadratic_1 / _S178;
        float a_3 = dot(quadratic_2, quadratic_2);
        float b_3 = dot(quadratic_2, linear_1);
        float c_2 = dot(linear_1, linear_1);
        if(a_3 < 1.00000001335143196e-10f)
        {

#line 44
            result_4 = sqrt(c_2) * _S177 * t_6;

#line 44
        }
        else
        {

#line 44
            result_4 = max(strokeLengthPrimitive_0(a_3, b_3, c_2, t_6) - strokeLengthPrimitive_0(a_3, b_3, c_2, 0.0f), 0.0f) * _S177;

#line 44
        }

#line 37
    }
    else
    {

#line 37
        result_4 = 0.0f;

#line 37
    }

#line 47
    return result_4;
}

float strokeParameter_0(float2 a_4, float2 b_4, float2 c_3, float distance_2, float total_0)
{

#line 50
    float result_5;


    if(distance_2 > 0.0f)
    {
        if(distance_2 >= total_0)
        {

#line 55
            result_5 = 1.0f;

#line 55
        }
        else
        {



            float2 bend_0 = a_4 - float2(2.0f)  * b_4 + c_3;
            float2 _S179 = c_3 - a_4;

#line 62
            if((dot(bend_0, bend_0)) < (1.00000001335143196e-10f * max(dot(_S179, _S179), 9.99999968265522539e-21f)))
            {

#line 62
                result_5 = distance_2 / total_0;

#line 62
            }
            else
            {

#line 62
                result_5 = 0.0f;

#line 62
                float high_1 = 1.0f;

#line 62
                uint index_8 = 0U;

#line 70
                for(;;)
                {

#line 70
                    if(index_8 < 24U)
                    {
                    }
                    else
                    {

#line 70
                        break;
                    }
                    float middle_1 = (result_5 + high_1) * 0.5f;
                    if((strokeLength_0(a_4, b_4, c_3, middle_1)) < distance_2)
                    {

#line 73
                        result_5 = middle_1;

#line 73
                    }
                    else
                    {

#line 73
                        high_1 = middle_1;

#line 73
                    }

#line 70
                    index_8 = index_8 + 1U;

#line 70
                }

#line 70
                result_5 = (result_5 + high_1) * 0.5f;

#line 62
            }

#line 55
        }

#line 53
    }
    else
    {

#line 53
        result_5 = 0.0f;

#line 53
    }

#line 80
    return result_5;
}


#line 44 "/work/Goo/Shaders/Vulkan/Source/path_stroke_eval.slang"
bool gooStrokeDash_0(uint device* strokeBuffer_3, const GooStrokeState_0 thread* state_3, float distance_3, bool before_0, float thread* previous_0, float thread* next_0, bool thread* previousDot_0, bool thread* nextDot_0)
{

    *previous_0 = 0.0f;
    *next_0 = 0.0f;
    *previousDot_0 = false;
    *nextDot_0 = false;

#line 50
    uint _S180 = state_3->dashCount_0;

#line 50
    bool matched_0;

    if((state_3->dashCount_0) != 0U)
    {

#line 52
        matched_0 = (state_3->dashTotal_0) > 0.0f;

#line 52
    }
    else
    {

#line 52
        matched_0 = false;

#line 52
    }

#line 52
    bool on_0;

#line 52
    if(matched_0)
    {
        float phase_0 = distance_3 + state_3->dashOffset_0;

#line 54
        float _S181 = state_3->dashTotal_0;
        float phase_1 = phase_0 - floor(phase_0 / state_3->dashTotal_0) * state_3->dashTotal_0;
        if(before_0)
        {

#line 56
            matched_0 = phase_1 == 0.0f;

#line 56
        }
        else
        {

#line 56
            matched_0 = false;

#line 56
        }

#line 56
        float phase_2;

#line 56
        if(matched_0)
        {

#line 56
            phase_2 = _S181;

#line 56
        }
        else
        {

#line 56
            phase_2 = phase_1;

#line 56
        }

#line 56
        matched_0 = false;

#line 56
        float cursor_0 = 0.0f;

#line 56
        on_0 = false;

#line 56
        uint index_9 = 0U;



        for(;;)
        {

#line 60
            bool _S182;

#line 60
            if(index_9 < _S180)
            {

#line 60
                _S182 = !matched_0;

#line 60
            }
            else
            {

#line 60
                _S182 = false;

#line 60
            }

#line 60
            if(_S182)
            {
            }
            else
            {

#line 60
                break;
            }

#line 60
            uint _S183 = state_3->dashes_0;

            float end_0 = cursor_0 + gooStrokeFloat_0(strokeBuffer_3, state_3->dashes_0 + index_9);

#line 62
            bool _S184;
            if(before_0)
            {

#line 63
                if(phase_2 > cursor_0)
                {

#line 63
                    _S184 = phase_2 <= end_0;

#line 63
                }
                else
                {

#line 63
                    _S184 = false;

#line 63
                }

#line 63
            }
            else
            {

#line 63
                if(phase_2 >= cursor_0)
                {

#line 63
                    _S184 = phase_2 < end_0;

#line 63
                }
                else
                {

#line 63
                    _S184 = false;

#line 63
                }

#line 63
            }

#line 63
            if(_S184)
            {
                *previous_0 = phase_2 - cursor_0;
                *next_0 = end_0 - phase_2;
                bool on_1 = (index_9 & 1U) == 0U;
                if(!on_1)
                {
                    uint _S185 = (index_9 + _S180 - 1U) % _S180;

#line 70
                    *previousDot_0 = (gooStrokeFloat_0(strokeBuffer_3, _S183 + _S185)) == 0.0f;
                    uint _S186 = (index_9 + 1U) % _S180;

#line 71
                    *nextDot_0 = (gooStrokeFloat_0(strokeBuffer_3, _S183 + _S186)) == 0.0f;

#line 68
                }

#line 68
                matched_0 = true;

#line 68
                on_0 = on_1;

#line 63
            }

#line 60
            uint index_10 = index_9 + 1U;

#line 60
            cursor_0 = end_0;

#line 60
            index_9 = index_10;

#line 60
        }

#line 52
    }
    else
    {

#line 52
        on_0 = true;

#line 52
    }

#line 78
    return on_0;
}

bool gooStrokeDashOn_0(uint device* strokeBuffer_4, const GooStrokeState_0 thread* state_4, float distance_4, bool before_1)
{
    thread float previous_1 = 0.0f;

#line 83
    thread float next_1 = 0.0f;
    thread bool previousDot_1 = false;

#line 84
    thread bool nextDot_1 = false;

#line 84
    bool _S187 = gooStrokeDash_0(strokeBuffer_4, state_4, distance_4, before_1, &previous_1, &next_1, &previousDot_1, &nextDot_1);
    return _S187;
}


#line 6 "/work/Goo/Shaders/Vulkan/Source/path_stroke_math.slang"
float2 strokeTangent_0(float2 a_5, float2 b_5, float2 c_4, float t_7)
{
    float2 tangent_4 = mix(b_5 - a_5, c_4 - b_5, float2(t_7) );

#line 8
    float2 tangent_5;
    if((dot(tangent_4, tangent_4)) < 9.99999968265522539e-21f)
    {

#line 9
        tangent_5 = c_4 - a_5;

#line 9
    }
    else
    {

#line 9
        tangent_5 = tangent_4;

#line 9
    }
    float2 _S188 = float2(1.0f, 0.0f);

#line 10
    float2 result_6;
    if((dot(tangent_5, tangent_5)) >= 9.99999968265522539e-21f)
    {

#line 11
        result_6 = tangent_5 / float2(max(length(tangent_5), 9.99999968265522539e-21f)) ;

#line 11
    }
    else
    {

#line 11
        result_6 = _S188;

#line 11
    }
    return result_6;
}


#line 175 "/work/Goo/Shaders/Vulkan/Source/path_stroke_eval.slang"
struct GooStrokeCurveSetup_0
{
    uint index_11;
    uint first_7;
    uint last_1;
    float prefix_0;
    float total_1;
    float dashStart_0;
    float lowDistance_0;
    float highDistance_0;
    float2 h1_0;
    float2 h2_0;
    float low_1;
    float high_2;
    bool hasStartCap_0;
    bool hasEndCap_0;
    bool hasJoin_0;
    float2 startCapOffset_0;
    float2 startCapOutward_0;
    float2 endCapOffset_0;
    float2 endCapOutward_0;
    float2 joinBefore_0;
    float2 joinAfter_0;
};

bool gooPrepareStrokeCurve_0(uint device* pathBuffer_27, uint device* strokeBuffer_5, const GooPathContext_0 thread* ctx_11, uint index_12, uint totalCurves_0, const GooQuadraticCurve_0 thread* curve_13, const GooStrokeState_0 thread* state_5, GooStrokeCurveSetup_0 thread* setup_0)
{

#line 210
    setup_0->index_11 = index_12;
    setup_0->first_7 = 0U;
    setup_0->last_1 = 0U;
    setup_0->prefix_0 = 0.0f;
    setup_0->total_1 = 0.0f;
    setup_0->dashStart_0 = 0.0f;
    setup_0->lowDistance_0 = 0.0f;
    setup_0->highDistance_0 = 0.0f;
    float2 _S189 = float2(0.0f) ;

#line 218
    setup_0->h1_0 = _S189;
    setup_0->h2_0 = _S189;
    setup_0->low_1 = 0.0f;
    setup_0->high_2 = 1.0f;
    setup_0->hasStartCap_0 = false;
    setup_0->hasEndCap_0 = false;
    setup_0->hasJoin_0 = false;
    setup_0->startCapOffset_0 = _S189;
    float2 _S190 = float2(1.0f, 0.0f);

#line 226
    setup_0->startCapOutward_0 = _S190;
    setup_0->endCapOffset_0 = _S189;
    setup_0->endCapOutward_0 = _S190;
    setup_0->joinBefore_0 = _S190;
    setup_0->joinAfter_0 = _S190;

#line 230
    uint _S191 = ctx_11->baseWord_9;

    uint curveWords_0 = gooPathCurveBase_0(pathBuffer_27, ctx_11->baseWord_9) + index_12 * 8U;
    uint flags_1 = gooPathWord_0(pathBuffer_27, _S191, curveWords_0 + 6U);

#line 233
    bool active_0;
    if((flags_1 & 8U) == 0U)
    {
        uint _S192 = totalCurves_0 - 1U;

#line 236
        uint _S193 = min(gooPathWord_0(pathBuffer_27, _S191, curveWords_0 + 7U), _S192);
        uint _S194 = min(flags_1 >> 4U, _S192);

#line 237
        bool _S195 = state_5->measured_0;

#line 237
        float contourStart_0;

#line 237
        float prefix_1;

#line 237
        float total_2;

#line 237
        float contourEnd_0;

        if(state_5->measured_0)
        {

#line 239
            float _S196 = gooStrokePrefix_0(pathBuffer_27, strokeBuffer_5, _S191, state_5, index_12);

#line 239
            float _S197 = gooStrokeCurveLength_0(pathBuffer_27, strokeBuffer_5, _S191, state_5, index_12);

#line 239
            float _S198 = gooStrokePrefix_0(pathBuffer_27, strokeBuffer_5, _S191, state_5, _S193);

#line 239
            float _S199 = gooStrokePrefix_0(pathBuffer_27, strokeBuffer_5, _S191, state_5, _S194);

#line 239
            float _S200 = gooStrokeCurveLength_0(pathBuffer_27, strokeBuffer_5, _S191, state_5, _S194);

#line 245
            float _S201 = _S199 + _S200;

#line 245
            contourStart_0 = _S198;

#line 245
            prefix_1 = _S196;

#line 245
            total_2 = _S197;

#line 245
            contourEnd_0 = _S201;

#line 239
        }
        else
        {

#line 239
            contourStart_0 = 0.0f;

#line 239
            prefix_1 = 0.0f;

#line 239
            total_2 = 0.0f;

#line 239
            contourEnd_0 = 0.0f;

#line 239
        }

#line 239
        float _S202 = state_5->trimStart_0;

#line 247
        float _S203 = max(contourStart_0, state_5->trimStart_0);
        float _S204 = max(state_5->trimStart_0 - prefix_1, 0.0f);

#line 248
        float _S205 = state_5->trimEnd_0;
        float _S206 = min(state_5->trimEnd_0 - prefix_1, total_2);
        if(_S206 < _S204)
        {

#line 250
            active_0 = true;

#line 250
        }
        else
        {

#line 250
            if(_S206 == _S204)
            {

#line 250
                active_0 = total_2 > 0.0f;

#line 250
            }
            else
            {

#line 250
                active_0 = false;

#line 250
            }

#line 250
        }

#line 250
        if(!active_0)
        {
            if((flags_1 & 4U) != 0U)
            {

#line 252
                active_0 = _S202 <= contourStart_0;

#line 252
            }
            else
            {

#line 252
                active_0 = false;

#line 252
            }

#line 252
            if(active_0)
            {

#line 252
                active_0 = _S205 >= contourEnd_0;

#line 252
            }
            else
            {

#line 252
                active_0 = false;

#line 252
            }

#line 252
            bool startCap_0;
            if(active_0)
            {

#line 253
                startCap_0 = all((curve_13->start_0) == (curve_13->control_0));

#line 253
            }
            else
            {

#line 253
                startCap_0 = false;

#line 253
            }

#line 253
            if(startCap_0)
            {

#line 253
                startCap_0 = all((curve_13->start_0) == (curve_13->finish_0));

#line 253
            }
            else
            {

#line 253
                startCap_0 = false;

#line 253
            }

#line 253
            if(startCap_0)
            {
                uint local_0 = gooPathWord_0(pathBuffer_27, _S191, 7U) + 1U;

#line 255
                active_0 = (gooPathFloat_0(pathBuffer_27, _S191, local_0 + _S193 * 2U)) != (gooPathFloat_0(pathBuffer_27, _S191, local_0 + (_S194 + 1U) * 2U));

#line 253
            }

#line 253
            float2 _S207 = curve_13->start_0;

#line 253
            float2 _S208 = gooStrokeHost_0(curve_13->control_0 - curve_13->start_0, state_5);

#line 253
            float2 _S209 = gooStrokeHost_0(curve_13->finish_0 - _S207, state_5);

#line 253
            float low_2;

#line 261
            if(_S195)
            {

#line 261
                low_2 = strokeParameter_0(_S189, _S208, _S209, _S204, total_2);

#line 261
            }
            else
            {

#line 261
                low_2 = 0.0f;

#line 261
            }

#line 261
            float high_3;
            if(_S195)
            {

#line 262
                high_3 = strokeParameter_0(_S189, _S208, _S209, _S206, total_2);

#line 262
            }
            else
            {

#line 262
                high_3 = 1.0f;

#line 262
            }
            float lowAlong_0 = prefix_1 + _S204 - _S203;
            float highAlong_0 = prefix_1 + _S206 - _S203;

#line 264
            bool _S210 = gooStrokeDashOn_0(strokeBuffer_5, state_5, lowAlong_0, false);

#line 264
            bool _S211 = gooStrokeDashOn_0(strokeBuffer_5, state_5, highAlong_0, true);


            if(_S204 > 0.0f)
            {

#line 267
                startCap_0 = true;

#line 267
            }
            else
            {

#line 267
                if(index_12 == _S193)
                {

#line 267
                    startCap_0 = !active_0;

#line 267
                }
                else
                {

#line 267
                    startCap_0 = false;

#line 267
                }

#line 267
            }
            if(startCap_0)
            {

#line 268
                startCap_0 = true;

#line 268
            }
            else
            {

#line 268
                if(_S195)
                {

#line 268
                    startCap_0 = _S202 == prefix_1;

#line 268
                }
                else
                {

#line 268
                    startCap_0 = false;

#line 268
                }

#line 268
                if(startCap_0)
                {

#line 268
                    if(active_0)
                    {

#line 268
                        startCap_0 = index_12 == _S193;

#line 268
                    }
                    else
                    {

#line 268
                        startCap_0 = false;

#line 268
                    }

#line 268
                    startCap_0 = !startCap_0;

#line 268
                }
                else
                {

#line 268
                    startCap_0 = false;

#line 268
                }

#line 268
            }
            if(startCap_0)
            {

#line 269
                startCap_0 = true;

#line 269
            }
            else
            {

#line 269
                if(_S210)
                {

#line 269
                    bool _S212 = gooStrokeDashOn_0(strokeBuffer_5, state_5, lowAlong_0, true);

#line 269
                    startCap_0 = !_S212;

#line 269
                }
                else
                {

#line 269
                    startCap_0 = false;

#line 269
                }

#line 269
            }

#line 269
            bool endCap_0;
            if(_S206 < total_2)
            {

#line 270
                endCap_0 = true;

#line 270
            }
            else
            {

#line 270
                if(index_12 == _S194)
                {

#line 270
                    endCap_0 = !active_0;

#line 270
                }
                else
                {

#line 270
                    endCap_0 = false;

#line 270
                }

#line 270
            }
            if(endCap_0)
            {

#line 271
                endCap_0 = true;

#line 271
            }
            else
            {

#line 271
                if(_S195)
                {

#line 271
                    endCap_0 = _S205 == (prefix_1 + total_2);

#line 271
                }
                else
                {

#line 271
                    endCap_0 = false;

#line 271
                }

#line 271
                if(endCap_0)
                {

#line 271
                    if(active_0)
                    {

#line 271
                        endCap_0 = index_12 == _S194;

#line 271
                    }
                    else
                    {

#line 271
                        endCap_0 = false;

#line 271
                    }

#line 271
                    endCap_0 = !endCap_0;

#line 271
                }
                else
                {

#line 271
                    endCap_0 = false;

#line 271
                }

#line 271
            }
            if(endCap_0)
            {

#line 272
                endCap_0 = true;

#line 272
            }
            else
            {

#line 272
                if(_S211)
                {

#line 272
                    bool _S213 = gooStrokeDashOn_0(strokeBuffer_5, state_5, highAlong_0, false);

#line 272
                    endCap_0 = !_S213;

#line 272
                }
                else
                {

#line 272
                    endCap_0 = false;

#line 272
                }

#line 272
            }
            bool closing_0 = index_12 == _S194;
            if(high_3 == 1.0f)
            {

#line 274
                if(!closing_0)
                {

#line 274
                    active_0 = true;

#line 274
                }

#line 274
            }
            else
            {

#line 274
                active_0 = false;

#line 274
            }
            if(active_0)
            {

#line 275
                if(!_S195)
                {

#line 275
                    active_0 = true;

#line 275
                }
                else
                {

#line 275
                    active_0 = closing_0;

#line 275
                }

#line 275
                if(active_0)
                {

#line 275
                    active_0 = true;

#line 275
                }
                else
                {

#line 275
                    active_0 = !(_S205 <= (prefix_1 + total_2));

#line 275
                }

#line 275
            }
            else
            {

#line 275
                active_0 = false;

#line 275
            }
            if(active_0)
            {

#line 276
                active_0 = _S211;

#line 276
            }
            else
            {

#line 276
                active_0 = false;

#line 276
            }

#line 276
            bool hasJoin_1;

#line 276
            if(active_0)
            {

#line 276
                if(closing_0)
                {

#line 276
                    contourStart_0 = 0.0f;

#line 276
                }
                else
                {

#line 276
                    contourStart_0 = highAlong_0;

#line 276
                }

#line 276
                bool _S214 = gooStrokeDashOn_0(strokeBuffer_5, state_5, contourStart_0, false);

#line 276
                hasJoin_1 = _S214;

#line 276
            }
            else
            {

#line 276
                hasJoin_1 = false;

#line 276
            }
            setup_0->first_7 = _S193;
            setup_0->last_1 = _S194;
            setup_0->prefix_0 = prefix_1;
            setup_0->total_1 = total_2;
            setup_0->dashStart_0 = _S203;
            setup_0->lowDistance_0 = _S204;
            setup_0->highDistance_0 = _S206;
            setup_0->h1_0 = _S208;
            setup_0->h2_0 = _S209;
            setup_0->low_1 = low_2;
            setup_0->high_2 = high_3;
            if(startCap_0)
            {

#line 288
                active_0 = _S210;

#line 288
            }
            else
            {

#line 288
                active_0 = false;

#line 288
            }

#line 288
            setup_0->hasStartCap_0 = active_0;
            if(endCap_0)
            {

#line 289
                active_0 = _S211;

#line 289
            }
            else
            {

#line 289
                active_0 = false;

#line 289
            }

#line 289
            setup_0->hasEndCap_0 = active_0;
            setup_0->hasJoin_0 = hasJoin_1;
            if(setup_0->hasStartCap_0)
            {
                setup_0->startCapOffset_0 = strokePoint_0(_S189, _S208, _S209, low_2);
                setup_0->startCapOutward_0 = - strokeTangent_0(_S189, _S208, _S209, low_2);

#line 291
            }

#line 296
            if(setup_0->hasEndCap_0)
            {
                setup_0->endCapOffset_0 = strokePoint_0(_S189, _S208, _S209, high_3);
                setup_0->endCapOutward_0 = strokeTangent_0(_S189, _S208, _S209, high_3);

#line 296
            }

#line 301
            if(hasJoin_1)
            {

#line 301
                uint nextIndex_0;

                if(closing_0)
                {

#line 303
                    nextIndex_0 = _S193;

#line 303
                }
                else
                {

#line 303
                    nextIndex_0 = index_12 + 1U;

#line 303
                }

#line 303
                GooQuadraticCurve_0 _S215 = gooCurveAt_0(pathBuffer_27, ctx_11, nextIndex_0);

                setup_0->joinBefore_0 = strokeTangent_0(_S189, _S208, _S209, 1.0f);

#line 305
                float2 _S216 = gooStrokeHost_0(_S215.control_0 - _S215.start_0, state_5);

#line 305
                float2 _S217 = gooStrokeHost_0(_S215.finish_0 - _S215.start_0, state_5);
                setup_0->joinAfter_0 = strokeTangent_0(_S189, _S216, _S217, 0.0f);

#line 301
            }

#line 301
            active_0 = true;

#line 250
        }
        else
        {

#line 250
            active_0 = false;

#line 250
        }

#line 234
    }
    else
    {

#line 234
        active_0 = false;

#line 234
    }

#line 313
    return active_0;
}


#line 88 "/work/Goo/Shaders/Vulkan/Source/path_stroke_math.slang"
struct GooStrokeCandidates_0
{
    float4 first_8;
    float4 second_6;
    uint count_4;
    uint normalMask_0;
};


#line 107
void gooStrokeCandidatePush_0(GooStrokeCandidates_0 thread* set_0, float value_11, bool markNormal_0)
{
    uint slot_7 = set_0->count_4;

    float _S218 = set_0->first_8.x;
    float _S219 = set_0->first_8.y;

#line 112
    float _S220;
    if((set_0->count_4) == 2U)
    {

#line 113
        _S220 = value_11;

#line 113
    }
    else
    {

#line 113
        _S220 = set_0->first_8.z;

#line 113
    }

#line 113
    float _S221;
    if(slot_7 == 3U)
    {

#line 114
        _S221 = value_11;

#line 114
    }
    else
    {

#line 114
        _S221 = set_0->first_8.w;

#line 114
    }

#line 110
    set_0->first_8 = float4(_S218, _S219, _S220, _S221);

#line 116
    if(slot_7 == 4U)
    {

#line 116
        _S220 = value_11;

#line 116
    }
    else
    {

#line 116
        _S220 = set_0->second_6.x;

#line 116
    }
    if(slot_7 == 5U)
    {

#line 117
        _S221 = value_11;

#line 117
    }
    else
    {

#line 117
        _S221 = set_0->second_6.y;

#line 117
    }

#line 117
    float _S222;
    if(slot_7 == 6U)
    {

#line 118
        _S222 = value_11;

#line 118
    }
    else
    {

#line 118
        _S222 = set_0->second_6.z;

#line 118
    }

#line 115
    set_0->second_6 = float4(_S220, _S221, _S222, set_0->second_6.w);

#line 115
    bool _S223;

#line 120
    if(markNormal_0)
    {

#line 120
        _S223 = slot_7 < 7U;

#line 120
    }
    else
    {

#line 120
        _S223 = false;

#line 120
    }

#line 120
    if(_S223)
    {

#line 120
        set_0->normalMask_0 = (set_0->normalMask_0) | (1U << slot_7);

#line 120
    }
    if(slot_7 < 7U)
    {

#line 121
        set_0->count_4 = slot_7 + 1U;

#line 121
    }
    return;
}


#line 131
void gooStrokePartitionSet_0(float4 thread* partitions_0, uint index_13, float value_12)
{

#line 131
    float _S224;


    if(index_13 == 0U)
    {

#line 134
        _S224 = value_12;

#line 134
    }
    else
    {

#line 134
        _S224 = (*partitions_0).x;

#line 134
    }

#line 134
    float _S225;
    if(index_13 == 1U)
    {

#line 135
        _S225 = value_12;

#line 135
    }
    else
    {

#line 135
        _S225 = (*partitions_0).y;

#line 135
    }

#line 135
    float _S226;
    if(index_13 == 2U)
    {

#line 136
        _S226 = value_12;

#line 136
    }
    else
    {

#line 136
        _S226 = (*partitions_0).z;

#line 136
    }

#line 136
    float _S227;
    if(index_13 >= 3U)
    {

#line 137
        _S227 = value_12;

#line 137
    }
    else
    {

#line 137
        _S227 = (*partitions_0).w;

#line 137
    }

#line 133
    *partitions_0 = float4(_S224, _S225, _S226, _S227);

#line 138
    return;
}


#line 124
float gooStrokePartitionGet_0(float4 partitions_1, uint index_14)
{

#line 124
    float _S228;


    if(index_14 < 2U)
    {

#line 127
        if(index_14 == 0U)
        {

#line 127
            _S228 = partitions_1.x;

#line 127
        }
        else
        {

#line 127
            _S228 = partitions_1.y;

#line 127
        }

#line 127
    }
    else
    {

#line 128
        if(index_14 == 2U)
        {

#line 128
            _S228 = partitions_1.z;

#line 128
        }
        else
        {

#line 128
            _S228 = partitions_1.w;

#line 128
        }

#line 127
    }

#line 126
    return _S228;
}


#line 83
float strokePolynomial_0(float4 coefficients_0, float t_8)
{
    return ((coefficients_0.x * t_8 + coefficients_0.y) * t_8 + coefficients_0.z) * t_8 + coefficients_0.w;
}


#line 140
GooStrokeCandidates_0 strokeParameters_0(float2 a_6, float2 h1_1, float2 h2_1, float low_3, float high_4)
{
    thread GooStrokeCandidates_0 set_1;
    (&set_1)->first_8 = float4(low_3, high_4, 0.0f, 0.0f);
    (&set_1)->second_6 = float4(0.0f, 0.0f, 0.0f, 0.0f);
    (&set_1)->count_4 = 2U;
    (&set_1)->normalMask_0 = 0U;
    float _S229 = max(max(abs(h1_1.x), abs(h1_1.y)), max(abs(h2_1.x), abs(h2_1.y)));
    if(_S229 >= 9.99999968265522539e-21f)
    {

#line 148
        float2 _S230 = float2(max(max(abs(a_6.x), abs(a_6.y)), _S229)) ;


        float2 _S231 = a_6 / _S230;
        float2 _S232 = float2(2.0f)  * h1_1;

#line 152
        float2 linear_2 = _S232 / _S230;
        float2 quadratic_3 = (h2_1 - _S232) / _S230;
        float _S233 = 2.0f * dot(quadratic_3, quadratic_3);

#line 154
        float _S234 = 3.0f * dot(linear_2, quadratic_3);
        float _S235 = dot(linear_2, linear_2) + 2.0f * dot(_S231, quadratic_3);

#line 155
        float _S236 = dot(_S231, linear_2);
        float4 coefficients_1 = float4(_S233, _S234, _S235, _S236) / float4(max(max(max(abs(_S233), abs(_S234)), max(abs(_S235), abs(_S236))), 1.00000000317107685e-30f)) ;

        float _S237 = coefficients_1.x;

#line 158
        float second_7;

#line 158
        bool _S238;

#line 158
        if((abs(_S237)) < 1.00000001168609742e-07f)
        {
            float _S239 = coefficients_1.y;

#line 160
            if((abs(_S239)) < 1.00000001168609742e-07f)
            {
                float _S240 = coefficients_1.z;

#line 162
                if((abs(_S240)) > 9.99999968265522539e-21f)
                {
                    float root_10 = - coefficients_1.w / _S240;
                    if(root_10 >= low_3)
                    {

#line 165
                        _S238 = root_10 <= high_4;

#line 165
                    }
                    else
                    {

#line 165
                        _S238 = false;

#line 165
                    }

#line 165
                    if(_S238)
                    {

#line 165
                        gooStrokeCandidatePush_0(&set_1, root_10, true);

#line 165
                    }

#line 162
                }

#line 160
            }
            else
            {

#line 170
                float _S241 = coefficients_1.z;

#line 170
                float _S242 = coefficients_1.w;

#line 170
                float discriminant_1 = _S241 * _S241 - 4.0f * _S239 * _S242;
                if(discriminant_1 >= 0.0f)
                {
                    float root_11 = sqrt(discriminant_1);
                    if(_S241 < 0.0f)
                    {

#line 174
                        second_7 = - root_11;

#line 174
                    }
                    else
                    {

#line 174
                        second_7 = root_11;

#line 174
                    }

#line 174
                    float q_1 = -0.5f * (_S241 + second_7);
                    float first_9 = q_1 / _S239;
                    if(q_1 == 0.0f)
                    {

#line 176
                        second_7 = 0.0f;

#line 176
                    }
                    else
                    {

#line 176
                        second_7 = _S242 / q_1;

#line 176
                    }
                    if(first_9 >= low_3)
                    {

#line 177
                        _S238 = first_9 <= high_4;

#line 177
                    }
                    else
                    {

#line 177
                        _S238 = false;

#line 177
                    }

#line 177
                    if(_S238)
                    {

#line 177
                        gooStrokeCandidatePush_0(&set_1, first_9, true);

#line 177
                    }
                    if(second_7 >= low_3)
                    {

#line 178
                        _S238 = second_7 <= high_4;

#line 178
                    }
                    else
                    {

#line 178
                        _S238 = false;

#line 178
                    }

#line 178
                    if(_S238)
                    {

#line 178
                        gooStrokeCandidatePush_0(&set_1, second_7, true);

#line 178
                    }

#line 171
                }

#line 160
            }

#line 158
        }
        else
        {

#line 184
            thread float4 partitions_2 = float4(low_3, 0.0f, 0.0f, 0.0f);

            float _S243 = coefficients_1.y;

#line 186
            float _S244 = 3.0f * _S237;

#line 186
            float _S245 = coefficients_1.z;

#line 186
            float discriminant_2 = _S243 * _S243 - _S244 * _S245;

#line 186
            uint count_5;
            if(discriminant_2 >= 0.0f)
            {
                float root_12 = sqrt(discriminant_2);
                float _S246 = - _S243;

#line 190
                if(_S243 < 0.0f)
                {

#line 190
                    second_7 = - root_12;

#line 190
                }
                else
                {

#line 190
                    second_7 = root_12;

#line 190
                }

#line 190
                float q_2 = _S246 - second_7;
                float farRoot_1 = q_2 / _S244;
                if(q_2 == 0.0f)
                {

#line 192
                    second_7 = 0.0f;

#line 192
                }
                else
                {

#line 192
                    second_7 = _S245 / q_2;

#line 192
                }
                float _S247 = min(farRoot_1, second_7);
                float _S248 = max(farRoot_1, second_7);
                if(_S247 > low_3)
                {

#line 195
                    _S238 = _S247 < high_4;

#line 195
                }
                else
                {

#line 195
                    _S238 = false;

#line 195
                }

#line 195
                if(_S238)
                {
                    gooStrokePartitionSet_0(&partitions_2, 1U, _S247);

                    gooStrokeCandidatePush_0(&set_1, _S247, false);

#line 199
                    count_5 = 2U;

#line 195
                }
                else
                {

#line 195
                    count_5 = 1U;

#line 195
                }

#line 201
                if(_S248 > low_3)
                {

#line 201
                    _S238 = _S248 < high_4;

#line 201
                }
                else
                {

#line 201
                    _S238 = false;

#line 201
                }

#line 201
                if(_S238)
                {
                    gooStrokePartitionSet_0(&partitions_2, count_5, _S248);
                    uint count_6 = count_5 + 1U;
                    gooStrokeCandidatePush_0(&set_1, _S248, false);

#line 205
                    count_5 = count_6;

#line 201
                }

#line 187
            }
            else
            {

#line 187
                count_5 = 1U;

#line 187
            }

#line 208
            gooStrokePartitionSet_0(&partitions_2, count_5, high_4);
            uint count_7 = count_5 + 1U;

#line 209
            uint index_15 = 1U;
            for(;;)
            {

#line 210
                if(index_15 < count_7)
                {
                }
                else
                {

#line 210
                    break;
                }
                float left_0 = gooStrokePartitionGet_0(partitions_2, index_15 - 1U);
                float right_0 = gooStrokePartitionGet_0(partitions_2, index_15);
                float _S249 = strokePolynomial_0(coefficients_1, left_0);

#line 214
                if(!((_S249 * strokePolynomial_0(coefficients_1, right_0)) > 0.0f))
                {

#line 214
                    second_7 = left_0;

#line 214
                    float right_1 = right_0;

#line 214
                    float leftValue_0 = _S249;

#line 214
                    uint step_0 = 0U;


                    for(;;)
                    {

#line 217
                        if(step_0 < 24U)
                        {
                        }
                        else
                        {

#line 217
                            break;
                        }
                        float middle_2 = (second_7 + right_1) * 0.5f;
                        float _S250 = strokePolynomial_0(coefficients_1, middle_2);

#line 220
                        if((leftValue_0 * _S250) <= 0.0f)
                        {

#line 220
                            right_1 = middle_2;

#line 220
                        }
                        else
                        {

#line 220
                            second_7 = middle_2;

#line 220
                            leftValue_0 = _S250;

#line 220
                        }

#line 217
                        step_0 = step_0 + 1U;

#line 217
                    }

#line 223
                    gooStrokeCandidatePush_0(&set_1, (second_7 + right_1) * 0.5f, true);

#line 214
                }

#line 210
                index_15 = index_15 + 1U;

#line 210
            }

#line 158
        }

#line 148
    }

#line 228
    return set_1;
}


#line 96
float gooStrokeCandidateGet_0(const GooStrokeCandidates_0 thread* set_2, uint index_16)
{

#line 96
    float lowHalf_0;


    if(index_16 < 2U)
    {

#line 99
        if(index_16 == 0U)
        {

#line 99
            lowHalf_0 = set_2->first_8.x;

#line 99
        }
        else
        {

#line 99
            lowHalf_0 = set_2->first_8.y;

#line 99
        }

#line 99
    }
    else
    {

#line 100
        if(index_16 == 2U)
        {

#line 100
            lowHalf_0 = set_2->first_8.z;

#line 100
        }
        else
        {

#line 100
            lowHalf_0 = set_2->first_8.w;

#line 100
        }

#line 99
    }

#line 99
    float highHalf_0;


    if(index_16 < 6U)
    {

#line 102
        if(index_16 == 4U)
        {

#line 102
            highHalf_0 = set_2->second_6.x;

#line 102
        }
        else
        {

#line 102
            highHalf_0 = set_2->second_6.y;

#line 102
        }

#line 102
    }
    else
    {

#line 102
        highHalf_0 = set_2->second_6.z;

#line 102
    }

    if(index_16 < 4U)
    {
    }
    else
    {

#line 104
        lowHalf_0 = highHalf_0;

#line 104
    }

#line 104
    return lowHalf_0;
}


#line 27 "/work/Goo/Shaders/Vulkan/Source/path_stroke_eval.slang"
float gooStrokeCross_0(float2 a_7, float2 b_6)
{

#line 27
    return a_7.x * b_6.y - a_7.y * b_6.x;
}


#line 88
bool gooStrokeCap_0(float2 center_0, float2 outward_0, const GooStrokeState_0 thread* state_6)
{
    float along_0 = dot(- center_0, outward_0);

#line 90
    bool hit_0;

    if(along_0 >= 0.0f)
    {

#line 92
        uint _S251 = state_6->cap_0;

        if((state_6->cap_0) == 1U)
        {

#line 94
            hit_0 = (dot(center_0, center_0)) <= (state_6->halfWidth_0 * state_6->halfWidth_0);

#line 94
        }
        else
        {



            if(_S251 == 2U)
            {

#line 100
                hit_0 = along_0 <= (state_6->halfWidth_0);

#line 100
            }
            else
            {

#line 100
                hit_0 = false;

#line 100
            }
            if(hit_0)
            {

#line 101
                hit_0 = (abs(gooStrokeCross_0(outward_0, center_0))) <= (state_6->halfWidth_0);

#line 101
            }
            else
            {

#line 101
                hit_0 = false;

#line 101
            }

#line 94
        }

#line 92
    }
    else
    {

#line 92
        hit_0 = false;

#line 92
    }

#line 104
    return hit_0;
}


#line 88
bool gooStrokeCap_1(float2 center_1, float2 outward_1, const GooStrokeState_0 thread* state_7)
{
    float along_1 = dot(- center_1, outward_1);

#line 90
    bool hit_1;

    if(along_1 >= 0.0f)
    {

#line 92
        uint _S252 = state_7->cap_0;

        if((state_7->cap_0) == 1U)
        {

#line 94
            hit_1 = (dot(center_1, center_1)) <= (state_7->halfWidth_0 * state_7->halfWidth_0);

#line 94
        }
        else
        {



            if(_S252 == 2U)
            {

#line 100
                hit_1 = along_1 <= (state_7->halfWidth_0);

#line 100
            }
            else
            {

#line 100
                hit_1 = false;

#line 100
            }
            if(hit_1)
            {

#line 101
                hit_1 = (abs(gooStrokeCross_0(outward_1, center_1))) <= (state_7->halfWidth_0);

#line 101
            }
            else
            {

#line 101
                hit_1 = false;

#line 101
            }

#line 94
        }

#line 92
    }
    else
    {

#line 92
        hit_1 = false;

#line 92
    }

#line 104
    return hit_1;
}


#line 160
bool gooStrokeDashCap_0(float2 a_8, float2 h1_2, float2 h2_2, float distance_5, float total_3, bool start_2, bool dotCap_0, float lowDistance_1, float highDistance_1, const GooStrokeState_0 thread* state_8)
{

#line 161
    bool hit_2;


    if(distance_5 >= lowDistance_1)
    {

#line 164
        hit_2 = distance_5 <= highDistance_1;

#line 164
    }
    else
    {

#line 164
        hit_2 = false;

#line 164
    }

#line 164
    if(hit_2)
    {
        float2 _S253 = float2(0.0f) ;

#line 166
        float t_9 = strokeParameter_0(_S253, h1_2, h2_2, distance_5, total_3);
        float2 point_12 = a_8 + strokePoint_0(_S253, h1_2, h2_2, t_9);
        float2 tangent_6 = strokeTangent_0(_S253, h1_2, h2_2, t_9);

#line 168
        float2 _S254;
        if(start_2)
        {

#line 169
            _S254 = - tangent_6;

#line 169
        }
        else
        {

#line 169
            _S254 = tangent_6;

#line 169
        }

#line 169
        bool _S255 = gooStrokeCap_1(point_12, _S254, state_8);
        if(!_S255)
        {

#line 170
            hit_2 = dotCap_0;

#line 170
        }
        else
        {

#line 170
            hit_2 = false;

#line 170
        }

#line 170
        if(hit_2)
        {

#line 170
            if(start_2)
            {

#line 170
                _S254 = tangent_6;

#line 170
            }
            else
            {

#line 170
                _S254 = - tangent_6;

#line 170
            }

#line 170
            bool _S256 = gooStrokeCap_1(point_12, _S254, state_8);

#line 170
            hit_2 = _S256;

#line 170
        }
        else
        {

#line 170
            hit_2 = _S255;

#line 170
        }

#line 164
    }
    else
    {

#line 164
        hit_2 = false;

#line 164
    }

#line 172
    return hit_2;
}


#line 107
bool gooStrokeTriangle_0(float2 a_9, float2 b_7, float2 c_5)
{

    float2 _S257 = b_7 - a_9;

#line 110
    bool hit_3;

#line 110
    if((abs(gooStrokeCross_0(_S257, c_5 - a_9))) >= 9.99999968265522539e-21f)
    {
        float ab_0 = gooStrokeCross_0(_S257, - a_9);
        float bc_0 = gooStrokeCross_0(c_5 - b_7, - b_7);
        float ca_0 = gooStrokeCross_0(a_9 - c_5, - c_5);
        if(ab_0 >= 0.0f)
        {

#line 115
            hit_3 = bc_0 >= 0.0f;

#line 115
        }
        else
        {

#line 115
            hit_3 = false;

#line 115
        }

#line 115
        if(hit_3)
        {

#line 115
            hit_3 = ca_0 >= 0.0f;

#line 115
        }
        else
        {

#line 115
            hit_3 = false;

#line 115
        }

#line 115
        if(hit_3)
        {

#line 115
            hit_3 = true;

#line 115
        }
        else
        {

#line 115
            if(ab_0 <= 0.0f)
            {

#line 115
                hit_3 = bc_0 <= 0.0f;

#line 115
            }
            else
            {

#line 115
                hit_3 = false;

#line 115
            }

#line 115
            if(hit_3)
            {

#line 115
                hit_3 = ca_0 <= 0.0f;

#line 115
            }
            else
            {

#line 115
                hit_3 = false;

#line 115
            }

#line 115
        }

#line 110
    }
    else
    {

#line 110
        hit_3 = false;

#line 110
    }

#line 117
    return hit_3;
}

bool gooStrokeJoin_0(float2 center_2, float2 before_2, float2 after_0, const GooStrokeState_0 thread* state_9)
{

    float turn_0 = gooStrokeCross_0(before_2, after_0);

#line 123
    bool mitered_0;

#line 123
    bool hit_4;
    if((abs(turn_0)) < 1.00000001168609742e-07f)
    {
        if((dot(before_2, after_0)) < 0.0f)
        {

#line 126
            mitered_0 = (state_9->join_0) == 1U;

#line 126
        }
        else
        {

#line 126
            mitered_0 = false;

#line 126
        }

#line 126
        if(mitered_0)
        {

#line 126
            mitered_0 = (dot(- center_2, before_2)) >= 0.0f;

#line 126
        }
        else
        {

#line 126
            mitered_0 = false;

#line 126
        }
        if(mitered_0)
        {

#line 127
            mitered_0 = (dot(center_2, center_2)) <= (state_9->halfWidth_0 * state_9->halfWidth_0);

#line 127
        }
        else
        {

#line 127
            mitered_0 = false;

#line 127
        }

#line 127
        hit_4 = mitered_0;

#line 124
    }
    else
    {

#line 124
        float turnSign_0;

#line 131
        if(turn_0 < 0.0f)
        {

#line 131
            turnSign_0 = -1.0f;

#line 131
        }
        else
        {

#line 131
            turnSign_0 = 1.0f;

#line 131
        }
        float2 n0_0 = float2(before_2.y, - before_2.x) * float2(turnSign_0) ;
        float2 n1_0 = float2(after_0.y, - after_0.x) * float2(turnSign_0) ;

#line 133
        uint _S258 = state_9->join_0;
        if((state_9->join_0) == 1U)
        {

            if((dot(center_2, center_2)) <= (state_9->halfWidth_0 * state_9->halfWidth_0))
            {

#line 137
                mitered_0 = (gooStrokeCross_0(n0_0, - center_2) * turn_0) >= 0.0f;

#line 137
            }
            else
            {

#line 137
                mitered_0 = false;

#line 137
            }

#line 137
            if(mitered_0)
            {

#line 137
                mitered_0 = (gooStrokeCross_0(- center_2, n1_0) * turn_0) >= 0.0f;

#line 137
            }
            else
            {

#line 137
                mitered_0 = false;

#line 137
            }

#line 137
            hit_4 = mitered_0;

#line 134
        }
        else
        {

#line 134
            float _S259 = state_9->halfWidth_0;

#line 134
            float2 _S260 = float2(state_9->halfWidth_0) ;

#line 141
            float2 p0_1 = center_2 + n0_0 * _S260;
            float2 p1_1 = center_2 + n1_0 * _S260;
            float denominator_1 = 1.0f + dot(n0_0, n1_0);

            if(_S258 == 0U)
            {

#line 145
                mitered_0 = denominator_1 > 1.00000001335143196e-10f;

#line 145
            }
            else
            {

#line 145
                mitered_0 = false;

#line 145
            }

#line 145
            if(mitered_0)
            {
                float2 miter_0 = (n0_0 + n1_0) * _S260 / float2(denominator_1) ;
                if((length(miter_0)) <= (_S259 * state_9->miterLimit_0))
                {
                    float2 _S261 = center_2 + miter_0;

#line 150
                    if(gooStrokeTriangle_0(center_2, p0_1, _S261))
                    {

#line 150
                        mitered_0 = true;

#line 150
                    }
                    else
                    {

#line 150
                        mitered_0 = gooStrokeTriangle_0(center_2, _S261, p1_1);

#line 150
                    }

#line 150
                    bool _S262 = mitered_0;

#line 150
                    mitered_0 = true;

#line 150
                    hit_4 = _S262;

#line 148
                }
                else
                {

#line 148
                    mitered_0 = false;

#line 148
                    hit_4 = false;

#line 148
                }

#line 145
            }
            else
            {

#line 145
                mitered_0 = false;

#line 145
                hit_4 = false;

#line 145
            }

#line 154
            if(!mitered_0)
            {

#line 154
                hit_4 = gooStrokeTriangle_0(center_2, p0_1, p1_1);

#line 154
            }

#line 134
        }

#line 124
    }

#line 157
    return hit_4;
}


#line 316
bool gooStrokeSampleHit_0(uint device* strokeBuffer_6, const GooStrokeCurveSetup_0 thread* setup_1, float2 a_10, const GooStrokeState_0 thread* state_10)
{

#line 316
    bool _S263;

#line 316
    float2 _S264 = setup_1->h1_0;

#line 316
    float2 _S265 = setup_1->h2_0;


    GooStrokeCandidates_0 _S266 = strokeParameters_0(a_10, setup_1->h1_0, setup_1->h2_0, setup_1->low_1, setup_1->high_2);

#line 319
    bool hit_5 = false;

#line 319
    uint slot_8 = 0U;
    for(;;)
    {

#line 320
        if(slot_8 < (_S266.count_4))
        {

#line 320
            _S263 = !hit_5;

#line 320
        }
        else
        {

#line 320
            _S263 = false;

#line 320
        }

#line 320
        if(_S263)
        {
        }
        else
        {

#line 320
            break;
        }

#line 320
        thread GooStrokeCandidates_0 _S267 = _S266;

#line 320
        float _S268 = gooStrokeCandidateGet_0(&_S267, slot_8);


        float2 _S269 = float2(0.0f) ;

#line 323
        float2 position_0 = a_10 + strokePoint_0(_S269, _S264, _S265, _S268);

#line 323
        bool normalHit_0;

        if(((_S266.normalMask_0) & (1U << slot_8)) != 0U)
        {

#line 325
            normalHit_0 = (dot(position_0, position_0)) <= (state_10->halfWidth_0 * state_10->halfWidth_0);

#line 325
        }
        else
        {

#line 325
            normalHit_0 = false;

#line 325
        }
        if(!state_10->measured_0)
        {

#line 326
            hit_5 = normalHit_0;

#line 326
        }
        else
        {



            float distance_6 = strokeLength_0(_S269, _S264, _S265, _S268);
            float along_2 = setup_1->prefix_0 + distance_6 - setup_1->dashStart_0;
            thread float previous_2 = 0.0f;

#line 334
            thread float next_2 = 0.0f;
            thread bool previousDot_2 = false;

#line 335
            thread bool nextDot_2 = false;

#line 335
            bool _S270 = gooStrokeDash_0(strokeBuffer_6, state_10, along_2, false, &previous_2, &next_2, &previousDot_2, &nextDot_2);

#line 335
            bool _S271;

            if(_S270)
            {

#line 337
                _S271 = normalHit_0;

#line 337
            }
            else
            {

#line 337
                _S271 = false;

#line 337
            }

#line 337
            bool hit_6;

#line 337
            if(_S271)
            {

#line 337
                hit_6 = true;

#line 337
            }
            else
            {

                bool _S272 = !_S270;

#line 341
                bool _S273;

#line 341
                if(_S272)
                {

#line 341
                    _S273 = (state_10->cap_0) != 0U;

#line 341
                }
                else
                {

#line 341
                    _S273 = false;

#line 341
                }

#line 341
                bool _S274;

#line 341
                if(_S273)
                {

#line 341
                    _S274 = true;

#line 341
                }
                else
                {

#line 341
                    _S274 = (state_10->cap_0) == 2U;

#line 341
                }

#line 341
                if(_S274)
                {
                    float endDistance_0 = distance_6 - previous_2;
                    float startDistance_0 = distance_6 + next_2;

#line 344
                    bool _S275;
                    if(endDistance_0 > 0.0f)
                    {

#line 345
                        _S275 = true;

#line 345
                    }
                    else
                    {

#line 345
                        _S275 = (setup_1->index_11) == (setup_1->first_7);

#line 345
                    }

#line 345
                    bool _S276;
                    if(_S275)
                    {

#line 346
                        bool _S277 = gooStrokeDashCap_0(a_10, _S264, _S265, endDistance_0, setup_1->total_1, _S270, previousDot_2, setup_1->lowDistance_0, setup_1->highDistance_0, state_10);

#line 346
                        _S276 = _S277;

#line 346
                    }
                    else
                    {

#line 346
                        _S276 = false;

#line 346
                    }

#line 345
                    if(_S276)
                    {

#line 345
                        hit_6 = true;

#line 345
                    }
                    else
                    {

#line 345
                        float _S278 = setup_1->total_1;

#line 345
                        bool _S279;

#line 351
                        if(startDistance_0 < (setup_1->total_1))
                        {

#line 351
                            _S279 = true;

#line 351
                        }
                        else
                        {

#line 351
                            _S279 = (setup_1->index_11) == (setup_1->last_1);

#line 351
                        }

#line 351
                        bool _S280;
                        if(_S279)
                        {

#line 352
                            bool _S281 = gooStrokeDashCap_0(a_10, _S264, _S265, startDistance_0, _S278, _S272, nextDot_2, setup_1->lowDistance_0, setup_1->highDistance_0, state_10);

#line 352
                            _S280 = _S281;

#line 352
                        }
                        else
                        {

#line 352
                            _S280 = false;

#line 352
                        }

#line 351
                        if(_S280)
                        {

#line 351
                            hit_6 = true;

#line 351
                        }
                        else
                        {

#line 351
                            hit_6 = hit_5;

#line 351
                        }

#line 345
                    }

#line 341
                }
                else
                {

#line 341
                    hit_6 = hit_5;

#line 341
                }

#line 337
            }

#line 337
            hit_5 = hit_6;

#line 326
        }

#line 320
        slot_8 = slot_8 + 1U;

#line 320
    }

#line 360
    if(!hit_5)
    {
        if(setup_1->hasStartCap_0)
        {

#line 362
            bool _S282 = gooStrokeCap_0(a_10 + setup_1->startCapOffset_0, setup_1->startCapOutward_0, state_10);

#line 362
            _S263 = _S282;

#line 362
        }
        else
        {

#line 362
            _S263 = false;

#line 362
        }

#line 362
        if(_S263)
        {

#line 362
            hit_5 = true;

#line 362
        }
        else
        {

            if(setup_1->hasEndCap_0)
            {

#line 366
                bool _S283 = gooStrokeCap_0(a_10 + setup_1->endCapOffset_0, setup_1->endCapOutward_0, state_10);

#line 366
                _S263 = _S283;

#line 366
            }
            else
            {

#line 366
                _S263 = false;

#line 366
            }

#line 366
            if(_S263)
            {

#line 366
                hit_5 = true;

#line 366
            }
            else
            {

                if(setup_1->hasJoin_0)
                {

#line 370
                    bool _S284 = gooStrokeJoin_0(a_10 + _S265, setup_1->joinBefore_0, setup_1->joinAfter_0, state_10);

#line 370
                    hit_5 = _S284;

#line 370
                }

#line 366
            }

#line 362
        }

#line 360
    }

#line 375
    return hit_5;
}


#line 402
float gooEvaluatePathStroke_0(uint device* pathBuffer_28, uint device* strokeBuffer_7, uint baseWord_19, uint strokeOffset_0, uint fillRule_3, float2 pathPos_1, float2 stepX_0, float2 stepY_0, float2 sampleWindow_0)
{

#line 411
    bool _S285;


    if(gooValidPathHeader_0(pathBuffer_28, baseWord_19, fillRule_3))
    {

#line 414
        _S285 = strokeOffset_0 != 0U;

#line 414
    }
    else
    {

#line 414
        _S285 = false;

#line 414
    }

#line 414
    uint coverage_0;

#line 414
    if(_S285)
    {
        thread GooPathContext_0 ctx_12;
        (&ctx_12)->baseWord_9 = baseWord_19;
        (&ctx_12)->fillRule_1 = fillRule_3;
        (&ctx_12)->origin_0 = float2(0.0f) ;
        (&ctx_12)->extent_0 = float2(gooPathFloat_0(pathBuffer_28, baseWord_19, 10U), gooPathFloat_0(pathBuffer_28, baseWord_19, 11U)) - float2(gooPathFloat_0(pathBuffer_28, baseWord_19, 8U), gooPathFloat_0(pathBuffer_28, baseWord_19, 9U));

        uint style_0 = strokeOffset_0 - 1U;
        uint request_0 = strokeBuffer_7[style_0];
        thread GooStrokeState_0 state_11;
        (&state_11)->matrix_0 = float4(gooStrokeFloat_0(strokeBuffer_7, request_0 + 4U), gooStrokeFloat_0(strokeBuffer_7, request_0 + 5U), gooStrokeFloat_0(strokeBuffer_7, request_0 + 6U), gooStrokeFloat_0(strokeBuffer_7, request_0 + 7U));

        (&state_11)->metrics_0 = strokeBuffer_7[request_0 + 2U];
        (&state_11)->localMetrics_0 = 0U;
        (&state_11)->metricScale_0 = gooStrokeFloat_0(strokeBuffer_7, request_0 + 3U);
        (&state_11)->dashes_0 = strokeBuffer_7[style_0 + 1U];
        uint _S286 = strokeBuffer_7[style_0 + 2U];

#line 431
        (&state_11)->dashCount_0 = _S286;
        (&state_11)->cap_0 = strokeBuffer_7[style_0 + 3U];
        (&state_11)->halfWidth_0 = gooStrokeFloat_0(strokeBuffer_7, style_0 + 4U) * 0.5f;
        (&state_11)->miterLimit_0 = gooStrokeFloat_0(strokeBuffer_7, style_0 + 5U);
        (&state_11)->trimStart_0 = gooStrokeFloat_0(strokeBuffer_7, style_0 + 6U);
        (&state_11)->trimEnd_0 = gooStrokeFloat_0(strokeBuffer_7, style_0 + 7U);
        if(_S286 != 0U)
        {

#line 437
            _S285 = true;

#line 437
        }
        else
        {

#line 437
            _S285 = ((&state_11)->trimStart_0) != 0.0f;

#line 437
        }

#line 437
        if(_S285)
        {

#line 437
            _S285 = true;

#line 437
        }
        else
        {

#line 437
            _S285 = ((&state_11)->trimEnd_0) != 1.0f;

#line 437
        }

#line 437
        (&state_11)->measured_0 = _S285;
        uint totalCurves_1 = gooPathCurveCount_0(pathBuffer_28, baseWord_19);
        if(_S285)
        {
            if(((&state_11)->metricScale_0) > 0.0f)
            {
                uint local_1 = gooPathWord_0(pathBuffer_28, baseWord_19, 7U);
                (&state_11)->localMetrics_0 = local_1 + 1U;
                (&state_11)->metricScale_0 = (&state_11)->metricScale_0 * gooPathFloat_0(pathBuffer_28, baseWord_19, local_1);

#line 441
            }

#line 441
            thread GooStrokeState_0 _S287 = state_11;

#line 441
            float _S288 = gooStrokePrefix_0(pathBuffer_28, strokeBuffer_7, baseWord_19, &_S287, totalCurves_1);

#line 448
            (&state_11)->trimStart_0 = (&state_11)->trimStart_0 * _S288;
            (&state_11)->trimEnd_0 = (&state_11)->trimEnd_0 * _S288;

#line 439
        }
        else
        {

#line 451
            (&state_11)->trimEnd_0 = 0.0f;

#line 451
            (&state_11)->trimStart_0 = 0.0f;

#line 439
        }

#line 452
        (&state_11)->dashOffset_0 = gooStrokeFloat_0(strokeBuffer_7, style_0 + 8U);
        (&state_11)->dashTotal_0 = gooStrokeFloat_0(strokeBuffer_7, style_0 + 9U);
        (&state_11)->join_0 = strokeBuffer_7[style_0 + 10U];
        float _S289 = pathPos_1.y;

#line 455
        float _S290 = abs(sampleWindow_0.y);

#line 455
        float _S291 = _S289 - _S290;

#line 455
        thread GooPathContext_0 _S292 = ctx_12;

#line 455
        uint _S293 = gooBandIndexAt_0(pathBuffer_28, &_S292, _S291, false, 0.0f);
        float _S294 = _S289 + _S290;

#line 456
        thread GooPathContext_0 _S295 = ctx_12;

#line 456
        uint _S296 = gooBandIndexAt_0(pathBuffer_28, &_S295, _S294, false, 0.0f);

#line 456
        uint bandIndex_0 = _S293;

#line 456
        uint coverage_1 = 0U;
        for(;;)
        {

#line 457
            if(bandIndex_0 <= _S296)
            {

#line 457
                _S285 = coverage_1 != 255U;

#line 457
            }
            else
            {

#line 457
                _S285 = false;

#line 457
            }

#line 457
            if(_S285)
            {
            }
            else
            {

#line 457
                break;
            }
            uint _S297 = gooPathBandBase_0(pathBuffer_28, baseWord_19, false) + bandIndex_0 * 8U;

#line 459
            thread GooPathContext_0 _S298 = ctx_12;

#line 459
            GooAnalyticBand_0 _S299 = gooReadBand_0(pathBuffer_28, &_S298, _S297);

#line 459
            bool _S300;

            if((_S299.maximum_0) < _S291)
            {

#line 461
                _S300 = true;

#line 461
            }
            else
            {

#line 461
                _S300 = (_S299.minimum_0) > _S294;

#line 461
            }

#line 460
            if(!_S300)
            {

#line 460
                uint candidate_0 = 0U;

#line 460
                uint coverage_2 = coverage_1;


                for(;;)
                {

#line 463
                    bool _S301;

#line 463
                    if(candidate_0 < (_S299.forwardCount_0))
                    {

#line 463
                        _S301 = coverage_2 != 255U;

#line 463
                    }
                    else
                    {

#line 463
                        _S301 = false;

#line 463
                    }

#line 463
                    if(_S301)
                    {
                    }
                    else
                    {

#line 463
                        break;
                    }
                    uint index_17 = gooPathWord_0(pathBuffer_28, baseWord_19, gooPathIndexBase_0(pathBuffer_28, baseWord_19, false) + _S299.forwardStart_0 + candidate_0);
                    if(index_17 < totalCurves_1)
                    {

#line 466
                        thread GooPathContext_0 _S302 = ctx_12;

#line 466
                        GooQuadraticCurve_0 _S303 = gooCurveAt_0(pathBuffer_28, &_S302, index_17);

#line 466
                        bool duplicateBand_0;



                        if(bandIndex_0 > _S293)
                        {

#line 470
                            thread GooQuadraticCurve_0 _S304 = _S303;

#line 470
                            float _S305 = gooStrokeMinimumY_0(&_S304);

#line 470
                            uint _S306 = gooPathBandBase_0(pathBuffer_28, baseWord_19, false) + (bandIndex_0 - 1U) * 8U;

#line 470
                            thread GooPathContext_0 _S307 = ctx_12;

#line 470
                            GooAnalyticBand_0 _S308 = gooReadBand_0(pathBuffer_28, &_S307, _S306);

#line 470
                            duplicateBand_0 = _S305 <= (_S308.maximum_0);

#line 470
                        }
                        else
                        {

#line 470
                            duplicateBand_0 = false;

#line 470
                        }
                        if(!duplicateBand_0)
                        {
                            float _S309 = _S303.start_0.x;

#line 473
                            float _S310 = _S303.control_0.x;

#line 473
                            float _S311 = _S303.finish_0.x;
                            float _S312 = max(max(_S309, _S310), _S311);
                            float _S313 = pathPos_1.x;

#line 475
                            float _S314 = abs(sampleWindow_0.x);

#line 475
                            bool _S315;
                            if(_S313 < (min(min(_S309, _S310), _S311) - _S314))
                            {

#line 476
                                _S315 = true;

#line 476
                            }
                            else
                            {

#line 476
                                _S315 = _S313 > (_S312 + _S314);

#line 476
                            }

#line 475
                            if(!_S315)
                            {

#line 475
                                thread GooPathContext_0 _S316 = ctx_12;

#line 475
                                thread GooQuadraticCurve_0 _S317 = _S303;

#line 475
                                thread GooStrokeState_0 _S318 = state_11;


                                thread GooStrokeCurveSetup_0 setup_2;

#line 478
                                bool _S319 = gooPrepareStrokeCurve_0(pathBuffer_28, strokeBuffer_7, &_S316, index_17, totalCurves_1, &_S317, &_S318, &setup_2);
                                if(_S319)
                                {

#line 479
                                    uint sample_1 = 0U;

#line 479
                                    coverage_0 = coverage_2;

                                    for(;;)
                                    {

#line 481
                                        if(sample_1 < 8U)
                                        {
                                        }
                                        else
                                        {

#line 481
                                            break;
                                        }
                                        uint bit_0 = 1U << sample_1;
                                        if((coverage_0 & bit_0) == 0U)
                                        {

                                            float _S320 = gooStrokeSampleOffsets_0[sample_1].x;

#line 487
                                            float _S321 = gooStrokeSampleOffsets_0[sample_1].y;

                                            float2 _S322 = float2(_S309 - (_S313 + stepX_0.x * _S320 + stepY_0.x * _S321), _S303.start_0.y - (_S289 + stepX_0.y * _S320 + stepY_0.y * _S321));

#line 489
                                            thread GooStrokeState_0 _S323 = state_11;

#line 489
                                            float2 _S324 = gooStrokeHost_0(_S322, &_S323);

#line 489
                                            thread GooStrokeCurveSetup_0 _S325 = setup_2;

#line 489
                                            thread GooStrokeState_0 _S326 = state_11;

#line 489
                                            bool _S327 = gooStrokeSampleHit_0(strokeBuffer_7, &_S325, _S324, &_S326);

#line 489
                                            uint coverage_3;
                                            if(_S327)
                                            {

#line 490
                                                coverage_3 = coverage_0 | bit_0;

#line 490
                                            }
                                            else
                                            {

#line 490
                                                coverage_3 = coverage_0;

#line 490
                                            }

#line 490
                                            coverage_0 = coverage_3;

#line 484
                                        }

#line 481
                                        sample_1 = sample_1 + 1U;

#line 481
                                    }

#line 479
                                }
                                else
                                {

#line 479
                                    coverage_0 = coverage_2;

#line 479
                                }

#line 475
                            }
                            else
                            {

#line 475
                                coverage_0 = coverage_2;

#line 475
                            }

#line 471
                        }
                        else
                        {

#line 471
                            coverage_0 = coverage_2;

#line 471
                        }

#line 466
                    }
                    else
                    {

#line 466
                        coverage_0 = coverage_2;

#line 466
                    }

#line 463
                    candidate_0 = candidate_0 + 1U;

#line 463
                    coverage_2 = coverage_0;

#line 463
                }

#line 463
                coverage_0 = coverage_2;

#line 460
            }
            else
            {

#line 460
                coverage_0 = coverage_1;

#line 460
            }

#line 457
            bandIndex_0 = bandIndex_0 + 1U;

#line 457
            coverage_1 = coverage_0;

#line 457
        }

#line 457
        coverage_0 = coverage_1;

#line 414
    }
    else
    {

#line 414
        coverage_0 = 0U;

#line 414
    }

#line 501
    uint bits_0 = coverage_0 - ((coverage_0 >> 1U) & 85U);
    uint bits_1 = (bits_0 & 51U) + ((bits_0 >> 2U) & 51U);

    return float((bits_1 + (bits_1 >> 4U)) & 15U) * 0.125f;
}


#line 3 "/work/Goo/Shaders/Vulkan/Source/rounded_rect.slang"
float4 gooNormalizeRadii_0(float2 size_0, float4 source_0)
{
    if(all(source_0 <= (float4(0.0f) )))
    {
        return float4(0.0f) ;
    }
    float4 result_7 = max(source_0, float4(0.0f) );

    float _S328 = result_7.x;

#line 11
    float _S329 = result_7.y;

#line 11
    float sum_0 = _S328 + _S329;
    float _S330 = size_0.x;

#line 12
    bool _S331;

#line 12
    if(sum_0 > _S330)
    {

#line 12
        _S331 = sum_0 > 0.0f;

#line 12
    }
    else
    {

#line 12
        _S331 = false;

#line 12
    }

#line 12
    float scale_0;

#line 12
    if(_S331)
    {

#line 12
        scale_0 = min(1.0f, _S330 / sum_0);

#line 12
    }
    else
    {

#line 12
        scale_0 = 1.0f;

#line 12
    }



    float _S332 = result_7.w;

#line 16
    float _S333 = result_7.z;

#line 16
    float sum_1 = _S332 + _S333;
    if(sum_1 > _S330)
    {

#line 17
        _S331 = sum_1 > 0.0f;

#line 17
    }
    else
    {

#line 17
        _S331 = false;

#line 17
    }

#line 17
    if(_S331)
    {

#line 17
        scale_0 = min(scale_0, _S330 / sum_1);

#line 17
    }



    float sum_2 = _S328 + _S332;
    float _S334 = size_0.y;

#line 22
    if(sum_2 > _S334)
    {

#line 22
        _S331 = sum_2 > 0.0f;

#line 22
    }
    else
    {

#line 22
        _S331 = false;

#line 22
    }

#line 22
    if(_S331)
    {

#line 22
        scale_0 = min(scale_0, _S334 / sum_2);

#line 22
    }



    float sum_3 = _S329 + _S333;
    if(sum_3 > _S334)
    {

#line 27
        _S331 = sum_3 > 0.0f;

#line 27
    }
    else
    {

#line 27
        _S331 = false;

#line 27
    }

#line 27
    if(_S331)
    {

#line 27
        scale_0 = min(scale_0, _S334 / sum_3);

#line 27
    }



    return result_7 * float4(scale_0) ;
}


#line 73
float gooTransformedEdgeCoverage_0(float2 point_13, float2 size_1, float4 cornerRadii_0, float2 pointDx_0, float2 pointDy_0)
{
    float2 _S335 = size_1 * float2(0.5f) ;

#line 75
    float2 centered_0 = point_13 - _S335;
    bool _S336 = (centered_0.x) < 0.0f;

#line 76
    float radius_0;
    if(_S336)
    {

#line 77
        if((centered_0.y) < 0.0f)
        {

#line 77
            radius_0 = cornerRadii_0.x;

#line 77
        }
        else
        {

#line 77
            radius_0 = cornerRadii_0.w;

#line 77
        }

#line 77
    }
    else
    {

#line 78
        if((centered_0.y) < 0.0f)
        {

#line 78
            radius_0 = cornerRadii_0.y;

#line 78
        }
        else
        {

#line 78
            radius_0 = cornerRadii_0.z;

#line 78
        }

#line 77
    }

    float2 q_3 = abs(centered_0) - _S335 + float2(radius_0) ;
    float2 normal_0 = max(q_3, float2(0.0f) );

#line 80
    float2 normal_1;

    if((dot(normal_0, normal_0)) > 0.0f)
    {

#line 82
        normal_1 = normalize(normal_0);

#line 82
    }
    else
    {

#line 83
        if((q_3.x) > (q_3.y))
        {

#line 83
            normal_1 = float2(1.0f, 0.0f);

#line 83
        }
        else
        {

#line 83
            normal_1 = float2(0.0f, 1.0f);

#line 83
        }

#line 82
    }

#line 82
    float _S337;

    if(_S336)
    {

#line 84
        _S337 = -1.0f;

#line 84
    }
    else
    {

#line 84
        _S337 = 1.0f;

#line 84
    }

#line 84
    float _S338;

#line 84
    if((centered_0.y) < 0.0f)
    {

#line 84
        _S338 = -1.0f;

#line 84
    }
    else
    {

#line 84
        _S338 = 1.0f;

#line 84
    }

#line 84
    float2 normal_2 = normal_1 * float2(_S337, _S338);
    float2 gradient_0 = abs(float2(dot(normal_2, pointDx_0), dot(normal_2, pointDy_0)));
    float width_0 = length(gradient_0);
    float distance_7 = radius_0 - length(normal_0) - min(max(q_3.x, q_3.y), 0.0f);
    if(width_0 < 0.00009999999747379f)
    {
        if(distance_7 >= 0.0f)
        {

#line 90
            radius_0 = 1.0f;

#line 90
        }
        else
        {

#line 90
            radius_0 = 0.0f;

#line 90
        }

#line 90
        return radius_0;
    }
    float _S339 = gradient_0.x;

#line 92
    float _S340 = gradient_0.y;

#line 92
    float2 span_0 = float2(max(_S339, _S340), max(min(_S339, _S340), 9.99999997475242708e-07f * width_0)) / float2(width_0) ;
    float offset_5 = distance_7 / width_0;
    float _S341 = span_0.x;

#line 94
    float _S342 = span_0.y;

#line 94
    float _S343 = abs(offset_5);

#line 94
    float _S344 = max((_S341 + _S342) * 0.5f - _S343, 0.0f);
    float tail_0 = _S344 * _S344 / (2.0f * _S341 * _S342);
    if(_S343 <= ((_S341 - _S342) * 0.5f))
    {

#line 96
        radius_0 = 0.5f + offset_5 / _S341;

#line 96
    }
    else
    {

#line 96
        if(offset_5 > 0.0f)
        {

#line 96
            radius_0 = 1.0f - tail_0;

#line 96
        }
        else
        {

#line 96
            radius_0 = tail_0;

#line 96
        }

#line 96
    }

#line 96
    return radius_0;
}


#line 54
float gooCornerCut_0(float2 offset_6, float radius_1, float2 extent_1)
{

#line 54
    float2 _S345 = float2(radius_1) ;

    float2 _S346 = offset_6 + _S345;

#line 56
    float2 _S347 = float2(0.0f) ;

#line 56
    float2 low_4 = clamp(_S346 - extent_1, _S347, _S345);
    float2 high_5 = clamp(_S346 + extent_1, _S347, _S345);
    if(any(high_5 <= low_4))
    {
        return 0.0f;
    }
    float _S348 = high_5.y;

#line 62
    float _S349 = low_4.x;

#line 62
    float _S350 = high_5.x;

#line 62
    float first_10 = clamp(sqrt((radius_1 - _S348) * (radius_1 + _S348)), _S349, _S350);
    float _S351 = low_4.y;

#line 63
    float second_8 = clamp(sqrt((radius_1 - _S351) * (radius_1 + _S351)), _S349, _S350);
    float firstHeight_0 = sqrt((radius_1 - first_10) * (radius_1 + first_10));
    float secondHeight_0 = sqrt((radius_1 - second_8) * (radius_1 + second_8));
    float _S352 = second_8 - first_10;

#line 66
    float angle_0 = 2.0f * asin(min(length(float2(_S352, firstHeight_0 - secondHeight_0)) / max(2.0f * radius_1, 9.99999997475242708e-07f), 1.0f));
    float angleSquared_0 = angle_0 * angle_0;

    float _S353 = _S348 - _S351;
    return (_S350 - _S349) * _S353 - (_S353 * (first_10 - _S349) + _S352 * ((firstHeight_0 + secondHeight_0) * 0.5f - _S351) + radius_1 * radius_1 * angle_0 * angleSquared_0 / 12.0f * (1.0f - angleSquared_0 / 20.0f + angleSquared_0 * angleSquared_0 / 840.0f));
}


#line 99
float gooRoundedRectCoverage_0(float2 point_14, float2 size_2, float4 cornerRadii_1, float2 pointDx_1, float2 pointDy_1)
{
    float _S354 = pointDx_1.y;

#line 101
    float _S355 = pointDy_1.x;

#line 101
    float _S356 = pointDx_1.x;

#line 101
    float _S357 = pointDy_1.y;

#line 101
    if((abs(_S354) + abs(_S355)) > (0.00009999999747379f * (abs(_S356) + abs(_S357))))
    {
        return gooTransformedEdgeCoverage_0(point_14, size_2, cornerRadii_1, pointDx_1, pointDy_1);
    }

#line 103
    float2 _S358 = float2(0.5f) ;

    float2 extent_2 = max(_S358 * float2(length(float2(_S356, _S355)), length(float2(_S354, _S357))), float2(0.00009999999747379f) );
    float _S359 = cornerRadii_1.x;

#line 106
    float _S360 = cornerRadii_1.y;

#line 106
    float _S361 = cornerRadii_1.z;

#line 106
    float _S362 = cornerRadii_1.w;

#line 106
    float _S363 = max(max(_S359, _S360), max(_S361, _S362));
    float2 interiorMargin_0 = float2(_S363)  + extent_2;

#line 107
    bool _S364;
    if(all(point_14 >= interiorMargin_0))
    {

#line 108
        _S364 = all(point_14 <= (size_2 - interiorMargin_0));

#line 108
    }
    else
    {

#line 108
        _S364 = false;

#line 108
    }

#line 108
    if(_S364)
    {
        return 1.0f;
    }
    float2 _S365 = size_2 * _S358;

#line 112
    float2 centered_1 = point_14 - _S365;
    float2 _S366 = float2(2.0f)  * extent_2;

#line 113
    float2 overlap_0 = min(saturate(_S358 + (_S365 - abs(centered_1)) / _S366), size_2 / _S366);
    if(_S363 <= 0.0f)
    {
        return saturate(overlap_0.x * overlap_0.y);
    }

#line 122
    float _S367 = centered_1.x;

#line 122
    float _S368 = centered_1.y;

#line 120
    array<float2, int(4)> _S369 = { - centered_1 - _S365, float2(_S367, - _S368) - _S365, centered_1 - _S365, float2(- _S367, _S368) - _S365 };

#line 126
    array<float, int(4)> _S370 = { _S359, _S360, _S361, _S362 };

#line 126
    int corner_0 = int(0);

#line 126
    float cut_0 = 0.0f;

    for(;;)
    {

#line 128
        if(corner_0 < int(4))
        {
        }
        else
        {

#line 128
            break;
        }

#line 128
        int _S371 = corner_0;


        if((_S370[corner_0]) > 0.0f)
        {

#line 131
            cut_0 = cut_0 + gooCornerCut_0(_S369[corner_0], _S370[_S371], extent_2);

#line 131
        }

#line 128
        corner_0 = corner_0 + int(1);

#line 128
    }

#line 136
    return saturate(overlap_0.x * overlap_0.y - cut_0 / (4.0f * extent_2.x * extent_2.y));
}


#line 136
struct GooPrimitiveRecord_natural_0
{
    packed_float4 rect_0;
    packed_float4 transform0_0;
    packed_float4 transform1_0;
    packed_float4 radii_0;
    packed_float4 params_0;
    packed_float4 stopPositions_0;
    packed_uint4 packedColors_0;
    packed_uint4 packedColorsExtra_0;
};


#line 136
struct KernelContext_0
{
    GooPrimitiveRecord_natural_0 device* gooPrimitiveBuffer_0;
    uint device* gooClipPathBuffer_0;
    uint device* strokeDataBuffer_0;
    uint device* gooScissorBuffer_0;
    float2 pathPosition_0;
    float4 gooFragmentPosition_0;
    uint gooClipDrawOrdinal_0;
    float4 outColor_0;
};


#line 73 "/work/Goo/Shaders/Vulkan/Source/batched_scissor.slang"
float gooEvaluateScissorPathRecord_0(uint recordBase_0, float2 screen_0, KernelContext_0 thread* kernelContext_0)
{

    float _S372 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 4U])));
    float _S373 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 5U])));
    float _S374 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 6U])));
    float _S375 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 7U])));

    float _S376 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 8U])));
    float _S377 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 9U])));
    float _S378 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 10U])));
    float _S379 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 11U])));

    float _S380 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 12U])));
    float _S381 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 13U])));
    float _S382 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 14U])));
    float _S383 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 15U])));

    float _S384 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 16U])));
    float _S385 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 17U])));
    float _S386 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 18U])));
    float _S387 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 19U])));
    uint pathWordOffset_0 = kernelContext_0->gooScissorBuffer_0[recordBase_0 + 21U];
    uint fillRule_4 = kernelContext_0->gooScissorBuffer_0[recordBase_0 + 22U];

#line 96
    bool _S388;


    if(_S383 > 0.0f)
    {

#line 99
        _S388 = _S387 > 0.0f;

#line 99
    }
    else
    {

#line 99
        _S388 = false;

#line 99
    }

#line 99
    float borderCoverage_0;

#line 99
    if(_S388)
    {
        float3 borderH_0 = float3(screen_0, 1.0f);

#line 106
        float borderCoverage_1 = gooRoundedRectCoverage_0(float2(dot(float3(_S380, _S381, _S382), borderH_0), dot(float3(_S384, _S385, _S386), borderH_0)), float2(_S383, _S387), float4(0.0f) , float2(_S380, _S384), float2(_S381, _S385));
        if(borderCoverage_1 <= 0.0f)
        {
            return 0.0f;
        }

#line 109
        borderCoverage_0 = borderCoverage_1;

#line 99
    }
    else
    {

#line 99
        borderCoverage_0 = 1.0f;

#line 99
    }

#line 113
    float3 screenH_0 = float3(screen_0, 1.0f);



    return gooEvaluatePathCoverage_0(kernelContext_0->gooClipPathBuffer_0, pathWordOffset_0, fillRule_4, float2(dot(float3(_S372, _S373, _S374), screenH_0), dot(float3(_S376, _S377, _S378), screenH_0)), float2(_S375, _S379), true) * borderCoverage_0;
}


float gooScissorRecordCoverage_0(uint recordIndex_0, float2 screen_1, KernelContext_0 thread* kernelContext_1)
{

    uint recordTableBase_0 = kernelContext_1->gooScissorBuffer_0[3U];
    if(recordIndex_0 >= (kernelContext_1->gooScissorBuffer_0)[2U])
    {
        return 0.0f;
    }
    uint entryBase_0 = recordTableBase_0 + recordIndex_0 * 24U;
    uint kind_0 = kernelContext_1->gooScissorBuffer_0[entryBase_0 + 20U];
    if(kind_0 == 0U)
    {
        return 0.0f;
    }


    float _S389 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 1U])));
    float _S390 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 2U])));
    float _S391 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 3U])));
    float _S392 = screen_1.x;

#line 140
    bool _S393;

#line 140
    if(_S392 < (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0]))))
    {

#line 140
        _S393 = true;

#line 140
    }
    else
    {

#line 140
        _S393 = (screen_1.y) < _S389;

#line 140
    }
    if(_S393)
    {

#line 141
        _S393 = true;

#line 141
    }
    else
    {

#line 141
        _S393 = _S392 >= _S390;

#line 141
    }

#line 141
    if(_S393)
    {

#line 141
        _S393 = true;

#line 141
    }
    else
    {

#line 141
        _S393 = (screen_1.y) >= _S391;

#line 141
    }

#line 140
    if(_S393)
    {

        return 0.0f;
    }
    if(kind_0 == 1U)
    {


        float _S394 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 17U])));
        float _S395 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 18U])));
        float _S396 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 19U])));
        if(_S392 >= (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 16U]))))
        {

#line 152
            _S393 = (screen_1.y) >= _S394;

#line 152
        }
        else
        {

#line 152
            _S393 = false;

#line 152
        }
        if(_S393)
        {

#line 153
            _S393 = _S392 <= _S395;

#line 153
        }
        else
        {

#line 153
            _S393 = false;

#line 153
        }

#line 153
        if(_S393)
        {

#line 153
            _S393 = (screen_1.y) <= _S396;

#line 153
        }
        else
        {

#line 153
            _S393 = false;

#line 153
        }

#line 152
        if(_S393)
        {

            return 1.0f;
        }

        float _S397 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 4U])));
        float _S398 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 5U])));



        float _S399 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 8U])));
        float _S400 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 9U])));

#line 172
        float3 screenH_1 = float3(screen_1, 1.0f);

        float2 size_3 = float2((as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 7U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 11U]))));


        return gooRoundedRectCoverage_0(float2(dot(float3(_S397, _S398, (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 6U])))), screenH_1), dot(float3(_S399, _S400, (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 10U])))), screenH_1)), size_3, gooNormalizeRadii_0(size_3, float4((as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 12U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 13U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 14U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 15U]))))), float2(_S397, _S399), float2(_S398, _S400));
    }
    if(kind_0 == 3U)
    {


        float _S401 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 17U])));
        float _S402 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 18U])));
        float _S403 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 19U])));
        if(_S392 >= (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 16U]))))
        {

#line 186
            _S393 = (screen_1.y) >= _S401;

#line 186
        }
        else
        {

#line 186
            _S393 = false;

#line 186
        }
        if(_S393)
        {

#line 187
            _S393 = _S392 <= _S402;

#line 187
        }
        else
        {

#line 187
            _S393 = false;

#line 187
        }

#line 187
        if(_S393)
        {

#line 187
            _S393 = (screen_1.y) <= _S403;

#line 187
        }
        else
        {

#line 187
            _S393 = false;

#line 187
        }

#line 186
        if(_S393)
        {

            return 1.0f;
        }

#line 195
        float _S404 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 7U])));

#line 200
        float _S405 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 11U])));

        float _S406 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 12U])));
        float _S407 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 13U])));
        float _S408 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 14U])));
        float _S409 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 15U])));
        float3 screenH_2 = float3(screen_1, 1.0f);
        float _S410 = dot(float3((as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 4U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 5U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 6U])))), screenH_2);

#line 207
        float _S411 = dot(float3((as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 8U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 9U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 10U])))), screenH_2);

#line 207
        float cov_0;


        if(_S409 > 0.0f)
        {

#line 210
            cov_0 = saturate(_S410 / _S409);

#line 210
        }
        else
        {

#line 210
            cov_0 = 1.0f;

#line 210
        }
        if(_S406 > 0.0f)
        {

#line 211
            cov_0 = cov_0 * saturate(_S411 / _S406);

#line 211
        }
        if(_S407 > 0.0f)
        {

#line 212
            cov_0 = cov_0 * saturate((_S404 - _S410) / _S407);

#line 212
        }
        if(_S408 > 0.0f)
        {

#line 213
            cov_0 = cov_0 * saturate((_S405 - _S411) / _S408);

#line 213
        }
        return cov_0;
    }

#line 214
    float _S412 = gooEvaluateScissorPathRecord_0(entryBase_0, screen_1, kernelContext_1);

#line 219
    return _S412;
}


float gooScissorChainCoverage_0(uint chainId_0, float2 fragPos_0, KernelContext_0 thread* kernelContext_2)
{
    if(chainId_0 == 0U)
    {
        return 1.0f;
    }

    if(kernelContext_2->gooScissorBuffer_0[2U] == 0U)
    {
        return 1.0f;
    }

    uint chainTableBase_0 = kernelContext_2->gooScissorBuffer_0[1U];
    if(chainId_0 >= (kernelContext_2->gooScissorBuffer_0)[0U])
    {
        return 0.0f;
    }
    uint chainBase_0 = chainTableBase_0 + chainId_0 * 16U;

    if(kernelContext_2->gooScissorBuffer_0[chainBase_0 + 11U] == 2U)
    {

#line 248
        return 0.0f;
    }
    uint _S413 = min(kernelContext_2->gooScissorBuffer_0[chainBase_0], 10U);
    if(_S413 == 0U)
    {
        return 1.0f;
    }

#line 262
    float2 _S414 = fragPos_0 * float2((as_type<float>((kernelContext_2->gooScissorBuffer_0[chainBase_0 + 12U]))), (as_type<float>((kernelContext_2->gooScissorBuffer_0[chainBase_0 + 13U])))) + float2((as_type<float>((kernelContext_2->gooScissorBuffer_0[chainBase_0 + 14U]))), (as_type<float>((kernelContext_2->gooScissorBuffer_0[chainBase_0 + 15U]))));

#line 262
    uint index_18 = 0U;

#line 262
    float coverage_4 = 1.0f;

#line 268
    for(;;)
    {

#line 268
        if(index_18 < _S413)
        {
        }
        else
        {

#line 268
            break;
        }

#line 268
        float _S415 = gooScissorRecordCoverage_0(kernelContext_2->gooScissorBuffer_0[chainBase_0 + 1U + index_18], _S414, kernelContext_2);


        float coverage_5 = coverage_4 * _S415;
        if(coverage_5 <= 0.0f)
        {
            return 0.0f;
        }

#line 268
        index_18 = index_18 + 1U;

#line 268
        coverage_4 = coverage_5;

#line 268
    }

#line 277
    return coverage_4;
}


#line 8 "/work/Goo/Shaders/Vulkan/Source/clip_chain.slang"
float gooClipCoverage_0(KernelContext_0 thread* kernelContext_3)
{

#line 8
    float _S416 = gooScissorChainCoverage_0(kernelContext_3->gooClipDrawOrdinal_0, kernelContext_3->gooFragmentPosition_0.xy, kernelContext_3);

    return _S416;
}


#line 23 "/work/Goo/Shaders/Vulkan/Source/path_band.frag.slang"
struct PathBandFragmentOutput_0
{
    float4 color_0 [[color(0)]];
};


#line 23
struct pixelInput_0
{
    float2 pathPosition_1 [[user(_SLANG_ATTR)]];
    [[flat]] uint clipDrawOrdinal_0 [[user(_SLANG_ATTR_2)]];
    [[flat]] uint primitiveRecordOrdinal_0 [[user(_SLANG_ATTR_3)]];
};


#line 29
[[fragment]] PathBandFragmentOutput_0 main_0(pixelInput_0 _S417 [[stage_in]], float4 position_1 [[position]], GooPrimitiveRecord_natural_0 device* gooPrimitiveBuffer_1 [[buffer(0)]], uint device* gooClipPathBuffer_1 [[buffer(2)]], uint device* strokeDataBuffer_1 [[buffer(3)]], uint device* gooScissorBuffer_1 [[buffer(1)]])
{

#line 29
    thread KernelContext_0 kernelContext_4;

#line 29
    (&kernelContext_4)->gooPrimitiveBuffer_0 = gooPrimitiveBuffer_1;

#line 29
    (&kernelContext_4)->gooClipPathBuffer_0 = gooClipPathBuffer_1;

#line 29
    (&kernelContext_4)->strokeDataBuffer_0 = strokeDataBuffer_1;

#line 29
    (&kernelContext_4)->gooScissorBuffer_0 = gooScissorBuffer_1;

    thread PathBandFragmentOutput_0 output_0;
    GooPrimitiveRecord_natural_0 rec_0 = gooPrimitiveBuffer_1[_S417.primitiveRecordOrdinal_0];
    (&kernelContext_4)->pathPosition_0 = _S417.pathPosition_1;
    (&kernelContext_4)->gooFragmentPosition_0 = position_1;
    (&kernelContext_4)->gooClipDrawOrdinal_0 = _S417.clipDrawOrdinal_0;

    float2 stepX_1 = dfdx(_S417.pathPosition_1);
    float2 stepY_1 = dfdy(_S417.pathPosition_1);

#line 38
    uint4 _S418 = uint4(rec_0.packedColors_0) ;
    uint _S419 = _S418.z;

#line 39
    float alpha_0;
    if(_S419 == 0U)
    {

#line 40
        alpha_0 = gooEvaluatePathCoverage_0((&kernelContext_4)->gooClipPathBuffer_0, _S418.x, _S418.y, (&kernelContext_4)->pathPosition_0, (float4(rec_0.radii_0) ).xy, false);

#line 40
    }
    else
    {

#line 41
        float _S420 = gooEvaluatePathStroke_0((&kernelContext_4)->gooClipPathBuffer_0, (&kernelContext_4)->strokeDataBuffer_0, _S418.x, _S419, _S418.y, (&kernelContext_4)->pathPosition_0, stepX_1, stepY_1, abs((float4(rec_0.radii_0) ).zw));

#line 41
        alpha_0 = _S420;

#line 40
    }

#line 40
    float _S421 = gooClipCoverage_0(&kernelContext_4);

#line 46
    float4 _S422 = float4(rec_0.params_0)  * float4(alpha_0)  * float4(_S421) ;

#line 46
    (&kernelContext_4)->outColor_0 = _S422;
    (&output_0)->color_0 = _S422;
    return output_0;
}

