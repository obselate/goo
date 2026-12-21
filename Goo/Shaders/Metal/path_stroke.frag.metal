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


#line 616
bool gooValidPathHeader_0(uint device* pathBuffer_4, uint baseWord_4, uint fillRule_0)
{

#line 616
    uint requiredRule_0;

    if(fillRule_0 == 1U)
    {

#line 618
        requiredRule_0 = 2U;

#line 618
    }
    else
    {

#line 618
        requiredRule_0 = 1U;

#line 618
    }

#line 618
    bool _S1;

    if(((gooPathWord_0(pathBuffer_4, baseWord_4, 1U)) & requiredRule_0) != 0U)
    {

#line 620
        _S1 = (gooPathHBandCount_0(pathBuffer_4, baseWord_4)) != 0U;

#line 620
    }
    else
    {

#line 620
        _S1 = false;

#line 620
    }
    if(_S1)
    {

#line 621
        _S1 = (gooPathVBandCount_0(pathBuffer_4, baseWord_4)) != 0U;

#line 621
    }
    else
    {

#line 621
        _S1 = false;

#line 621
    }
    if(_S1)
    {

#line 622
        _S1 = (gooPathCurveCount_0(pathBuffer_4, baseWord_4)) != 0U;

#line 622
    }
    else
    {

#line 622
        _S1 = false;

#line 622
    }

#line 619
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


#line 253
uint gooBandIndexAt_0(uint device* pathBuffer_10, const GooPathContext_0 thread* ctx_1, float coordinate_0, bool vertical_5, float offset_0)
{
    uint count_0 = gooPathBandCount_0(pathBuffer_10, ctx_1->baseWord_9, vertical_5);
    uint _S8 = gooPathBandBase_0(pathBuffer_10, ctx_1->baseWord_9, vertical_5);

#line 256
    uint low_0 = 0U;

#line 256
    uint high_0 = count_0;


    for(;;)
    {

#line 259
        if(low_0 < high_0)
        {
        }
        else
        {

#line 259
            break;
        }
        uint middle_0 = low_0 + (high_0 - low_0) / 2U;

#line 261
        GooAnalyticBand_0 _S9 = gooReadBand_0(pathBuffer_10, ctx_1, _S8 + middle_0 * 8U);

        if((_S9.maximum_0 - coordinate_0) >= offset_0)
        {

#line 263
            high_0 = middle_0;

#line 263
        }
        else
        {

#line 263
            low_0 = middle_0 + 1U;

#line 263
        }

#line 259
    }

#line 266
    if(count_0 == 0U)
    {

#line 266
        low_0 = 0U;

#line 266
    }
    else
    {

#line 266
        if(low_0 < count_0)
        {
        }
        else
        {

#line 266
            low_0 = count_0 - 1U;

#line 266
        }

#line 266
    }

#line 266
    return low_0;
}

GooAnalyticBand_0 gooBandAt_0(uint device* pathBuffer_11, const GooPathContext_0 thread* ctx_2, float coordinate_1, bool vertical_6, float offset_1)
{
    uint _S10 = gooPathBandBase_0(pathBuffer_11, ctx_2->baseWord_9, vertical_6);

#line 271
    uint _S11 = gooBandIndexAt_0(pathBuffer_11, ctx_2, coordinate_1, vertical_6, offset_1);

#line 271
    GooAnalyticBand_0 _S12 = gooReadBand_0(pathBuffer_11, ctx_2, _S10 + _S11 * 8U);

#line 271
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


#line 602
bool gooOutsideBand_0(uint device* pathBuffer_18, const GooPathContext_0 thread* ctx_4, float coordinate_2, float margin_0, const GooAnalyticBand_0 thread* band_0, bool vertical_7)
{
    if((band_0->forwardCount_0) == 0U)
    {

#line 604
        return true;
    }

#line 604
    uint indices_0;
    if(vertical_7)
    {

#line 605
        indices_0 = gooPathVIndexBase_0(pathBuffer_18, ctx_4->baseWord_9);

#line 605
    }
    else
    {

#line 605
        indices_0 = gooPathHIndexBase_0(pathBuffer_18, ctx_4->baseWord_9);

#line 605
    }

#line 605
    uint _S15 = ctx_4->baseWord_9;

#line 605
    GooQuadraticCurve_0 _S16 = gooCurveAt_0(pathBuffer_18, ctx_4, gooPathWord_0(pathBuffer_18, ctx_4->baseWord_9, indices_0 + band_0->forwardStart_0));

#line 605
    GooQuadraticCurve_0 _S17 = gooCurveAt_0(pathBuffer_18, ctx_4, gooPathWord_0(pathBuffer_18, _S15, indices_0 + band_0->reverseStart_0));

#line 605
    float3 near_0;


    if(vertical_7)
    {

#line 608
        near_0 = float3(_S16.start_0.y, _S16.control_0.y, _S16.finish_0.y);

#line 608
    }
    else
    {

#line 608
        near_0 = float3(_S16.start_0.x, _S16.control_0.x, _S16.finish_0.x);

#line 608
    }

#line 608
    float3 far_0;

    if(vertical_7)
    {

#line 610
        far_0 = float3(_S17.start_0.y, _S17.control_0.y, _S17.finish_0.y);

#line 610
    }
    else
    {

#line 610
        far_0 = float3(_S17.start_0.x, _S17.control_0.x, _S17.finish_0.x);

#line 610
    }

#line 610
    bool _S18;


    if(coordinate_2 < (min(min(near_0.x, near_0.y), near_0.z) - margin_0))
    {

#line 613
        _S18 = true;

#line 613
    }
    else
    {

#line 613
        _S18 = coordinate_2 > (max(max(far_0.x, far_0.y), far_0.z) + margin_0);

#line 613
    }

#line 612
    return _S18;
}


#line 314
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


#line 321
bool gooNearContourEndpoint_0(const GooQuadraticCurve_0 thread* curve_4, float2 point_1, float2 pixelsPerPath_1, bool vertical_14, float tolerance_0, bool thread* tangent_0)
{


    float2 first_2 = curve_4->start_0 - point_1;
    float2 last_0 = curve_4->finish_0 - point_1;
    float pixels_0 = gooRayCoord_0(pixelsPerPath_1, vertical_14);

#line 327
    bool firstNear_0;

    if((abs(gooSolveCoord_0(first_2, vertical_14))) <= tolerance_0)
    {

#line 329
        firstNear_0 = (abs(gooRayCoord_0(first_2, vertical_14)) * pixels_0) <= 0.5f;

#line 329
    }
    else
    {

#line 329
        firstNear_0 = false;

#line 329
    }

#line 329
    bool lastNear_0;

    if((abs(gooSolveCoord_0(last_0, vertical_14))) <= tolerance_0)
    {

#line 331
        lastNear_0 = (abs(gooRayCoord_0(last_0, vertical_14)) * pixels_0) <= 0.5f;

#line 331
    }
    else
    {

#line 331
        lastNear_0 = false;

#line 331
    }

#line 331
    float _S22 = gooDirTolerance_0(curve_4, vertical_14);

#line 331
    float _S23 = gooCurveDeriv_0(curve_4, 0.0f, vertical_14);

    bool firstTangent_0 = (abs(_S23)) <= _S22;

#line 333
    float _S24 = gooCurveDeriv_0(curve_4, 1.0f, vertical_14);
    bool lastTangent_0 = (abs(_S24)) <= _S22;

#line 334
    bool _S25;
    if(firstNear_0)
    {

#line 335
        _S25 = firstTangent_0;

#line 335
    }
    else
    {

#line 335
        _S25 = false;

#line 335
    }

#line 335
    if(_S25)
    {

#line 335
        _S25 = true;

#line 335
    }
    else
    {

#line 335
        if(lastNear_0)
        {

#line 335
            _S25 = lastTangent_0;

#line 335
        }
        else
        {

#line 335
            _S25 = false;

#line 335
        }

#line 335
    }

#line 335
    *tangent_0 = _S25;
    if(firstNear_0)
    {

#line 336
        firstNear_0 = !firstTangent_0;

#line 336
    }
    else
    {

#line 336
        firstNear_0 = false;

#line 336
    }

#line 336
    if(firstNear_0)
    {

#line 336
        firstNear_0 = true;

#line 336
    }
    else
    {

#line 336
        if(lastNear_0)
        {

#line 336
            firstNear_0 = !lastTangent_0;

#line 336
        }
        else
        {

#line 336
            firstNear_0 = false;

#line 336
        }

#line 336
    }

#line 336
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


#line 218
bool gooRootAt_0(const GooAxisRoots_0 thread* roots_0, uint slot_0, float thread* root_1)
{
    *root_1 = 0.0f;

#line 220
    uint _S30 = roots_0->code_0;
    if((roots_0->code_0) == 0U)
    {

#line 221
        return false;
    }

#line 222
    if(slot_0 == 0U)
    {
        if((_S30 & 1U) == 0U)
        {

#line 224
            return false;
        }

#line 225
        *root_1 = roots_0->first_5;
        return true;
    }
    if(_S30 <= 1U)
    {

#line 228
        return false;
    }

#line 229
    *root_1 = roots_0->second_4;
    return true;
}


#line 196
float gooEndpointDirection_0(const GooQuadraticCurve_0 thread* curve_6, float root_2, bool vertical_16)
{
    float parameter_0 = clamp(root_2, 0.0f, 1.0f);

#line 198
    float _S31 = gooCurveDeriv_1(curve_6, parameter_0, vertical_16);

#line 198
    float _S32 = gooDirTolerance_1(curve_6, vertical_16);

#line 198
    bool _S33;


    if((abs(_S31)) <= _S32)
    {

#line 201
        _S33 = parameter_0 >= 1.0f;

#line 201
    }
    else
    {

#line 201
        _S33 = false;

#line 201
    }

#line 201
    float direction_0;

#line 201
    if(_S33)
    {

#line 201
        float _S34 = gooCurveDeriv_1(curve_6, max(0.0f, 0.99989998340606689f), vertical_16);

#line 201
        direction_0 = _S34;

#line 201
    }
    else
    {

#line 201
        direction_0 = _S31;

#line 201
    }

#line 206
    return direction_0;
}


#line 196
float gooEndpointDirection_1(const GooQuadraticCurve_0 thread* curve_7, float root_3, bool vertical_17)
{
    float parameter_1 = clamp(root_3, 0.0f, 1.0f);

#line 198
    float _S35 = gooCurveDeriv_1(curve_7, parameter_1, vertical_17);

#line 198
    float _S36 = gooDirTolerance_1(curve_7, vertical_17);

#line 198
    bool _S37;


    if((abs(_S35)) <= _S36)
    {

#line 201
        _S37 = parameter_1 >= 1.0f;

#line 201
    }
    else
    {

#line 201
        _S37 = false;

#line 201
    }

#line 201
    float direction_1;

#line 201
    if(_S37)
    {

#line 201
        float _S38 = gooCurveDeriv_1(curve_7, max(0.0f, 0.99989998340606689f), vertical_17);

#line 201
        direction_1 = _S38;

#line 201
    }
    else
    {

#line 201
        direction_1 = _S35;

#line 201
    }

#line 206
    return direction_1;
}


#line 121
float gooCurveCoord_0(const GooQuadraticCurve_0 thread* curve_8, float t_2, bool vertical_18)
{
    float inverseT_0 = 1.0f - t_2;
    return inverseT_0 * inverseT_0 * gooRayCoord_0(curve_8->start_0, vertical_18) + 2.0f * inverseT_0 * t_2 * gooRayCoord_0(curve_8->control_0, vertical_18) + t_2 * t_2 * gooRayCoord_0(curve_8->finish_0, vertical_18);
}


#line 209
float gooRayDistance_0(const GooQuadraticCurve_0 thread* curve_9, float2 point_3, float root_4, bool forward_0, bool vertical_19)
{

#line 209
    thread GooQuadraticCurve_0 _S39 = *curve_9;

    (&_S39)->start_0 = (&_S39)->start_0 - point_3;
    (&_S39)->control_0 = (&_S39)->control_0 - point_3;
    (&_S39)->finish_0 = (&_S39)->finish_0 - point_3;
    float _S40 = clamp(root_4, 0.0f, 1.0f);

#line 214
    thread GooQuadraticCurve_0 _S41 = _S39;

#line 214
    float _S42 = gooCurveCoord_0(&_S41, _S40, vertical_19);

#line 214
    float _S43;
    if(forward_0)
    {

#line 215
        _S43 = _S42;

#line 215
    }
    else
    {

#line 215
        _S43 = - _S42;

#line 215
    }

#line 215
    return _S43;
}


#line 209
float gooRayDistance_1(const GooQuadraticCurve_0 thread* curve_10, float2 point_4, float root_5, bool forward_1, bool vertical_20)
{

#line 209
    thread GooQuadraticCurve_0 _S44 = *curve_10;

    (&_S44)->start_0 = (&_S44)->start_0 - point_4;
    (&_S44)->control_0 = (&_S44)->control_0 - point_4;
    (&_S44)->finish_0 = (&_S44)->finish_0 - point_4;
    float _S45 = clamp(root_5, 0.0f, 1.0f);

#line 214
    thread GooQuadraticCurve_0 _S46 = _S44;

#line 214
    float _S47 = gooCurveCoord_0(&_S46, _S45, vertical_20);

#line 214
    float _S48;
    if(forward_1)
    {

#line 215
        _S48 = _S47;

#line 215
    }
    else
    {

#line 215
        _S48 = - _S47;

#line 215
    }

#line 215
    return _S48;
}


#line 295
void gooAccumulateRootDirections_0(float distancePixels_0, float rootSign_0, bool includeWeight_0, float thread* value_2, float thread* weight_0, float thread* oppositeValue_0, float thread* oppositeWeight_0)
{
    bool _S49;

    if(isnan(distancePixels_0))
    {

#line 299
        _S49 = true;

#line 299
    }
    else
    {

#line 299
        _S49 = isinf(distancePixels_0);

#line 299
    }

#line 299
    if(_S49)
    {

#line 299
        return;
    }

#line 299
    float rootWeight_0;
    if(includeWeight_0)
    {

#line 300
        rootWeight_0 = clamp(1.0f - abs(distancePixels_0) * 2.0f, 0.0f, 1.0f);

#line 300
    }
    else
    {

#line 300
        rootWeight_0 = 0.0f;

#line 300
    }
    if(distancePixels_0 >= -0.5f)
    {
        *value_2 = *value_2 + rootSign_0 * clamp(distancePixels_0 + 0.5f, 0.0f, 1.0f);
        *weight_0 = max(*weight_0, rootWeight_0);

#line 301
    }

#line 306
    float oppositeDistance_0 = - distancePixels_0;
    if(oppositeDistance_0 >= -0.5f)
    {
        *oppositeValue_0 = *oppositeValue_0 + rootSign_0 * clamp(oppositeDistance_0 + 0.5f, 0.0f, 1.0f);
        *oppositeWeight_0 = max(*oppositeWeight_0, rootWeight_0);

#line 307
    }

#line 312
    return;
}


#line 408
float2 gooNonZeroAxisCoverage_0(uint device* pathBuffer_20, const GooPathContext_0 thread* ctx_6, float2 point_5, float2 pixelsPerPath_2, const GooAnalyticBand_0 thread* band_1, bool vertical_21, float solveOffset_0, float tolerance_2, bool thread* nearEndpoint_0)
{
    float _S50;

#line 410
    bool _S51;

    *nearEndpoint_0 = false;
    bool forward_2 = (gooRayCoord_0(point_5, vertical_21)) < (band_1->split_0);

#line 413
    uint _S52 = ctx_6->baseWord_9;
    uint _S53 = gooPathIndexBase_0(pathBuffer_20, ctx_6->baseWord_9, vertical_21);

#line 414
    uint _S54;
    if(forward_2)
    {

#line 415
        _S54 = band_1->forwardStart_0;

#line 415
    }
    else
    {

#line 415
        _S54 = band_1->reverseStart_0;

#line 415
    }

#line 415
    uint _S55;
    if(forward_2)
    {

#line 416
        _S55 = band_1->forwardCount_0;

#line 416
    }
    else
    {

#line 416
        _S55 = band_1->reverseCount_0;

#line 416
    }
    uint _S56 = gooPathCurveCount_0(pathBuffer_20, _S52);
    thread float value_3 = 0.0f;
    thread float weight_1 = 0.0f;
    thread float oppositeValue_1 = 0.0f;
    thread float oppositeWeight_1 = 0.0f;

#line 421
    uint index_2 = 0U;
    for(;;)
    {

#line 422
        if(index_2 < _S55)
        {
        }
        else
        {

#line 422
            break;
        }
        uint curveIndex_0 = gooPathWord_0(pathBuffer_20, _S52, _S53 + _S54 + index_2);
        if(curveIndex_0 >= _S56)
        {

#line 425
            index_2 = index_2 + 1U;

#line 422
            continue;
        }

#line 422
        GooQuadraticCurve_0 _S57 = gooCurveAt_0(pathBuffer_20, ctx_6, curveIndex_0);

#line 422
        thread GooQuadraticCurve_0 _S58 = _S57;

#line 427
        thread bool tangent_1;

#line 427
        bool _S59 = gooNearContourEndpoint_0(&_S58, point_5, pixelsPerPath_2, vertical_21, tolerance_2, &tangent_1);

        if(*nearEndpoint_0)
        {

#line 429
            _S51 = true;

#line 429
        }
        else
        {

#line 429
            if(solveOffset_0 == 0.0f)
            {

#line 429
                _S51 = _S59;

#line 429
            }
            else
            {

#line 429
                _S51 = false;

#line 429
            }

#line 429
        }

#line 429
        *nearEndpoint_0 = _S51;

#line 429
        thread GooQuadraticCurve_0 _S60 = _S57;

#line 429
        GooAxisRoots_0 _S61 = gooSolveRoots_0(&_S60, point_5, vertical_21, solveOffset_0);

#line 429
        uint slot_1 = 0U;


        for(;;)
        {

#line 432
            if(slot_1 < 2U)
            {
            }
            else
            {

#line 432
                break;
            }

#line 432
            thread GooAxisRoots_0 _S62 = _S61;

            thread float root_6;

#line 434
            bool _S63 = gooRootAt_0(&_S62, slot_1, &root_6);

#line 434
            bool _S64;
            if(_S63)
            {

#line 435
                _S64 = isfinite(root_6);

#line 435
            }
            else
            {

#line 435
                _S64 = false;

#line 435
            }

#line 435
            if(_S64)
            {

#line 435
                thread GooQuadraticCurve_0 _S65 = _S57;

#line 435
                float _S66 = gooEndpointDirection_0(&_S65, root_6, vertical_21);


                float _S67 = abs(_S66);

#line 438
                thread GooQuadraticCurve_0 _S68 = _S57;

#line 438
                float _S69 = gooDirTolerance_0(&_S68, vertical_21);

#line 438
                if(!(_S67 <= _S69))
                {

#line 438
                    thread GooQuadraticCurve_0 _S70 = _S57;

#line 438
                    float _S71 = gooRayDistance_0(&_S70, point_5, root_6, forward_2, vertical_21);


                    float _S72 = _S71 * gooRayCoord_0(pixelsPerPath_2, vertical_21);

#line 441
                    bool _S73;
                    if(vertical_21)
                    {

#line 442
                        _S73 = _S66 < 0.0f;

#line 442
                    }
                    else
                    {

#line 442
                        _S73 = _S66 > 0.0f;

#line 442
                    }

#line 442
                    if(_S73)
                    {

#line 442
                        _S50 = 1.0f;

#line 442
                    }
                    else
                    {

#line 442
                        _S50 = -1.0f;

#line 442
                    }

#line 440
                    gooAccumulateRootDirections_0(_S72, _S50, !tangent_1, &value_3, &weight_1, &oppositeValue_1, &oppositeWeight_1);

#line 438
                }

#line 435
            }

#line 432
            slot_1 = slot_1 + 1U;

#line 432
        }

#line 422
        index_2 = index_2 + 1U;

#line 422
    }

#line 449
    if(forward_2)
    {

#line 449
        _S50 = value_3;

#line 449
    }
    else
    {

#line 449
        _S50 = - value_3;

#line 449
    }

#line 449
    float _S74 = weight_1;

#line 449
    float _S75;
    if(forward_2)
    {

#line 450
        _S75 = - oppositeValue_1;

#line 450
    }
    else
    {

#line 450
        _S75 = oppositeValue_1;

#line 450
    }

#line 450
    float _S76 = oppositeWeight_1;
    if(oppositeWeight_1 > _S74)
    {

#line 451
        _S51 = true;

#line 451
    }
    else
    {

#line 451
        if(_S76 == _S74)
        {

#line 451
            _S51 = (abs(_S75)) > (abs(_S50));

#line 451
        }
        else
        {

#line 451
            _S51 = false;

#line 451
        }

#line 451
    }

#line 451
    if(_S51)
    {
        return float2(_S75, max(_S74, _S76));
    }
    return float2(_S50, max(_S74, _S76));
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
    thread GooRayAccumulator_0 _S77;

    (&_S77)->value_4 = value_5;
    (&_S77)->weight_2 = weight_3;
    (&_S77)->count_1 = count_2;
    (&_S77)->parity_0 = parity_1;
    (&_S77)->overflow_0 = overflow_1;

#line 47
    return _S77;
}


#line 233
bool gooRootHit_0(float2 point_6, const GooQuadraticCurve_0 thread* curve_11, float root_7, bool forward_3, float2 pixelsPerPath_3, bool vertical_22, float thread* distancePixels_1, float thread* direction_2)
{

#line 243
    *distancePixels_1 = 0.0f;
    *direction_2 = 0.0f;
    if(!isfinite(root_7))
    {

#line 245
        return false;
    }

#line 245
    float _S78 = gooEndpointDirection_1(curve_11, root_7, vertical_22);
    *direction_2 = _S78;
    float _S79 = abs(_S78);

#line 247
    float _S80 = gooDirTolerance_1(curve_11, vertical_22);

#line 247
    if(_S79 <= _S80)
    {

#line 247
        return false;
    }

#line 247
    float _S81 = gooRayDistance_1(curve_11, point_6, root_7, forward_3, vertical_22);
    float _S82 = _S81 * gooRayCoord_0(pixelsPerPath_3, vertical_22);

#line 248
    *distancePixels_1 = _S82;

#line 248
    bool _S83;
    if(_S82 < -0.5f)
    {

#line 249
        _S83 = true;

#line 249
    }
    else
    {

#line 249
        _S83 = isnan(*distancePixels_1);

#line 249
    }

#line 249
    if(_S83)
    {

#line 249
        _S83 = true;

#line 249
    }
    else
    {

#line 249
        _S83 = isinf(*distancePixels_1);

#line 249
    }

#line 249
    if(_S83)
    {

#line 249
        return false;
    }

#line 250
    return true;
}


#line 285
bool gooRootFollows_0(float distance_0, uint curveIndex_1, uint slot_2, bool hasLast_0, float lastDistance_0, uint lastCurve_0, uint lastSlot_0)
{

#line 286
    bool _S84;

    if(!hasLast_0)
    {

#line 288
        _S84 = true;

#line 288
    }
    else
    {

#line 288
        _S84 = distance_0 > lastDistance_0;

#line 288
    }

#line 288
    if(_S84)
    {

#line 288
        return true;
    }

#line 289
    if(distance_0 < lastDistance_0)
    {

#line 289
        return false;
    }

#line 290
    if(curveIndex_1 > lastCurve_0)
    {

#line 290
        return true;
    }

#line 291
    if(curveIndex_1 < lastCurve_0)
    {

#line 291
        return false;
    }

#line 292
    return slot_2 > lastSlot_0;
}


#line 275
bool gooRootPrecedes_0(float distance_1, uint curveIndex_2, uint slot_3, bool found_0, float bestDistance_0, uint bestCurve_0, uint bestSlot_0)
{

#line 276
    bool _S85;

    if(!found_0)
    {

#line 278
        _S85 = true;

#line 278
    }
    else
    {

#line 278
        _S85 = distance_1 < bestDistance_0;

#line 278
    }

#line 278
    if(_S85)
    {

#line 278
        return true;
    }

#line 279
    if(distance_1 > bestDistance_0)
    {

#line 279
        return false;
    }

#line 280
    if(curveIndex_2 < bestCurve_0)
    {

#line 280
        return true;
    }

#line 281
    if(curveIndex_2 > bestCurve_0)
    {

#line 281
        return false;
    }

#line 282
    return slot_3 < bestSlot_0;
}


#line 339
void gooAccumulateEvenOddOrdered_0(uint device* pathBuffer_21, const GooPathContext_0 thread* ctx_7, float2 point_7, uint indices_1, uint start_1, uint count_3, bool forward_4, float2 pixelsPerPath_4, bool vertical_23, float solveOffset_1, uint totalParity_0, float thread* value_6, float thread* weight_4)
{

    float bestDistance_1;

#line 342
    float bestDistance_2;

#line 349
    uint _S86 = count_3 * 2U;

#line 349
    uint _S87 = ctx_7->baseWord_9;
    uint _S88 = gooPathCurveCount_0(pathBuffer_21, ctx_7->baseWord_9);

#line 350
    bool hasLast_1 = false;

#line 350
    float lastDistance_1 = 0.0f;

#line 350
    uint lastCurve_1 = 0U;

#line 350
    uint lastSlot_1 = 0U;

#line 350
    uint iteration_0 = 0U;

#line 350
    uint fractionalCount_0 = 0U;
    for(;;)
    {

#line 351
        if(iteration_0 < _S86)
        {
        }
        else
        {

#line 351
            break;
        }

#line 351
        bool found_1 = false;

#line 351
        float bestDistance_3 = 0.0f;

#line 351
        uint bestCurve_1 = 0U;

#line 351
        uint bestSlot_1 = 0U;

#line 351
        bool bestTangent_0 = false;

#line 351
        uint index_3 = 0U;

#line 358
        for(;;)
        {

#line 358
            if(index_3 < count_3)
            {
            }
            else
            {

#line 358
                break;
            }
            uint curveIndex_3 = gooPathWord_0(pathBuffer_21, _S87, indices_1 + start_1 + index_3);

#line 360
            bool found_2;

#line 360
            bool bestTangent_1;

#line 360
            uint bestCurve_2;

#line 360
            uint bestSlot_2;
            if(curveIndex_3 >= _S88)
            {

#line 361
                found_2 = found_1;

#line 361
                bestDistance_1 = bestDistance_3;

#line 361
                bestCurve_2 = bestCurve_1;

#line 361
                bestSlot_2 = bestSlot_1;

#line 361
                bestTangent_1 = bestTangent_0;

#line 358
                uint index_4 = index_3 + 1U;

#line 358
                found_1 = found_2;

#line 358
                bestDistance_3 = bestDistance_1;

#line 358
                bestCurve_1 = bestCurve_2;

#line 358
                bestSlot_1 = bestSlot_2;

#line 358
                bestTangent_0 = bestTangent_1;

#line 358
                index_3 = index_4;

#line 358
                continue;
            }

#line 358
            GooQuadraticCurve_0 _S89 = gooCurveAt_0(pathBuffer_21, ctx_7, curveIndex_3);

#line 358
            float _S90 = gooEndpointTolerance_0(ctx_7, point_7, pixelsPerPath_4, vertical_23);

#line 358
            thread GooQuadraticCurve_0 _S91 = _S89;

#line 363
            thread bool tangent_2;

#line 363
            bool _S92 = gooNearContourEndpoint_0(&_S91, point_7, pixelsPerPath_4, vertical_23, _S90, &tangent_2);

#line 363
            thread GooQuadraticCurve_0 _S93 = _S89;

#line 363
            GooAxisRoots_0 _S94 = gooSolveRoots_0(&_S93, point_7, vertical_23, solveOffset_1);

#line 363
            found_2 = found_1;

#line 363
            bestDistance_1 = bestDistance_3;

#line 363
            bestCurve_2 = bestCurve_1;

#line 363
            bestSlot_2 = bestSlot_1;

#line 363
            bestTangent_1 = bestTangent_0;

#line 363
            uint slot_4 = 0U;

#line 368
            for(;;)
            {

#line 368
                if(slot_4 < 2U)
                {
                }
                else
                {

#line 368
                    break;
                }

#line 368
                thread GooAxisRoots_0 _S95 = _S94;

                thread float root_8;

#line 370
                bool _S96 = gooRootAt_0(&_S95, slot_4, &root_8);
                if(!_S96)
                {

#line 371
                    slot_4 = slot_4 + 1U;

#line 368
                    continue;
                }

#line 368
                thread GooQuadraticCurve_0 _S97 = _S89;



                thread float distancePixels_2;
                thread float direction_3;

#line 373
                bool _S98 = gooRootHit_0(point_7, &_S97, root_8, forward_4, pixelsPerPath_4, vertical_23, &distancePixels_2, &direction_3);

#line 373
                bool _S99;


                if(!_S98)
                {

#line 376
                    _S99 = true;

#line 376
                }
                else
                {

#line 376
                    _S99 = distancePixels_2 >= 0.5f;

#line 376
                }

#line 376
                bool _S100;
                if(_S99)
                {

#line 377
                    _S100 = true;

#line 377
                }
                else
                {

#line 377
                    _S100 = !gooRootFollows_0(distancePixels_2, curveIndex_3, slot_4, hasLast_1, lastDistance_1, lastCurve_1, lastSlot_1);

#line 377
                }

#line 374
                if(_S100)
                {

#line 380
                    slot_4 = slot_4 + 1U;

#line 368
                    continue;
                }

#line 368
                bool found_3;

#line 368
                bool bestTangent_2;

#line 368
                uint bestCurve_3;

#line 368
                uint bestSlot_3;

#line 382
                if(gooRootPrecedes_0(distancePixels_2, curveIndex_3, slot_4, found_2, bestDistance_1, bestCurve_2, bestSlot_2))
                {

#line 382
                    found_3 = true;

#line 382
                    bestDistance_2 = distancePixels_2;

#line 382
                    bestCurve_3 = curveIndex_3;

#line 382
                    bestSlot_3 = slot_4;

#line 382
                    bestTangent_2 = tangent_2;

#line 382
                }
                else
                {

#line 382
                    found_3 = found_2;

#line 382
                    bestDistance_2 = bestDistance_1;

#line 382
                    bestCurve_3 = bestCurve_2;

#line 382
                    bestSlot_3 = bestSlot_2;

#line 382
                    bestTangent_2 = bestTangent_1;

#line 382
                }

#line 382
                found_2 = found_3;

#line 382
                bestDistance_1 = bestDistance_2;

#line 382
                bestCurve_2 = bestCurve_3;

#line 382
                bestSlot_2 = bestSlot_3;

#line 382
                bestTangent_1 = bestTangent_2;

#line 368
                slot_4 = slot_4 + 1U;

#line 368
            }

#line 358
            uint index_4 = index_3 + 1U;

#line 358
            found_1 = found_2;

#line 358
            bestDistance_3 = bestDistance_1;

#line 358
            bestCurve_1 = bestCurve_2;

#line 358
            bestSlot_1 = bestSlot_2;

#line 358
            bestTangent_0 = bestTangent_1;

#line 358
            index_3 = index_4;

#line 358
        }

#line 393
        if(!found_1)
        {

#line 393
            break;
        }

#line 394
        float amount_0 = clamp(bestDistance_3 + 0.5f, 0.0f, 1.0f);
        if((fractionalCount_0 & 1U) == 0U)
        {

#line 395
            bestDistance_1 = 1.0f;

#line 395
        }
        else
        {

#line 395
            bestDistance_1 = -1.0f;

#line 395
        }
        *value_6 = *value_6 + bestDistance_1 * amount_0;
        float _S101 = *weight_4;

#line 397
        if(bestTangent_0)
        {

#line 397
            bestDistance_2 = 0.0f;

#line 397
        }
        else
        {

#line 397
            bestDistance_2 = clamp(1.0f - abs(bestDistance_3) * 2.0f, 0.0f, 1.0f);

#line 397
        }

#line 397
        *weight_4 = max(_S101, bestDistance_2);
        uint _S102 = fractionalCount_0 + 1U;

#line 351
        uint iteration_1 = iteration_0 + 1U;

#line 351
        hasLast_1 = true;

#line 351
        lastDistance_1 = bestDistance_3;

#line 351
        lastCurve_1 = bestCurve_1;

#line 351
        lastSlot_1 = bestSlot_1;

#line 351
        iteration_0 = iteration_1;

#line 351
        fractionalCount_0 = _S102;

#line 351
    }

#line 404
    uint _S103 = fractionalCount_0 & 1U;
    if((totalParity_0 ^ _S103) != 0U)
    {

#line 405
        if(_S103 == 0U)
        {

#line 405
            lastDistance_1 = 1.0f;

#line 405
        }
        else
        {

#line 405
            lastDistance_1 = -1.0f;

#line 405
        }

#line 405
        *value_6 = *value_6 + lastDistance_1;

#line 405
    }
    return;
}


#line 458
float2 gooAxisCoverageAt_0(uint device* pathBuffer_22, const GooPathContext_0 thread* ctx_8, float2 point_8, float2 pixelsPerPath_5, const GooAnalyticBand_0 thread* band_2, bool vertical_24, float solveOffset_2, bool thread* nearEndpoint_1)
{
    GooRayAccumulator_0 forwardRay_0;

#line 460
    uint slot_5;

#line 460
    uint side_0;

#line 460
    bool _S104;

#line 460
    float _S105;

#line 460
    uint insert_0;

    *nearEndpoint_1 = false;

#line 462
    float _S106 = gooEndpointTolerance_0(ctx_8, point_8, pixelsPerPath_5, vertical_24);

    if((ctx_8->fillRule_1) != 1U)
    {

#line 464
        float2 _S107 = gooNonZeroAxisCoverage_0(pathBuffer_22, ctx_8, point_8, pixelsPerPath_5, band_2, vertical_24, solveOffset_2, _S106, nearEndpoint_1);

        return _S107;
    }

    bool forward_5 = (gooRayCoord_0(point_8, vertical_24)) < (band_2->split_0);

#line 469
    uint _S108 = ctx_8->baseWord_9;
    uint _S109 = gooPathIndexBase_0(pathBuffer_22, ctx_8->baseWord_9, vertical_24);
    uint _S110 = gooPathCurveCount_0(pathBuffer_22, _S108);
    thread array<float, int(64)> distances_0;

#line 472
    distances_0[int(0)] = 0.0f;

#line 472
    distances_0[int(1)] = 0.0f;

#line 472
    distances_0[int(2)] = 0.0f;

#line 472
    distances_0[int(3)] = 0.0f;

#line 472
    distances_0[int(4)] = 0.0f;

#line 472
    distances_0[int(5)] = 0.0f;

#line 472
    distances_0[int(6)] = 0.0f;

#line 472
    distances_0[int(7)] = 0.0f;

#line 472
    distances_0[int(8)] = 0.0f;

#line 472
    distances_0[int(9)] = 0.0f;

#line 472
    distances_0[int(10)] = 0.0f;

#line 472
    distances_0[int(11)] = 0.0f;

#line 472
    distances_0[int(12)] = 0.0f;

#line 472
    distances_0[int(13)] = 0.0f;

#line 472
    distances_0[int(14)] = 0.0f;

#line 472
    distances_0[int(15)] = 0.0f;

#line 472
    distances_0[int(16)] = 0.0f;

#line 472
    distances_0[int(17)] = 0.0f;

#line 472
    distances_0[int(18)] = 0.0f;

#line 472
    distances_0[int(19)] = 0.0f;

#line 472
    distances_0[int(20)] = 0.0f;

#line 472
    distances_0[int(21)] = 0.0f;

#line 472
    distances_0[int(22)] = 0.0f;

#line 472
    distances_0[int(23)] = 0.0f;

#line 472
    distances_0[int(24)] = 0.0f;

#line 472
    distances_0[int(25)] = 0.0f;

#line 472
    distances_0[int(26)] = 0.0f;

#line 472
    distances_0[int(27)] = 0.0f;

#line 472
    distances_0[int(28)] = 0.0f;

#line 472
    distances_0[int(29)] = 0.0f;

#line 472
    distances_0[int(30)] = 0.0f;

#line 472
    distances_0[int(31)] = 0.0f;

#line 472
    distances_0[int(32)] = 0.0f;

#line 472
    distances_0[int(33)] = 0.0f;

#line 472
    distances_0[int(34)] = 0.0f;

#line 472
    distances_0[int(35)] = 0.0f;

#line 472
    distances_0[int(36)] = 0.0f;

#line 472
    distances_0[int(37)] = 0.0f;

#line 472
    distances_0[int(38)] = 0.0f;

#line 472
    distances_0[int(39)] = 0.0f;

#line 472
    distances_0[int(40)] = 0.0f;

#line 472
    distances_0[int(41)] = 0.0f;

#line 472
    distances_0[int(42)] = 0.0f;

#line 472
    distances_0[int(43)] = 0.0f;

#line 472
    distances_0[int(44)] = 0.0f;

#line 472
    distances_0[int(45)] = 0.0f;

#line 472
    distances_0[int(46)] = 0.0f;

#line 472
    distances_0[int(47)] = 0.0f;

#line 472
    distances_0[int(48)] = 0.0f;

#line 472
    distances_0[int(49)] = 0.0f;

#line 472
    distances_0[int(50)] = 0.0f;

#line 472
    distances_0[int(51)] = 0.0f;

#line 472
    distances_0[int(52)] = 0.0f;

#line 472
    distances_0[int(53)] = 0.0f;

#line 472
    distances_0[int(54)] = 0.0f;

#line 472
    distances_0[int(55)] = 0.0f;

#line 472
    distances_0[int(56)] = 0.0f;

#line 472
    distances_0[int(57)] = 0.0f;

#line 472
    distances_0[int(58)] = 0.0f;

#line 472
    distances_0[int(59)] = 0.0f;

#line 472
    distances_0[int(60)] = 0.0f;

#line 472
    distances_0[int(61)] = 0.0f;

#line 472
    distances_0[int(62)] = 0.0f;

#line 472
    distances_0[int(63)] = 0.0f;
    GooRayAccumulator_0 _S111 = GooRayAccumulator_x24init_0(0.0f, 0.0f, 0U, 0U, false);

#line 473
    uint _S112 = band_2->forwardStart_0;

#line 473
    uint _S113 = band_2->forwardCount_0;

#line 473
    GooRayAccumulator_0 forwardRay_1 = _S111;

#line 473
    GooRayAccumulator_0 reverseRay_0 = _S111;

#line 473
    uint index_5 = 0U;



    for(;;)
    {

#line 477
        if(index_5 < _S113)
        {
        }
        else
        {

#line 477
            break;
        }
        uint curveIndex_4 = gooPathWord_0(pathBuffer_22, _S108, _S109 + _S112 + index_5);
        if(curveIndex_4 >= _S110)
        {

#line 480
            index_5 = index_5 + 1U;

#line 477
            continue;
        }

#line 477
        GooQuadraticCurve_0 _S114 = gooCurveAt_0(pathBuffer_22, ctx_8, curveIndex_4);

#line 477
        thread GooQuadraticCurve_0 _S115 = _S114;

#line 482
        thread bool tangent_3;

#line 482
        bool _S116 = gooNearContourEndpoint_0(&_S115, point_8, pixelsPerPath_5, vertical_24, _S106, &tangent_3);

        if(*nearEndpoint_1)
        {

#line 484
            _S104 = true;

#line 484
        }
        else
        {

#line 484
            if(solveOffset_2 == 0.0f)
            {

#line 484
                _S104 = _S116;

#line 484
            }
            else
            {

#line 484
                _S104 = false;

#line 484
            }

#line 484
        }

#line 484
        *nearEndpoint_1 = _S104;

#line 484
        thread GooQuadraticCurve_0 _S117 = _S114;

#line 484
        GooAxisRoots_0 _S118 = gooSolveRoots_0(&_S117, point_8, vertical_24, solveOffset_2);

#line 484
        forwardRay_0 = forwardRay_1;

#line 484
        GooRayAccumulator_0 reverseRay_1 = reverseRay_0;

#line 484
        slot_5 = 0U;


        for(;;)
        {

#line 487
            if(slot_5 < 2U)
            {
            }
            else
            {

#line 487
                break;
            }

#line 487
            thread GooAxisRoots_0 _S119 = _S118;

            thread float root_9;

#line 489
            bool _S120 = gooRootAt_0(&_S119, slot_5, &root_9);

#line 489
            GooRayAccumulator_0 forwardRay_2;

#line 489
            GooRayAccumulator_0 reverseRay_2;
            if(!_S120)
            {

#line 490
                forwardRay_2 = forwardRay_0;

#line 490
                reverseRay_2 = reverseRay_1;

#line 487
                uint slot_6 = slot_5 + 1U;

#line 487
                forwardRay_0 = forwardRay_2;

#line 487
                reverseRay_1 = reverseRay_2;

#line 487
                slot_5 = slot_6;

#line 487
                continue;
            }

#line 487
            forwardRay_2 = forwardRay_0;

#line 487
            reverseRay_2 = reverseRay_1;

#line 487
            side_0 = 0U;

#line 492
            for(;;)
            {

#line 492
                if(side_0 < 2U)
                {
                }
                else
                {

#line 492
                    break;
                }
                bool forwardSide_0 = side_0 == 0U;

#line 494
                thread GooQuadraticCurve_0 _S121 = _S114;
                thread float distancePixels_3;
                thread float direction_4;

#line 496
                bool _S122 = gooRootHit_0(point_8, &_S121, root_9, forwardSide_0, pixelsPerPath_5, vertical_24, &distancePixels_3, &direction_4);
                if(!_S122)
                {

                    side_0 = side_0 + 1U;

#line 492
                    continue;
                }

#line 502
                thread GooRayAccumulator_0 ray_0;

#line 502
                GooRayAccumulator_0 _S123;

#line 502
                if(forwardSide_0)
                {

#line 502
                    _S123 = forwardRay_2;

#line 502
                }
                else
                {

#line 502
                    _S123 = reverseRay_2;

#line 502
                }

#line 502
                ray_0 = _S123;
                float _S124 = (&ray_0)->weight_2;

#line 503
                if(tangent_3)
                {

#line 503
                    _S105 = 0.0f;

#line 503
                }
                else
                {

#line 503
                    _S105 = clamp(1.0f - abs(distancePixels_3) * 2.0f, 0.0f, 1.0f);

#line 503
                }

#line 503
                (&ray_0)->weight_2 = max(_S124, _S105);
                (&ray_0)->parity_0 = ((&ray_0)->parity_0) ^ 1U;
                if(distancePixels_3 < 0.5f)
                {
                    if(((&ray_0)->count_1) == 32U)
                    {
                        (&ray_0)->overflow_0 = true;

#line 507
                    }
                    else
                    {

#line 507
                        uint base_2;

#line 513
                        if(forwardSide_0)
                        {

#line 513
                            base_2 = 0U;

#line 513
                        }
                        else
                        {

#line 513
                            base_2 = 32U;

#line 513
                        }
                        uint _S125 = (&ray_0)->count_1;

#line 514
                        uint existing_0 = 0U;
                        for(;;)
                        {

#line 515
                            if(existing_0 < ((&ray_0)->count_1))
                            {
                            }
                            else
                            {

#line 515
                                insert_0 = _S125;

#line 515
                                break;
                            }
                            if(distancePixels_3 < distances_0[base_2 + existing_0])
                            {

#line 517
                                insert_0 = existing_0;


                                break;
                            }

#line 515
                            existing_0 = existing_0 + 1U;

#line 515
                        }

#line 515
                        uint move_0 = (&ray_0)->count_1;

#line 523
                        for(;;)
                        {

#line 523
                            if(move_0 > insert_0)
                            {
                            }
                            else
                            {

#line 523
                                break;
                            }
                            uint _S126 = base_2 + move_0;

#line 525
                            distances_0[_S126] = distances_0[_S126 - 1U];

#line 523
                            move_0 = move_0 - 1U;

#line 523
                        }



                        distances_0[base_2 + insert_0] = distancePixels_3;
                        (&ray_0)->count_1 = (&ray_0)->count_1 + 1U;

#line 507
                    }

#line 505
                }

#line 505
                GooRayAccumulator_0 forwardRay_3;

#line 505
                GooRayAccumulator_0 reverseRay_3;

#line 531
                if(forwardSide_0)
                {

#line 531
                    forwardRay_3 = ray_0;

#line 531
                    reverseRay_3 = reverseRay_2;

#line 531
                }
                else
                {

#line 531
                    forwardRay_3 = forwardRay_2;

#line 531
                    reverseRay_3 = ray_0;

#line 531
                }

#line 531
                forwardRay_2 = forwardRay_3;

#line 531
                reverseRay_2 = reverseRay_3;

#line 492
                side_0 = side_0 + 1U;

#line 492
            }

#line 487
            uint slot_6 = slot_5 + 1U;

#line 487
            forwardRay_0 = forwardRay_2;

#line 487
            reverseRay_1 = reverseRay_2;

#line 487
            slot_5 = slot_6;

#line 487
        }

#line 487
        forwardRay_1 = forwardRay_0;

#line 487
        reverseRay_0 = reverseRay_1;

#line 477
        index_5 = index_5 + 1U;

#line 477
    }

#line 477
    slot_5 = 0U;

#line 538
    for(;;)
    {

#line 538
        if(slot_5 < 2U)
        {
        }
        else
        {

#line 538
            break;
        }
        bool forwardSide_1 = slot_5 == 0U;
        thread GooRayAccumulator_0 ray_1;

#line 541
        if(forwardSide_1)
        {

#line 541
            forwardRay_0 = forwardRay_1;

#line 541
        }
        else
        {

#line 541
            forwardRay_0 = reverseRay_0;

#line 541
        }

#line 541
        ray_1 = forwardRay_0;
        if((&ray_1)->overflow_0)
        {
            (&ray_1)->weight_2 = 0.0f;

            if(forwardSide_1)
            {

#line 546
                index_5 = _S112;

#line 546
            }
            else
            {

#line 546
                index_5 = band_2->reverseStart_0;

#line 546
            }
            if(forwardSide_1)
            {

#line 547
                side_0 = _S113;

#line 547
            }
            else
            {

#line 547
                side_0 = band_2->reverseCount_0;

#line 547
            }

#line 547
            gooAccumulateEvenOddOrdered_0(pathBuffer_22, ctx_8, point_8, _S109, index_5, side_0, forwardSide_1, pixelsPerPath_5, vertical_24, solveOffset_2, (&ray_1)->parity_0, &(&ray_1)->value_4, &(&ray_1)->weight_2);

#line 542
        }
        else
        {

#line 553
            if(forwardSide_1)
            {

#line 553
                index_5 = 0U;

#line 553
            }
            else
            {

#line 553
                index_5 = 32U;

#line 553
            }

#line 553
            side_0 = 0U;
            for(;;)
            {

#line 554
                if(side_0 < ((&ray_1)->count_1))
                {
                }
                else
                {

#line 554
                    break;
                }
                float amount_1 = clamp(distances_0[index_5 + side_0] + 0.5f, 0.0f, 1.0f);
                if((side_0 & 1U) == 0U)
                {

#line 557
                    _S105 = amount_1;

#line 557
                }
                else
                {

#line 557
                    _S105 = - amount_1;

#line 557
                }

#line 557
                (&ray_1)->value_4 = (&ray_1)->value_4 + _S105;

#line 554
                side_0 = side_0 + 1U;

#line 554
            }

#line 560
            if((((&ray_1)->parity_0) ^ (((&ray_1)->count_1) & 1U)) != 0U)
            {

#line 560
                if((((&ray_1)->count_1) & 1U) == 0U)
                {

#line 560
                    _S105 = 1.0f;

#line 560
                }
                else
                {

#line 560
                    _S105 = -1.0f;

#line 560
                }

#line 560
                (&ray_1)->value_4 = (&ray_1)->value_4 + _S105;

#line 560
            }

#line 542
        }

#line 562
        if(forwardSide_1)
        {

#line 562
            forwardRay_1 = ray_1;

#line 562
        }
        else
        {

#line 562
            reverseRay_0 = ray_1;

#line 562
        }

#line 538
        slot_5 = slot_5 + 1U;

#line 538
    }

#line 566
    float2 forwardCoverage_0 = float2(forwardRay_1.value_4, forwardRay_1.weight_2);
    float2 reverseCoverage_0 = float2(- reverseRay_0.value_4, reverseRay_0.weight_2);

#line 567
    float2 primary_0;
    if(forward_5)
    {

#line 568
        primary_0 = forwardCoverage_0;

#line 568
    }
    else
    {

#line 568
        primary_0 = reverseCoverage_0;

#line 568
    }

#line 568
    float2 opposite_0;
    if(forward_5)
    {

#line 569
        opposite_0 = reverseCoverage_0;

#line 569
    }
    else
    {

#line 569
        opposite_0 = forwardCoverage_0;

#line 569
    }
    float _S127 = opposite_0.y;

#line 570
    float _S128 = primary_0.y;

#line 570
    if(_S127 > _S128)
    {

#line 570
        _S104 = true;

#line 570
    }
    else
    {

#line 570
        if(_S127 == _S128)
        {

#line 570
            _S104 = (abs(opposite_0.x)) > (abs(primary_0.x));

#line 570
        }
        else
        {

#line 570
            _S104 = false;

#line 570
        }

#line 570
    }

#line 570
    if(_S104)
    {
        return float2(opposite_0.x, max(_S128, _S127));
    }
    return float2(primary_0.x, max(_S128, _S127));
}

float2 gooAxisCoverage_0(uint device* pathBuffer_23, const GooPathContext_0 thread* ctx_9, float2 point_9, float2 pixelsPerPath_6, const GooAnalyticBand_0 thread* band_3, bool vertical_25)
{

#line 577
    float _S129 = gooEndpointTolerance_0(ctx_9, point_9, pixelsPerPath_6, vertical_25);

    float _S130 = _S129 * 2.0f;

#line 579
    float weight_5 = 0.0f;

#line 579
    uint sample_0 = 0U;

#line 579
    float value_7 = 0.0f;


    for(;;)
    {

#line 582
        if(sample_0 < 3U)
        {
        }
        else
        {

#line 582
            break;
        }
        bool _S131 = sample_0 == 0U;

#line 584
        float offset_3;

#line 584
        if(_S131)
        {

#line 584
            offset_3 = 0.0f;

#line 584
        }
        else
        {

#line 584
            if(sample_0 == 1U)
            {

#line 584
                offset_3 = - _S130;

#line 584
            }
            else
            {

#line 584
                offset_3 = _S130;

#line 584
            }

#line 584
        }

#line 584
        GooAnalyticBand_0 sampleBand_0;
        if(_S131)
        {

#line 585
            sampleBand_0 = *band_3;

#line 585
        }
        else
        {

#line 585
            GooAnalyticBand_0 _S132 = gooBandAt_0(pathBuffer_23, ctx_9, gooSolveCoord_0(point_9, vertical_25), vertical_25, offset_3);

#line 585
            sampleBand_0 = _S132;

#line 585
        }

#line 585
        thread GooAnalyticBand_0 _S133 = sampleBand_0;

        thread bool nearEndpoint_2;

#line 587
        float2 _S134 = gooAxisCoverageAt_0(pathBuffer_23, ctx_9, point_9, pixelsPerPath_6, &_S133, vertical_25, offset_3, &nearEndpoint_2);

        if(_S131)
        {
            if(!nearEndpoint_2)
            {

#line 591
                return _S134;
            }

#line 589
        }
        else
        {



            float value_8 = value_7 + _S134.x * 0.5f;

#line 595
            weight_5 = max(weight_5, _S134.y);

#line 595
            value_7 = value_8;

#line 589
        }

#line 582
        sample_0 = sample_0 + 1U;

#line 582
    }

#line 599
    return float2(value_7, weight_5);
}


#line 625
float gooEvaluatePathCoverage_0(uint device* pathBuffer_24, uint baseWord_16, uint fillRule_2, float2 pathPos_0, float2 pixelsPerPath_7, bool subtractHeaderOrigin_0)
{

    if(!gooValidPathHeader_0(pathBuffer_24, baseWord_16, fillRule_2))
    {

#line 628
        return 0.0f;
    }

#line 629
    float2 headerOrigin_0 = float2(gooPathFloat_0(pathBuffer_24, baseWord_16, 8U), gooPathFloat_0(pathBuffer_24, baseWord_16, 9U));
    thread GooPathContext_0 ctx_10;
    (&ctx_10)->baseWord_9 = baseWord_16;
    (&ctx_10)->fillRule_1 = fillRule_2;
    (&ctx_10)->origin_0 = headerOrigin_0;
    (&ctx_10)->extent_0 = float2(gooPathFloat_0(pathBuffer_24, baseWord_16, 10U), gooPathFloat_0(pathBuffer_24, baseWord_16, 11U)) - headerOrigin_0;

#line 634
    float2 point_10;
    if(subtractHeaderOrigin_0)
    {

#line 635
        point_10 = pathPos_0 - headerOrigin_0;

#line 635
    }
    else
    {

#line 635
        point_10 = pathPos_0;

#line 635
    }
    float2 pixels_1 = max(pixelsPerPath_7, float2(0.0000152587890625f) );
    float2 margin_1 = float2(1.0f)  / pixels_1;
    float _S135 = point_10.x;

#line 638
    float _S136 = margin_1.x;

#line 638
    bool _S137;

#line 638
    if(_S135 < (- _S136))
    {

#line 638
        _S137 = true;

#line 638
    }
    else
    {

#line 638
        _S137 = (point_10.y) < (- margin_1.y);

#line 638
    }
    if(_S137)
    {

#line 639
        _S137 = true;

#line 639
    }
    else
    {

#line 639
        _S137 = _S135 > ((&ctx_10)->extent_0.x + _S136);

#line 639
    }

#line 639
    if(_S137)
    {

#line 639
        _S137 = true;

#line 639
    }
    else
    {

#line 639
        _S137 = (point_10.y) > ((&ctx_10)->extent_0.y + margin_1.y);

#line 639
    }

#line 638
    if(_S137)
    {

        return 0.0f;
    }
    float _S138 = point_10.y;

#line 643
    thread GooPathContext_0 _S139 = ctx_10;

#line 643
    GooAnalyticBand_0 _S140 = gooBandAt_0(pathBuffer_24, &_S139, _S138, false, 0.0f);

#line 643
    thread GooPathContext_0 _S141 = ctx_10;

#line 643
    GooAnalyticBand_0 _S142 = gooBandAt_0(pathBuffer_24, &_S141, _S135, true, 0.0f);

    float _S143 = 1.0f / pixels_1.x;

#line 645
    thread GooPathContext_0 _S144 = ctx_10;

#line 645
    thread GooAnalyticBand_0 _S145 = _S140;

#line 645
    bool _S146 = gooOutsideBand_0(pathBuffer_24, &_S144, _S135, _S143, &_S145, false);
    if(_S146)
    {

#line 646
        float _S147 = 1.0f / pixels_1.y;

#line 646
        thread GooPathContext_0 _S148 = ctx_10;

#line 646
        thread GooAnalyticBand_0 _S149 = _S142;

#line 646
        bool _S150 = gooOutsideBand_0(pathBuffer_24, &_S148, _S138, _S147, &_S149, true);

#line 646
        _S137 = _S150;

#line 646
    }
    else
    {

#line 646
        _S137 = false;

#line 646
    }

#line 645
    if(_S137)
    {

        return 0.0f;
    }
    thread array<float2, int(2)> axes_0;

#line 650
    uint axis_0 = 0U;

    for(;;)
    {

#line 652
        if(axis_0 < 2U)
        {
        }
        else
        {

#line 652
            break;
        }
        bool vertical_26 = axis_0 == 1U;

#line 654
        GooAnalyticBand_0 band_4;
        if(vertical_26)
        {

#line 655
            band_4 = _S142;

#line 655
        }
        else
        {

#line 655
            band_4 = _S140;

#line 655
        }

#line 655
        thread GooPathContext_0 _S151 = ctx_10;

#line 655
        thread GooAnalyticBand_0 _S152 = band_4;

#line 655
        float2 _S153 = gooAxisCoverage_0(pathBuffer_24, &_S151, point_10, pixels_1, &_S152, vertical_26);
        axes_0[axis_0] = _S153;

#line 652
        axis_0 = axis_0 + 1U;

#line 652
    }

#line 660
    float _S154 = axes_0[int(0)].x;

#line 660
    float _S155 = axes_0[int(0)].y;

#line 660
    float _S156 = axes_0[int(1)].x;

#line 660
    float _S157 = axes_0[int(1)].y;

    return clamp(max(abs(_S154 * _S155 + _S156 * _S157) / max(_S155 + _S157, 0.0000152587890625f), min(abs(_S154), abs(_S156))), 0.0f, 1.0f);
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
    uint _S158 = state_0->localMetrics_0;

#line 30
    float _S159;


    if((state_0->localMetrics_0) != 0U)
    {

#line 33
        _S159 = gooPathFloat_0(pathBuffer_25, baseWord_17, _S158 + index_6 * 2U) * state_0->metricScale_0;

#line 33
    }
    else
    {

#line 33
        _S159 = gooStrokeFloat_0(strokeBuffer_1, state_0->metrics_0 + index_6 * 2U);

#line 33
    }

#line 32
    return _S159;
}


#line 1 "/work/Goo/Shaders/Vulkan/Source/path_stroke_math.slang"
float2 strokePoint_0(float2 a_1, float2 b_1, float2 c_0, float t_3)
{
    float2 _S160 = float2(t_3) ;

#line 3
    return mix(mix(a_1, b_1, _S160), mix(b_1, c_0, _S160), _S160);
}


#line 378 "/work/Goo/Shaders/Vulkan/Source/path_stroke_eval.slang"
float gooStrokeMinimumY_0(const GooQuadraticCurve_0 thread* curve_12)
{

#line 378
    float2 _S161 = curve_12->start_0;

    float _S162 = curve_12->start_0.y;

#line 380
    float2 _S163 = curve_12->finish_0;

#line 380
    float _S164 = curve_12->finish_0.y;

#line 380
    float _S165 = min(_S162, _S164);

#line 380
    float2 _S166 = curve_12->control_0;
    float _S167 = curve_12->control_0.y;

#line 381
    float denominator_0 = _S162 - 2.0f * _S167 + _S164;

#line 381
    float result_3;
    if((abs(denominator_0)) > 9.99999968265522539e-21f)
    {
        float t_4 = (_S162 - _S167) / denominator_0;

#line 384
        bool _S168;
        if(t_4 > 0.0f)
        {

#line 385
            _S168 = t_4 < 1.0f;

#line 385
        }
        else
        {

#line 385
            _S168 = false;

#line 385
        }

#line 385
        if(_S168)
        {

#line 385
            result_3 = min(_S165, strokePoint_0(_S161, _S166, _S163, t_4).y);

#line 385
        }
        else
        {

#line 385
            result_3 = _S165;

#line 385
        }

#line 382
    }
    else
    {

#line 382
        result_3 = _S165;

#line 382
    }

#line 387
    return result_3;
}


#line 37
float gooStrokeCurveLength_0(uint device* pathBuffer_26, uint device* strokeBuffer_2, uint baseWord_18, const GooStrokeState_0 thread* state_1, uint index_7)
{

#line 37
    uint _S169 = state_1->localMetrics_0;

#line 37
    float _S170;


    if((state_1->localMetrics_0) != 0U)
    {

#line 40
        _S170 = gooPathFloat_0(pathBuffer_26, baseWord_18, _S169 + index_7 * 2U + 1U) * state_1->metricScale_0;

#line 40
    }
    else
    {

#line 40
        _S170 = gooStrokeFloat_0(strokeBuffer_2, state_1->metrics_0 + index_7 * 2U + 1U);

#line 40
    }

#line 39
    return _S170;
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
    float _S171 = a_2 * t_5;

#line 17
    float x_0 = _S171 + b_2;

    float _S172 = max(a_2 * c_1 - b_2 * b_2, 0.0f);
    float _S173 = 2.0f * a_2;

#line 20
    float value_9 = x_0 * sqrt(max(_S171 * t_5 + 2.0f * b_2 * t_5 + c_1, 0.0f)) / _S173;

#line 20
    float value_10;
    if(_S172 > 1.00000001335143196e-10f)
    {
        float ratio_0 = x_0 / sqrt(_S172);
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
        value_10 = value_9 + _S172 * (value_10 * log(abs(ratio_0) + sqrt(ratio_0 * ratio_0 + 1.0f))) / (_S173 * sqrt(a_2));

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
    float2 _S174 = float2(2.0f) ;

    float2 linear_0 = _S174 * (p1_0 - p0_0);
    float2 quadratic_1 = _S174 * (p0_0 - _S174 * p1_0 + p2_0);
    float _S175 = max(max(abs(linear_0.x), abs(linear_0.y)), max(abs(quadratic_1.x), abs(quadratic_1.y)));

#line 35
    float result_4;

    if(_S175 >= 9.99999968265522539e-21f)
    {

#line 37
        float2 _S176 = float2(_S175) ;

        float2 linear_1 = linear_0 / _S176;
        float2 quadratic_2 = quadratic_1 / _S176;
        float a_3 = dot(quadratic_2, quadratic_2);
        float b_3 = dot(quadratic_2, linear_1);
        float c_2 = dot(linear_1, linear_1);
        if(a_3 < 1.00000001335143196e-10f)
        {

#line 44
            result_4 = sqrt(c_2) * _S175 * t_6;

#line 44
        }
        else
        {

#line 44
            result_4 = max(strokeLengthPrimitive_0(a_3, b_3, c_2, t_6) - strokeLengthPrimitive_0(a_3, b_3, c_2, 0.0f), 0.0f) * _S175;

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
            float2 _S177 = c_3 - a_4;

#line 62
            if((dot(bend_0, bend_0)) < (1.00000001335143196e-10f * max(dot(_S177, _S177), 9.99999968265522539e-21f)))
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
    uint _S178 = state_3->dashCount_0;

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
        float _S179 = state_3->dashTotal_0;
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
            phase_2 = _S179;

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
            bool _S180;

#line 60
            if(index_9 < _S178)
            {

#line 60
                _S180 = !matched_0;

#line 60
            }
            else
            {

#line 60
                _S180 = false;

#line 60
            }

#line 60
            if(_S180)
            {
            }
            else
            {

#line 60
                break;
            }

#line 60
            uint _S181 = state_3->dashes_0;

            float end_0 = cursor_0 + gooStrokeFloat_0(strokeBuffer_3, state_3->dashes_0 + index_9);

#line 62
            bool _S182;
            if(before_0)
            {

#line 63
                if(phase_2 > cursor_0)
                {

#line 63
                    _S182 = phase_2 <= end_0;

#line 63
                }
                else
                {

#line 63
                    _S182 = false;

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
                    _S182 = phase_2 < end_0;

#line 63
                }
                else
                {

#line 63
                    _S182 = false;

#line 63
                }

#line 63
            }

#line 63
            if(_S182)
            {
                *previous_0 = phase_2 - cursor_0;
                *next_0 = end_0 - phase_2;
                bool on_1 = (index_9 & 1U) == 0U;
                if(!on_1)
                {
                    uint _S183 = (index_9 + _S178 - 1U) % _S178;

#line 70
                    *previousDot_0 = (gooStrokeFloat_0(strokeBuffer_3, _S181 + _S183)) == 0.0f;
                    uint _S184 = (index_9 + 1U) % _S178;

#line 71
                    *nextDot_0 = (gooStrokeFloat_0(strokeBuffer_3, _S181 + _S184)) == 0.0f;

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
    bool _S185 = gooStrokeDash_0(strokeBuffer_4, state_4, distance_4, before_1, &previous_1, &next_1, &previousDot_1, &nextDot_1);
    return _S185;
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
    float2 _S186 = float2(1.0f, 0.0f);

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
        result_6 = _S186;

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
    float2 _S187 = float2(0.0f) ;

#line 218
    setup_0->h1_0 = _S187;
    setup_0->h2_0 = _S187;
    setup_0->low_1 = 0.0f;
    setup_0->high_2 = 1.0f;
    setup_0->hasStartCap_0 = false;
    setup_0->hasEndCap_0 = false;
    setup_0->hasJoin_0 = false;
    setup_0->startCapOffset_0 = _S187;
    float2 _S188 = float2(1.0f, 0.0f);

#line 226
    setup_0->startCapOutward_0 = _S188;
    setup_0->endCapOffset_0 = _S187;
    setup_0->endCapOutward_0 = _S188;
    setup_0->joinBefore_0 = _S188;
    setup_0->joinAfter_0 = _S188;

#line 230
    uint _S189 = ctx_11->baseWord_9;

    uint curveWords_0 = gooPathCurveBase_0(pathBuffer_27, ctx_11->baseWord_9) + index_12 * 8U;
    uint flags_1 = gooPathWord_0(pathBuffer_27, _S189, curveWords_0 + 6U);

#line 233
    bool active_0;
    if((flags_1 & 8U) == 0U)
    {
        uint _S190 = totalCurves_0 - 1U;

#line 236
        uint _S191 = min(gooPathWord_0(pathBuffer_27, _S189, curveWords_0 + 7U), _S190);
        uint _S192 = min(flags_1 >> 4U, _S190);

#line 237
        bool _S193 = state_5->measured_0;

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
            float _S194 = gooStrokePrefix_0(pathBuffer_27, strokeBuffer_5, _S189, state_5, index_12);

#line 239
            float _S195 = gooStrokeCurveLength_0(pathBuffer_27, strokeBuffer_5, _S189, state_5, index_12);

#line 239
            float _S196 = gooStrokePrefix_0(pathBuffer_27, strokeBuffer_5, _S189, state_5, _S191);

#line 239
            float _S197 = gooStrokePrefix_0(pathBuffer_27, strokeBuffer_5, _S189, state_5, _S192);

#line 239
            float _S198 = gooStrokeCurveLength_0(pathBuffer_27, strokeBuffer_5, _S189, state_5, _S192);

#line 245
            float _S199 = _S197 + _S198;

#line 245
            contourStart_0 = _S196;

#line 245
            prefix_1 = _S194;

#line 245
            total_2 = _S195;

#line 245
            contourEnd_0 = _S199;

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
        float _S200 = state_5->trimStart_0;

#line 247
        float _S201 = max(contourStart_0, state_5->trimStart_0);
        float _S202 = max(state_5->trimStart_0 - prefix_1, 0.0f);

#line 248
        float _S203 = state_5->trimEnd_0;
        float _S204 = min(state_5->trimEnd_0 - prefix_1, total_2);
        if(_S204 < _S202)
        {

#line 250
            active_0 = true;

#line 250
        }
        else
        {

#line 250
            if(_S204 == _S202)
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
                active_0 = _S200 <= contourStart_0;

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
                active_0 = _S203 >= contourEnd_0;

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
                uint local_0 = gooPathWord_0(pathBuffer_27, _S189, 7U) + 1U;

#line 255
                active_0 = (gooPathFloat_0(pathBuffer_27, _S189, local_0 + _S191 * 2U)) != (gooPathFloat_0(pathBuffer_27, _S189, local_0 + (_S192 + 1U) * 2U));

#line 253
            }

#line 253
            float2 _S205 = curve_13->start_0;

#line 253
            float2 _S206 = gooStrokeHost_0(curve_13->control_0 - curve_13->start_0, state_5);

#line 253
            float2 _S207 = gooStrokeHost_0(curve_13->finish_0 - _S205, state_5);

#line 253
            float low_2;

#line 261
            if(_S193)
            {

#line 261
                low_2 = strokeParameter_0(_S187, _S206, _S207, _S202, total_2);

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
            if(_S193)
            {

#line 262
                high_3 = strokeParameter_0(_S187, _S206, _S207, _S204, total_2);

#line 262
            }
            else
            {

#line 262
                high_3 = 1.0f;

#line 262
            }
            float lowAlong_0 = prefix_1 + _S202 - _S201;
            float highAlong_0 = prefix_1 + _S204 - _S201;

#line 264
            bool _S208 = gooStrokeDashOn_0(strokeBuffer_5, state_5, lowAlong_0, false);

#line 264
            bool _S209 = gooStrokeDashOn_0(strokeBuffer_5, state_5, highAlong_0, true);


            if(_S202 > 0.0f)
            {

#line 267
                startCap_0 = true;

#line 267
            }
            else
            {

#line 267
                if(index_12 == _S191)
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
                if(_S193)
                {

#line 268
                    startCap_0 = _S200 == prefix_1;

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
                        startCap_0 = index_12 == _S191;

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
                if(_S208)
                {

#line 269
                    bool _S210 = gooStrokeDashOn_0(strokeBuffer_5, state_5, lowAlong_0, true);

#line 269
                    startCap_0 = !_S210;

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
            if(_S204 < total_2)
            {

#line 270
                endCap_0 = true;

#line 270
            }
            else
            {

#line 270
                if(index_12 == _S192)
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
                if(_S193)
                {

#line 271
                    endCap_0 = _S203 == (prefix_1 + total_2);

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
                        endCap_0 = index_12 == _S192;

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
                if(_S209)
                {

#line 272
                    bool _S211 = gooStrokeDashOn_0(strokeBuffer_5, state_5, highAlong_0, false);

#line 272
                    endCap_0 = !_S211;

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
            bool closing_0 = index_12 == _S192;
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
                if(!_S193)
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
                    active_0 = !(_S203 <= (prefix_1 + total_2));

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
                active_0 = _S209;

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
                bool _S212 = gooStrokeDashOn_0(strokeBuffer_5, state_5, contourStart_0, false);

#line 276
                hasJoin_1 = _S212;

#line 276
            }
            else
            {

#line 276
                hasJoin_1 = false;

#line 276
            }
            setup_0->first_7 = _S191;
            setup_0->last_1 = _S192;
            setup_0->prefix_0 = prefix_1;
            setup_0->total_1 = total_2;
            setup_0->dashStart_0 = _S201;
            setup_0->lowDistance_0 = _S202;
            setup_0->highDistance_0 = _S204;
            setup_0->h1_0 = _S206;
            setup_0->h2_0 = _S207;
            setup_0->low_1 = low_2;
            setup_0->high_2 = high_3;
            if(startCap_0)
            {

#line 288
                active_0 = _S208;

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
                active_0 = _S209;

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
                setup_0->startCapOffset_0 = strokePoint_0(_S187, _S206, _S207, low_2);
                setup_0->startCapOutward_0 = - strokeTangent_0(_S187, _S206, _S207, low_2);

#line 291
            }

#line 296
            if(setup_0->hasEndCap_0)
            {
                setup_0->endCapOffset_0 = strokePoint_0(_S187, _S206, _S207, high_3);
                setup_0->endCapOutward_0 = strokeTangent_0(_S187, _S206, _S207, high_3);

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
                    nextIndex_0 = _S191;

#line 303
                }
                else
                {

#line 303
                    nextIndex_0 = index_12 + 1U;

#line 303
                }

#line 303
                GooQuadraticCurve_0 _S213 = gooCurveAt_0(pathBuffer_27, ctx_11, nextIndex_0);

                setup_0->joinBefore_0 = strokeTangent_0(_S187, _S206, _S207, 1.0f);

#line 305
                float2 _S214 = gooStrokeHost_0(_S213.control_0 - _S213.start_0, state_5);

#line 305
                float2 _S215 = gooStrokeHost_0(_S213.finish_0 - _S213.start_0, state_5);
                setup_0->joinAfter_0 = strokeTangent_0(_S187, _S214, _S215, 0.0f);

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

    float _S216 = set_0->first_8.x;
    float _S217 = set_0->first_8.y;

#line 112
    float _S218;
    if((set_0->count_4) == 2U)
    {

#line 113
        _S218 = value_11;

#line 113
    }
    else
    {

#line 113
        _S218 = set_0->first_8.z;

#line 113
    }

#line 113
    float _S219;
    if(slot_7 == 3U)
    {

#line 114
        _S219 = value_11;

#line 114
    }
    else
    {

#line 114
        _S219 = set_0->first_8.w;

#line 114
    }

#line 110
    set_0->first_8 = float4(_S216, _S217, _S218, _S219);

#line 116
    if(slot_7 == 4U)
    {

#line 116
        _S218 = value_11;

#line 116
    }
    else
    {

#line 116
        _S218 = set_0->second_6.x;

#line 116
    }
    if(slot_7 == 5U)
    {

#line 117
        _S219 = value_11;

#line 117
    }
    else
    {

#line 117
        _S219 = set_0->second_6.y;

#line 117
    }

#line 117
    float _S220;
    if(slot_7 == 6U)
    {

#line 118
        _S220 = value_11;

#line 118
    }
    else
    {

#line 118
        _S220 = set_0->second_6.z;

#line 118
    }

#line 115
    set_0->second_6 = float4(_S218, _S219, _S220, set_0->second_6.w);

#line 115
    bool _S221;

#line 120
    if(markNormal_0)
    {

#line 120
        _S221 = slot_7 < 7U;

#line 120
    }
    else
    {

#line 120
        _S221 = false;

#line 120
    }

#line 120
    if(_S221)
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
    float _S222;


    if(index_13 == 0U)
    {

#line 134
        _S222 = value_12;

#line 134
    }
    else
    {

#line 134
        _S222 = (*partitions_0).x;

#line 134
    }

#line 134
    float _S223;
    if(index_13 == 1U)
    {

#line 135
        _S223 = value_12;

#line 135
    }
    else
    {

#line 135
        _S223 = (*partitions_0).y;

#line 135
    }

#line 135
    float _S224;
    if(index_13 == 2U)
    {

#line 136
        _S224 = value_12;

#line 136
    }
    else
    {

#line 136
        _S224 = (*partitions_0).z;

#line 136
    }

#line 136
    float _S225;
    if(index_13 >= 3U)
    {

#line 137
        _S225 = value_12;

#line 137
    }
    else
    {

#line 137
        _S225 = (*partitions_0).w;

#line 137
    }

#line 133
    *partitions_0 = float4(_S222, _S223, _S224, _S225);

#line 138
    return;
}


#line 124
float gooStrokePartitionGet_0(float4 partitions_1, uint index_14)
{

#line 124
    float _S226;


    if(index_14 < 2U)
    {

#line 127
        if(index_14 == 0U)
        {

#line 127
            _S226 = partitions_1.x;

#line 127
        }
        else
        {

#line 127
            _S226 = partitions_1.y;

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
            _S226 = partitions_1.z;

#line 128
        }
        else
        {

#line 128
            _S226 = partitions_1.w;

#line 128
        }

#line 127
    }

#line 126
    return _S226;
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
    float _S227 = max(max(abs(h1_1.x), abs(h1_1.y)), max(abs(h2_1.x), abs(h2_1.y)));
    if(_S227 >= 9.99999968265522539e-21f)
    {

#line 148
        float2 _S228 = float2(max(max(abs(a_6.x), abs(a_6.y)), _S227)) ;


        float2 _S229 = a_6 / _S228;
        float2 _S230 = float2(2.0f)  * h1_1;

#line 152
        float2 linear_2 = _S230 / _S228;
        float2 quadratic_3 = (h2_1 - _S230) / _S228;
        float _S231 = 2.0f * dot(quadratic_3, quadratic_3);

#line 154
        float _S232 = 3.0f * dot(linear_2, quadratic_3);
        float _S233 = dot(linear_2, linear_2) + 2.0f * dot(_S229, quadratic_3);

#line 155
        float _S234 = dot(_S229, linear_2);
        float4 coefficients_1 = float4(_S231, _S232, _S233, _S234) / float4(max(max(max(abs(_S231), abs(_S232)), max(abs(_S233), abs(_S234))), 1.00000000317107685e-30f)) ;

        float _S235 = coefficients_1.x;

#line 158
        float second_7;

#line 158
        bool _S236;

#line 158
        if((abs(_S235)) < 1.00000001168609742e-07f)
        {
            float _S237 = coefficients_1.y;

#line 160
            if((abs(_S237)) < 1.00000001168609742e-07f)
            {
                float _S238 = coefficients_1.z;

#line 162
                if((abs(_S238)) > 9.99999968265522539e-21f)
                {
                    float root_10 = - coefficients_1.w / _S238;
                    if(root_10 >= low_3)
                    {

#line 165
                        _S236 = root_10 <= high_4;

#line 165
                    }
                    else
                    {

#line 165
                        _S236 = false;

#line 165
                    }

#line 165
                    if(_S236)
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
                float _S239 = coefficients_1.z;

#line 170
                float _S240 = coefficients_1.w;

#line 170
                float discriminant_1 = _S239 * _S239 - 4.0f * _S237 * _S240;
                if(discriminant_1 >= 0.0f)
                {
                    float root_11 = sqrt(discriminant_1);
                    if(_S239 < 0.0f)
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
                    float q_1 = -0.5f * (_S239 + second_7);
                    float first_9 = q_1 / _S237;
                    if(q_1 == 0.0f)
                    {

#line 176
                        second_7 = 0.0f;

#line 176
                    }
                    else
                    {

#line 176
                        second_7 = _S240 / q_1;

#line 176
                    }
                    if(first_9 >= low_3)
                    {

#line 177
                        _S236 = first_9 <= high_4;

#line 177
                    }
                    else
                    {

#line 177
                        _S236 = false;

#line 177
                    }

#line 177
                    if(_S236)
                    {

#line 177
                        gooStrokeCandidatePush_0(&set_1, first_9, true);

#line 177
                    }
                    if(second_7 >= low_3)
                    {

#line 178
                        _S236 = second_7 <= high_4;

#line 178
                    }
                    else
                    {

#line 178
                        _S236 = false;

#line 178
                    }

#line 178
                    if(_S236)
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

            float _S241 = coefficients_1.y;

#line 186
            float _S242 = 3.0f * _S235;

#line 186
            float _S243 = coefficients_1.z;

#line 186
            float discriminant_2 = _S241 * _S241 - _S242 * _S243;

#line 186
            uint count_5;
            if(discriminant_2 >= 0.0f)
            {
                float root_12 = sqrt(discriminant_2);
                float _S244 = - _S241;

#line 190
                if(_S241 < 0.0f)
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
                float q_2 = _S244 - second_7;
                float farRoot_1 = q_2 / _S242;
                if(q_2 == 0.0f)
                {

#line 192
                    second_7 = 0.0f;

#line 192
                }
                else
                {

#line 192
                    second_7 = _S243 / q_2;

#line 192
                }
                float _S245 = min(farRoot_1, second_7);
                float _S246 = max(farRoot_1, second_7);
                if(_S245 > low_3)
                {

#line 195
                    _S236 = _S245 < high_4;

#line 195
                }
                else
                {

#line 195
                    _S236 = false;

#line 195
                }

#line 195
                if(_S236)
                {
                    gooStrokePartitionSet_0(&partitions_2, 1U, _S245);

                    gooStrokeCandidatePush_0(&set_1, _S245, false);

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
                if(_S246 > low_3)
                {

#line 201
                    _S236 = _S246 < high_4;

#line 201
                }
                else
                {

#line 201
                    _S236 = false;

#line 201
                }

#line 201
                if(_S236)
                {
                    gooStrokePartitionSet_0(&partitions_2, count_5, _S246);
                    uint count_6 = count_5 + 1U;
                    gooStrokeCandidatePush_0(&set_1, _S246, false);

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
                float _S247 = strokePolynomial_0(coefficients_1, left_0);

#line 214
                if(!((_S247 * strokePolynomial_0(coefficients_1, right_0)) > 0.0f))
                {

#line 214
                    second_7 = left_0;

#line 214
                    float right_1 = right_0;

#line 214
                    float leftValue_0 = _S247;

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
                        float _S248 = strokePolynomial_0(coefficients_1, middle_2);

#line 220
                        if((leftValue_0 * _S248) <= 0.0f)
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
                            leftValue_0 = _S248;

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
        uint _S249 = state_6->cap_0;

        if((state_6->cap_0) == 1U)
        {

#line 94
            hit_0 = (dot(center_0, center_0)) <= (state_6->halfWidth_0 * state_6->halfWidth_0);

#line 94
        }
        else
        {



            if(_S249 == 2U)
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
        uint _S250 = state_7->cap_0;

        if((state_7->cap_0) == 1U)
        {

#line 94
            hit_1 = (dot(center_1, center_1)) <= (state_7->halfWidth_0 * state_7->halfWidth_0);

#line 94
        }
        else
        {



            if(_S250 == 2U)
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
        float2 _S251 = float2(0.0f) ;

#line 166
        float t_9 = strokeParameter_0(_S251, h1_2, h2_2, distance_5, total_3);
        float2 point_12 = a_8 + strokePoint_0(_S251, h1_2, h2_2, t_9);
        float2 tangent_6 = strokeTangent_0(_S251, h1_2, h2_2, t_9);

#line 168
        float2 _S252;
        if(start_2)
        {

#line 169
            _S252 = - tangent_6;

#line 169
        }
        else
        {

#line 169
            _S252 = tangent_6;

#line 169
        }

#line 169
        bool _S253 = gooStrokeCap_1(point_12, _S252, state_8);
        if(!_S253)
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
                _S252 = tangent_6;

#line 170
            }
            else
            {

#line 170
                _S252 = - tangent_6;

#line 170
            }

#line 170
            bool _S254 = gooStrokeCap_1(point_12, _S252, state_8);

#line 170
            hit_2 = _S254;

#line 170
        }
        else
        {

#line 170
            hit_2 = _S253;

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

    float2 _S255 = b_7 - a_9;

#line 110
    bool hit_3;

#line 110
    if((abs(gooStrokeCross_0(_S255, c_5 - a_9))) >= 9.99999968265522539e-21f)
    {
        float ab_0 = gooStrokeCross_0(_S255, - a_9);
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
        uint _S256 = state_9->join_0;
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
            float _S257 = state_9->halfWidth_0;

#line 134
            float2 _S258 = float2(state_9->halfWidth_0) ;

#line 141
            float2 p0_1 = center_2 + n0_0 * _S258;
            float2 p1_1 = center_2 + n1_0 * _S258;
            float denominator_1 = 1.0f + dot(n0_0, n1_0);

            if(_S256 == 0U)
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
                float2 miter_0 = (n0_0 + n1_0) * _S258 / float2(denominator_1) ;
                if((length(miter_0)) <= (_S257 * state_9->miterLimit_0))
                {
                    float2 _S259 = center_2 + miter_0;

#line 150
                    if(gooStrokeTriangle_0(center_2, p0_1, _S259))
                    {

#line 150
                        mitered_0 = true;

#line 150
                    }
                    else
                    {

#line 150
                        mitered_0 = gooStrokeTriangle_0(center_2, _S259, p1_1);

#line 150
                    }

#line 150
                    bool _S260 = mitered_0;

#line 150
                    mitered_0 = true;

#line 150
                    hit_4 = _S260;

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
    bool _S261;

#line 316
    float2 _S262 = setup_1->h1_0;

#line 316
    float2 _S263 = setup_1->h2_0;


    GooStrokeCandidates_0 _S264 = strokeParameters_0(a_10, setup_1->h1_0, setup_1->h2_0, setup_1->low_1, setup_1->high_2);

#line 319
    bool hit_5 = false;

#line 319
    uint slot_8 = 0U;
    for(;;)
    {

#line 320
        if(slot_8 < (_S264.count_4))
        {

#line 320
            _S261 = !hit_5;

#line 320
        }
        else
        {

#line 320
            _S261 = false;

#line 320
        }

#line 320
        if(_S261)
        {
        }
        else
        {

#line 320
            break;
        }

#line 320
        thread GooStrokeCandidates_0 _S265 = _S264;

#line 320
        float _S266 = gooStrokeCandidateGet_0(&_S265, slot_8);


        float2 _S267 = float2(0.0f) ;

#line 323
        float2 position_0 = a_10 + strokePoint_0(_S267, _S262, _S263, _S266);

#line 323
        bool normalHit_0;

        if(((_S264.normalMask_0) & (1U << slot_8)) != 0U)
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



            float distance_6 = strokeLength_0(_S267, _S262, _S263, _S266);
            float along_2 = setup_1->prefix_0 + distance_6 - setup_1->dashStart_0;
            thread float previous_2 = 0.0f;

#line 334
            thread float next_2 = 0.0f;
            thread bool previousDot_2 = false;

#line 335
            thread bool nextDot_2 = false;

#line 335
            bool _S268 = gooStrokeDash_0(strokeBuffer_6, state_10, along_2, false, &previous_2, &next_2, &previousDot_2, &nextDot_2);

#line 335
            bool _S269;

            if(_S268)
            {

#line 337
                _S269 = normalHit_0;

#line 337
            }
            else
            {

#line 337
                _S269 = false;

#line 337
            }

#line 337
            bool hit_6;

#line 337
            if(_S269)
            {

#line 337
                hit_6 = true;

#line 337
            }
            else
            {

                bool _S270 = !_S268;

#line 341
                bool _S271;

#line 341
                if(_S270)
                {

#line 341
                    _S271 = (state_10->cap_0) != 0U;

#line 341
                }
                else
                {

#line 341
                    _S271 = false;

#line 341
                }

#line 341
                bool _S272;

#line 341
                if(_S271)
                {

#line 341
                    _S272 = true;

#line 341
                }
                else
                {

#line 341
                    _S272 = (state_10->cap_0) == 2U;

#line 341
                }

#line 341
                if(_S272)
                {
                    float endDistance_0 = distance_6 - previous_2;
                    float startDistance_0 = distance_6 + next_2;

#line 344
                    bool _S273;
                    if(endDistance_0 > 0.0f)
                    {

#line 345
                        _S273 = true;

#line 345
                    }
                    else
                    {

#line 345
                        _S273 = (setup_1->index_11) == (setup_1->first_7);

#line 345
                    }

#line 345
                    bool _S274;
                    if(_S273)
                    {

#line 346
                        bool _S275 = gooStrokeDashCap_0(a_10, _S262, _S263, endDistance_0, setup_1->total_1, _S268, previousDot_2, setup_1->lowDistance_0, setup_1->highDistance_0, state_10);

#line 346
                        _S274 = _S275;

#line 346
                    }
                    else
                    {

#line 346
                        _S274 = false;

#line 346
                    }

#line 345
                    if(_S274)
                    {

#line 345
                        hit_6 = true;

#line 345
                    }
                    else
                    {

#line 345
                        float _S276 = setup_1->total_1;

#line 345
                        bool _S277;

#line 351
                        if(startDistance_0 < (setup_1->total_1))
                        {

#line 351
                            _S277 = true;

#line 351
                        }
                        else
                        {

#line 351
                            _S277 = (setup_1->index_11) == (setup_1->last_1);

#line 351
                        }

#line 351
                        bool _S278;
                        if(_S277)
                        {

#line 352
                            bool _S279 = gooStrokeDashCap_0(a_10, _S262, _S263, startDistance_0, _S276, _S270, nextDot_2, setup_1->lowDistance_0, setup_1->highDistance_0, state_10);

#line 352
                            _S278 = _S279;

#line 352
                        }
                        else
                        {

#line 352
                            _S278 = false;

#line 352
                        }

#line 351
                        if(_S278)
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
            bool _S280 = gooStrokeCap_0(a_10 + setup_1->startCapOffset_0, setup_1->startCapOutward_0, state_10);

#line 362
            _S261 = _S280;

#line 362
        }
        else
        {

#line 362
            _S261 = false;

#line 362
        }

#line 362
        if(_S261)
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
                bool _S281 = gooStrokeCap_0(a_10 + setup_1->endCapOffset_0, setup_1->endCapOutward_0, state_10);

#line 366
                _S261 = _S281;

#line 366
            }
            else
            {

#line 366
                _S261 = false;

#line 366
            }

#line 366
            if(_S261)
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
                    bool _S282 = gooStrokeJoin_0(a_10 + _S263, setup_1->joinBefore_0, setup_1->joinAfter_0, state_10);

#line 370
                    hit_5 = _S282;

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
    bool _S283;


    if(gooValidPathHeader_0(pathBuffer_28, baseWord_19, fillRule_3))
    {

#line 414
        _S283 = strokeOffset_0 != 0U;

#line 414
    }
    else
    {

#line 414
        _S283 = false;

#line 414
    }

#line 414
    uint coverage_0;

#line 414
    if(_S283)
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
        uint _S284 = strokeBuffer_7[style_0 + 2U];

#line 431
        (&state_11)->dashCount_0 = _S284;
        (&state_11)->cap_0 = strokeBuffer_7[style_0 + 3U];
        (&state_11)->halfWidth_0 = gooStrokeFloat_0(strokeBuffer_7, style_0 + 4U) * 0.5f;
        (&state_11)->miterLimit_0 = gooStrokeFloat_0(strokeBuffer_7, style_0 + 5U);
        (&state_11)->trimStart_0 = gooStrokeFloat_0(strokeBuffer_7, style_0 + 6U);
        (&state_11)->trimEnd_0 = gooStrokeFloat_0(strokeBuffer_7, style_0 + 7U);
        if(_S284 != 0U)
        {

#line 437
            _S283 = true;

#line 437
        }
        else
        {

#line 437
            _S283 = ((&state_11)->trimStart_0) != 0.0f;

#line 437
        }

#line 437
        if(_S283)
        {

#line 437
            _S283 = true;

#line 437
        }
        else
        {

#line 437
            _S283 = ((&state_11)->trimEnd_0) != 1.0f;

#line 437
        }

#line 437
        (&state_11)->measured_0 = _S283;
        uint totalCurves_1 = gooPathCurveCount_0(pathBuffer_28, baseWord_19);
        if(_S283)
        {
            if(((&state_11)->metricScale_0) > 0.0f)
            {
                uint local_1 = gooPathWord_0(pathBuffer_28, baseWord_19, 7U);
                (&state_11)->localMetrics_0 = local_1 + 1U;
                (&state_11)->metricScale_0 = (&state_11)->metricScale_0 * gooPathFloat_0(pathBuffer_28, baseWord_19, local_1);

#line 441
            }

#line 441
            thread GooStrokeState_0 _S285 = state_11;

#line 441
            float _S286 = gooStrokePrefix_0(pathBuffer_28, strokeBuffer_7, baseWord_19, &_S285, totalCurves_1);

#line 448
            (&state_11)->trimStart_0 = (&state_11)->trimStart_0 * _S286;
            (&state_11)->trimEnd_0 = (&state_11)->trimEnd_0 * _S286;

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
        float _S287 = pathPos_1.y;

#line 455
        float _S288 = abs(sampleWindow_0.y);

#line 455
        float _S289 = _S287 - _S288;

#line 455
        thread GooPathContext_0 _S290 = ctx_12;

#line 455
        uint _S291 = gooBandIndexAt_0(pathBuffer_28, &_S290, _S289, false, 0.0f);
        float _S292 = _S287 + _S288;

#line 456
        thread GooPathContext_0 _S293 = ctx_12;

#line 456
        uint _S294 = gooBandIndexAt_0(pathBuffer_28, &_S293, _S292, false, 0.0f);

#line 456
        uint bandIndex_0 = _S291;

#line 456
        uint coverage_1 = 0U;
        for(;;)
        {

#line 457
            if(bandIndex_0 <= _S294)
            {

#line 457
                _S283 = coverage_1 != 255U;

#line 457
            }
            else
            {

#line 457
                _S283 = false;

#line 457
            }

#line 457
            if(_S283)
            {
            }
            else
            {

#line 457
                break;
            }
            uint _S295 = gooPathBandBase_0(pathBuffer_28, baseWord_19, false) + bandIndex_0 * 8U;

#line 459
            thread GooPathContext_0 _S296 = ctx_12;

#line 459
            GooAnalyticBand_0 _S297 = gooReadBand_0(pathBuffer_28, &_S296, _S295);

#line 459
            bool _S298;

            if((_S297.maximum_0) < _S289)
            {

#line 461
                _S298 = true;

#line 461
            }
            else
            {

#line 461
                _S298 = (_S297.minimum_0) > _S292;

#line 461
            }

#line 460
            if(!_S298)
            {

#line 460
                uint candidate_0 = 0U;

#line 460
                uint coverage_2 = coverage_1;


                for(;;)
                {

#line 463
                    bool _S299;

#line 463
                    if(candidate_0 < (_S297.forwardCount_0))
                    {

#line 463
                        _S299 = coverage_2 != 255U;

#line 463
                    }
                    else
                    {

#line 463
                        _S299 = false;

#line 463
                    }

#line 463
                    if(_S299)
                    {
                    }
                    else
                    {

#line 463
                        break;
                    }
                    uint index_17 = gooPathWord_0(pathBuffer_28, baseWord_19, gooPathIndexBase_0(pathBuffer_28, baseWord_19, false) + _S297.forwardStart_0 + candidate_0);
                    if(index_17 < totalCurves_1)
                    {

#line 466
                        thread GooPathContext_0 _S300 = ctx_12;

#line 466
                        GooQuadraticCurve_0 _S301 = gooCurveAt_0(pathBuffer_28, &_S300, index_17);

#line 466
                        bool duplicateBand_0;



                        if(bandIndex_0 > _S291)
                        {

#line 470
                            thread GooQuadraticCurve_0 _S302 = _S301;

#line 470
                            float _S303 = gooStrokeMinimumY_0(&_S302);

#line 470
                            uint _S304 = gooPathBandBase_0(pathBuffer_28, baseWord_19, false) + (bandIndex_0 - 1U) * 8U;

#line 470
                            thread GooPathContext_0 _S305 = ctx_12;

#line 470
                            GooAnalyticBand_0 _S306 = gooReadBand_0(pathBuffer_28, &_S305, _S304);

#line 470
                            duplicateBand_0 = _S303 <= (_S306.maximum_0);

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
                            float _S307 = _S301.start_0.x;

#line 473
                            float _S308 = _S301.control_0.x;

#line 473
                            float _S309 = _S301.finish_0.x;
                            float _S310 = max(max(_S307, _S308), _S309);
                            float _S311 = pathPos_1.x;

#line 475
                            float _S312 = abs(sampleWindow_0.x);

#line 475
                            bool _S313;
                            if(_S311 < (min(min(_S307, _S308), _S309) - _S312))
                            {

#line 476
                                _S313 = true;

#line 476
                            }
                            else
                            {

#line 476
                                _S313 = _S311 > (_S310 + _S312);

#line 476
                            }

#line 475
                            if(!_S313)
                            {

#line 475
                                thread GooPathContext_0 _S314 = ctx_12;

#line 475
                                thread GooQuadraticCurve_0 _S315 = _S301;

#line 475
                                thread GooStrokeState_0 _S316 = state_11;


                                thread GooStrokeCurveSetup_0 setup_2;

#line 478
                                bool _S317 = gooPrepareStrokeCurve_0(pathBuffer_28, strokeBuffer_7, &_S314, index_17, totalCurves_1, &_S315, &_S316, &setup_2);
                                if(_S317)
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

                                            float _S318 = gooStrokeSampleOffsets_0[sample_1].x;

#line 487
                                            float _S319 = gooStrokeSampleOffsets_0[sample_1].y;

                                            float2 _S320 = float2(_S307 - (_S311 + stepX_0.x * _S318 + stepY_0.x * _S319), _S301.start_0.y - (_S287 + stepX_0.y * _S318 + stepY_0.y * _S319));

#line 489
                                            thread GooStrokeState_0 _S321 = state_11;

#line 489
                                            float2 _S322 = gooStrokeHost_0(_S320, &_S321);

#line 489
                                            thread GooStrokeCurveSetup_0 _S323 = setup_2;

#line 489
                                            thread GooStrokeState_0 _S324 = state_11;

#line 489
                                            bool _S325 = gooStrokeSampleHit_0(strokeBuffer_7, &_S323, _S322, &_S324);

#line 489
                                            uint coverage_3;
                                            if(_S325)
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

    float _S326 = result_7.x;

#line 11
    float _S327 = result_7.y;

#line 11
    float sum_0 = _S326 + _S327;
    float _S328 = size_0.x;

#line 12
    bool _S329;

#line 12
    if(sum_0 > _S328)
    {

#line 12
        _S329 = sum_0 > 0.0f;

#line 12
    }
    else
    {

#line 12
        _S329 = false;

#line 12
    }

#line 12
    float scale_0;

#line 12
    if(_S329)
    {

#line 12
        scale_0 = min(1.0f, _S328 / sum_0);

#line 12
    }
    else
    {

#line 12
        scale_0 = 1.0f;

#line 12
    }



    float _S330 = result_7.w;

#line 16
    float _S331 = result_7.z;

#line 16
    float sum_1 = _S330 + _S331;
    if(sum_1 > _S328)
    {

#line 17
        _S329 = sum_1 > 0.0f;

#line 17
    }
    else
    {

#line 17
        _S329 = false;

#line 17
    }

#line 17
    if(_S329)
    {

#line 17
        scale_0 = min(scale_0, _S328 / sum_1);

#line 17
    }



    float sum_2 = _S326 + _S330;
    float _S332 = size_0.y;

#line 22
    if(sum_2 > _S332)
    {

#line 22
        _S329 = sum_2 > 0.0f;

#line 22
    }
    else
    {

#line 22
        _S329 = false;

#line 22
    }

#line 22
    if(_S329)
    {

#line 22
        scale_0 = min(scale_0, _S332 / sum_2);

#line 22
    }



    float sum_3 = _S327 + _S331;
    if(sum_3 > _S332)
    {

#line 27
        _S329 = sum_3 > 0.0f;

#line 27
    }
    else
    {

#line 27
        _S329 = false;

#line 27
    }

#line 27
    if(_S329)
    {

#line 27
        scale_0 = min(scale_0, _S332 / sum_3);

#line 27
    }



    return result_7 * float4(scale_0) ;
}


#line 73
float gooTransformedEdgeCoverage_0(float2 point_13, float2 size_1, float4 cornerRadii_0, float2 pointDx_0, float2 pointDy_0)
{
    float2 _S333 = size_1 * float2(0.5f) ;

#line 75
    float2 centered_0 = point_13 - _S333;
    bool _S334 = (centered_0.x) < 0.0f;

#line 76
    float radius_0;
    if(_S334)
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

    float2 q_3 = abs(centered_0) - _S333 + float2(radius_0) ;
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
    float _S335;

    if(_S334)
    {

#line 84
        _S335 = -1.0f;

#line 84
    }
    else
    {

#line 84
        _S335 = 1.0f;

#line 84
    }

#line 84
    float _S336;

#line 84
    if((centered_0.y) < 0.0f)
    {

#line 84
        _S336 = -1.0f;

#line 84
    }
    else
    {

#line 84
        _S336 = 1.0f;

#line 84
    }

#line 84
    float2 normal_2 = normal_1 * float2(_S335, _S336);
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
    float _S337 = gradient_0.x;

#line 92
    float _S338 = gradient_0.y;

#line 92
    float2 span_0 = float2(max(_S337, _S338), max(min(_S337, _S338), 9.99999997475242708e-07f * width_0)) / float2(width_0) ;
    float offset_5 = distance_7 / width_0;
    float _S339 = span_0.x;

#line 94
    float _S340 = span_0.y;

#line 94
    float _S341 = abs(offset_5);

#line 94
    float _S342 = max((_S339 + _S340) * 0.5f - _S341, 0.0f);
    float tail_0 = _S342 * _S342 / (2.0f * _S339 * _S340);
    if(_S341 <= ((_S339 - _S340) * 0.5f))
    {

#line 96
        radius_0 = 0.5f + offset_5 / _S339;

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
    float2 _S343 = float2(radius_1) ;

    float2 _S344 = offset_6 + _S343;

#line 56
    float2 _S345 = float2(0.0f) ;

#line 56
    float2 low_4 = clamp(_S344 - extent_1, _S345, _S343);
    float2 high_5 = clamp(_S344 + extent_1, _S345, _S343);
    if(any(high_5 <= low_4))
    {
        return 0.0f;
    }
    float _S346 = high_5.y;

#line 62
    float _S347 = low_4.x;

#line 62
    float _S348 = high_5.x;

#line 62
    float first_10 = clamp(sqrt((radius_1 - _S346) * (radius_1 + _S346)), _S347, _S348);
    float _S349 = low_4.y;

#line 63
    float second_8 = clamp(sqrt((radius_1 - _S349) * (radius_1 + _S349)), _S347, _S348);
    float firstHeight_0 = sqrt((radius_1 - first_10) * (radius_1 + first_10));
    float secondHeight_0 = sqrt((radius_1 - second_8) * (radius_1 + second_8));
    float _S350 = second_8 - first_10;

#line 66
    float angle_0 = 2.0f * asin(min(length(float2(_S350, firstHeight_0 - secondHeight_0)) / max(2.0f * radius_1, 9.99999997475242708e-07f), 1.0f));
    float angleSquared_0 = angle_0 * angle_0;

    float _S351 = _S346 - _S349;
    return (_S348 - _S347) * _S351 - (_S351 * (first_10 - _S347) + _S350 * ((firstHeight_0 + secondHeight_0) * 0.5f - _S349) + radius_1 * radius_1 * angle_0 * angleSquared_0 / 12.0f * (1.0f - angleSquared_0 / 20.0f + angleSquared_0 * angleSquared_0 / 840.0f));
}


#line 99
float gooRoundedRectCoverage_0(float2 point_14, float2 size_2, float4 cornerRadii_1, float2 pointDx_1, float2 pointDy_1)
{
    float _S352 = pointDx_1.y;

#line 101
    float _S353 = pointDy_1.x;

#line 101
    float _S354 = pointDx_1.x;

#line 101
    float _S355 = pointDy_1.y;

#line 101
    if((abs(_S352) + abs(_S353)) > (0.00009999999747379f * (abs(_S354) + abs(_S355))))
    {
        return gooTransformedEdgeCoverage_0(point_14, size_2, cornerRadii_1, pointDx_1, pointDy_1);
    }

#line 103
    float2 _S356 = float2(0.5f) ;

    float2 extent_2 = max(_S356 * float2(length(float2(_S354, _S353)), length(float2(_S352, _S355))), float2(0.00009999999747379f) );
    float _S357 = cornerRadii_1.x;

#line 106
    float _S358 = cornerRadii_1.y;

#line 106
    float _S359 = cornerRadii_1.z;

#line 106
    float _S360 = cornerRadii_1.w;

#line 106
    float _S361 = max(max(_S357, _S358), max(_S359, _S360));
    float2 interiorMargin_0 = float2(_S361)  + extent_2;

#line 107
    bool _S362;
    if(all(point_14 >= interiorMargin_0))
    {

#line 108
        _S362 = all(point_14 <= (size_2 - interiorMargin_0));

#line 108
    }
    else
    {

#line 108
        _S362 = false;

#line 108
    }

#line 108
    if(_S362)
    {
        return 1.0f;
    }
    float2 _S363 = size_2 * _S356;

#line 112
    float2 centered_1 = point_14 - _S363;
    float2 _S364 = float2(2.0f)  * extent_2;

#line 113
    float2 overlap_0 = min(saturate(_S356 + (_S363 - abs(centered_1)) / _S364), size_2 / _S364);
    if(_S361 <= 0.0f)
    {
        return saturate(overlap_0.x * overlap_0.y);
    }

#line 122
    float _S365 = centered_1.x;

#line 122
    float _S366 = centered_1.y;

#line 120
    array<float2, int(4)> _S367 = { - centered_1 - _S363, float2(_S365, - _S366) - _S363, centered_1 - _S363, float2(- _S365, _S366) - _S363 };

#line 126
    array<float, int(4)> _S368 = { _S357, _S358, _S359, _S360 };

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
        int _S369 = corner_0;


        if((_S368[corner_0]) > 0.0f)
        {

#line 131
            cut_0 = cut_0 + gooCornerCut_0(_S367[corner_0], _S368[_S369], extent_2);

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

    float _S370 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 4U])));
    float _S371 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 5U])));
    float _S372 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 6U])));
    float _S373 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 7U])));

    float _S374 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 8U])));
    float _S375 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 9U])));
    float _S376 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 10U])));
    float _S377 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 11U])));

    float _S378 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 12U])));
    float _S379 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 13U])));
    float _S380 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 14U])));
    float _S381 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 15U])));

    float _S382 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 16U])));
    float _S383 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 17U])));
    float _S384 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 18U])));
    float _S385 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 19U])));
    uint pathWordOffset_0 = kernelContext_0->gooScissorBuffer_0[recordBase_0 + 21U];
    uint fillRule_4 = kernelContext_0->gooScissorBuffer_0[recordBase_0 + 22U];

#line 96
    bool _S386;


    if(_S381 > 0.0f)
    {

#line 99
        _S386 = _S385 > 0.0f;

#line 99
    }
    else
    {

#line 99
        _S386 = false;

#line 99
    }

#line 99
    float borderCoverage_0;

#line 99
    if(_S386)
    {
        float3 borderH_0 = float3(screen_0, 1.0f);

#line 106
        float borderCoverage_1 = gooRoundedRectCoverage_0(float2(dot(float3(_S378, _S379, _S380), borderH_0), dot(float3(_S382, _S383, _S384), borderH_0)), float2(_S381, _S385), float4(0.0f) , float2(_S378, _S382), float2(_S379, _S383));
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



    return gooEvaluatePathCoverage_0(kernelContext_0->gooClipPathBuffer_0, pathWordOffset_0, fillRule_4, float2(dot(float3(_S370, _S371, _S372), screenH_0), dot(float3(_S374, _S375, _S376), screenH_0)), float2(_S373, _S377), true) * borderCoverage_0;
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


    float _S387 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 1U])));
    float _S388 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 2U])));
    float _S389 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 3U])));
    float _S390 = screen_1.x;

#line 140
    bool _S391;

#line 140
    if(_S390 < (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0]))))
    {

#line 140
        _S391 = true;

#line 140
    }
    else
    {

#line 140
        _S391 = (screen_1.y) < _S387;

#line 140
    }
    if(_S391)
    {

#line 141
        _S391 = true;

#line 141
    }
    else
    {

#line 141
        _S391 = _S390 >= _S388;

#line 141
    }

#line 141
    if(_S391)
    {

#line 141
        _S391 = true;

#line 141
    }
    else
    {

#line 141
        _S391 = (screen_1.y) >= _S389;

#line 141
    }

#line 140
    if(_S391)
    {

        return 0.0f;
    }
    if(kind_0 == 1U)
    {


        float _S392 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 17U])));
        float _S393 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 18U])));
        float _S394 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 19U])));
        if(_S390 >= (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 16U]))))
        {

#line 152
            _S391 = (screen_1.y) >= _S392;

#line 152
        }
        else
        {

#line 152
            _S391 = false;

#line 152
        }
        if(_S391)
        {

#line 153
            _S391 = _S390 <= _S393;

#line 153
        }
        else
        {

#line 153
            _S391 = false;

#line 153
        }

#line 153
        if(_S391)
        {

#line 153
            _S391 = (screen_1.y) <= _S394;

#line 153
        }
        else
        {

#line 153
            _S391 = false;

#line 153
        }

#line 152
        if(_S391)
        {

            return 1.0f;
        }

        float _S395 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 4U])));
        float _S396 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 5U])));



        float _S397 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 8U])));
        float _S398 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 9U])));

#line 172
        float3 screenH_1 = float3(screen_1, 1.0f);

        float2 size_3 = float2((as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 7U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 11U]))));


        return gooRoundedRectCoverage_0(float2(dot(float3(_S395, _S396, (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 6U])))), screenH_1), dot(float3(_S397, _S398, (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 10U])))), screenH_1)), size_3, gooNormalizeRadii_0(size_3, float4((as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 12U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 13U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 14U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 15U]))))), float2(_S395, _S397), float2(_S396, _S398));
    }
    if(kind_0 == 3U)
    {


        float _S399 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 17U])));
        float _S400 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 18U])));
        float _S401 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 19U])));
        if(_S390 >= (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 16U]))))
        {

#line 186
            _S391 = (screen_1.y) >= _S399;

#line 186
        }
        else
        {

#line 186
            _S391 = false;

#line 186
        }
        if(_S391)
        {

#line 187
            _S391 = _S390 <= _S400;

#line 187
        }
        else
        {

#line 187
            _S391 = false;

#line 187
        }

#line 187
        if(_S391)
        {

#line 187
            _S391 = (screen_1.y) <= _S401;

#line 187
        }
        else
        {

#line 187
            _S391 = false;

#line 187
        }

#line 186
        if(_S391)
        {

            return 1.0f;
        }

#line 195
        float _S402 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 7U])));

#line 200
        float _S403 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 11U])));

        float _S404 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 12U])));
        float _S405 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 13U])));
        float _S406 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 14U])));
        float _S407 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 15U])));
        float3 screenH_2 = float3(screen_1, 1.0f);
        float _S408 = dot(float3((as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 4U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 5U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 6U])))), screenH_2);

#line 207
        float _S409 = dot(float3((as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 8U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 9U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 10U])))), screenH_2);

#line 207
        float cov_0;


        if(_S407 > 0.0f)
        {

#line 210
            cov_0 = saturate(_S408 / _S407);

#line 210
        }
        else
        {

#line 210
            cov_0 = 1.0f;

#line 210
        }
        if(_S404 > 0.0f)
        {

#line 211
            cov_0 = cov_0 * saturate(_S409 / _S404);

#line 211
        }
        if(_S405 > 0.0f)
        {

#line 212
            cov_0 = cov_0 * saturate((_S402 - _S408) / _S405);

#line 212
        }
        if(_S406 > 0.0f)
        {

#line 213
            cov_0 = cov_0 * saturate((_S403 - _S409) / _S406);

#line 213
        }
        return cov_0;
    }

#line 214
    float _S410 = gooEvaluateScissorPathRecord_0(entryBase_0, screen_1, kernelContext_1);

#line 219
    return _S410;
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
    uint _S411 = min(kernelContext_2->gooScissorBuffer_0[chainBase_0], 10U);
    if(_S411 == 0U)
    {
        return 1.0f;
    }

#line 262
    float2 _S412 = fragPos_0 * float2((as_type<float>((kernelContext_2->gooScissorBuffer_0[chainBase_0 + 12U]))), (as_type<float>((kernelContext_2->gooScissorBuffer_0[chainBase_0 + 13U])))) + float2((as_type<float>((kernelContext_2->gooScissorBuffer_0[chainBase_0 + 14U]))), (as_type<float>((kernelContext_2->gooScissorBuffer_0[chainBase_0 + 15U]))));

#line 262
    uint index_18 = 0U;

#line 262
    float coverage_4 = 1.0f;

#line 268
    for(;;)
    {

#line 268
        if(index_18 < _S411)
        {
        }
        else
        {

#line 268
            break;
        }

#line 268
        float _S413 = gooScissorRecordCoverage_0(kernelContext_2->gooScissorBuffer_0[chainBase_0 + 1U + index_18], _S412, kernelContext_2);


        float coverage_5 = coverage_4 * _S413;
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
    float _S414 = gooScissorChainCoverage_0(kernelContext_3->gooClipDrawOrdinal_0, kernelContext_3->gooFragmentPosition_0.xy, kernelContext_3);

    return _S414;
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
[[fragment]] PathBandFragmentOutput_0 main_0(pixelInput_0 _S415 [[stage_in]], float4 position_1 [[position]], GooPrimitiveRecord_natural_0 device* gooPrimitiveBuffer_1 [[buffer(0)]], uint device* gooClipPathBuffer_1 [[buffer(2)]], uint device* strokeDataBuffer_1 [[buffer(3)]], uint device* gooScissorBuffer_1 [[buffer(1)]])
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
    GooPrimitiveRecord_natural_0 rec_0 = gooPrimitiveBuffer_1[_S415.primitiveRecordOrdinal_0];
    (&kernelContext_4)->pathPosition_0 = _S415.pathPosition_1;
    (&kernelContext_4)->gooFragmentPosition_0 = position_1;
    (&kernelContext_4)->gooClipDrawOrdinal_0 = _S415.clipDrawOrdinal_0;

    float2 stepX_1 = dfdx(_S415.pathPosition_1);
    float2 stepY_1 = dfdy(_S415.pathPosition_1);

#line 38
    uint4 _S416 = uint4(rec_0.packedColors_0) ;
    uint _S417 = _S416.z;

#line 39
    float alpha_0;
    if(_S417 == 0U)
    {

#line 40
        alpha_0 = gooEvaluatePathCoverage_0((&kernelContext_4)->gooClipPathBuffer_0, _S416.x, _S416.y, (&kernelContext_4)->pathPosition_0, (float4(rec_0.radii_0) ).xy, false);

#line 40
    }
    else
    {

#line 41
        float _S418 = gooEvaluatePathStroke_0((&kernelContext_4)->gooClipPathBuffer_0, (&kernelContext_4)->strokeDataBuffer_0, _S416.x, _S417, _S416.y, (&kernelContext_4)->pathPosition_0, stepX_1, stepY_1, abs((float4(rec_0.radii_0) ).zw));

#line 41
        alpha_0 = _S418;

#line 40
    }

#line 40
    float _S419 = gooClipCoverage_0(&kernelContext_4);

#line 46
    float4 _S420 = float4(rec_0.params_0)  * float4(alpha_0)  * float4(_S419) ;

#line 46
    (&kernelContext_4)->outColor_0 = _S420;
    (&output_0)->color_0 = _S420;
    return output_0;
}

