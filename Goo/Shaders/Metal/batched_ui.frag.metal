#include <metal_stdlib>
#include <metal_math>
#include <metal_texture>
using namespace metal;

#line 391 "/work/Goo/Shaders/Vulkan/Source/path_stroke_eval.slang"
constant array<float2, int(8)> gooStrokeSampleOffsets_0 = { float2(-0.375f, -0.25f), float2(-0.125f, -0.25f), float2(0.125f, -0.25f), float2(0.375f, -0.25f), float2(-0.375f, 0.25f), float2(-0.125f, 0.25f), float2(0.125f, 0.25f), float2(0.375f, 0.25f) };

#line 226 "/work/Goo/Shaders/Vulkan/Source/batched_ui.frag.slang"
constant array<float2, int(8)> shadowOffsets_0 = { float2(1.0f, 0.0f), float2(-1.0f, 0.0f), float2(0.0f, 1.0f), float2(0.0f, -1.0f), float2(1.0f, 1.0f), float2(-1.0f, 1.0f), float2(1.0f, -1.0f), float2(-1.0f, -1.0f) };

#line 3 "/work/Goo/Shaders/Vulkan/Source/rounded_rect.slang"
float4 gooNormalizeRadii_0(float2 size_0, float4 source_0)
{
    if(all(source_0 <= (float4(0.0f) )))
    {
        return float4(0.0f) ;
    }
    float4 result_0 = max(source_0, float4(0.0f) );

    float _S1 = result_0.x;

#line 11
    float _S2 = result_0.y;

#line 11
    float sum_0 = _S1 + _S2;
    float _S3 = size_0.x;

#line 12
    bool _S4;

#line 12
    if(sum_0 > _S3)
    {

#line 12
        _S4 = sum_0 > 0.0f;

#line 12
    }
    else
    {

#line 12
        _S4 = false;

#line 12
    }

#line 12
    float scale_0;

#line 12
    if(_S4)
    {

#line 12
        scale_0 = min(1.0f, _S3 / sum_0);

#line 12
    }
    else
    {

#line 12
        scale_0 = 1.0f;

#line 12
    }



    float _S5 = result_0.w;

#line 16
    float _S6 = result_0.z;

#line 16
    float sum_1 = _S5 + _S6;
    if(sum_1 > _S3)
    {

#line 17
        _S4 = sum_1 > 0.0f;

#line 17
    }
    else
    {

#line 17
        _S4 = false;

#line 17
    }

#line 17
    if(_S4)
    {

#line 17
        scale_0 = min(scale_0, _S3 / sum_1);

#line 17
    }



    float sum_2 = _S1 + _S5;
    float _S7 = size_0.y;

#line 22
    if(sum_2 > _S7)
    {

#line 22
        _S4 = sum_2 > 0.0f;

#line 22
    }
    else
    {

#line 22
        _S4 = false;

#line 22
    }

#line 22
    if(_S4)
    {

#line 22
        scale_0 = min(scale_0, _S7 / sum_2);

#line 22
    }



    float sum_3 = _S2 + _S6;
    if(sum_3 > _S7)
    {

#line 27
        _S4 = sum_3 > 0.0f;

#line 27
    }
    else
    {

#line 27
        _S4 = false;

#line 27
    }

#line 27
    if(_S4)
    {

#line 27
        scale_0 = min(scale_0, _S7 / sum_3);

#line 27
    }



    return result_0 * float4(scale_0) ;
}


#line 73
float gooTransformedEdgeCoverage_0(float2 point_0, float2 size_1, float4 cornerRadii_0, float2 pointDx_0, float2 pointDy_0)
{
    float2 _S8 = size_1 * float2(0.5f) ;

#line 75
    float2 centered_0 = point_0 - _S8;
    bool _S9 = (centered_0.x) < 0.0f;

#line 76
    float radius_0;
    if(_S9)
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

    float2 q_0 = abs(centered_0) - _S8 + float2(radius_0) ;
    float2 normal_0 = max(q_0, float2(0.0f) );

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
        if((q_0.x) > (q_0.y))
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
    float _S10;

    if(_S9)
    {

#line 84
        _S10 = -1.0f;

#line 84
    }
    else
    {

#line 84
        _S10 = 1.0f;

#line 84
    }

#line 84
    float _S11;

#line 84
    if((centered_0.y) < 0.0f)
    {

#line 84
        _S11 = -1.0f;

#line 84
    }
    else
    {

#line 84
        _S11 = 1.0f;

#line 84
    }

#line 84
    float2 normal_2 = normal_1 * float2(_S10, _S11);
    float2 gradient_0 = abs(float2(dot(normal_2, pointDx_0), dot(normal_2, pointDy_0)));
    float width_0 = length(gradient_0);
    float distance_0 = radius_0 - length(normal_0) - min(max(q_0.x, q_0.y), 0.0f);
    if(width_0 < 0.00009999999747379f)
    {
        if(distance_0 >= 0.0f)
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
    float _S12 = gradient_0.x;

#line 92
    float _S13 = gradient_0.y;

#line 92
    float2 span_0 = float2(max(_S12, _S13), max(min(_S12, _S13), 9.99999997475242708e-07f * width_0)) / float2(width_0) ;
    float offset_0 = distance_0 / width_0;
    float _S14 = span_0.x;

#line 94
    float _S15 = span_0.y;

#line 94
    float _S16 = abs(offset_0);

#line 94
    float _S17 = max((_S14 + _S15) * 0.5f - _S16, 0.0f);
    float tail_0 = _S17 * _S17 / (2.0f * _S14 * _S15);
    if(_S16 <= ((_S14 - _S15) * 0.5f))
    {

#line 96
        radius_0 = 0.5f + offset_0 / _S14;

#line 96
    }
    else
    {

#line 96
        if(offset_0 > 0.0f)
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
float gooCornerCut_0(float2 offset_1, float radius_1, float2 extent_0)
{

#line 54
    float2 _S18 = float2(radius_1) ;

    float2 _S19 = offset_1 + _S18;

#line 56
    float2 _S20 = float2(0.0f) ;

#line 56
    float2 low_0 = clamp(_S19 - extent_0, _S20, _S18);
    float2 high_0 = clamp(_S19 + extent_0, _S20, _S18);
    if(any(high_0 <= low_0))
    {
        return 0.0f;
    }
    float _S21 = high_0.y;

#line 62
    float _S22 = low_0.x;

#line 62
    float _S23 = high_0.x;

#line 62
    float first_0 = clamp(sqrt((radius_1 - _S21) * (radius_1 + _S21)), _S22, _S23);
    float _S24 = low_0.y;

#line 63
    float second_0 = clamp(sqrt((radius_1 - _S24) * (radius_1 + _S24)), _S22, _S23);
    float firstHeight_0 = sqrt((radius_1 - first_0) * (radius_1 + first_0));
    float secondHeight_0 = sqrt((radius_1 - second_0) * (radius_1 + second_0));
    float _S25 = second_0 - first_0;

#line 66
    float angle_0 = 2.0f * asin(min(length(float2(_S25, firstHeight_0 - secondHeight_0)) / max(2.0f * radius_1, 9.99999997475242708e-07f), 1.0f));
    float angleSquared_0 = angle_0 * angle_0;

    float _S26 = _S21 - _S24;
    return (_S23 - _S22) * _S26 - (_S26 * (first_0 - _S22) + _S25 * ((firstHeight_0 + secondHeight_0) * 0.5f - _S24) + radius_1 * radius_1 * angle_0 * angleSquared_0 / 12.0f * (1.0f - angleSquared_0 / 20.0f + angleSquared_0 * angleSquared_0 / 840.0f));
}


#line 99
float gooRoundedRectCoverage_0(float2 point_1, float2 size_2, float4 cornerRadii_1, float2 pointDx_1, float2 pointDy_1)
{
    float _S27 = pointDx_1.y;

#line 101
    float _S28 = pointDy_1.x;

#line 101
    float _S29 = pointDx_1.x;

#line 101
    float _S30 = pointDy_1.y;

#line 101
    if((abs(_S27) + abs(_S28)) > (0.00009999999747379f * (abs(_S29) + abs(_S30))))
    {
        return gooTransformedEdgeCoverage_0(point_1, size_2, cornerRadii_1, pointDx_1, pointDy_1);
    }

#line 103
    float2 _S31 = float2(0.5f) ;

    float2 extent_1 = max(_S31 * float2(length(float2(_S29, _S28)), length(float2(_S27, _S30))), float2(0.00009999999747379f) );
    float _S32 = cornerRadii_1.x;

#line 106
    float _S33 = cornerRadii_1.y;

#line 106
    float _S34 = cornerRadii_1.z;

#line 106
    float _S35 = cornerRadii_1.w;

#line 106
    float _S36 = max(max(_S32, _S33), max(_S34, _S35));
    float2 interiorMargin_0 = float2(_S36)  + extent_1;

#line 107
    bool _S37;
    if(all(point_1 >= interiorMargin_0))
    {

#line 108
        _S37 = all(point_1 <= (size_2 - interiorMargin_0));

#line 108
    }
    else
    {

#line 108
        _S37 = false;

#line 108
    }

#line 108
    if(_S37)
    {
        return 1.0f;
    }
    float2 _S38 = size_2 * _S31;

#line 112
    float2 centered_1 = point_1 - _S38;
    float2 _S39 = float2(2.0f)  * extent_1;

#line 113
    float2 overlap_0 = min(saturate(_S31 + (_S38 - abs(centered_1)) / _S39), size_2 / _S39);
    if(_S36 <= 0.0f)
    {
        return saturate(overlap_0.x * overlap_0.y);
    }

#line 122
    float _S40 = centered_1.x;

#line 122
    float _S41 = centered_1.y;

#line 120
    array<float2, int(4)> _S42 = { - centered_1 - _S38, float2(_S40, - _S41) - _S38, centered_1 - _S38, float2(- _S40, _S41) - _S38 };

#line 126
    array<float, int(4)> _S43 = { _S32, _S33, _S34, _S35 };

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
        int _S44 = corner_0;


        if((_S43[corner_0]) > 0.0f)
        {

#line 131
            cut_0 = cut_0 + gooCornerCut_0(_S42[corner_0], _S43[_S44], extent_1);

#line 131
        }

#line 128
        corner_0 = corner_0 + int(1);

#line 128
    }

#line 136
    return saturate(overlap_0.x * overlap_0.y - cut_0 / (4.0f * extent_1.x * extent_1.y));
}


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
    bool _S45;

    if(((gooPathWord_0(pathBuffer_4, baseWord_4, 1U)) & requiredRule_0) != 0U)
    {

#line 620
        _S45 = (gooPathHBandCount_0(pathBuffer_4, baseWord_4)) != 0U;

#line 620
    }
    else
    {

#line 620
        _S45 = false;

#line 620
    }
    if(_S45)
    {

#line 621
        _S45 = (gooPathVBandCount_0(pathBuffer_4, baseWord_4)) != 0U;

#line 621
    }
    else
    {

#line 621
        _S45 = false;

#line 621
    }
    if(_S45)
    {

#line 622
        _S45 = (gooPathCurveCount_0(pathBuffer_4, baseWord_4)) != 0U;

#line 622
    }
    else
    {

#line 622
        _S45 = false;

#line 622
    }

#line 619
    return _S45;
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
    uint _S46;

    if(vertical_0)
    {

#line 84
        _S46 = gooPathVBandBase_0(pathBuffer_7, baseWord_7);

#line 84
    }
    else
    {

#line 84
        _S46 = gooPathHBandBase_0();

#line 84
    }

#line 84
    return _S46;
}


#line 77
uint gooPathBandCount_0(uint device* pathBuffer_8, uint baseWord_8, bool vertical_1)
{

#line 77
    uint _S47;

    if(vertical_1)
    {

#line 79
        _S47 = gooPathVBandCount_0(pathBuffer_8, baseWord_8);

#line 79
    }
    else
    {

#line 79
        _S47 = gooPathHBandCount_0(pathBuffer_8, baseWord_8);

#line 79
    }

#line 79
    return _S47;
}


#line 92
float gooSolveCoord_0(float2 value_0, bool vertical_2)
{

#line 92
    float _S48;

#line 92
    if(vertical_2)
    {

#line 92
        _S48 = value_0.x;

#line 92
    }
    else
    {

#line 92
        _S48 = value_0.y;

#line 92
    }

#line 92
    return _S48;
}


#line 93
float gooRayCoord_0(float2 value_1, bool vertical_3)
{

#line 93
    float _S49;

#line 93
    if(vertical_3)
    {

#line 93
        _S49 = value_1.y;

#line 93
    }
    else
    {

#line 93
        _S49 = value_1.x;

#line 93
    }

#line 93
    return _S49;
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
    float2 extent_2;
};


#line 95
GooAnalyticBand_0 gooReadBand_0(uint device* pathBuffer_9, const GooPathContext_0 thread* ctx_0, uint base_0)
{

#line 95
    uint _S50 = ctx_0->baseWord_9;


    bool vertical_4 = base_0 >= (gooPathVBandBase_0(pathBuffer_9, ctx_0->baseWord_9));

#line 98
    float2 _S51 = ctx_0->origin_0;
    float origin_1 = gooSolveCoord_0(ctx_0->origin_0, vertical_4);

#line 97
    thread GooAnalyticBand_0 result_1;


    (&result_1)->minimum_0 = gooPathFloat_0(pathBuffer_9, _S50, base_0) - origin_1;
    (&result_1)->maximum_0 = gooPathFloat_0(pathBuffer_9, _S50, base_0 + 1U) - origin_1;
    (&result_1)->split_0 = gooPathFloat_0(pathBuffer_9, _S50, base_0 + 2U) - gooRayCoord_0(_S51, vertical_4);
    (&result_1)->forwardStart_0 = gooPathWord_0(pathBuffer_9, _S50, base_0 + 3U);
    (&result_1)->forwardCount_0 = gooPathWord_0(pathBuffer_9, _S50, base_0 + 4U);
    (&result_1)->reverseStart_0 = gooPathWord_0(pathBuffer_9, _S50, base_0 + 5U);
    (&result_1)->reverseCount_0 = gooPathWord_0(pathBuffer_9, _S50, base_0 + 6U);
    (&result_1)->flags_0 = gooPathWord_0(pathBuffer_9, _S50, base_0 + 7U);
    return result_1;
}


#line 253
uint gooBandIndexAt_0(uint device* pathBuffer_10, const GooPathContext_0 thread* ctx_1, float coordinate_0, bool vertical_5, float offset_2)
{
    uint count_0 = gooPathBandCount_0(pathBuffer_10, ctx_1->baseWord_9, vertical_5);
    uint _S52 = gooPathBandBase_0(pathBuffer_10, ctx_1->baseWord_9, vertical_5);

#line 256
    uint low_1 = 0U;

#line 256
    uint high_1 = count_0;


    for(;;)
    {

#line 259
        if(low_1 < high_1)
        {
        }
        else
        {

#line 259
            break;
        }
        uint middle_0 = low_1 + (high_1 - low_1) / 2U;

#line 261
        GooAnalyticBand_0 _S53 = gooReadBand_0(pathBuffer_10, ctx_1, _S52 + middle_0 * 8U);

        if((_S53.maximum_0 - coordinate_0) >= offset_2)
        {

#line 263
            high_1 = middle_0;

#line 263
        }
        else
        {

#line 263
            low_1 = middle_0 + 1U;

#line 263
        }

#line 259
    }

#line 266
    if(count_0 == 0U)
    {

#line 266
        low_1 = 0U;

#line 266
    }
    else
    {

#line 266
        if(low_1 < count_0)
        {
        }
        else
        {

#line 266
            low_1 = count_0 - 1U;

#line 266
        }

#line 266
    }

#line 266
    return low_1;
}

GooAnalyticBand_0 gooBandAt_0(uint device* pathBuffer_11, const GooPathContext_0 thread* ctx_2, float coordinate_1, bool vertical_6, float offset_3)
{
    uint _S54 = gooPathBandBase_0(pathBuffer_11, ctx_2->baseWord_9, vertical_6);

#line 271
    uint _S55 = gooBandIndexAt_0(pathBuffer_11, ctx_2, coordinate_1, vertical_6, offset_3);

#line 271
    GooAnalyticBand_0 _S56 = gooReadBand_0(pathBuffer_11, ctx_2, _S54 + _S55 * 8U);

#line 271
    return _S56;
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
    uint _S57 = ctx_3->baseWord_9;

    uint base_1 = gooPathCurveBase_0(pathBuffer_17, ctx_3->baseWord_9) + index_1 * 8U;
    thread GooQuadraticCurve_0 result_2;

#line 114
    float2 _S58 = ctx_3->origin_0;
    (&result_2)->start_0 = float2(gooPathFloat_0(pathBuffer_17, _S57, base_1), gooPathFloat_0(pathBuffer_17, _S57, base_1 + 1U)) - ctx_3->origin_0;
    (&result_2)->control_0 = float2(gooPathFloat_0(pathBuffer_17, _S57, base_1 + 2U), gooPathFloat_0(pathBuffer_17, _S57, base_1 + 3U)) - _S58;
    (&result_2)->finish_0 = float2(gooPathFloat_0(pathBuffer_17, _S57, base_1 + 4U), gooPathFloat_0(pathBuffer_17, _S57, base_1 + 5U)) - _S58;
    return result_2;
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
    uint _S59 = ctx_4->baseWord_9;

#line 605
    GooQuadraticCurve_0 _S60 = gooCurveAt_0(pathBuffer_18, ctx_4, gooPathWord_0(pathBuffer_18, ctx_4->baseWord_9, indices_0 + band_0->forwardStart_0));

#line 605
    GooQuadraticCurve_0 _S61 = gooCurveAt_0(pathBuffer_18, ctx_4, gooPathWord_0(pathBuffer_18, _S59, indices_0 + band_0->reverseStart_0));

#line 605
    float3 near_0;


    if(vertical_7)
    {

#line 608
        near_0 = float3(_S60.start_0.y, _S60.control_0.y, _S60.finish_0.y);

#line 608
    }
    else
    {

#line 608
        near_0 = float3(_S60.start_0.x, _S60.control_0.x, _S60.finish_0.x);

#line 608
    }

#line 608
    float3 far_0;

    if(vertical_7)
    {

#line 610
        far_0 = float3(_S61.start_0.y, _S61.control_0.y, _S61.finish_0.y);

#line 610
    }
    else
    {

#line 610
        far_0 = float3(_S61.start_0.x, _S61.control_0.x, _S61.finish_0.x);

#line 610
    }

#line 610
    bool _S62;


    if(coordinate_2 < (min(min(near_0.x, near_0.y), near_0.z) - margin_0))
    {

#line 613
        _S62 = true;

#line 613
    }
    else
    {

#line 613
        _S62 = coordinate_2 > (max(max(far_0.x, far_0.y), far_0.z) + margin_0);

#line 613
    }

#line 612
    return _S62;
}


#line 314
float gooEndpointTolerance_0(const GooPathContext_0 thread* ctx_5, float2 point_2, float2 pixelsPerPath_0, bool vertical_8)
{


    return min(max(1.00000001168609742e-07f, max(abs(gooSolveCoord_0(point_2, vertical_8)), gooSolveCoord_0(ctx_5->extent_2, vertical_8)) * 9.99999997475242708e-07f), 1.0f / (2048.0f * gooSolveCoord_0(pixelsPerPath_0, vertical_8)));
}


#line 87
uint gooPathIndexBase_0(uint device* pathBuffer_19, uint baseWord_15, bool vertical_9)
{

#line 87
    uint _S63;

    if(vertical_9)
    {

#line 89
        _S63 = gooPathVIndexBase_0(pathBuffer_19, baseWord_15);

#line 89
    }
    else
    {

#line 89
        _S63 = gooPathHIndexBase_0(pathBuffer_19, baseWord_15);

#line 89
    }

#line 89
    return _S63;
}


#line 141
float gooDirTolerance_0(const GooQuadraticCurve_0 thread* curve_0, bool vertical_10)
{

#line 141
    float first_1;

    if(vertical_10)
    {

#line 143
        first_1 = abs(curve_0->control_0.x - curve_0->start_0.x);

#line 143
    }
    else
    {

#line 143
        first_1 = abs(curve_0->control_0.y - curve_0->start_0.y);

#line 143
    }

#line 143
    float second_1;
    if(vertical_10)
    {

#line 144
        second_1 = abs(curve_0->finish_0.x - curve_0->control_0.x);

#line 144
    }
    else
    {

#line 144
        second_1 = abs(curve_0->finish_0.y - curve_0->control_0.y);

#line 144
    }
    return max(1.00000001168609742e-07f, max(first_1, second_1) * 9.99999997475242708e-07f);
}


#line 141
float gooDirTolerance_1(const GooQuadraticCurve_0 thread* curve_1, bool vertical_11)
{

#line 141
    float first_2;

    if(vertical_11)
    {

#line 143
        first_2 = abs(curve_1->control_0.x - curve_1->start_0.x);

#line 143
    }
    else
    {

#line 143
        first_2 = abs(curve_1->control_0.y - curve_1->start_0.y);

#line 143
    }

#line 143
    float second_2;
    if(vertical_11)
    {

#line 144
        second_2 = abs(curve_1->finish_0.x - curve_1->control_0.x);

#line 144
    }
    else
    {

#line 144
        second_2 = abs(curve_1->finish_0.y - curve_1->control_0.y);

#line 144
    }
    return max(1.00000001168609742e-07f, max(first_2, second_2) * 9.99999997475242708e-07f);
}


#line 129
float gooCurveDeriv_0(const GooQuadraticCurve_0 thread* curve_2, float t_0, bool vertical_12)
{
    float _S64 = gooSolveCoord_0(curve_2->control_0, vertical_12);

#line 131
    return 2.0f * ((1.0f - t_0) * (_S64 - gooSolveCoord_0(curve_2->start_0, vertical_12)) + t_0 * (gooSolveCoord_0(curve_2->finish_0, vertical_12) - _S64));
}


#line 129
float gooCurveDeriv_1(const GooQuadraticCurve_0 thread* curve_3, float t_1, bool vertical_13)
{
    float _S65 = gooSolveCoord_0(curve_3->control_0, vertical_13);

#line 131
    return 2.0f * ((1.0f - t_1) * (_S65 - gooSolveCoord_0(curve_3->start_0, vertical_13)) + t_1 * (gooSolveCoord_0(curve_3->finish_0, vertical_13) - _S65));
}


#line 321
bool gooNearContourEndpoint_0(const GooQuadraticCurve_0 thread* curve_4, float2 point_3, float2 pixelsPerPath_1, bool vertical_14, float tolerance_0, bool thread* tangent_0)
{


    float2 first_3 = curve_4->start_0 - point_3;
    float2 last_0 = curve_4->finish_0 - point_3;
    float pixels_0 = gooRayCoord_0(pixelsPerPath_1, vertical_14);

#line 327
    bool firstNear_0;

    if((abs(gooSolveCoord_0(first_3, vertical_14))) <= tolerance_0)
    {

#line 329
        firstNear_0 = (abs(gooRayCoord_0(first_3, vertical_14)) * pixels_0) <= 0.5f;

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
    float _S66 = gooDirTolerance_0(curve_4, vertical_14);

#line 331
    float _S67 = gooCurveDeriv_0(curve_4, 0.0f, vertical_14);

    bool firstTangent_0 = (abs(_S67)) <= _S66;

#line 333
    float _S68 = gooCurveDeriv_0(curve_4, 1.0f, vertical_14);
    bool lastTangent_0 = (abs(_S68)) <= _S66;

#line 334
    bool _S69;
    if(firstNear_0)
    {

#line 335
        _S69 = firstTangent_0;

#line 335
    }
    else
    {

#line 335
        _S69 = false;

#line 335
    }

#line 335
    if(_S69)
    {

#line 335
        _S69 = true;

#line 335
    }
    else
    {

#line 335
        if(lastNear_0)
        {

#line 335
            _S69 = lastTangent_0;

#line 335
        }
        else
        {

#line 335
            _S69 = false;

#line 335
        }

#line 335
    }

#line 335
    *tangent_0 = _S69;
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
uint gooRootCode_0(float first_4, float second_3, float third_0)
{

#line 155
    return (11892U >> ((((as_type<uint>((third_0))) >> 29U) & 4U) | (((((as_type<uint>((second_3))) >> 30U) & 2U) | (((as_type<uint>((first_4))) >> 31U) & 4294967293U)) & 4294967291U))) & 257U;
}


#line 135
float gooCoeffTolerance_0(float first_5, float second_4, float quadratic_0)
{

    return max(1.00000001168609742e-07f, max(max(abs(first_5), abs(2.0f * second_4)), abs(quadratic_0)) * 9.99999997475242708e-07f);
}


#line 40
struct GooAxisRoots_0
{
    float first_6;
    float second_5;
    uint code_0;
};


#line 158
GooAxisRoots_0 gooSolveRoots_0(const GooQuadraticCurve_0 thread* curve_5, float2 point_4, bool vertical_15, float offset_4)
{
    float first_7 = gooSolveCoord_0(curve_5->start_0 - point_4, vertical_15) - offset_4;
    float second_6 = gooSolveCoord_0(curve_5->control_0 - point_4, vertical_15) - offset_4;
    float third_1 = gooSolveCoord_0(curve_5->finish_0 - point_4, vertical_15) - offset_4;
    thread GooAxisRoots_0 result_3;
    uint _S70 = gooRootCode_0(first_7, second_6, third_1);

#line 164
    (&result_3)->code_0 = _S70;
    (&result_3)->second_5 = -1.0f;

#line 165
    (&result_3)->first_6 = -1.0f;
    if(_S70 == 0U)
    {

#line 166
        return result_3;
    }

#line 167
    float a_0 = first_7 - second_6 * 2.0f + third_1;
    float b_0 = first_7 - second_6;
    float tolerance_1 = gooCoeffTolerance_0(first_7, b_0, a_0);
    if((abs(a_0)) > tolerance_1)
    {
        float discriminant_0 = b_0 * b_0 - a_0 * first_7;
        if(discriminant_0 < 0.0f)
        {
            (&result_3)->code_0 = 0U;
            return result_3;
        }
        float root_0 = sqrt(discriminant_0);
        bool _S71 = b_0 < 0.0f;

#line 179
        float nearRoot_0;

#line 179
        if(_S71)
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
        float q_1 = b_0 + nearRoot_0;
        if(q_1 == 0.0f)
        {

#line 180
            nearRoot_0 = 0.0f;

#line 180
        }
        else
        {

#line 180
            nearRoot_0 = first_7 / q_1;

#line 180
        }
        float farRoot_0 = q_1 / a_0;

#line 181
        float _S72;
        if(_S71)
        {

#line 182
            _S72 = farRoot_0;

#line 182
        }
        else
        {

#line 182
            _S72 = nearRoot_0;

#line 182
        }

#line 182
        (&result_3)->first_6 = _S72;
        if(_S71)
        {
        }
        else
        {

#line 183
            nearRoot_0 = farRoot_0;

#line 183
        }

#line 183
        (&result_3)->second_5 = nearRoot_0;

#line 170
    }
    else
    {

#line 185
        if((abs(b_0)) > tolerance_1)
        {
            float _S73 = 0.5f * first_7 / b_0;

#line 187
            (&result_3)->second_5 = _S73;

#line 187
            (&result_3)->first_6 = _S73;

#line 185
        }
        else
        {



            (&result_3)->code_0 = 0U;

#line 185
        }

#line 170
    }

#line 193
    return result_3;
}


#line 218
bool gooRootAt_0(const GooAxisRoots_0 thread* roots_0, uint slot_0, float thread* root_1)
{
    *root_1 = 0.0f;

#line 220
    uint _S74 = roots_0->code_0;
    if((roots_0->code_0) == 0U)
    {

#line 221
        return false;
    }

#line 222
    if(slot_0 == 0U)
    {
        if((_S74 & 1U) == 0U)
        {

#line 224
            return false;
        }

#line 225
        *root_1 = roots_0->first_6;
        return true;
    }
    if(_S74 <= 1U)
    {

#line 228
        return false;
    }

#line 229
    *root_1 = roots_0->second_5;
    return true;
}


#line 196
float gooEndpointDirection_0(const GooQuadraticCurve_0 thread* curve_6, float root_2, bool vertical_16)
{
    float parameter_0 = clamp(root_2, 0.0f, 1.0f);

#line 198
    float _S75 = gooCurveDeriv_1(curve_6, parameter_0, vertical_16);

#line 198
    float _S76 = gooDirTolerance_1(curve_6, vertical_16);

#line 198
    bool _S77;


    if((abs(_S75)) <= _S76)
    {

#line 201
        _S77 = parameter_0 >= 1.0f;

#line 201
    }
    else
    {

#line 201
        _S77 = false;

#line 201
    }

#line 201
    float direction_0;

#line 201
    if(_S77)
    {

#line 201
        float _S78 = gooCurveDeriv_1(curve_6, max(0.0f, 0.99989998340606689f), vertical_16);

#line 201
        direction_0 = _S78;

#line 201
    }
    else
    {

#line 201
        direction_0 = _S75;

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
    float _S79 = gooCurveDeriv_1(curve_7, parameter_1, vertical_17);

#line 198
    float _S80 = gooDirTolerance_1(curve_7, vertical_17);

#line 198
    bool _S81;


    if((abs(_S79)) <= _S80)
    {

#line 201
        _S81 = parameter_1 >= 1.0f;

#line 201
    }
    else
    {

#line 201
        _S81 = false;

#line 201
    }

#line 201
    float direction_1;

#line 201
    if(_S81)
    {

#line 201
        float _S82 = gooCurveDeriv_1(curve_7, max(0.0f, 0.99989998340606689f), vertical_17);

#line 201
        direction_1 = _S82;

#line 201
    }
    else
    {

#line 201
        direction_1 = _S79;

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
float gooRayDistance_0(const GooQuadraticCurve_0 thread* curve_9, float2 point_5, float root_4, bool forward_0, bool vertical_19)
{

#line 209
    thread GooQuadraticCurve_0 _S83 = *curve_9;

    (&_S83)->start_0 = (&_S83)->start_0 - point_5;
    (&_S83)->control_0 = (&_S83)->control_0 - point_5;
    (&_S83)->finish_0 = (&_S83)->finish_0 - point_5;
    float _S84 = clamp(root_4, 0.0f, 1.0f);

#line 214
    thread GooQuadraticCurve_0 _S85 = _S83;

#line 214
    float _S86 = gooCurveCoord_0(&_S85, _S84, vertical_19);

#line 214
    float _S87;
    if(forward_0)
    {

#line 215
        _S87 = _S86;

#line 215
    }
    else
    {

#line 215
        _S87 = - _S86;

#line 215
    }

#line 215
    return _S87;
}


#line 209
float gooRayDistance_1(const GooQuadraticCurve_0 thread* curve_10, float2 point_6, float root_5, bool forward_1, bool vertical_20)
{

#line 209
    thread GooQuadraticCurve_0 _S88 = *curve_10;

    (&_S88)->start_0 = (&_S88)->start_0 - point_6;
    (&_S88)->control_0 = (&_S88)->control_0 - point_6;
    (&_S88)->finish_0 = (&_S88)->finish_0 - point_6;
    float _S89 = clamp(root_5, 0.0f, 1.0f);

#line 214
    thread GooQuadraticCurve_0 _S90 = _S88;

#line 214
    float _S91 = gooCurveCoord_0(&_S90, _S89, vertical_20);

#line 214
    float _S92;
    if(forward_1)
    {

#line 215
        _S92 = _S91;

#line 215
    }
    else
    {

#line 215
        _S92 = - _S91;

#line 215
    }

#line 215
    return _S92;
}


#line 295
void gooAccumulateRootDirections_0(float distancePixels_0, float rootSign_0, bool includeWeight_0, float thread* value_2, float thread* weight_0, float thread* oppositeValue_0, float thread* oppositeWeight_0)
{
    bool _S93;

    if(isnan(distancePixels_0))
    {

#line 299
        _S93 = true;

#line 299
    }
    else
    {

#line 299
        _S93 = isinf(distancePixels_0);

#line 299
    }

#line 299
    if(_S93)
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
float2 gooNonZeroAxisCoverage_0(uint device* pathBuffer_20, const GooPathContext_0 thread* ctx_6, float2 point_7, float2 pixelsPerPath_2, const GooAnalyticBand_0 thread* band_1, bool vertical_21, float solveOffset_0, float tolerance_2, bool thread* nearEndpoint_0)
{
    float _S94;

#line 410
    bool _S95;

    *nearEndpoint_0 = false;
    bool forward_2 = (gooRayCoord_0(point_7, vertical_21)) < (band_1->split_0);

#line 413
    uint _S96 = ctx_6->baseWord_9;
    uint _S97 = gooPathIndexBase_0(pathBuffer_20, ctx_6->baseWord_9, vertical_21);

#line 414
    uint _S98;
    if(forward_2)
    {

#line 415
        _S98 = band_1->forwardStart_0;

#line 415
    }
    else
    {

#line 415
        _S98 = band_1->reverseStart_0;

#line 415
    }

#line 415
    uint _S99;
    if(forward_2)
    {

#line 416
        _S99 = band_1->forwardCount_0;

#line 416
    }
    else
    {

#line 416
        _S99 = band_1->reverseCount_0;

#line 416
    }
    uint _S100 = gooPathCurveCount_0(pathBuffer_20, _S96);
    thread float value_3 = 0.0f;
    thread float weight_1 = 0.0f;
    thread float oppositeValue_1 = 0.0f;
    thread float oppositeWeight_1 = 0.0f;

#line 421
    uint index_2 = 0U;
    for(;;)
    {

#line 422
        if(index_2 < _S99)
        {
        }
        else
        {

#line 422
            break;
        }
        uint curveIndex_0 = gooPathWord_0(pathBuffer_20, _S96, _S97 + _S98 + index_2);
        if(curveIndex_0 >= _S100)
        {

#line 425
            index_2 = index_2 + 1U;

#line 422
            continue;
        }

#line 422
        GooQuadraticCurve_0 _S101 = gooCurveAt_0(pathBuffer_20, ctx_6, curveIndex_0);

#line 422
        thread GooQuadraticCurve_0 _S102 = _S101;

#line 427
        thread bool tangent_1;

#line 427
        bool _S103 = gooNearContourEndpoint_0(&_S102, point_7, pixelsPerPath_2, vertical_21, tolerance_2, &tangent_1);

        if(*nearEndpoint_0)
        {

#line 429
            _S95 = true;

#line 429
        }
        else
        {

#line 429
            if(solveOffset_0 == 0.0f)
            {

#line 429
                _S95 = _S103;

#line 429
            }
            else
            {

#line 429
                _S95 = false;

#line 429
            }

#line 429
        }

#line 429
        *nearEndpoint_0 = _S95;

#line 429
        thread GooQuadraticCurve_0 _S104 = _S101;

#line 429
        GooAxisRoots_0 _S105 = gooSolveRoots_0(&_S104, point_7, vertical_21, solveOffset_0);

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
            thread GooAxisRoots_0 _S106 = _S105;

            thread float root_6;

#line 434
            bool _S107 = gooRootAt_0(&_S106, slot_1, &root_6);

#line 434
            bool _S108;
            if(_S107)
            {

#line 435
                _S108 = isfinite(root_6);

#line 435
            }
            else
            {

#line 435
                _S108 = false;

#line 435
            }

#line 435
            if(_S108)
            {

#line 435
                thread GooQuadraticCurve_0 _S109 = _S101;

#line 435
                float _S110 = gooEndpointDirection_0(&_S109, root_6, vertical_21);


                float _S111 = abs(_S110);

#line 438
                thread GooQuadraticCurve_0 _S112 = _S101;

#line 438
                float _S113 = gooDirTolerance_0(&_S112, vertical_21);

#line 438
                if(!(_S111 <= _S113))
                {

#line 438
                    thread GooQuadraticCurve_0 _S114 = _S101;

#line 438
                    float _S115 = gooRayDistance_0(&_S114, point_7, root_6, forward_2, vertical_21);


                    float _S116 = _S115 * gooRayCoord_0(pixelsPerPath_2, vertical_21);

#line 441
                    bool _S117;
                    if(vertical_21)
                    {

#line 442
                        _S117 = _S110 < 0.0f;

#line 442
                    }
                    else
                    {

#line 442
                        _S117 = _S110 > 0.0f;

#line 442
                    }

#line 442
                    if(_S117)
                    {

#line 442
                        _S94 = 1.0f;

#line 442
                    }
                    else
                    {

#line 442
                        _S94 = -1.0f;

#line 442
                    }

#line 440
                    gooAccumulateRootDirections_0(_S116, _S94, !tangent_1, &value_3, &weight_1, &oppositeValue_1, &oppositeWeight_1);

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
        _S94 = value_3;

#line 449
    }
    else
    {

#line 449
        _S94 = - value_3;

#line 449
    }

#line 449
    float _S118 = weight_1;

#line 449
    float _S119;
    if(forward_2)
    {

#line 450
        _S119 = - oppositeValue_1;

#line 450
    }
    else
    {

#line 450
        _S119 = oppositeValue_1;

#line 450
    }

#line 450
    float _S120 = oppositeWeight_1;
    if(oppositeWeight_1 > _S118)
    {

#line 451
        _S95 = true;

#line 451
    }
    else
    {

#line 451
        if(_S120 == _S118)
        {

#line 451
            _S95 = (abs(_S119)) > (abs(_S94));

#line 451
        }
        else
        {

#line 451
            _S95 = false;

#line 451
        }

#line 451
    }

#line 451
    if(_S95)
    {
        return float2(_S119, max(_S118, _S120));
    }
    return float2(_S94, max(_S118, _S120));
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
    thread GooRayAccumulator_0 _S121;

    (&_S121)->value_4 = value_5;
    (&_S121)->weight_2 = weight_3;
    (&_S121)->count_1 = count_2;
    (&_S121)->parity_0 = parity_1;
    (&_S121)->overflow_0 = overflow_1;

#line 47
    return _S121;
}


#line 233
bool gooRootHit_0(float2 point_8, const GooQuadraticCurve_0 thread* curve_11, float root_7, bool forward_3, float2 pixelsPerPath_3, bool vertical_22, float thread* distancePixels_1, float thread* direction_2)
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
    float _S122 = gooEndpointDirection_1(curve_11, root_7, vertical_22);
    *direction_2 = _S122;
    float _S123 = abs(_S122);

#line 247
    float _S124 = gooDirTolerance_1(curve_11, vertical_22);

#line 247
    if(_S123 <= _S124)
    {

#line 247
        return false;
    }

#line 247
    float _S125 = gooRayDistance_1(curve_11, point_8, root_7, forward_3, vertical_22);
    float _S126 = _S125 * gooRayCoord_0(pixelsPerPath_3, vertical_22);

#line 248
    *distancePixels_1 = _S126;

#line 248
    bool _S127;
    if(_S126 < -0.5f)
    {

#line 249
        _S127 = true;

#line 249
    }
    else
    {

#line 249
        _S127 = isnan(*distancePixels_1);

#line 249
    }

#line 249
    if(_S127)
    {

#line 249
        _S127 = true;

#line 249
    }
    else
    {

#line 249
        _S127 = isinf(*distancePixels_1);

#line 249
    }

#line 249
    if(_S127)
    {

#line 249
        return false;
    }

#line 250
    return true;
}


#line 285
bool gooRootFollows_0(float distance_1, uint curveIndex_1, uint slot_2, bool hasLast_0, float lastDistance_0, uint lastCurve_0, uint lastSlot_0)
{

#line 286
    bool _S128;

    if(!hasLast_0)
    {

#line 288
        _S128 = true;

#line 288
    }
    else
    {

#line 288
        _S128 = distance_1 > lastDistance_0;

#line 288
    }

#line 288
    if(_S128)
    {

#line 288
        return true;
    }

#line 289
    if(distance_1 < lastDistance_0)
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
bool gooRootPrecedes_0(float distance_2, uint curveIndex_2, uint slot_3, bool found_0, float bestDistance_0, uint bestCurve_0, uint bestSlot_0)
{

#line 276
    bool _S129;

    if(!found_0)
    {

#line 278
        _S129 = true;

#line 278
    }
    else
    {

#line 278
        _S129 = distance_2 < bestDistance_0;

#line 278
    }

#line 278
    if(_S129)
    {

#line 278
        return true;
    }

#line 279
    if(distance_2 > bestDistance_0)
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
void gooAccumulateEvenOddOrdered_0(uint device* pathBuffer_21, const GooPathContext_0 thread* ctx_7, float2 point_9, uint indices_1, uint start_1, uint count_3, bool forward_4, float2 pixelsPerPath_4, bool vertical_23, float solveOffset_1, uint totalParity_0, float thread* value_6, float thread* weight_4)
{

    float bestDistance_1;

#line 342
    float bestDistance_2;

#line 349
    uint _S130 = count_3 * 2U;

#line 349
    uint _S131 = ctx_7->baseWord_9;
    uint _S132 = gooPathCurveCount_0(pathBuffer_21, ctx_7->baseWord_9);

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
        if(iteration_0 < _S130)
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
            uint curveIndex_3 = gooPathWord_0(pathBuffer_21, _S131, indices_1 + start_1 + index_3);

#line 360
            bool found_2;

#line 360
            bool bestTangent_1;

#line 360
            uint bestCurve_2;

#line 360
            uint bestSlot_2;
            if(curveIndex_3 >= _S132)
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
            GooQuadraticCurve_0 _S133 = gooCurveAt_0(pathBuffer_21, ctx_7, curveIndex_3);

#line 358
            float _S134 = gooEndpointTolerance_0(ctx_7, point_9, pixelsPerPath_4, vertical_23);

#line 358
            thread GooQuadraticCurve_0 _S135 = _S133;

#line 363
            thread bool tangent_2;

#line 363
            bool _S136 = gooNearContourEndpoint_0(&_S135, point_9, pixelsPerPath_4, vertical_23, _S134, &tangent_2);

#line 363
            thread GooQuadraticCurve_0 _S137 = _S133;

#line 363
            GooAxisRoots_0 _S138 = gooSolveRoots_0(&_S137, point_9, vertical_23, solveOffset_1);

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
                thread GooAxisRoots_0 _S139 = _S138;

                thread float root_8;

#line 370
                bool _S140 = gooRootAt_0(&_S139, slot_4, &root_8);
                if(!_S140)
                {

#line 371
                    slot_4 = slot_4 + 1U;

#line 368
                    continue;
                }

#line 368
                thread GooQuadraticCurve_0 _S141 = _S133;



                thread float distancePixels_2;
                thread float direction_3;

#line 373
                bool _S142 = gooRootHit_0(point_9, &_S141, root_8, forward_4, pixelsPerPath_4, vertical_23, &distancePixels_2, &direction_3);

#line 373
                bool _S143;


                if(!_S142)
                {

#line 376
                    _S143 = true;

#line 376
                }
                else
                {

#line 376
                    _S143 = distancePixels_2 >= 0.5f;

#line 376
                }

#line 376
                bool _S144;
                if(_S143)
                {

#line 377
                    _S144 = true;

#line 377
                }
                else
                {

#line 377
                    _S144 = !gooRootFollows_0(distancePixels_2, curveIndex_3, slot_4, hasLast_1, lastDistance_1, lastCurve_1, lastSlot_1);

#line 377
                }

#line 374
                if(_S144)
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
        float _S145 = *weight_4;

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
        *weight_4 = max(_S145, bestDistance_2);
        uint _S146 = fractionalCount_0 + 1U;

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
        fractionalCount_0 = _S146;

#line 351
    }

#line 404
    uint _S147 = fractionalCount_0 & 1U;
    if((totalParity_0 ^ _S147) != 0U)
    {

#line 405
        if(_S147 == 0U)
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
float2 gooAxisCoverageAt_0(uint device* pathBuffer_22, const GooPathContext_0 thread* ctx_8, float2 point_10, float2 pixelsPerPath_5, const GooAnalyticBand_0 thread* band_2, bool vertical_24, float solveOffset_2, bool thread* nearEndpoint_1)
{
    GooRayAccumulator_0 forwardRay_0;

#line 460
    uint slot_5;

#line 460
    uint side_0;

#line 460
    bool _S148;

#line 460
    float _S149;

#line 460
    uint insert_0;

    *nearEndpoint_1 = false;

#line 462
    float _S150 = gooEndpointTolerance_0(ctx_8, point_10, pixelsPerPath_5, vertical_24);

    if((ctx_8->fillRule_1) != 1U)
    {

#line 464
        float2 _S151 = gooNonZeroAxisCoverage_0(pathBuffer_22, ctx_8, point_10, pixelsPerPath_5, band_2, vertical_24, solveOffset_2, _S150, nearEndpoint_1);

        return _S151;
    }

    bool forward_5 = (gooRayCoord_0(point_10, vertical_24)) < (band_2->split_0);

#line 469
    uint _S152 = ctx_8->baseWord_9;
    uint _S153 = gooPathIndexBase_0(pathBuffer_22, ctx_8->baseWord_9, vertical_24);
    uint _S154 = gooPathCurveCount_0(pathBuffer_22, _S152);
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
    GooRayAccumulator_0 _S155 = GooRayAccumulator_x24init_0(0.0f, 0.0f, 0U, 0U, false);

#line 473
    uint _S156 = band_2->forwardStart_0;

#line 473
    uint _S157 = band_2->forwardCount_0;

#line 473
    GooRayAccumulator_0 forwardRay_1 = _S155;

#line 473
    GooRayAccumulator_0 reverseRay_0 = _S155;

#line 473
    uint index_5 = 0U;



    for(;;)
    {

#line 477
        if(index_5 < _S157)
        {
        }
        else
        {

#line 477
            break;
        }
        uint curveIndex_4 = gooPathWord_0(pathBuffer_22, _S152, _S153 + _S156 + index_5);
        if(curveIndex_4 >= _S154)
        {

#line 480
            index_5 = index_5 + 1U;

#line 477
            continue;
        }

#line 477
        GooQuadraticCurve_0 _S158 = gooCurveAt_0(pathBuffer_22, ctx_8, curveIndex_4);

#line 477
        thread GooQuadraticCurve_0 _S159 = _S158;

#line 482
        thread bool tangent_3;

#line 482
        bool _S160 = gooNearContourEndpoint_0(&_S159, point_10, pixelsPerPath_5, vertical_24, _S150, &tangent_3);

        if(*nearEndpoint_1)
        {

#line 484
            _S148 = true;

#line 484
        }
        else
        {

#line 484
            if(solveOffset_2 == 0.0f)
            {

#line 484
                _S148 = _S160;

#line 484
            }
            else
            {

#line 484
                _S148 = false;

#line 484
            }

#line 484
        }

#line 484
        *nearEndpoint_1 = _S148;

#line 484
        thread GooQuadraticCurve_0 _S161 = _S158;

#line 484
        GooAxisRoots_0 _S162 = gooSolveRoots_0(&_S161, point_10, vertical_24, solveOffset_2);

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
            thread GooAxisRoots_0 _S163 = _S162;

            thread float root_9;

#line 489
            bool _S164 = gooRootAt_0(&_S163, slot_5, &root_9);

#line 489
            GooRayAccumulator_0 forwardRay_2;

#line 489
            GooRayAccumulator_0 reverseRay_2;
            if(!_S164)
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
                thread GooQuadraticCurve_0 _S165 = _S158;
                thread float distancePixels_3;
                thread float direction_4;

#line 496
                bool _S166 = gooRootHit_0(point_10, &_S165, root_9, forwardSide_0, pixelsPerPath_5, vertical_24, &distancePixels_3, &direction_4);
                if(!_S166)
                {

                    side_0 = side_0 + 1U;

#line 492
                    continue;
                }

#line 502
                thread GooRayAccumulator_0 ray_0;

#line 502
                GooRayAccumulator_0 _S167;

#line 502
                if(forwardSide_0)
                {

#line 502
                    _S167 = forwardRay_2;

#line 502
                }
                else
                {

#line 502
                    _S167 = reverseRay_2;

#line 502
                }

#line 502
                ray_0 = _S167;
                float _S168 = (&ray_0)->weight_2;

#line 503
                if(tangent_3)
                {

#line 503
                    _S149 = 0.0f;

#line 503
                }
                else
                {

#line 503
                    _S149 = clamp(1.0f - abs(distancePixels_3) * 2.0f, 0.0f, 1.0f);

#line 503
                }

#line 503
                (&ray_0)->weight_2 = max(_S168, _S149);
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
                        uint _S169 = (&ray_0)->count_1;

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
                                insert_0 = _S169;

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
                            uint _S170 = base_2 + move_0;

#line 525
                            distances_0[_S170] = distances_0[_S170 - 1U];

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
                index_5 = _S156;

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
                side_0 = _S157;

#line 547
            }
            else
            {

#line 547
                side_0 = band_2->reverseCount_0;

#line 547
            }

#line 547
            gooAccumulateEvenOddOrdered_0(pathBuffer_22, ctx_8, point_10, _S153, index_5, side_0, forwardSide_1, pixelsPerPath_5, vertical_24, solveOffset_2, (&ray_1)->parity_0, &(&ray_1)->value_4, &(&ray_1)->weight_2);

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
                    _S149 = amount_1;

#line 557
                }
                else
                {

#line 557
                    _S149 = - amount_1;

#line 557
                }

#line 557
                (&ray_1)->value_4 = (&ray_1)->value_4 + _S149;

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
                    _S149 = 1.0f;

#line 560
                }
                else
                {

#line 560
                    _S149 = -1.0f;

#line 560
                }

#line 560
                (&ray_1)->value_4 = (&ray_1)->value_4 + _S149;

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
    float _S171 = opposite_0.y;

#line 570
    float _S172 = primary_0.y;

#line 570
    if(_S171 > _S172)
    {

#line 570
        _S148 = true;

#line 570
    }
    else
    {

#line 570
        if(_S171 == _S172)
        {

#line 570
            _S148 = (abs(opposite_0.x)) > (abs(primary_0.x));

#line 570
        }
        else
        {

#line 570
            _S148 = false;

#line 570
        }

#line 570
    }

#line 570
    if(_S148)
    {
        return float2(opposite_0.x, max(_S172, _S171));
    }
    return float2(primary_0.x, max(_S172, _S171));
}

float2 gooAxisCoverage_0(uint device* pathBuffer_23, const GooPathContext_0 thread* ctx_9, float2 point_11, float2 pixelsPerPath_6, const GooAnalyticBand_0 thread* band_3, bool vertical_25)
{

#line 577
    float _S173 = gooEndpointTolerance_0(ctx_9, point_11, pixelsPerPath_6, vertical_25);

    float _S174 = _S173 * 2.0f;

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
        bool _S175 = sample_0 == 0U;

#line 584
        float offset_5;

#line 584
        if(_S175)
        {

#line 584
            offset_5 = 0.0f;

#line 584
        }
        else
        {

#line 584
            if(sample_0 == 1U)
            {

#line 584
                offset_5 = - _S174;

#line 584
            }
            else
            {

#line 584
                offset_5 = _S174;

#line 584
            }

#line 584
        }

#line 584
        GooAnalyticBand_0 sampleBand_0;
        if(_S175)
        {

#line 585
            sampleBand_0 = *band_3;

#line 585
        }
        else
        {

#line 585
            GooAnalyticBand_0 _S176 = gooBandAt_0(pathBuffer_23, ctx_9, gooSolveCoord_0(point_11, vertical_25), vertical_25, offset_5);

#line 585
            sampleBand_0 = _S176;

#line 585
        }

#line 585
        thread GooAnalyticBand_0 _S177 = sampleBand_0;

        thread bool nearEndpoint_2;

#line 587
        float2 _S178 = gooAxisCoverageAt_0(pathBuffer_23, ctx_9, point_11, pixelsPerPath_6, &_S177, vertical_25, offset_5, &nearEndpoint_2);

        if(_S175)
        {
            if(!nearEndpoint_2)
            {

#line 591
                return _S178;
            }

#line 589
        }
        else
        {



            float value_8 = value_7 + _S178.x * 0.5f;

#line 595
            weight_5 = max(weight_5, _S178.y);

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
    (&ctx_10)->extent_2 = float2(gooPathFloat_0(pathBuffer_24, baseWord_16, 10U), gooPathFloat_0(pathBuffer_24, baseWord_16, 11U)) - headerOrigin_0;

#line 634
    float2 point_12;
    if(subtractHeaderOrigin_0)
    {

#line 635
        point_12 = pathPos_0 - headerOrigin_0;

#line 635
    }
    else
    {

#line 635
        point_12 = pathPos_0;

#line 635
    }
    float2 pixels_1 = max(pixelsPerPath_7, float2(0.0000152587890625f) );
    float2 margin_1 = float2(1.0f)  / pixels_1;
    float _S179 = point_12.x;

#line 638
    float _S180 = margin_1.x;

#line 638
    bool _S181;

#line 638
    if(_S179 < (- _S180))
    {

#line 638
        _S181 = true;

#line 638
    }
    else
    {

#line 638
        _S181 = (point_12.y) < (- margin_1.y);

#line 638
    }
    if(_S181)
    {

#line 639
        _S181 = true;

#line 639
    }
    else
    {

#line 639
        _S181 = _S179 > ((&ctx_10)->extent_2.x + _S180);

#line 639
    }

#line 639
    if(_S181)
    {

#line 639
        _S181 = true;

#line 639
    }
    else
    {

#line 639
        _S181 = (point_12.y) > ((&ctx_10)->extent_2.y + margin_1.y);

#line 639
    }

#line 638
    if(_S181)
    {

        return 0.0f;
    }
    float _S182 = point_12.y;

#line 643
    thread GooPathContext_0 _S183 = ctx_10;

#line 643
    GooAnalyticBand_0 _S184 = gooBandAt_0(pathBuffer_24, &_S183, _S182, false, 0.0f);

#line 643
    thread GooPathContext_0 _S185 = ctx_10;

#line 643
    GooAnalyticBand_0 _S186 = gooBandAt_0(pathBuffer_24, &_S185, _S179, true, 0.0f);

    float _S187 = 1.0f / pixels_1.x;

#line 645
    thread GooPathContext_0 _S188 = ctx_10;

#line 645
    thread GooAnalyticBand_0 _S189 = _S184;

#line 645
    bool _S190 = gooOutsideBand_0(pathBuffer_24, &_S188, _S179, _S187, &_S189, false);
    if(_S190)
    {

#line 646
        float _S191 = 1.0f / pixels_1.y;

#line 646
        thread GooPathContext_0 _S192 = ctx_10;

#line 646
        thread GooAnalyticBand_0 _S193 = _S186;

#line 646
        bool _S194 = gooOutsideBand_0(pathBuffer_24, &_S192, _S182, _S191, &_S193, true);

#line 646
        _S181 = _S194;

#line 646
    }
    else
    {

#line 646
        _S181 = false;

#line 646
    }

#line 645
    if(_S181)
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
            band_4 = _S186;

#line 655
        }
        else
        {

#line 655
            band_4 = _S184;

#line 655
        }

#line 655
        thread GooPathContext_0 _S195 = ctx_10;

#line 655
        thread GooAnalyticBand_0 _S196 = band_4;

#line 655
        float2 _S197 = gooAxisCoverage_0(pathBuffer_24, &_S195, point_12, pixels_1, &_S196, vertical_26);
        axes_0[axis_0] = _S197;

#line 652
        axis_0 = axis_0 + 1U;

#line 652
    }

#line 660
    float _S198 = axes_0[int(0)].x;

#line 660
    float _S199 = axes_0[int(0)].y;

#line 660
    float _S200 = axes_0[int(1)].x;

#line 660
    float _S201 = axes_0[int(1)].y;

    return clamp(max(abs(_S198 * _S199 + _S200 * _S201) / max(_S199 + _S201, 0.0000152587890625f), min(abs(_S198), abs(_S200))), 0.0f, 1.0f);
}


#line 662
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


#line 662
struct KernelContext_0
{
    uint device* gooScissorBuffer_0;
    uint device* gooClipPathBuffer_0;
    GooPrimitiveRecord_natural_0 device* gooPrimitiveBuffer_0;
    uint device* gooStrokeBuffer_0;
    texture2d<float, access::sample> imageTexture_texture_0;
    sampler imageTexture_sampler_0;
    float2 uv_0;
    float2 gooScrollDither_0;
    uint gooClipDrawOrdinal_0;
    uint gooPrimitiveRecordOrdinal_0;
    float4 gooFragmentPosition_0;
    float4 outColor_0;
};


#line 49 "/work/Goo/Shaders/Vulkan/Source/batched_scissor.slang"
float gooEvaluateScissorPathRecord_0(uint recordBase_0, float2 screen_0, KernelContext_0 thread* kernelContext_0)
{

    float _S202 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 4U])));
    float _S203 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 5U])));
    float _S204 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 6U])));
    float _S205 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 7U])));

    float _S206 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 8U])));
    float _S207 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 9U])));
    float _S208 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 10U])));
    float _S209 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 11U])));

    float _S210 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 12U])));
    float _S211 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 13U])));
    float _S212 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 14U])));
    float _S213 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 15U])));

    float _S214 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 16U])));
    float _S215 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 17U])));
    float _S216 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 18U])));
    float _S217 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 19U])));
    uint pathWordOffset_0 = kernelContext_0->gooScissorBuffer_0[recordBase_0 + 21U];
    uint fillRule_3 = kernelContext_0->gooScissorBuffer_0[recordBase_0 + 22U];

#line 72
    bool _S218;


    if(_S213 > 0.0f)
    {

#line 75
        _S218 = _S217 > 0.0f;

#line 75
    }
    else
    {

#line 75
        _S218 = false;

#line 75
    }

#line 75
    float borderCoverage_0;

#line 75
    if(_S218)
    {
        float3 borderH_0 = float3(screen_0, 1.0f);

#line 82
        float borderCoverage_1 = gooRoundedRectCoverage_0(float2(dot(float3(_S210, _S211, _S212), borderH_0), dot(float3(_S214, _S215, _S216), borderH_0)), float2(_S213, _S217), float4(0.0f) , float2(_S210, _S214), float2(_S211, _S215));
        if(borderCoverage_1 <= 0.0f)
        {
            return 0.0f;
        }

#line 85
        borderCoverage_0 = borderCoverage_1;

#line 75
    }
    else
    {

#line 75
        borderCoverage_0 = 1.0f;

#line 75
    }

#line 89
    float3 screenH_0 = float3(screen_0, 1.0f);



    return gooEvaluatePathCoverage_0(kernelContext_0->gooClipPathBuffer_0, pathWordOffset_0, fillRule_3, float2(dot(float3(_S202, _S203, _S204), screenH_0), dot(float3(_S206, _S207, _S208), screenH_0)), float2(_S205, _S209), true) * borderCoverage_0;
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


    float _S219 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 1U])));
    float _S220 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 2U])));
    float _S221 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 3U])));
    float _S222 = screen_1.x;

#line 116
    bool _S223;

#line 116
    if(_S222 < (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0]))))
    {

#line 116
        _S223 = true;

#line 116
    }
    else
    {

#line 116
        _S223 = (screen_1.y) < _S219;

#line 116
    }
    if(_S223)
    {

#line 117
        _S223 = true;

#line 117
    }
    else
    {

#line 117
        _S223 = _S222 >= _S220;

#line 117
    }

#line 117
    if(_S223)
    {

#line 117
        _S223 = true;

#line 117
    }
    else
    {

#line 117
        _S223 = (screen_1.y) >= _S221;

#line 117
    }

#line 116
    if(_S223)
    {

        return 0.0f;
    }
    if(kind_0 == 1U)
    {


        float _S224 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 17U])));
        float _S225 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 18U])));
        float _S226 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 19U])));
        if(_S222 >= (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 16U]))))
        {

#line 128
            _S223 = (screen_1.y) >= _S224;

#line 128
        }
        else
        {

#line 128
            _S223 = false;

#line 128
        }
        if(_S223)
        {

#line 129
            _S223 = _S222 <= _S225;

#line 129
        }
        else
        {

#line 129
            _S223 = false;

#line 129
        }

#line 129
        if(_S223)
        {

#line 129
            _S223 = (screen_1.y) <= _S226;

#line 129
        }
        else
        {

#line 129
            _S223 = false;

#line 129
        }

#line 128
        if(_S223)
        {

            return 1.0f;
        }

        float _S227 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 4U])));
        float _S228 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 5U])));



        float _S229 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 8U])));
        float _S230 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 9U])));

#line 148
        float3 screenH_1 = float3(screen_1, 1.0f);

        float2 size_3 = float2((as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 7U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 11U]))));


        return gooRoundedRectCoverage_0(float2(dot(float3(_S227, _S228, (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 6U])))), screenH_1), dot(float3(_S229, _S230, (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 10U])))), screenH_1)), size_3, gooNormalizeRadii_0(size_3, float4((as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 12U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 13U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 14U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 15U]))))), float2(_S227, _S229), float2(_S228, _S230));
    }
    if(kind_0 == 3U)
    {


        float _S231 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 17U])));
        float _S232 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 18U])));
        float _S233 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 19U])));
        if(_S222 >= (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 16U]))))
        {

#line 162
            _S223 = (screen_1.y) >= _S231;

#line 162
        }
        else
        {

#line 162
            _S223 = false;

#line 162
        }
        if(_S223)
        {

#line 163
            _S223 = _S222 <= _S232;

#line 163
        }
        else
        {

#line 163
            _S223 = false;

#line 163
        }

#line 163
        if(_S223)
        {

#line 163
            _S223 = (screen_1.y) <= _S233;

#line 163
        }
        else
        {

#line 163
            _S223 = false;

#line 163
        }

#line 162
        if(_S223)
        {

            return 1.0f;
        }

#line 171
        float _S234 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 7U])));

#line 176
        float _S235 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 11U])));

        float _S236 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 12U])));
        float _S237 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 13U])));
        float _S238 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 14U])));
        float _S239 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 15U])));
        float3 screenH_2 = float3(screen_1, 1.0f);
        float _S240 = dot(float3((as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 4U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 5U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 6U])))), screenH_2);

#line 183
        float _S241 = dot(float3((as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 8U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 9U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 10U])))), screenH_2);

#line 183
        float cov_0;


        if(_S239 > 0.0f)
        {

#line 186
            cov_0 = saturate(_S240 / _S239);

#line 186
        }
        else
        {

#line 186
            cov_0 = 1.0f;

#line 186
        }
        if(_S236 > 0.0f)
        {

#line 187
            cov_0 = cov_0 * saturate(_S241 / _S236);

#line 187
        }
        if(_S237 > 0.0f)
        {

#line 188
            cov_0 = cov_0 * saturate((_S234 - _S240) / _S237);

#line 188
        }
        if(_S238 > 0.0f)
        {

#line 189
            cov_0 = cov_0 * saturate((_S235 - _S241) / _S238);

#line 189
        }
        return cov_0;
    }

#line 190
    float _S242 = gooEvaluateScissorPathRecord_0(entryBase_0, screen_1, kernelContext_1);

#line 195
    return _S242;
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
        return 0.0f;
    }
    uint _S243 = min(kernelContext_2->gooScissorBuffer_0[chainBase_0], 10U);
    if(_S243 == 0U)
    {
        return 1.0f;
    }

#line 232
    float2 _S244 = fragPos_0 * float2((as_type<float>((kernelContext_2->gooScissorBuffer_0[chainBase_0 + 12U]))), (as_type<float>((kernelContext_2->gooScissorBuffer_0[chainBase_0 + 13U])))) + float2((as_type<float>((kernelContext_2->gooScissorBuffer_0[chainBase_0 + 14U]))), (as_type<float>((kernelContext_2->gooScissorBuffer_0[chainBase_0 + 15U]))));

#line 232
    uint index_6 = 0U;

#line 232
    float coverage_0 = 1.0f;


    for(;;)
    {

#line 235
        if(index_6 < _S243)
        {
        }
        else
        {

#line 235
            break;
        }

#line 235
        float _S245 = gooScissorRecordCoverage_0(kernelContext_2->gooScissorBuffer_0[chainBase_0 + 1U + index_6], _S244, kernelContext_2);


        float coverage_1 = coverage_0 * _S245;
        if(coverage_1 <= 0.0f)
        {
            return 0.0f;
        }

#line 235
        index_6 = index_6 + 1U;

#line 235
        coverage_0 = coverage_1;

#line 235
    }

#line 244
    return coverage_0;
}


#line 8 "/work/Goo/Shaders/Vulkan/Source/clip_chain.slang"
float gooClipCoverage_0(KernelContext_0 thread* kernelContext_3)
{

#line 8
    float _S246 = gooScissorChainCoverage_0(kernelContext_3->gooClipDrawOrdinal_0, kernelContext_3->gooFragmentPosition_0.xy, kernelContext_3);

    return _S246;
}


#line 25 "/work/Goo/Shaders/Vulkan/Source/batched_ui.frag.slang"
float4 unpackColor_0(uint packedRgb_0, uint packedAlpha_0, uint alphaIndex_0)
{
    return float4(float(packedRgb_0 & 2047U) / 2047.0f, float((packedRgb_0 >> 11U) & 2047U) / 2047.0f, float((packedRgb_0 >> 22U) & 1023U) / 1023.0f, float((packedAlpha_0 >> (alphaIndex_0 * 10U)) & 1023U) / 1023.0f);
}


#line 35
void shadeSolid_0(float2 point_13, float2 pointDx_2, float2 pointDy_2, KernelContext_0 thread* kernelContext_4)
{
    float4 radii_1 = gooNormalizeRadii_0((float4(kernelContext_4->gooPrimitiveBuffer_0[kernelContext_4->gooPrimitiveRecordOrdinal_0].rect_0) ).zw, float4(kernelContext_4->gooPrimitiveBuffer_0[kernelContext_4->gooPrimitiveRecordOrdinal_0].radii_0) );
    float coverage_2 = gooRoundedRectCoverage_0(point_13, (float4(kernelContext_4->gooPrimitiveBuffer_0[kernelContext_4->gooPrimitiveRecordOrdinal_0].rect_0) ).zw, radii_1, pointDx_2, pointDy_2);

#line 38
    bool _S247;

    if(((float4(kernelContext_4->gooPrimitiveBuffer_0[kernelContext_4->gooPrimitiveRecordOrdinal_0].params_0) ).x) > 0.0f)
    {

#line 40
        _S247 = ((float4(kernelContext_4->gooPrimitiveBuffer_0[kernelContext_4->gooPrimitiveRecordOrdinal_0].params_0) ).y) > 0.0f;

#line 40
    }
    else
    {

#line 40
        _S247 = false;

#line 40
    }

#line 40
    float backgroundCoverage_0;

#line 40
    if(_S247)
    {
        float2 inset_0 = (float4(kernelContext_4->gooPrimitiveBuffer_0[kernelContext_4->gooPrimitiveRecordOrdinal_0].params_0) ).xy;
        float2 innerSize_0 = max((float4(kernelContext_4->gooPrimitiveBuffer_0[kernelContext_4->gooPrimitiveRecordOrdinal_0].rect_0) ).zw - inset_0 * float2(2.0f) , float2(0.0f) );

        if((innerSize_0.x) > 0.0f)
        {

#line 45
            _S247 = (innerSize_0.y) > 0.0f;

#line 45
        }
        else
        {

#line 45
            _S247 = false;

#line 45
        }

#line 45
        if(_S247)
        {

#line 45
            backgroundCoverage_0 = 1.0f - gooRoundedRectCoverage_0(point_13 - inset_0, innerSize_0, gooNormalizeRadii_0(innerSize_0, max(radii_1 - float4(max(inset_0.x, inset_0.y)) , float4(0.0f) )), pointDx_2, pointDy_2);

#line 45
        }
        else
        {

#line 45
            backgroundCoverage_0 = 1.0f;

#line 45
        }

#line 51
        float _S248 = min(1.0f - backgroundCoverage_0, coverage_2);

        float remaining_0 = 1.0f - max(coverage_2 - _S248, 0.0f);
        if(remaining_0 > 0.00000999999974738f)
        {

#line 54
            backgroundCoverage_0 = _S248 / remaining_0;

#line 54
        }
        else
        {

#line 54
            backgroundCoverage_0 = 1.0f;

#line 54
        }

#line 40
    }
    else
    {

#line 40
        backgroundCoverage_0 = coverage_2;

#line 40
    }

#line 56
    kernelContext_4->outColor_0 = unpackColor_0((uint4(kernelContext_4->gooPrimitiveBuffer_0[kernelContext_4->gooPrimitiveRecordOrdinal_0].packedColors_0) ).x, (uint4(kernelContext_4->gooPrimitiveBuffer_0[kernelContext_4->gooPrimitiveRecordOrdinal_0].packedColors_0) ).w, 0U) * float4(backgroundCoverage_0) ;

    return;
}


#line 26 "/work/Goo/Shaders/Vulkan/Source/batched_scissor.slang"
float2 gooScissorScreenPosition_0(uint chainId_1, float2 fragPos_1, KernelContext_0 thread* kernelContext_5)
{
    if(chainId_1 == 0U)
    {
        return fragPos_1;
    }
    uint chainCount_0 = kernelContext_5->gooScissorBuffer_0[0U];
    uint chainBase_1 = kernelContext_5->gooScissorBuffer_0[1U];

#line 33
    bool _S249;
    if(chainCount_0 == 0U)
    {

#line 34
        _S249 = true;

#line 34
    }
    else
    {

#line 34
        _S249 = chainId_1 >= chainCount_0;

#line 34
    }

#line 34
    if(_S249)
    {
        return fragPos_1;
    }
    uint entry_0 = chainBase_1 + chainId_1 * 16U;

#line 45
    return fragPos_1 * float2((as_type<float>((kernelContext_5->gooScissorBuffer_0[entry_0 + 12U]))), (as_type<float>((kernelContext_5->gooScissorBuffer_0[entry_0 + 13U])))) + float2((as_type<float>((kernelContext_5->gooScissorBuffer_0[entry_0 + 14U]))), (as_type<float>((kernelContext_5->gooScissorBuffer_0[entry_0 + 15U]))));
}


#line 3 "/work/Goo/Shaders/Vulkan/Source/clip_chain.slang"
float2 gooClipScreenPosition_0(KernelContext_0 thread* kernelContext_6)
{

#line 3
    float2 _S250 = gooScissorScreenPosition_0(kernelContext_6->gooClipDrawOrdinal_0, kernelContext_6->gooFragmentPosition_0.xy, kernelContext_6);

    return _S250;
}


#line 26 "/work/Goo/Shaders/Vulkan/Source/path_stroke_eval.slang"
float gooStrokeFloat_0(uint device* strokeBuffer_0, uint offset_6)
{

#line 26
    return (as_type<float>((strokeBuffer_0[offset_6])));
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
float gooStrokePrefix_0(uint device* pathBuffer_25, uint device* strokeBuffer_1, uint baseWord_17, const GooStrokeState_0 thread* state_0, uint index_7)
{

#line 30
    uint _S251 = state_0->localMetrics_0;

#line 30
    float _S252;


    if((state_0->localMetrics_0) != 0U)
    {

#line 33
        _S252 = gooPathFloat_0(pathBuffer_25, baseWord_17, _S251 + index_7 * 2U) * state_0->metricScale_0;

#line 33
    }
    else
    {

#line 33
        _S252 = gooStrokeFloat_0(strokeBuffer_1, state_0->metrics_0 + index_7 * 2U);

#line 33
    }

#line 32
    return _S252;
}


#line 1 "/work/Goo/Shaders/Vulkan/Source/path_stroke_math.slang"
float2 strokePoint_0(float2 a_1, float2 b_1, float2 c_0, float t_3)
{
    float2 _S253 = float2(t_3) ;

#line 3
    return mix(mix(a_1, b_1, _S253), mix(b_1, c_0, _S253), _S253);
}


#line 378 "/work/Goo/Shaders/Vulkan/Source/path_stroke_eval.slang"
float gooStrokeMinimumY_0(const GooQuadraticCurve_0 thread* curve_12)
{

#line 378
    float2 _S254 = curve_12->start_0;

    float _S255 = curve_12->start_0.y;

#line 380
    float2 _S256 = curve_12->finish_0;

#line 380
    float _S257 = curve_12->finish_0.y;

#line 380
    float _S258 = min(_S255, _S257);

#line 380
    float2 _S259 = curve_12->control_0;
    float _S260 = curve_12->control_0.y;

#line 381
    float denominator_0 = _S255 - 2.0f * _S260 + _S257;

#line 381
    float result_4;
    if((abs(denominator_0)) > 9.99999968265522539e-21f)
    {
        float t_4 = (_S255 - _S260) / denominator_0;

#line 384
        bool _S261;
        if(t_4 > 0.0f)
        {

#line 385
            _S261 = t_4 < 1.0f;

#line 385
        }
        else
        {

#line 385
            _S261 = false;

#line 385
        }

#line 385
        if(_S261)
        {

#line 385
            result_4 = min(_S258, strokePoint_0(_S254, _S259, _S256, t_4).y);

#line 385
        }
        else
        {

#line 385
            result_4 = _S258;

#line 385
        }

#line 382
    }
    else
    {

#line 382
        result_4 = _S258;

#line 382
    }

#line 387
    return result_4;
}


#line 37
float gooStrokeCurveLength_0(uint device* pathBuffer_26, uint device* strokeBuffer_2, uint baseWord_18, const GooStrokeState_0 thread* state_1, uint index_8)
{

#line 37
    uint _S262 = state_1->localMetrics_0;

#line 37
    float _S263;


    if((state_1->localMetrics_0) != 0U)
    {

#line 40
        _S263 = gooPathFloat_0(pathBuffer_26, baseWord_18, _S262 + index_8 * 2U + 1U) * state_1->metricScale_0;

#line 40
    }
    else
    {

#line 40
        _S263 = gooStrokeFloat_0(strokeBuffer_2, state_1->metrics_0 + index_8 * 2U + 1U);

#line 40
    }

#line 39
    return _S263;
}


#line 28
float2 gooStrokeHost_0(float2 point_14, const GooStrokeState_0 thread* state_2)
{

#line 28
    return float2(dot(state_2->matrix_0.xy, point_14), dot(state_2->matrix_0.zw, point_14));
}


#line 15 "/work/Goo/Shaders/Vulkan/Source/path_stroke_math.slang"
float strokeLengthPrimitive_0(float a_2, float b_2, float c_1, float t_5)
{
    float _S264 = a_2 * t_5;

#line 17
    float x_0 = _S264 + b_2;

    float _S265 = max(a_2 * c_1 - b_2 * b_2, 0.0f);
    float _S266 = 2.0f * a_2;

#line 20
    float value_9 = x_0 * sqrt(max(_S264 * t_5 + 2.0f * b_2 * t_5 + c_1, 0.0f)) / _S266;

#line 20
    float value_10;
    if(_S265 > 1.00000001335143196e-10f)
    {
        float ratio_0 = x_0 / sqrt(_S265);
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
        value_10 = value_9 + _S265 * (value_10 * log(abs(ratio_0) + sqrt(ratio_0 * ratio_0 + 1.0f))) / (_S266 * sqrt(a_2));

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
    float2 _S267 = float2(2.0f) ;

    float2 linear_0 = _S267 * (p1_0 - p0_0);
    float2 quadratic_1 = _S267 * (p0_0 - _S267 * p1_0 + p2_0);
    float _S268 = max(max(abs(linear_0.x), abs(linear_0.y)), max(abs(quadratic_1.x), abs(quadratic_1.y)));

#line 35
    float result_5;

    if(_S268 >= 9.99999968265522539e-21f)
    {

#line 37
        float2 _S269 = float2(_S268) ;

        float2 linear_1 = linear_0 / _S269;
        float2 quadratic_2 = quadratic_1 / _S269;
        float a_3 = dot(quadratic_2, quadratic_2);
        float b_3 = dot(quadratic_2, linear_1);
        float c_2 = dot(linear_1, linear_1);
        if(a_3 < 1.00000001335143196e-10f)
        {

#line 44
            result_5 = sqrt(c_2) * _S268 * t_6;

#line 44
        }
        else
        {

#line 44
            result_5 = max(strokeLengthPrimitive_0(a_3, b_3, c_2, t_6) - strokeLengthPrimitive_0(a_3, b_3, c_2, 0.0f), 0.0f) * _S268;

#line 44
        }

#line 37
    }
    else
    {

#line 37
        result_5 = 0.0f;

#line 37
    }

#line 47
    return result_5;
}

float strokeParameter_0(float2 a_4, float2 b_4, float2 c_3, float distance_3, float total_0)
{

#line 50
    float result_6;


    if(distance_3 > 0.0f)
    {
        if(distance_3 >= total_0)
        {

#line 55
            result_6 = 1.0f;

#line 55
        }
        else
        {



            float2 bend_0 = a_4 - float2(2.0f)  * b_4 + c_3;
            float2 _S270 = c_3 - a_4;

#line 62
            if((dot(bend_0, bend_0)) < (1.00000001335143196e-10f * max(dot(_S270, _S270), 9.99999968265522539e-21f)))
            {

#line 62
                result_6 = distance_3 / total_0;

#line 62
            }
            else
            {

#line 62
                result_6 = 0.0f;

#line 62
                float high_2 = 1.0f;

#line 62
                uint index_9 = 0U;

#line 70
                for(;;)
                {

#line 70
                    if(index_9 < 24U)
                    {
                    }
                    else
                    {

#line 70
                        break;
                    }
                    float middle_1 = (result_6 + high_2) * 0.5f;
                    if((strokeLength_0(a_4, b_4, c_3, middle_1)) < distance_3)
                    {

#line 73
                        result_6 = middle_1;

#line 73
                    }
                    else
                    {

#line 73
                        high_2 = middle_1;

#line 73
                    }

#line 70
                    index_9 = index_9 + 1U;

#line 70
                }

#line 70
                result_6 = (result_6 + high_2) * 0.5f;

#line 62
            }

#line 55
        }

#line 53
    }
    else
    {

#line 53
        result_6 = 0.0f;

#line 53
    }

#line 80
    return result_6;
}


#line 44 "/work/Goo/Shaders/Vulkan/Source/path_stroke_eval.slang"
bool gooStrokeDash_0(uint device* strokeBuffer_3, const GooStrokeState_0 thread* state_3, float distance_4, bool before_0, float thread* previous_0, float thread* next_0, bool thread* previousDot_0, bool thread* nextDot_0)
{

    *previous_0 = 0.0f;
    *next_0 = 0.0f;
    *previousDot_0 = false;
    *nextDot_0 = false;

#line 50
    uint _S271 = state_3->dashCount_0;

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
        float phase_0 = distance_4 + state_3->dashOffset_0;

#line 54
        float _S272 = state_3->dashTotal_0;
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
            phase_2 = _S272;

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
        uint index_10 = 0U;



        for(;;)
        {

#line 60
            bool _S273;

#line 60
            if(index_10 < _S271)
            {

#line 60
                _S273 = !matched_0;

#line 60
            }
            else
            {

#line 60
                _S273 = false;

#line 60
            }

#line 60
            if(_S273)
            {
            }
            else
            {

#line 60
                break;
            }

#line 60
            uint _S274 = state_3->dashes_0;

            float end_0 = cursor_0 + gooStrokeFloat_0(strokeBuffer_3, state_3->dashes_0 + index_10);

#line 62
            bool _S275;
            if(before_0)
            {

#line 63
                if(phase_2 > cursor_0)
                {

#line 63
                    _S275 = phase_2 <= end_0;

#line 63
                }
                else
                {

#line 63
                    _S275 = false;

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
                    _S275 = phase_2 < end_0;

#line 63
                }
                else
                {

#line 63
                    _S275 = false;

#line 63
                }

#line 63
            }

#line 63
            if(_S275)
            {
                *previous_0 = phase_2 - cursor_0;
                *next_0 = end_0 - phase_2;
                bool on_1 = (index_10 & 1U) == 0U;
                if(!on_1)
                {
                    uint _S276 = (index_10 + _S271 - 1U) % _S271;

#line 70
                    *previousDot_0 = (gooStrokeFloat_0(strokeBuffer_3, _S274 + _S276)) == 0.0f;
                    uint _S277 = (index_10 + 1U) % _S271;

#line 71
                    *nextDot_0 = (gooStrokeFloat_0(strokeBuffer_3, _S274 + _S277)) == 0.0f;

#line 68
                }

#line 68
                matched_0 = true;

#line 68
                on_0 = on_1;

#line 63
            }

#line 60
            uint index_11 = index_10 + 1U;

#line 60
            cursor_0 = end_0;

#line 60
            index_10 = index_11;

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

bool gooStrokeDashOn_0(uint device* strokeBuffer_4, const GooStrokeState_0 thread* state_4, float distance_5, bool before_1)
{
    thread float previous_1 = 0.0f;

#line 83
    thread float next_1 = 0.0f;
    thread bool previousDot_1 = false;

#line 84
    thread bool nextDot_1 = false;

#line 84
    bool _S278 = gooStrokeDash_0(strokeBuffer_4, state_4, distance_5, before_1, &previous_1, &next_1, &previousDot_1, &nextDot_1);
    return _S278;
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
    float2 _S279 = float2(1.0f, 0.0f);

#line 10
    float2 result_7;
    if((dot(tangent_5, tangent_5)) >= 9.99999968265522539e-21f)
    {

#line 11
        result_7 = tangent_5 / float2(max(length(tangent_5), 9.99999968265522539e-21f)) ;

#line 11
    }
    else
    {

#line 11
        result_7 = _S279;

#line 11
    }
    return result_7;
}


#line 175 "/work/Goo/Shaders/Vulkan/Source/path_stroke_eval.slang"
struct GooStrokeCurveSetup_0
{
    uint index_12;
    uint first_8;
    uint last_1;
    float prefix_0;
    float total_1;
    float dashStart_0;
    float lowDistance_0;
    float highDistance_0;
    float2 h1_0;
    float2 h2_0;
    float low_2;
    float high_3;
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

bool gooPrepareStrokeCurve_0(uint device* pathBuffer_27, uint device* strokeBuffer_5, const GooPathContext_0 thread* ctx_11, uint index_13, uint totalCurves_0, const GooQuadraticCurve_0 thread* curve_13, const GooStrokeState_0 thread* state_5, GooStrokeCurveSetup_0 thread* setup_0)
{

#line 210
    setup_0->index_12 = index_13;
    setup_0->first_8 = 0U;
    setup_0->last_1 = 0U;
    setup_0->prefix_0 = 0.0f;
    setup_0->total_1 = 0.0f;
    setup_0->dashStart_0 = 0.0f;
    setup_0->lowDistance_0 = 0.0f;
    setup_0->highDistance_0 = 0.0f;
    float2 _S280 = float2(0.0f) ;

#line 218
    setup_0->h1_0 = _S280;
    setup_0->h2_0 = _S280;
    setup_0->low_2 = 0.0f;
    setup_0->high_3 = 1.0f;
    setup_0->hasStartCap_0 = false;
    setup_0->hasEndCap_0 = false;
    setup_0->hasJoin_0 = false;
    setup_0->startCapOffset_0 = _S280;
    float2 _S281 = float2(1.0f, 0.0f);

#line 226
    setup_0->startCapOutward_0 = _S281;
    setup_0->endCapOffset_0 = _S280;
    setup_0->endCapOutward_0 = _S281;
    setup_0->joinBefore_0 = _S281;
    setup_0->joinAfter_0 = _S281;

#line 230
    uint _S282 = ctx_11->baseWord_9;

    uint curveWords_0 = gooPathCurveBase_0(pathBuffer_27, ctx_11->baseWord_9) + index_13 * 8U;
    uint flags_1 = gooPathWord_0(pathBuffer_27, _S282, curveWords_0 + 6U);

#line 233
    bool active_0;
    if((flags_1 & 8U) == 0U)
    {
        uint _S283 = totalCurves_0 - 1U;

#line 236
        uint _S284 = min(gooPathWord_0(pathBuffer_27, _S282, curveWords_0 + 7U), _S283);
        uint _S285 = min(flags_1 >> 4U, _S283);

#line 237
        bool _S286 = state_5->measured_0;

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
            float _S287 = gooStrokePrefix_0(pathBuffer_27, strokeBuffer_5, _S282, state_5, index_13);

#line 239
            float _S288 = gooStrokeCurveLength_0(pathBuffer_27, strokeBuffer_5, _S282, state_5, index_13);

#line 239
            float _S289 = gooStrokePrefix_0(pathBuffer_27, strokeBuffer_5, _S282, state_5, _S284);

#line 239
            float _S290 = gooStrokePrefix_0(pathBuffer_27, strokeBuffer_5, _S282, state_5, _S285);

#line 239
            float _S291 = gooStrokeCurveLength_0(pathBuffer_27, strokeBuffer_5, _S282, state_5, _S285);

#line 245
            float _S292 = _S290 + _S291;

#line 245
            contourStart_0 = _S289;

#line 245
            prefix_1 = _S287;

#line 245
            total_2 = _S288;

#line 245
            contourEnd_0 = _S292;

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
        float _S293 = state_5->trimStart_0;

#line 247
        float _S294 = max(contourStart_0, state_5->trimStart_0);
        float _S295 = max(state_5->trimStart_0 - prefix_1, 0.0f);

#line 248
        float _S296 = state_5->trimEnd_0;
        float _S297 = min(state_5->trimEnd_0 - prefix_1, total_2);
        if(_S297 < _S295)
        {

#line 250
            active_0 = true;

#line 250
        }
        else
        {

#line 250
            if(_S297 == _S295)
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
                active_0 = _S293 <= contourStart_0;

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
                active_0 = _S296 >= contourEnd_0;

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
                uint local_0 = gooPathWord_0(pathBuffer_27, _S282, 7U) + 1U;

#line 255
                active_0 = (gooPathFloat_0(pathBuffer_27, _S282, local_0 + _S284 * 2U)) != (gooPathFloat_0(pathBuffer_27, _S282, local_0 + (_S285 + 1U) * 2U));

#line 253
            }

#line 253
            float2 _S298 = curve_13->start_0;

#line 253
            float2 _S299 = gooStrokeHost_0(curve_13->control_0 - curve_13->start_0, state_5);

#line 253
            float2 _S300 = gooStrokeHost_0(curve_13->finish_0 - _S298, state_5);

#line 253
            float low_3;

#line 261
            if(_S286)
            {

#line 261
                low_3 = strokeParameter_0(_S280, _S299, _S300, _S295, total_2);

#line 261
            }
            else
            {

#line 261
                low_3 = 0.0f;

#line 261
            }

#line 261
            float high_4;
            if(_S286)
            {

#line 262
                high_4 = strokeParameter_0(_S280, _S299, _S300, _S297, total_2);

#line 262
            }
            else
            {

#line 262
                high_4 = 1.0f;

#line 262
            }
            float lowAlong_0 = prefix_1 + _S295 - _S294;
            float highAlong_0 = prefix_1 + _S297 - _S294;

#line 264
            bool _S301 = gooStrokeDashOn_0(strokeBuffer_5, state_5, lowAlong_0, false);

#line 264
            bool _S302 = gooStrokeDashOn_0(strokeBuffer_5, state_5, highAlong_0, true);


            if(_S295 > 0.0f)
            {

#line 267
                startCap_0 = true;

#line 267
            }
            else
            {

#line 267
                if(index_13 == _S284)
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
                if(_S286)
                {

#line 268
                    startCap_0 = _S293 == prefix_1;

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
                        startCap_0 = index_13 == _S284;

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
                if(_S301)
                {

#line 269
                    bool _S303 = gooStrokeDashOn_0(strokeBuffer_5, state_5, lowAlong_0, true);

#line 269
                    startCap_0 = !_S303;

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
            if(_S297 < total_2)
            {

#line 270
                endCap_0 = true;

#line 270
            }
            else
            {

#line 270
                if(index_13 == _S285)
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
                if(_S286)
                {

#line 271
                    endCap_0 = _S296 == (prefix_1 + total_2);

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
                        endCap_0 = index_13 == _S285;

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
                if(_S302)
                {

#line 272
                    bool _S304 = gooStrokeDashOn_0(strokeBuffer_5, state_5, highAlong_0, false);

#line 272
                    endCap_0 = !_S304;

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
            bool closing_0 = index_13 == _S285;
            if(high_4 == 1.0f)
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
                if(!_S286)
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
                    active_0 = !(_S296 <= (prefix_1 + total_2));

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
                active_0 = _S302;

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
                bool _S305 = gooStrokeDashOn_0(strokeBuffer_5, state_5, contourStart_0, false);

#line 276
                hasJoin_1 = _S305;

#line 276
            }
            else
            {

#line 276
                hasJoin_1 = false;

#line 276
            }
            setup_0->first_8 = _S284;
            setup_0->last_1 = _S285;
            setup_0->prefix_0 = prefix_1;
            setup_0->total_1 = total_2;
            setup_0->dashStart_0 = _S294;
            setup_0->lowDistance_0 = _S295;
            setup_0->highDistance_0 = _S297;
            setup_0->h1_0 = _S299;
            setup_0->h2_0 = _S300;
            setup_0->low_2 = low_3;
            setup_0->high_3 = high_4;
            if(startCap_0)
            {

#line 288
                active_0 = _S301;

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
                active_0 = _S302;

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
                setup_0->startCapOffset_0 = strokePoint_0(_S280, _S299, _S300, low_3);
                setup_0->startCapOutward_0 = - strokeTangent_0(_S280, _S299, _S300, low_3);

#line 291
            }

#line 296
            if(setup_0->hasEndCap_0)
            {
                setup_0->endCapOffset_0 = strokePoint_0(_S280, _S299, _S300, high_4);
                setup_0->endCapOutward_0 = strokeTangent_0(_S280, _S299, _S300, high_4);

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
                    nextIndex_0 = _S284;

#line 303
                }
                else
                {

#line 303
                    nextIndex_0 = index_13 + 1U;

#line 303
                }

#line 303
                GooQuadraticCurve_0 _S306 = gooCurveAt_0(pathBuffer_27, ctx_11, nextIndex_0);

                setup_0->joinBefore_0 = strokeTangent_0(_S280, _S299, _S300, 1.0f);

#line 305
                float2 _S307 = gooStrokeHost_0(_S306.control_0 - _S306.start_0, state_5);

#line 305
                float2 _S308 = gooStrokeHost_0(_S306.finish_0 - _S306.start_0, state_5);
                setup_0->joinAfter_0 = strokeTangent_0(_S280, _S307, _S308, 0.0f);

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
    float4 first_9;
    float4 second_7;
    uint count_4;
    uint normalMask_0;
};


#line 107
void gooStrokeCandidatePush_0(GooStrokeCandidates_0 thread* set_0, float value_11, bool markNormal_0)
{
    uint slot_7 = set_0->count_4;

    float _S309 = set_0->first_9.x;
    float _S310 = set_0->first_9.y;

#line 112
    float _S311;
    if((set_0->count_4) == 2U)
    {

#line 113
        _S311 = value_11;

#line 113
    }
    else
    {

#line 113
        _S311 = set_0->first_9.z;

#line 113
    }

#line 113
    float _S312;
    if(slot_7 == 3U)
    {

#line 114
        _S312 = value_11;

#line 114
    }
    else
    {

#line 114
        _S312 = set_0->first_9.w;

#line 114
    }

#line 110
    set_0->first_9 = float4(_S309, _S310, _S311, _S312);

#line 116
    if(slot_7 == 4U)
    {

#line 116
        _S311 = value_11;

#line 116
    }
    else
    {

#line 116
        _S311 = set_0->second_7.x;

#line 116
    }
    if(slot_7 == 5U)
    {

#line 117
        _S312 = value_11;

#line 117
    }
    else
    {

#line 117
        _S312 = set_0->second_7.y;

#line 117
    }

#line 117
    float _S313;
    if(slot_7 == 6U)
    {

#line 118
        _S313 = value_11;

#line 118
    }
    else
    {

#line 118
        _S313 = set_0->second_7.z;

#line 118
    }

#line 115
    set_0->second_7 = float4(_S311, _S312, _S313, set_0->second_7.w);

#line 115
    bool _S314;

#line 120
    if(markNormal_0)
    {

#line 120
        _S314 = slot_7 < 7U;

#line 120
    }
    else
    {

#line 120
        _S314 = false;

#line 120
    }

#line 120
    if(_S314)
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
void gooStrokePartitionSet_0(float4 thread* partitions_0, uint index_14, float value_12)
{

#line 131
    float _S315;


    if(index_14 == 0U)
    {

#line 134
        _S315 = value_12;

#line 134
    }
    else
    {

#line 134
        _S315 = (*partitions_0).x;

#line 134
    }

#line 134
    float _S316;
    if(index_14 == 1U)
    {

#line 135
        _S316 = value_12;

#line 135
    }
    else
    {

#line 135
        _S316 = (*partitions_0).y;

#line 135
    }

#line 135
    float _S317;
    if(index_14 == 2U)
    {

#line 136
        _S317 = value_12;

#line 136
    }
    else
    {

#line 136
        _S317 = (*partitions_0).z;

#line 136
    }

#line 136
    float _S318;
    if(index_14 >= 3U)
    {

#line 137
        _S318 = value_12;

#line 137
    }
    else
    {

#line 137
        _S318 = (*partitions_0).w;

#line 137
    }

#line 133
    *partitions_0 = float4(_S315, _S316, _S317, _S318);

#line 138
    return;
}


#line 124
float gooStrokePartitionGet_0(float4 partitions_1, uint index_15)
{

#line 124
    float _S319;


    if(index_15 < 2U)
    {

#line 127
        if(index_15 == 0U)
        {

#line 127
            _S319 = partitions_1.x;

#line 127
        }
        else
        {

#line 127
            _S319 = partitions_1.y;

#line 127
        }

#line 127
    }
    else
    {

#line 128
        if(index_15 == 2U)
        {

#line 128
            _S319 = partitions_1.z;

#line 128
        }
        else
        {

#line 128
            _S319 = partitions_1.w;

#line 128
        }

#line 127
    }

#line 126
    return _S319;
}


#line 83
float strokePolynomial_0(float4 coefficients_0, float t_8)
{
    return ((coefficients_0.x * t_8 + coefficients_0.y) * t_8 + coefficients_0.z) * t_8 + coefficients_0.w;
}


#line 140
GooStrokeCandidates_0 strokeParameters_0(float2 a_6, float2 h1_1, float2 h2_1, float low_4, float high_5)
{
    thread GooStrokeCandidates_0 set_1;
    (&set_1)->first_9 = float4(low_4, high_5, 0.0f, 0.0f);
    (&set_1)->second_7 = float4(0.0f, 0.0f, 0.0f, 0.0f);
    (&set_1)->count_4 = 2U;
    (&set_1)->normalMask_0 = 0U;
    float _S320 = max(max(abs(h1_1.x), abs(h1_1.y)), max(abs(h2_1.x), abs(h2_1.y)));
    if(_S320 >= 9.99999968265522539e-21f)
    {

#line 148
        float2 _S321 = float2(max(max(abs(a_6.x), abs(a_6.y)), _S320)) ;


        float2 _S322 = a_6 / _S321;
        float2 _S323 = float2(2.0f)  * h1_1;

#line 152
        float2 linear_2 = _S323 / _S321;
        float2 quadratic_3 = (h2_1 - _S323) / _S321;
        float _S324 = 2.0f * dot(quadratic_3, quadratic_3);

#line 154
        float _S325 = 3.0f * dot(linear_2, quadratic_3);
        float _S326 = dot(linear_2, linear_2) + 2.0f * dot(_S322, quadratic_3);

#line 155
        float _S327 = dot(_S322, linear_2);
        float4 coefficients_1 = float4(_S324, _S325, _S326, _S327) / float4(max(max(max(abs(_S324), abs(_S325)), max(abs(_S326), abs(_S327))), 1.00000000317107685e-30f)) ;

        float _S328 = coefficients_1.x;

#line 158
        float second_8;

#line 158
        bool _S329;

#line 158
        if((abs(_S328)) < 1.00000001168609742e-07f)
        {
            float _S330 = coefficients_1.y;

#line 160
            if((abs(_S330)) < 1.00000001168609742e-07f)
            {
                float _S331 = coefficients_1.z;

#line 162
                if((abs(_S331)) > 9.99999968265522539e-21f)
                {
                    float root_10 = - coefficients_1.w / _S331;
                    if(root_10 >= low_4)
                    {

#line 165
                        _S329 = root_10 <= high_5;

#line 165
                    }
                    else
                    {

#line 165
                        _S329 = false;

#line 165
                    }

#line 165
                    if(_S329)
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
                float _S332 = coefficients_1.z;

#line 170
                float _S333 = coefficients_1.w;

#line 170
                float discriminant_1 = _S332 * _S332 - 4.0f * _S330 * _S333;
                if(discriminant_1 >= 0.0f)
                {
                    float root_11 = sqrt(discriminant_1);
                    if(_S332 < 0.0f)
                    {

#line 174
                        second_8 = - root_11;

#line 174
                    }
                    else
                    {

#line 174
                        second_8 = root_11;

#line 174
                    }

#line 174
                    float q_2 = -0.5f * (_S332 + second_8);
                    float first_10 = q_2 / _S330;
                    if(q_2 == 0.0f)
                    {

#line 176
                        second_8 = 0.0f;

#line 176
                    }
                    else
                    {

#line 176
                        second_8 = _S333 / q_2;

#line 176
                    }
                    if(first_10 >= low_4)
                    {

#line 177
                        _S329 = first_10 <= high_5;

#line 177
                    }
                    else
                    {

#line 177
                        _S329 = false;

#line 177
                    }

#line 177
                    if(_S329)
                    {

#line 177
                        gooStrokeCandidatePush_0(&set_1, first_10, true);

#line 177
                    }
                    if(second_8 >= low_4)
                    {

#line 178
                        _S329 = second_8 <= high_5;

#line 178
                    }
                    else
                    {

#line 178
                        _S329 = false;

#line 178
                    }

#line 178
                    if(_S329)
                    {

#line 178
                        gooStrokeCandidatePush_0(&set_1, second_8, true);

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
            thread float4 partitions_2 = float4(low_4, 0.0f, 0.0f, 0.0f);

            float _S334 = coefficients_1.y;

#line 186
            float _S335 = 3.0f * _S328;

#line 186
            float _S336 = coefficients_1.z;

#line 186
            float discriminant_2 = _S334 * _S334 - _S335 * _S336;

#line 186
            uint count_5;
            if(discriminant_2 >= 0.0f)
            {
                float root_12 = sqrt(discriminant_2);
                float _S337 = - _S334;

#line 190
                if(_S334 < 0.0f)
                {

#line 190
                    second_8 = - root_12;

#line 190
                }
                else
                {

#line 190
                    second_8 = root_12;

#line 190
                }

#line 190
                float q_3 = _S337 - second_8;
                float farRoot_1 = q_3 / _S335;
                if(q_3 == 0.0f)
                {

#line 192
                    second_8 = 0.0f;

#line 192
                }
                else
                {

#line 192
                    second_8 = _S336 / q_3;

#line 192
                }
                float _S338 = min(farRoot_1, second_8);
                float _S339 = max(farRoot_1, second_8);
                if(_S338 > low_4)
                {

#line 195
                    _S329 = _S338 < high_5;

#line 195
                }
                else
                {

#line 195
                    _S329 = false;

#line 195
                }

#line 195
                if(_S329)
                {
                    gooStrokePartitionSet_0(&partitions_2, 1U, _S338);

                    gooStrokeCandidatePush_0(&set_1, _S338, false);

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
                if(_S339 > low_4)
                {

#line 201
                    _S329 = _S339 < high_5;

#line 201
                }
                else
                {

#line 201
                    _S329 = false;

#line 201
                }

#line 201
                if(_S329)
                {
                    gooStrokePartitionSet_0(&partitions_2, count_5, _S339);
                    uint count_6 = count_5 + 1U;
                    gooStrokeCandidatePush_0(&set_1, _S339, false);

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
            gooStrokePartitionSet_0(&partitions_2, count_5, high_5);
            uint count_7 = count_5 + 1U;

#line 209
            uint index_16 = 1U;
            for(;;)
            {

#line 210
                if(index_16 < count_7)
                {
                }
                else
                {

#line 210
                    break;
                }
                float left_0 = gooStrokePartitionGet_0(partitions_2, index_16 - 1U);
                float right_0 = gooStrokePartitionGet_0(partitions_2, index_16);
                float _S340 = strokePolynomial_0(coefficients_1, left_0);

#line 214
                if(!((_S340 * strokePolynomial_0(coefficients_1, right_0)) > 0.0f))
                {

#line 214
                    second_8 = left_0;

#line 214
                    float right_1 = right_0;

#line 214
                    float leftValue_0 = _S340;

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
                        float middle_2 = (second_8 + right_1) * 0.5f;
                        float _S341 = strokePolynomial_0(coefficients_1, middle_2);

#line 220
                        if((leftValue_0 * _S341) <= 0.0f)
                        {

#line 220
                            right_1 = middle_2;

#line 220
                        }
                        else
                        {

#line 220
                            second_8 = middle_2;

#line 220
                            leftValue_0 = _S341;

#line 220
                        }

#line 217
                        step_0 = step_0 + 1U;

#line 217
                    }

#line 223
                    gooStrokeCandidatePush_0(&set_1, (second_8 + right_1) * 0.5f, true);

#line 214
                }

#line 210
                index_16 = index_16 + 1U;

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
float gooStrokeCandidateGet_0(const GooStrokeCandidates_0 thread* set_2, uint index_17)
{

#line 96
    float lowHalf_0;


    if(index_17 < 2U)
    {

#line 99
        if(index_17 == 0U)
        {

#line 99
            lowHalf_0 = set_2->first_9.x;

#line 99
        }
        else
        {

#line 99
            lowHalf_0 = set_2->first_9.y;

#line 99
        }

#line 99
    }
    else
    {

#line 100
        if(index_17 == 2U)
        {

#line 100
            lowHalf_0 = set_2->first_9.z;

#line 100
        }
        else
        {

#line 100
            lowHalf_0 = set_2->first_9.w;

#line 100
        }

#line 99
    }

#line 99
    float highHalf_0;


    if(index_17 < 6U)
    {

#line 102
        if(index_17 == 4U)
        {

#line 102
            highHalf_0 = set_2->second_7.x;

#line 102
        }
        else
        {

#line 102
            highHalf_0 = set_2->second_7.y;

#line 102
        }

#line 102
    }
    else
    {

#line 102
        highHalf_0 = set_2->second_7.z;

#line 102
    }

    if(index_17 < 4U)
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
        uint _S342 = state_6->cap_0;

        if((state_6->cap_0) == 1U)
        {

#line 94
            hit_0 = (dot(center_0, center_0)) <= (state_6->halfWidth_0 * state_6->halfWidth_0);

#line 94
        }
        else
        {



            if(_S342 == 2U)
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
        uint _S343 = state_7->cap_0;

        if((state_7->cap_0) == 1U)
        {

#line 94
            hit_1 = (dot(center_1, center_1)) <= (state_7->halfWidth_0 * state_7->halfWidth_0);

#line 94
        }
        else
        {



            if(_S343 == 2U)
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
bool gooStrokeDashCap_0(float2 a_8, float2 h1_2, float2 h2_2, float distance_6, float total_3, bool start_2, bool dotCap_0, float lowDistance_1, float highDistance_1, const GooStrokeState_0 thread* state_8)
{

#line 161
    bool hit_2;


    if(distance_6 >= lowDistance_1)
    {

#line 164
        hit_2 = distance_6 <= highDistance_1;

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
        float2 _S344 = float2(0.0f) ;

#line 166
        float t_9 = strokeParameter_0(_S344, h1_2, h2_2, distance_6, total_3);
        float2 point_15 = a_8 + strokePoint_0(_S344, h1_2, h2_2, t_9);
        float2 tangent_6 = strokeTangent_0(_S344, h1_2, h2_2, t_9);

#line 168
        float2 _S345;
        if(start_2)
        {

#line 169
            _S345 = - tangent_6;

#line 169
        }
        else
        {

#line 169
            _S345 = tangent_6;

#line 169
        }

#line 169
        bool _S346 = gooStrokeCap_1(point_15, _S345, state_8);
        if(!_S346)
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
                _S345 = tangent_6;

#line 170
            }
            else
            {

#line 170
                _S345 = - tangent_6;

#line 170
            }

#line 170
            bool _S347 = gooStrokeCap_1(point_15, _S345, state_8);

#line 170
            hit_2 = _S347;

#line 170
        }
        else
        {

#line 170
            hit_2 = _S346;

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

    float2 _S348 = b_7 - a_9;

#line 110
    bool hit_3;

#line 110
    if((abs(gooStrokeCross_0(_S348, c_5 - a_9))) >= 9.99999968265522539e-21f)
    {
        float ab_0 = gooStrokeCross_0(_S348, - a_9);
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
        uint _S349 = state_9->join_0;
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
            float _S350 = state_9->halfWidth_0;

#line 134
            float2 _S351 = float2(state_9->halfWidth_0) ;

#line 141
            float2 p0_1 = center_2 + n0_0 * _S351;
            float2 p1_1 = center_2 + n1_0 * _S351;
            float denominator_1 = 1.0f + dot(n0_0, n1_0);

            if(_S349 == 0U)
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
                float2 miter_0 = (n0_0 + n1_0) * _S351 / float2(denominator_1) ;
                if((length(miter_0)) <= (_S350 * state_9->miterLimit_0))
                {
                    float2 _S352 = center_2 + miter_0;

#line 150
                    if(gooStrokeTriangle_0(center_2, p0_1, _S352))
                    {

#line 150
                        mitered_0 = true;

#line 150
                    }
                    else
                    {

#line 150
                        mitered_0 = gooStrokeTriangle_0(center_2, _S352, p1_1);

#line 150
                    }

#line 150
                    bool _S353 = mitered_0;

#line 150
                    mitered_0 = true;

#line 150
                    hit_4 = _S353;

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
    bool _S354;

#line 316
    float2 _S355 = setup_1->h1_0;

#line 316
    float2 _S356 = setup_1->h2_0;


    GooStrokeCandidates_0 _S357 = strokeParameters_0(a_10, setup_1->h1_0, setup_1->h2_0, setup_1->low_2, setup_1->high_3);

#line 319
    bool hit_5 = false;

#line 319
    uint slot_8 = 0U;
    for(;;)
    {

#line 320
        if(slot_8 < (_S357.count_4))
        {

#line 320
            _S354 = !hit_5;

#line 320
        }
        else
        {

#line 320
            _S354 = false;

#line 320
        }

#line 320
        if(_S354)
        {
        }
        else
        {

#line 320
            break;
        }

#line 320
        thread GooStrokeCandidates_0 _S358 = _S357;

#line 320
        float _S359 = gooStrokeCandidateGet_0(&_S358, slot_8);


        float2 _S360 = float2(0.0f) ;

#line 323
        float2 position_0 = a_10 + strokePoint_0(_S360, _S355, _S356, _S359);

#line 323
        bool normalHit_0;

        if(((_S357.normalMask_0) & (1U << slot_8)) != 0U)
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



            float distance_7 = strokeLength_0(_S360, _S355, _S356, _S359);
            float along_2 = setup_1->prefix_0 + distance_7 - setup_1->dashStart_0;
            thread float previous_2 = 0.0f;

#line 334
            thread float next_2 = 0.0f;
            thread bool previousDot_2 = false;

#line 335
            thread bool nextDot_2 = false;

#line 335
            bool _S361 = gooStrokeDash_0(strokeBuffer_6, state_10, along_2, false, &previous_2, &next_2, &previousDot_2, &nextDot_2);

#line 335
            bool _S362;

            if(_S361)
            {

#line 337
                _S362 = normalHit_0;

#line 337
            }
            else
            {

#line 337
                _S362 = false;

#line 337
            }

#line 337
            bool hit_6;

#line 337
            if(_S362)
            {

#line 337
                hit_6 = true;

#line 337
            }
            else
            {

                bool _S363 = !_S361;

#line 341
                bool _S364;

#line 341
                if(_S363)
                {

#line 341
                    _S364 = (state_10->cap_0) != 0U;

#line 341
                }
                else
                {

#line 341
                    _S364 = false;

#line 341
                }

#line 341
                bool _S365;

#line 341
                if(_S364)
                {

#line 341
                    _S365 = true;

#line 341
                }
                else
                {

#line 341
                    _S365 = (state_10->cap_0) == 2U;

#line 341
                }

#line 341
                if(_S365)
                {
                    float endDistance_0 = distance_7 - previous_2;
                    float startDistance_0 = distance_7 + next_2;

#line 344
                    bool _S366;
                    if(endDistance_0 > 0.0f)
                    {

#line 345
                        _S366 = true;

#line 345
                    }
                    else
                    {

#line 345
                        _S366 = (setup_1->index_12) == (setup_1->first_8);

#line 345
                    }

#line 345
                    bool _S367;
                    if(_S366)
                    {

#line 346
                        bool _S368 = gooStrokeDashCap_0(a_10, _S355, _S356, endDistance_0, setup_1->total_1, _S361, previousDot_2, setup_1->lowDistance_0, setup_1->highDistance_0, state_10);

#line 346
                        _S367 = _S368;

#line 346
                    }
                    else
                    {

#line 346
                        _S367 = false;

#line 346
                    }

#line 345
                    if(_S367)
                    {

#line 345
                        hit_6 = true;

#line 345
                    }
                    else
                    {

#line 345
                        float _S369 = setup_1->total_1;

#line 345
                        bool _S370;

#line 351
                        if(startDistance_0 < (setup_1->total_1))
                        {

#line 351
                            _S370 = true;

#line 351
                        }
                        else
                        {

#line 351
                            _S370 = (setup_1->index_12) == (setup_1->last_1);

#line 351
                        }

#line 351
                        bool _S371;
                        if(_S370)
                        {

#line 352
                            bool _S372 = gooStrokeDashCap_0(a_10, _S355, _S356, startDistance_0, _S369, _S363, nextDot_2, setup_1->lowDistance_0, setup_1->highDistance_0, state_10);

#line 352
                            _S371 = _S372;

#line 352
                        }
                        else
                        {

#line 352
                            _S371 = false;

#line 352
                        }

#line 351
                        if(_S371)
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
            bool _S373 = gooStrokeCap_0(a_10 + setup_1->startCapOffset_0, setup_1->startCapOutward_0, state_10);

#line 362
            _S354 = _S373;

#line 362
        }
        else
        {

#line 362
            _S354 = false;

#line 362
        }

#line 362
        if(_S354)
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
                bool _S374 = gooStrokeCap_0(a_10 + setup_1->endCapOffset_0, setup_1->endCapOutward_0, state_10);

#line 366
                _S354 = _S374;

#line 366
            }
            else
            {

#line 366
                _S354 = false;

#line 366
            }

#line 366
            if(_S354)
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
                    bool _S375 = gooStrokeJoin_0(a_10 + _S356, setup_1->joinBefore_0, setup_1->joinAfter_0, state_10);

#line 370
                    hit_5 = _S375;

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
float gooEvaluatePathStroke_0(uint device* pathBuffer_28, uint device* strokeBuffer_7, uint baseWord_19, uint strokeOffset_0, uint fillRule_4, float2 pathPos_1, float2 stepX_0, float2 stepY_0, float2 sampleWindow_0)
{

#line 411
    bool _S376;


    if(gooValidPathHeader_0(pathBuffer_28, baseWord_19, fillRule_4))
    {

#line 414
        _S376 = strokeOffset_0 != 0U;

#line 414
    }
    else
    {

#line 414
        _S376 = false;

#line 414
    }

#line 414
    uint coverage_3;

#line 414
    if(_S376)
    {
        thread GooPathContext_0 ctx_12;
        (&ctx_12)->baseWord_9 = baseWord_19;
        (&ctx_12)->fillRule_1 = fillRule_4;
        (&ctx_12)->origin_0 = float2(0.0f) ;
        (&ctx_12)->extent_2 = float2(gooPathFloat_0(pathBuffer_28, baseWord_19, 10U), gooPathFloat_0(pathBuffer_28, baseWord_19, 11U)) - float2(gooPathFloat_0(pathBuffer_28, baseWord_19, 8U), gooPathFloat_0(pathBuffer_28, baseWord_19, 9U));

        uint style_0 = strokeOffset_0 - 1U;
        uint request_0 = strokeBuffer_7[style_0];
        thread GooStrokeState_0 state_11;
        (&state_11)->matrix_0 = float4(gooStrokeFloat_0(strokeBuffer_7, request_0 + 4U), gooStrokeFloat_0(strokeBuffer_7, request_0 + 5U), gooStrokeFloat_0(strokeBuffer_7, request_0 + 6U), gooStrokeFloat_0(strokeBuffer_7, request_0 + 7U));

        (&state_11)->metrics_0 = strokeBuffer_7[request_0 + 2U];
        (&state_11)->localMetrics_0 = 0U;
        (&state_11)->metricScale_0 = gooStrokeFloat_0(strokeBuffer_7, request_0 + 3U);
        (&state_11)->dashes_0 = strokeBuffer_7[style_0 + 1U];
        uint _S377 = strokeBuffer_7[style_0 + 2U];

#line 431
        (&state_11)->dashCount_0 = _S377;
        (&state_11)->cap_0 = strokeBuffer_7[style_0 + 3U];
        (&state_11)->halfWidth_0 = gooStrokeFloat_0(strokeBuffer_7, style_0 + 4U) * 0.5f;
        (&state_11)->miterLimit_0 = gooStrokeFloat_0(strokeBuffer_7, style_0 + 5U);
        (&state_11)->trimStart_0 = gooStrokeFloat_0(strokeBuffer_7, style_0 + 6U);
        (&state_11)->trimEnd_0 = gooStrokeFloat_0(strokeBuffer_7, style_0 + 7U);
        if(_S377 != 0U)
        {

#line 437
            _S376 = true;

#line 437
        }
        else
        {

#line 437
            _S376 = ((&state_11)->trimStart_0) != 0.0f;

#line 437
        }

#line 437
        if(_S376)
        {

#line 437
            _S376 = true;

#line 437
        }
        else
        {

#line 437
            _S376 = ((&state_11)->trimEnd_0) != 1.0f;

#line 437
        }

#line 437
        (&state_11)->measured_0 = _S376;
        uint totalCurves_1 = gooPathCurveCount_0(pathBuffer_28, baseWord_19);
        if(_S376)
        {
            if(((&state_11)->metricScale_0) > 0.0f)
            {
                uint local_1 = gooPathWord_0(pathBuffer_28, baseWord_19, 7U);
                (&state_11)->localMetrics_0 = local_1 + 1U;
                (&state_11)->metricScale_0 = (&state_11)->metricScale_0 * gooPathFloat_0(pathBuffer_28, baseWord_19, local_1);

#line 441
            }

#line 441
            thread GooStrokeState_0 _S378 = state_11;

#line 441
            float _S379 = gooStrokePrefix_0(pathBuffer_28, strokeBuffer_7, baseWord_19, &_S378, totalCurves_1);

#line 448
            (&state_11)->trimStart_0 = (&state_11)->trimStart_0 * _S379;
            (&state_11)->trimEnd_0 = (&state_11)->trimEnd_0 * _S379;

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
        float _S380 = pathPos_1.y;

#line 455
        float _S381 = abs(sampleWindow_0.y);

#line 455
        float _S382 = _S380 - _S381;

#line 455
        thread GooPathContext_0 _S383 = ctx_12;

#line 455
        uint _S384 = gooBandIndexAt_0(pathBuffer_28, &_S383, _S382, false, 0.0f);
        float _S385 = _S380 + _S381;

#line 456
        thread GooPathContext_0 _S386 = ctx_12;

#line 456
        uint _S387 = gooBandIndexAt_0(pathBuffer_28, &_S386, _S385, false, 0.0f);

#line 456
        uint bandIndex_0 = _S384;

#line 456
        uint coverage_4 = 0U;
        for(;;)
        {

#line 457
            if(bandIndex_0 <= _S387)
            {

#line 457
                _S376 = coverage_4 != 255U;

#line 457
            }
            else
            {

#line 457
                _S376 = false;

#line 457
            }

#line 457
            if(_S376)
            {
            }
            else
            {

#line 457
                break;
            }
            uint _S388 = gooPathBandBase_0(pathBuffer_28, baseWord_19, false) + bandIndex_0 * 8U;

#line 459
            thread GooPathContext_0 _S389 = ctx_12;

#line 459
            GooAnalyticBand_0 _S390 = gooReadBand_0(pathBuffer_28, &_S389, _S388);

#line 459
            bool _S391;

            if((_S390.maximum_0) < _S382)
            {

#line 461
                _S391 = true;

#line 461
            }
            else
            {

#line 461
                _S391 = (_S390.minimum_0) > _S385;

#line 461
            }

#line 460
            if(!_S391)
            {

#line 460
                uint candidate_0 = 0U;

#line 460
                uint coverage_5 = coverage_4;


                for(;;)
                {

#line 463
                    bool _S392;

#line 463
                    if(candidate_0 < (_S390.forwardCount_0))
                    {

#line 463
                        _S392 = coverage_5 != 255U;

#line 463
                    }
                    else
                    {

#line 463
                        _S392 = false;

#line 463
                    }

#line 463
                    if(_S392)
                    {
                    }
                    else
                    {

#line 463
                        break;
                    }
                    uint index_18 = gooPathWord_0(pathBuffer_28, baseWord_19, gooPathIndexBase_0(pathBuffer_28, baseWord_19, false) + _S390.forwardStart_0 + candidate_0);
                    if(index_18 < totalCurves_1)
                    {

#line 466
                        thread GooPathContext_0 _S393 = ctx_12;

#line 466
                        GooQuadraticCurve_0 _S394 = gooCurveAt_0(pathBuffer_28, &_S393, index_18);

#line 466
                        bool duplicateBand_0;



                        if(bandIndex_0 > _S384)
                        {

#line 470
                            thread GooQuadraticCurve_0 _S395 = _S394;

#line 470
                            float _S396 = gooStrokeMinimumY_0(&_S395);

#line 470
                            uint _S397 = gooPathBandBase_0(pathBuffer_28, baseWord_19, false) + (bandIndex_0 - 1U) * 8U;

#line 470
                            thread GooPathContext_0 _S398 = ctx_12;

#line 470
                            GooAnalyticBand_0 _S399 = gooReadBand_0(pathBuffer_28, &_S398, _S397);

#line 470
                            duplicateBand_0 = _S396 <= (_S399.maximum_0);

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
                            float _S400 = _S394.start_0.x;

#line 473
                            float _S401 = _S394.control_0.x;

#line 473
                            float _S402 = _S394.finish_0.x;
                            float _S403 = max(max(_S400, _S401), _S402);
                            float _S404 = pathPos_1.x;

#line 475
                            float _S405 = abs(sampleWindow_0.x);

#line 475
                            bool _S406;
                            if(_S404 < (min(min(_S400, _S401), _S402) - _S405))
                            {

#line 476
                                _S406 = true;

#line 476
                            }
                            else
                            {

#line 476
                                _S406 = _S404 > (_S403 + _S405);

#line 476
                            }

#line 475
                            if(!_S406)
                            {

#line 475
                                thread GooPathContext_0 _S407 = ctx_12;

#line 475
                                thread GooQuadraticCurve_0 _S408 = _S394;

#line 475
                                thread GooStrokeState_0 _S409 = state_11;


                                thread GooStrokeCurveSetup_0 setup_2;

#line 478
                                bool _S410 = gooPrepareStrokeCurve_0(pathBuffer_28, strokeBuffer_7, &_S407, index_18, totalCurves_1, &_S408, &_S409, &setup_2);
                                if(_S410)
                                {

#line 479
                                    uint sample_1 = 0U;

#line 479
                                    coverage_3 = coverage_5;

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
                                        if((coverage_3 & bit_0) == 0U)
                                        {

                                            float _S411 = gooStrokeSampleOffsets_0[sample_1].x;

#line 487
                                            float _S412 = gooStrokeSampleOffsets_0[sample_1].y;

                                            float2 _S413 = float2(_S400 - (_S404 + stepX_0.x * _S411 + stepY_0.x * _S412), _S394.start_0.y - (_S380 + stepX_0.y * _S411 + stepY_0.y * _S412));

#line 489
                                            thread GooStrokeState_0 _S414 = state_11;

#line 489
                                            float2 _S415 = gooStrokeHost_0(_S413, &_S414);

#line 489
                                            thread GooStrokeCurveSetup_0 _S416 = setup_2;

#line 489
                                            thread GooStrokeState_0 _S417 = state_11;

#line 489
                                            bool _S418 = gooStrokeSampleHit_0(strokeBuffer_7, &_S416, _S415, &_S417);

#line 489
                                            uint coverage_6;
                                            if(_S418)
                                            {

#line 490
                                                coverage_6 = coverage_3 | bit_0;

#line 490
                                            }
                                            else
                                            {

#line 490
                                                coverage_6 = coverage_3;

#line 490
                                            }

#line 490
                                            coverage_3 = coverage_6;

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
                                    coverage_3 = coverage_5;

#line 479
                                }

#line 475
                            }
                            else
                            {

#line 475
                                coverage_3 = coverage_5;

#line 475
                            }

#line 471
                        }
                        else
                        {

#line 471
                            coverage_3 = coverage_5;

#line 471
                        }

#line 466
                    }
                    else
                    {

#line 466
                        coverage_3 = coverage_5;

#line 466
                    }

#line 463
                    candidate_0 = candidate_0 + 1U;

#line 463
                    coverage_5 = coverage_3;

#line 463
                }

#line 463
                coverage_3 = coverage_5;

#line 460
            }
            else
            {

#line 460
                coverage_3 = coverage_4;

#line 460
            }

#line 457
            bandIndex_0 = bandIndex_0 + 1U;

#line 457
            coverage_4 = coverage_3;

#line 457
        }

#line 457
        coverage_3 = coverage_4;

#line 414
    }
    else
    {

#line 414
        coverage_3 = 0U;

#line 414
    }

#line 501
    uint bits_0 = coverage_3 - ((coverage_3 >> 1U) & 85U);
    uint bits_1 = (bits_0 & 51U) + ((bits_0 >> 2U) & 51U);

    return float((bits_1 + (bits_1 >> 4U)) & 15U) * 0.125f;
}


#line 169 "/work/Goo/Shaders/Vulkan/Source/batched_ui.frag.slang"
float shapeMaskSample_0(float2 screenPoint_0, KernelContext_0 thread* kernelContext_7)
{

    uint packedMask_0 = (uint4(kernelContext_7->gooPrimitiveBuffer_0[kernelContext_7->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).y;

#line 172
    float result_8;
    if((packedMask_0 & 1U) != 0U)
    {
        uint recordIndex_1 = packedMask_0 >> 1U;

        uint recordTableBase_1 = kernelContext_7->gooScissorBuffer_0[3U];
        if(recordIndex_1 < (kernelContext_7->gooScissorBuffer_0)[2U])
        {
            uint entryBase_1 = recordTableBase_1 + recordIndex_1 * 24U;

            if(kernelContext_7->gooScissorBuffer_0[entryBase_1 + 20U] != 0U)
            {


                float _S419 = (as_type<float>((kernelContext_7->gooScissorBuffer_0[entryBase_1 + 1U])));
                float _S420 = (as_type<float>((kernelContext_7->gooScissorBuffer_0[entryBase_1 + 2U])));
                float _S421 = (as_type<float>((kernelContext_7->gooScissorBuffer_0[entryBase_1 + 3U])));
                float _S422 = screenPoint_0.x;

#line 189
                bool _S423;

#line 189
                if(_S422 >= (as_type<float>((kernelContext_7->gooScissorBuffer_0[entryBase_1]))))
                {

#line 189
                    _S423 = (screenPoint_0.y) >= _S419;

#line 189
                }
                else
                {

#line 189
                    _S423 = false;

#line 189
                }
                if(_S423)
                {

#line 190
                    _S423 = _S422 < _S420;

#line 190
                }
                else
                {

#line 190
                    _S423 = false;

#line 190
                }

#line 190
                if(_S423)
                {

#line 190
                    _S423 = (screenPoint_0.y) < _S421;

#line 190
                }
                else
                {

#line 190
                    _S423 = false;

#line 190
                }

#line 189
                if(_S423)
                {

                    uint strokeEntryPlusOne_0 = kernelContext_7->gooScissorBuffer_0[entryBase_1 + 23U];
                    if(strokeEntryPlusOne_0 == 0U)
                    {

#line 193
                        float _S424 = gooScissorRecordCoverage_0(recordIndex_1, screenPoint_0, kernelContext_7);

#line 193
                        result_8 = _S424;

#line 193
                    }
                    else
                    {

#line 200
                        float _S425 = (as_type<float>((kernelContext_7->gooScissorBuffer_0[entryBase_1 + 4U])));
                        float _S426 = (as_type<float>((kernelContext_7->gooScissorBuffer_0[entryBase_1 + 5U])));



                        float _S427 = (as_type<float>((kernelContext_7->gooScissorBuffer_0[entryBase_1 + 8U])));
                        float _S428 = (as_type<float>((kernelContext_7->gooScissorBuffer_0[entryBase_1 + 9U])));


                        float3 screenH_3 = float3(screenPoint_0, 1.0f);

#line 216
                        float _S429 = gooEvaluatePathStroke_0(kernelContext_7->gooClipPathBuffer_0, kernelContext_7->gooStrokeBuffer_0, kernelContext_7->gooScissorBuffer_0[entryBase_1 + 21U], strokeEntryPlusOne_0, kernelContext_7->gooScissorBuffer_0[entryBase_1 + 22U], float2(dot(float3(_S425, _S426, (as_type<float>((kernelContext_7->gooScissorBuffer_0[entryBase_1 + 6U])))), screenH_3), dot(float3(_S427, _S428, (as_type<float>((kernelContext_7->gooScissorBuffer_0[entryBase_1 + 10U])))), screenH_3)), float2(_S425, _S427), float2(_S426, _S428), (float4(kernelContext_7->gooPrimitiveBuffer_0[kernelContext_7->gooPrimitiveRecordOrdinal_0].stopPositions_0) ).zw);

#line 216
                        result_8 = _S429;

#line 193
                    }

#line 189
                }
                else
                {

#line 189
                    result_8 = 0.0f;

#line 189
                }

#line 182
            }
            else
            {

#line 182
                result_8 = 0.0f;

#line 182
            }

#line 178
        }
        else
        {

#line 178
            result_8 = 0.0f;

#line 178
        }

#line 173
    }
    else
    {

#line 173
        result_8 = 0.0f;

#line 173
    }

#line 222
    return result_8;
}


#line 233
float evaluateShapeShadowCoverage_0(float2 point_16, float spread_0, float blur_0, bool inset_1, KernelContext_0 thread* kernelContext_8)
{

#line 233
    float neighbor_0;

    bool _S430 = !inset_1;

#line 235
    bool hasBlur_0;

#line 235
    if(_S430)
    {

#line 235
        hasBlur_0 = blur_0 > 0.0f;

#line 235
    }
    else
    {

#line 235
        hasBlur_0 = false;

#line 235
    }

#line 235
    bool _S431;
    if(inset_1)
    {

#line 236
        _S431 = true;

#line 236
    }
    else
    {

#line 236
        _S431 = hasBlur_0;

#line 236
    }

#line 236
    int _S432;

#line 236
    if(_S431)
    {

#line 236
        _S432 = int(9);

#line 236
    }
    else
    {

#line 236
        _S432 = int(1);

#line 236
    }

#line 236
    int _S433;
    if(spread_0 != 0.0f)
    {

#line 237
        _S433 = int(9);

#line 237
    }
    else
    {

#line 237
        _S433 = int(1);

#line 237
    }
    float spreadDist_0 = abs(spread_0);

#line 238
    float _S434;
    if(inset_1)
    {

#line 239
        _S434 = max(max(spreadDist_0, blur_0), 1.0f);

#line 239
    }
    else
    {

#line 239
        _S434 = max(blur_0 * 0.75f, 0.5f);

#line 239
    }

#line 239
    float neighbor_1 = 1.0f;

#line 239
    float centerSpread_0 = 0.0f;

#line 239
    int outer_0 = int(0);

#line 239
    float accum_0 = 0.0f;

#line 246
    for(;;)
    {

#line 246
        if(outer_0 < _S432)
        {
        }
        else
        {

#line 246
            break;
        }
        bool _S435 = outer_0 == int(0);

#line 248
        float2 _S436;
        if(_S435)
        {

#line 249
            _S436 = point_16;

#line 249
        }
        else
        {

#line 249
            _S436 = point_16 + shadowOffsets_0[outer_0 - int(1)] * float2(_S434) ;

#line 249
        }

#line 249
        float spreadVal_0 = 0.0f;

#line 249
        int inner_0 = int(0);



        for(;;)
        {

#line 253
            if(inner_0 < _S433)
            {
            }
            else
            {

#line 253
                break;
            }
            bool _S437 = inner_0 == int(0);

#line 255
            float2 samplePoint_0;
            if(_S437)
            {

#line 256
                samplePoint_0 = _S436;

#line 256
            }
            else
            {

#line 257
                int _S438 = inner_0 - int(1);

#line 257
                if(inner_0 <= int(4))
                {

#line 257
                    neighbor_0 = spreadDist_0;

#line 257
                }
                else
                {

#line 257
                    neighbor_0 = spreadDist_0 * 0.70710676908493042f;

#line 257
                }

#line 257
                samplePoint_0 = _S436 + shadowOffsets_0[_S438] * float2(neighbor_0) ;

#line 256
            }

#line 256
            float _S439 = shapeMaskSample_0(samplePoint_0, kernelContext_8);


            if(_S437)
            {

#line 259
                spreadVal_0 = _S439;

#line 259
            }
            else
            {



                if(spread_0 > 0.0f)
                {

#line 265
                    neighbor_0 = max(spreadVal_0, _S439);

#line 265
                }
                else
                {

#line 265
                    neighbor_0 = min(spreadVal_0, _S439);

#line 265
                }

#line 265
                spreadVal_0 = neighbor_0;

#line 259
            }

#line 253
            inner_0 = inner_0 + int(1);

#line 253
        }

#line 269
        if(_S435)
        {

            if(inset_1)
            {

#line 272
                _S431 = spreadVal_0 <= 0.0f;

#line 272
            }
            else
            {

#line 272
                _S431 = false;

#line 272
            }

#line 272
            if(_S431)
            {
                return 0.0f;
            }

#line 274
            bool _S440;

            if(_S430)
            {

#line 276
                _S440 = !hasBlur_0;

#line 276
            }
            else
            {

#line 276
                _S440 = false;

#line 276
            }

#line 276
            if(_S440)
            {
                return spreadVal_0;
            }
            float _S441 = spreadVal_0 * 0.25f;

#line 280
            centerSpread_0 = spreadVal_0;

#line 280
            accum_0 = _S441;

#line 269
        }
        else
        {

#line 269
            float accum_1;

#line 282
            if(inset_1)
            {

#line 282
                neighbor_0 = min(neighbor_1, spreadVal_0);

#line 282
                accum_1 = accum_0;

#line 282
            }
            else
            {



                if(outer_0 <= int(4))
                {

#line 288
                    neighbor_0 = 0.125f;

#line 288
                }
                else
                {

#line 288
                    neighbor_0 = 0.0625f;

#line 288
                }
                float accum_2 = accum_0 + spreadVal_0 * neighbor_0;

#line 289
                neighbor_0 = neighbor_1;

#line 289
                accum_1 = accum_2;

#line 282
            }

#line 282
            neighbor_1 = neighbor_0;

#line 282
            accum_0 = accum_1;

#line 269
        }

#line 246
        outer_0 = outer_0 + int(1);

#line 246
    }

#line 293
    if(inset_1)
    {

#line 293
        _S434 = clamp(centerSpread_0 - neighbor_1, 0.0f, 1.0f);

#line 293
    }
    else
    {

#line 293
        _S434 = clamp(accum_0, 0.0f, 1.0f);

#line 293
    }

#line 293
    return _S434;
}


#line 61
float normalizedShadowRadiusScale_0(float2 size_4, float4 cornerRadii_2)
{

    float _S442 = max(size_4.x, 0.0f);
    float _S443 = max(size_4.y, 0.0f);
    float _S444 = cornerRadii_2.x;

#line 66
    float _S445 = cornerRadii_2.y;

#line 66
    float top_0 = _S444 + _S445;
    float _S446 = cornerRadii_2.z;

#line 67
    float right_2 = _S445 + _S446;
    float _S447 = cornerRadii_2.w;

#line 68
    float bottom_0 = _S447 + _S446;
    float left_1 = _S444 + _S447;

#line 69
    float scale_1;
    if(top_0 > _S442)
    {

#line 70
        scale_1 = min(1.0f, _S442 / top_0);

#line 70
    }
    else
    {

#line 70
        scale_1 = 1.0f;

#line 70
    }
    if(right_2 > _S443)
    {

#line 71
        scale_1 = min(scale_1, _S443 / right_2);

#line 71
    }
    if(bottom_0 > _S442)
    {

#line 72
        scale_1 = min(scale_1, _S442 / bottom_0);

#line 72
    }
    if(left_1 > _S443)
    {

#line 73
        scale_1 = min(scale_1, _S443 / left_1);

#line 73
    }
    return clamp(scale_1, 0.0f, 1.0f);
}

float shadowRoundedDistance_0(float2 point_17, float2 size_5, float4 cornerRadii_3)
{
    float2 _S448 = size_5 * float2(0.5f) ;

#line 79
    float2 centered_2 = point_17 - _S448;
    bool left_2 = (centered_2.x) < 0.0f;

    float4 normalizedRadii_0 = cornerRadii_3 * float4(normalizedShadowRadiusScale_0(size_5, cornerRadii_3)) ;

#line 82
    float radius_2;
    if((centered_2.y) < 0.0f)
    {

#line 83
        if(left_2)
        {

#line 83
            radius_2 = normalizedRadii_0.x;

#line 83
        }
        else
        {

#line 83
            radius_2 = normalizedRadii_0.y;

#line 83
        }

#line 83
    }
    else
    {

#line 84
        if(left_2)
        {

#line 84
            radius_2 = normalizedRadii_0.w;

#line 84
        }
        else
        {

#line 84
            radius_2 = normalizedRadii_0.z;

#line 84
        }

#line 83
    }

    float radius_3 = clamp(radius_2, 0.0f, min(size_5.x, size_5.y) * 0.5f);
    float2 q_4 = abs(centered_2) - _S448 + float2(radius_3) ;
    return length(max(q_4, float2(0.0f) )) + min(max(q_4.x, q_4.y), 0.0f) - radius_3;
}

float shadowCanonicalEdge_0(float2 point_18, float2 size_6, float4 radii_2, float distance_8, float2 pointDx_3, float2 pointDy_3, KernelContext_0 thread* kernelContext_9)
{

    float2 direction_5 = float2(1.0f)  - float2(2.0f)  * float2(int2(floor(kernelContext_9->gooFragmentPosition_0.xy + kernelContext_9->gooScrollDither_0)) & (int2(int(1)) ));

    float _S449 = direction_5.x;
    float _S450 = direction_5.y;
    return max(abs((shadowRoundedDistance_0(point_18 + pointDx_3 * float2(_S449) , size_6, radii_2) - distance_8) * _S449) + abs((shadowRoundedDistance_0(point_18 + pointDy_3 * float2(_S450) , size_6, radii_2) - distance_8) * _S450), min(length(pointDx_3), length(pointDy_3)));
}


#line 90
float shadowCanonicalEdge_1(float2 point_19, float2 size_7, float4 radii_3, float distance_9, float2 pointDx_4, float2 pointDy_4, KernelContext_0 thread* kernelContext_10)
{

    float2 direction_6 = float2(1.0f)  - float2(2.0f)  * float2(int2(floor(kernelContext_10->gooFragmentPosition_0.xy + kernelContext_10->gooScrollDither_0)) & (int2(int(1)) ));

    float _S451 = direction_6.x;
    float _S452 = direction_6.y;
    return max(abs((shadowRoundedDistance_0(point_19 + pointDx_4 * float2(_S451) , size_7, radii_3) - distance_9) * _S451) + abs((shadowRoundedDistance_0(point_19 + pointDy_4 * float2(_S452) , size_7, radii_3) - distance_9) * _S452), min(length(pointDx_4), length(pointDy_4)));
}


#line 4 "/work/Goo/Shaders/Vulkan/Source/slang_compat.slang"
float gooEdgeCoverage_0(float distance_10, float width_1)
{

#line 4
    return saturate(0.5f - distance_10 / width_1);
}


#line 100 "/work/Goo/Shaders/Vulkan/Source/batched_ui.frag.slang"
float shadowGaussianCoverage_0(float distance_11, float blur_1)
{

#line 100
    float erfX_0;

    if(blur_1 <= 0.0f)
    {

#line 102
        if(distance_11 <= 0.0f)
        {

#line 102
            erfX_0 = 1.0f;

#line 102
        }
        else
        {

#line 102
            erfX_0 = 0.0f;

#line 102
        }

#line 102
        return erfX_0;
    }

#line 103
    float x_1 = distance_11 / (blur_1 * 0.70710676908493042f);
    float absoluteX_0 = abs(x_1);
    float t_10 = 1.0f / (1.0f + 0.32759109139442444f * absoluteX_0);


    float erfAbsoluteX_0 = 1.0f - t_10 * (0.25482958555221558f + t_10 * (-0.2844967246055603f + t_10 * (1.42141377925872803f + t_10 * (-1.45315206050872803f + t_10 * 1.06140542030334473f)))) * exp(- absoluteX_0 * absoluteX_0);
    if(x_1 < 0.0f)
    {

#line 109
        erfX_0 = - erfAbsoluteX_0;

#line 109
    }
    else
    {

#line 109
        erfX_0 = erfAbsoluteX_0;

#line 109
    }
    return 0.5f * (1.0f - erfX_0);
}

float shadowBlurredRowCoverage_0(float2 centered_3, float2 halfSize_0, float4 radii_4, float blur_2)
{
    float _S453 = centered_3.y;

#line 115
    float2 corner_1;

#line 115
    if(_S453 < 0.0f)
    {

#line 115
        corner_1 = radii_4.xy;

#line 115
    }
    else
    {

#line 115
        corner_1 = radii_4.wz;

#line 115
    }
    float2 _S454 = float2(0.0f) ;

#line 116
    float2 delta_0 = min(float2(halfSize_0.y)  - corner_1 - float2(abs(_S453)) , _S454);
    float2 extent_3 = float2(halfSize_0.x)  - corner_1 + sqrt(max(corner_1 * corner_1 - delta_0 * delta_0, _S454));
    float _S455 = centered_3.x;

#line 118
    return shadowGaussianCoverage_0(_S455 - extent_3.y, blur_2) - shadowGaussianCoverage_0(_S455 + extent_3.x, blur_2);
}


float shadowBlurredRoundedCoverage_0(float2 point_20, float2 size_8, float4 cornerRadii_4, float distance_12, float blur_3)
{
    float sigma_0 = blur_3 * 0.5f;
    if(distance_12 >= (2.90000009536743164f * sigma_0))
    {

#line 125
        return 0.0f;
    }

#line 126
    if(distance_12 <= (-3.59999990463256836f * sigma_0))
    {

#line 126
        return 1.0f;
    }

#line 127
    float2 halfSize_1 = size_8 * float2(0.5f) ;
    float _S456 = halfSize_1.x;

#line 128
    float _S457 = halfSize_1.y;

#line 128
    float4 radii_5 = min(cornerRadii_4 * float4(normalizedShadowRadiusScale_0(size_8, cornerRadii_4)) , float4(min(_S456, _S457)) );
    float2 centered_4 = point_20 - halfSize_1;
    float _S458 = centered_4.x;
    float rectangleRow_0 = shadowGaussianCoverage_0(_S458 - _S456, blur_3) - shadowGaussianCoverage_0(_S458 + _S456, blur_3);

    float _S459 = centered_4.y;

#line 133
    float coverage_7 = rectangleRow_0 * (shadowGaussianCoverage_0(_S459 - _S457, blur_3) - shadowGaussianCoverage_0(_S459 + _S457, blur_3));

    float _S460 = max(radii_5.x, radii_5.y);

#line 135
    float _S461 = max(radii_5.z, radii_5.w);

#line 135
    float2 bands_0 = float2(_S460, _S461);
    float _S462 = 3.0f * sigma_0;

#line 136
    if((abs(_S458) + _S462) < (_S456 - max(_S460, _S461)))
    {

#line 136
        return coverage_7;
    }

#line 136
    int band_5 = int(0);

#line 136
    float coverage_8 = coverage_7;

    for(;;)
    {

#line 138
        if(band_5 < int(2))
        {
        }
        else
        {

#line 138
            break;
        }

#line 138
        float side_1;

        if(band_5 == int(0))
        {

#line 140
            side_1 = -1.0f;

#line 140
        }
        else
        {

#line 140
            side_1 = 1.0f;

#line 140
        }
        float pointDepth_0 = _S457 - side_1 * _S459;

#line 138
        int _S463 = band_5;



        float lowRoot_0 = sqrt(clamp(pointDepth_0 - _S462, 0.0f, bands_0[band_5]));
        float highRoot_0 = sqrt(clamp(pointDepth_0 + _S462, 0.0f, bands_0[band_5]));
        if(highRoot_0 <= lowRoot_0)
        {

#line 144
            band_5 = band_5 + int(1);

#line 138
            continue;
        }

#line 145
        float _S464 = highRoot_0 - lowRoot_0;

#line 145
        int count_8 = int(clamp(ceil(_S464 * sqrt(2.0f * bands_0[_S463]) / sigma_0), 2.0f, 8.0f));
        float _S465 = _S464 / float(count_8);

#line 146
        float previous_3 = shadowGaussianCoverage_0(lowRoot_0 * lowRoot_0 - pointDepth_0, blur_3);

#line 146
        int index_19 = int(0);

#line 146
        float coverage_9 = coverage_8;


        for(;;)
        {

#line 149
            if(index_19 < count_8)
            {
            }
            else
            {

#line 149
                break;
            }
            float rowRoot_0 = lowRoot_0 + (float(index_19) + 0.5f) * _S465;
            int _S466 = index_19 + int(1);

#line 152
            float boundaryRoot_0 = lowRoot_0 + float(_S466) * _S465;
            float next_3 = shadowGaussianCoverage_0(boundaryRoot_0 * boundaryRoot_0 - pointDepth_0, blur_3);
            float coverage_10 = coverage_9 + (shadowBlurredRowCoverage_0(float2(_S458, side_1 * (_S457 - rowRoot_0 * rowRoot_0)), halfSize_1, radii_5, blur_3) - rectangleRow_0) * (previous_3 - next_3);

#line 149
            previous_3 = next_3;

#line 149
            index_19 = _S466;

#line 149
            coverage_9 = coverage_10;

#line 149
        }

#line 149
        coverage_8 = coverage_9;

#line 138
        band_5 = band_5 + int(1);

#line 138
    }

#line 159
    return coverage_8;
}

float shadowRoundedCoverage_0(float2 point_21, float2 size_9, float4 radii_6, float distance_13, float blur_4, float2 pointDx_5, float2 pointDy_5, KernelContext_0 thread* kernelContext_11)
{

    if(blur_4 <= 0.0f)
    {

#line 165
        float _S467 = shadowCanonicalEdge_1(point_21, size_9, radii_6, distance_13, pointDx_5, pointDy_5, kernelContext_11);

#line 165
        return gooEdgeCoverage_0(distance_13, _S467);
    }

#line 166
    return shadowBlurredRoundedCoverage_0(point_21, size_9, radii_6, distance_13, blur_4);
}


#line 296
void shadeShadow_0(float2 point_22, float2 pointDx_6, float2 pointDy_6, KernelContext_0 thread* kernelContext_12)
{
    float spread_1 = (float4(kernelContext_12->gooPrimitiveBuffer_0[kernelContext_12->gooPrimitiveRecordOrdinal_0].params_0) ).x;
    float blur_5 = (float4(kernelContext_12->gooPrimitiveBuffer_0[kernelContext_12->gooPrimitiveRecordOrdinal_0].params_0) ).y;
    float offsetX_0 = (float4(kernelContext_12->gooPrimitiveBuffer_0[kernelContext_12->gooPrimitiveRecordOrdinal_0].params_0) ).z;
    float offsetY_0 = (float4(kernelContext_12->gooPrimitiveBuffer_0[kernelContext_12->gooPrimitiveRecordOrdinal_0].params_0) ).w;

#line 301
    float blurExtent_0;
    if(blur_5 > 0.0f)
    {

#line 302
        blurExtent_0 = blur_5 * 2.0f + 2.0f;

#line 302
    }
    else
    {

#line 302
        blurExtent_0 = 0.0f;

#line 302
    }

#line 302
    float expansion_0;

    if(((uint4(kernelContext_12->gooPrimitiveBuffer_0[kernelContext_12->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).x) == 1U)
    {

#line 304
        expansion_0 = max(blurExtent_0, max(abs(offsetX_0), abs(offsetY_0)));

#line 304
    }
    else
    {

#line 304
        expansion_0 = blurExtent_0 + max(spread_1, 0.0f);

#line 304
    }

#line 304
    float coverage_11;

#line 304
    float exterior_0;



    if((((uint4(kernelContext_12->gooPrimitiveBuffer_0[kernelContext_12->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).y) & 1U) != 0U)
    {

#line 308
        float2 _S468 = gooClipScreenPosition_0(kernelContext_12);

#line 308
        float _S469 = evaluateShapeShadowCoverage_0(_S468 - float2(offsetX_0, offsetY_0), spread_1, blur_5, ((uint4(kernelContext_12->gooPrimitiveBuffer_0[kernelContext_12->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).x) == 1U, kernelContext_12);

#line 308
        coverage_11 = _S469;

#line 308
        exterior_0 = 1.0f;

#line 308
    }
    else
    {

#line 316
        bool inset_2 = ((uint4(kernelContext_12->gooPrimitiveBuffer_0[kernelContext_12->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).x) == 1U;
        if(inset_2)
        {

#line 317
            blurExtent_0 = expansion_0 + spread_1;

#line 317
        }
        else
        {

#line 317
            blurExtent_0 = expansion_0 - spread_1;

#line 317
        }

#line 317
        float2 shapeOffset_0 = float2(blurExtent_0) ;
        float2 shapeSize_0 = (float4(kernelContext_12->gooPrimitiveBuffer_0[kernelContext_12->gooPrimitiveRecordOrdinal_0].rect_0) ).zw - shapeOffset_0 * float2(2.0f) ;

#line 318
        float4 shapeRadii_0;
        if(inset_2)
        {

#line 319
            shapeRadii_0 = max(float4(kernelContext_12->gooPrimitiveBuffer_0[kernelContext_12->gooPrimitiveRecordOrdinal_0].radii_0)  - float4(spread_1) , float4(0.0f) );

#line 319
        }
        else
        {

#line 319
            shapeRadii_0 = float4(kernelContext_12->gooPrimitiveBuffer_0[kernelContext_12->gooPrimitiveRecordOrdinal_0].radii_0) ;

#line 319
        }

#line 319
        bool _S470;

        if(!inset_2)
        {

#line 321
            _S470 = true;

#line 321
        }
        else
        {

#line 321
            if((shapeSize_0.x) > 0.0f)
            {

#line 321
                _S470 = (shapeSize_0.y) > 0.0f;

#line 321
            }
            else
            {

#line 321
                _S470 = false;

#line 321
            }

#line 321
        }

#line 321
        if(_S470)
        {
            float2 _S471 = point_22 - shapeOffset_0;

#line 323
            float _S472 = shadowRoundedCoverage_0(_S471, shapeSize_0, shapeRadii_0, shadowRoundedDistance_0(_S471, shapeSize_0, shapeRadii_0), blur_5, pointDx_6, pointDy_6, kernelContext_12);

#line 323
            coverage_11 = _S472;

#line 321
        }
        else
        {

#line 321
            coverage_11 = 0.0f;

#line 321
        }

#line 327
        if(inset_2)
        {

            float2 baseSize_0 = max((float4(kernelContext_12->gooPrimitiveBuffer_0[kernelContext_12->gooPrimitiveRecordOrdinal_0].rect_0) ).zw - float2((expansion_0 * 2.0f)) , float2(0.00009999999747379f) );
            float2 _S473 = point_22 - float2(expansion_0 - offsetX_0, expansion_0 - offsetY_0);

#line 331
            float baseDistance_0 = shadowRoundedDistance_0(_S473, baseSize_0, float4(kernelContext_12->gooPrimitiveBuffer_0[kernelContext_12->gooPrimitiveRecordOrdinal_0].radii_0) );

#line 331
            float _S474 = shadowCanonicalEdge_0(_S473, baseSize_0, float4(kernelContext_12->gooPrimitiveBuffer_0[kernelContext_12->gooPrimitiveRecordOrdinal_0].radii_0) , baseDistance_0, pointDx_6, pointDy_6, kernelContext_12);

#line 331
            coverage_11 = gooEdgeCoverage_0(baseDistance_0, _S474) * (1.0f - coverage_11);

#line 331
            exterior_0 = 1.0f;

#line 327
        }
        else
        {

#line 339
            float2 boxSize_0 = (float4(kernelContext_12->gooPrimitiveBuffer_0[kernelContext_12->gooPrimitiveRecordOrdinal_0].rect_0) ).zw - float2((expansion_0 * 2.0f)) ;
            float2 _S475 = point_22 - float2(expansion_0 - offsetX_0, expansion_0 - offsetY_0);

#line 340
            float boxDistance_0 = shadowRoundedDistance_0(_S475, boxSize_0, float4(kernelContext_12->gooPrimitiveBuffer_0[kernelContext_12->gooPrimitiveRecordOrdinal_0].radii_0) );

#line 340
            float _S476 = shadowCanonicalEdge_0(_S475, boxSize_0, float4(kernelContext_12->gooPrimitiveBuffer_0[kernelContext_12->gooPrimitiveRecordOrdinal_0].radii_0) , boxDistance_0, pointDx_6, pointDy_6, kernelContext_12);

#line 340
            exterior_0 = saturate(1.5f + boxDistance_0 / _S476);

#line 327
        }

#line 308
    }

#line 345
    float4 color_0 = unpackColor_0((uint4(kernelContext_12->gooPrimitiveBuffer_0[kernelContext_12->gooPrimitiveRecordOrdinal_0].packedColors_0) ).x, (uint4(kernelContext_12->gooPrimitiveBuffer_0[kernelContext_12->gooPrimitiveRecordOrdinal_0].packedColors_0) ).w, 0U);
    if((((uint4(kernelContext_12->gooPrimitiveBuffer_0[kernelContext_12->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).y) & 1U) == 0U)
    {

#line 346
        coverage_11 = saturate(coverage_11 + (fract(52.98291778564453125f * fract(dot(floor(kernelContext_12->gooFragmentPosition_0.xy + kernelContext_12->gooScrollDither_0), float2(0.06711056083440781f, 0.00583714991807938f)))) - 0.5f) / (255.0f * max(color_0.w, 0.00400000018998981f)));

#line 346
    }

#line 352
    kernelContext_12->outColor_0 = color_0 * float4(coverage_11)  * float4(exterior_0) ;
    return;
}


#line 376
uint borderSelectedEdge_0(float2 point_23, float2 size_10, KernelContext_0 thread* kernelContext_13)
{
    float _S477 = size_10.y;

#line 378
    float _S478 = min(max((float4(kernelContext_13->gooPrimitiveBuffer_0[kernelContext_13->gooPrimitiveRecordOrdinal_0].radii_0) ).x, 0.0f), _S477);
    float _S479 = size_10.x;

#line 379
    float _S480 = min(max((float4(kernelContext_13->gooPrimitiveBuffer_0[kernelContext_13->gooPrimitiveRecordOrdinal_0].radii_0) ).y, 0.0f), _S479);
    float _S481 = min(max((float4(kernelContext_13->gooPrimitiveBuffer_0[kernelContext_13->gooPrimitiveRecordOrdinal_0].radii_0) ).z, 0.0f), max(_S477 - _S478, 0.0f));
    float _S482 = _S479 - _S480;

#line 381
    float _S483 = min(max((float4(kernelContext_13->gooPrimitiveBuffer_0[kernelContext_13->gooPrimitiveRecordOrdinal_0].radii_0) ).w, 0.0f), max(_S482, 0.0f));

#line 381
    bool _S484;
    if(_S478 > 0.0f)
    {

#line 382
        _S484 = (point_23.y) < _S478;

#line 382
    }
    else
    {

#line 382
        _S484 = false;

#line 382
    }

#line 382
    if(_S484)
    {

#line 382
        return 0U;
    }

#line 383
    if(_S481 > 0.0f)
    {

#line 383
        _S484 = (point_23.y) >= (_S477 - _S481);

#line 383
    }
    else
    {

#line 383
        _S484 = false;

#line 383
    }

#line 383
    if(_S484)
    {

#line 383
        return 2U;
    }

#line 384
    if(_S480 > 0.0f)
    {

#line 384
        _S484 = (point_23.x) >= _S482;

#line 384
    }
    else
    {

#line 384
        _S484 = false;

#line 384
    }

#line 384
    if(_S484)
    {

#line 384
        return 1U;
    }

#line 385
    if(_S483 > 0.0f)
    {

#line 385
        _S484 = (point_23.x) < _S483;

#line 385
    }
    else
    {

#line 385
        _S484 = false;

#line 385
    }

#line 385
    if(_S484)
    {

#line 385
        return 3U;
    }

#line 386
    return 4U;
}


#line 364
float borderEdgeWidth_0(uint edge_0, float2 size_11, KernelContext_0 thread* kernelContext_14)
{
    float _S485 = size_11.y;

#line 366
    float _S486 = min(max((float4(kernelContext_14->gooPrimitiveBuffer_0[kernelContext_14->gooPrimitiveRecordOrdinal_0].radii_0) ).x, 0.0f), _S485);
    float _S487 = size_11.x;

#line 367
    float _S488 = min(max((float4(kernelContext_14->gooPrimitiveBuffer_0[kernelContext_14->gooPrimitiveRecordOrdinal_0].radii_0) ).y, 0.0f), _S487);
    float _S489 = min(max((float4(kernelContext_14->gooPrimitiveBuffer_0[kernelContext_14->gooPrimitiveRecordOrdinal_0].radii_0) ).z, 0.0f), max(_S485 - _S486, 0.0f));
    float _S490 = min(max((float4(kernelContext_14->gooPrimitiveBuffer_0[kernelContext_14->gooPrimitiveRecordOrdinal_0].radii_0) ).w, 0.0f), max(_S487 - _S488, 0.0f));
    if(edge_0 == 0U)
    {

#line 370
        return _S486;
    }

#line 371
    if(edge_0 == 1U)
    {

#line 371
        return _S488;
    }

#line 372
    if(edge_0 == 2U)
    {

#line 372
        return _S489;
    }

#line 373
    return _S490;
}


#line 389
float borderEdgeAlong_0(uint edge_1, float2 point_24, float2 size_12)
{
    if(edge_1 == 0U)
    {

#line 391
        return point_24.x;
    }

#line 392
    if(edge_1 == 1U)
    {

#line 392
        return point_24.y;
    }

#line 393
    if(edge_1 == 2U)
    {

#line 393
        return size_12.x - point_24.x;
    }

#line 394
    return size_12.y - point_24.y;
}

float borderEdgeAcross_0(uint edge_2, float2 point_25, float2 size_13)
{
    if(edge_2 == 0U)
    {

#line 399
        return point_25.y;
    }

#line 400
    if(edge_2 == 1U)
    {

#line 400
        return size_13.x - point_25.x;
    }

#line 401
    if(edge_2 == 2U)
    {

#line 401
        return size_13.y - point_25.y;
    }

#line 402
    return point_25.x;
}

float borderEdgePhase_0(uint edge_3, KernelContext_0 thread* kernelContext_15)
{
    if(edge_3 == 1U)
    {

#line 407
        return (float4(kernelContext_15->gooPrimitiveBuffer_0[kernelContext_15->gooPrimitiveRecordOrdinal_0].params_0) ).y;
    }

#line 408
    if(edge_3 == 2U)
    {

#line 408
        return (float4(kernelContext_15->gooPrimitiveBuffer_0[kernelContext_15->gooPrimitiveRecordOrdinal_0].params_0) ).z;
    }

#line 409
    if(edge_3 == 3U)
    {

#line 409
        return (float4(kernelContext_15->gooPrimitiveBuffer_0[kernelContext_15->gooPrimitiveRecordOrdinal_0].params_0) ).w;
    }

#line 410
    return 0.0f;
}


#line 356
float4 borderEdgeColor_0(uint edge_4, KernelContext_0 thread* kernelContext_16)
{
    if(edge_4 == 0U)
    {

#line 358
        return unpackColor_0((uint4(kernelContext_16->gooPrimitiveBuffer_0[kernelContext_16->gooPrimitiveRecordOrdinal_0].packedColors_0) ).x, (uint4(kernelContext_16->gooPrimitiveBuffer_0[kernelContext_16->gooPrimitiveRecordOrdinal_0].packedColors_0) ).w, 0U);
    }

#line 359
    if(edge_4 == 1U)
    {

#line 359
        return unpackColor_0((uint4(kernelContext_16->gooPrimitiveBuffer_0[kernelContext_16->gooPrimitiveRecordOrdinal_0].packedColors_0) ).y, (uint4(kernelContext_16->gooPrimitiveBuffer_0[kernelContext_16->gooPrimitiveRecordOrdinal_0].packedColors_0) ).w, 1U);
    }

#line 360
    if(edge_4 == 2U)
    {

#line 360
        return unpackColor_0((uint4(kernelContext_16->gooPrimitiveBuffer_0[kernelContext_16->gooPrimitiveRecordOrdinal_0].packedColors_0) ).z, (uint4(kernelContext_16->gooPrimitiveBuffer_0[kernelContext_16->gooPrimitiveRecordOrdinal_0].packedColors_0) ).w, 2U);
    }

#line 361
    return unpackColor_0((uint4(kernelContext_16->gooPrimitiveBuffer_0[kernelContext_16->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).x, (uint4(kernelContext_16->gooPrimitiveBuffer_0[kernelContext_16->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).y, 0U);
}


#line 413
void borderRenderRectangular_0(float2 point_26, float2 size_14, float2 footprint_0, KernelContext_0 thread* kernelContext_17)
{

#line 413
    uint _S491 = borderSelectedEdge_0(point_26, size_14, kernelContext_17);


    if(_S491 == 4U)
    {
        kernelContext_17->outColor_0 = float4(0.0f) ;
        return;
    }

#line 419
    float _S492 = borderEdgeWidth_0(_S491, size_14, kernelContext_17);


    float _S493 = max(_S492, 0.00009999999747379f);

#line 422
    float period_0;
    if(((uint4(kernelContext_17->gooPrimitiveBuffer_0[kernelContext_17->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).w) == 1U)
    {

#line 423
        period_0 = _S493 * 6.0f;

#line 423
    }
    else
    {

#line 423
        period_0 = _S493 * 3.0f;

#line 423
    }

#line 423
    float onLength_0;
    if(((uint4(kernelContext_17->gooPrimitiveBuffer_0[kernelContext_17->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).w) == 1U)
    {

#line 424
        onLength_0 = _S493 * 3.0f;

#line 424
    }
    else
    {

#line 424
        onLength_0 = _S493;

#line 424
    }
    float along_3 = borderEdgeAlong_0(_S491, point_26, size_14);
    float across_0 = borderEdgeAcross_0(_S491, point_26, size_14);

#line 426
    float _S494 = borderEdgePhase_0(_S491, kernelContext_17);

    bool _S495 = (_S491 & 1U) == 0U;

#line 428
    float patternCoverage_0;

#line 428
    if(_S495)
    {

#line 428
        patternCoverage_0 = footprint_0.y;

#line 428
    }
    else
    {

#line 428
        patternCoverage_0 = footprint_0.x;

#line 428
    }
    float edgeCoverage_0 = gooEdgeCoverage_0(across_0 - _S492, max(patternCoverage_0, 0.00009999999747379f));

    if(((uint4(kernelContext_17->gooPrimitiveBuffer_0[kernelContext_17->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).w) == 1U)
    {
        float patternCoordinate_0 = fmod(along_3 + _S494, period_0);
        if(_S495)
        {

#line 434
            patternCoverage_0 = footprint_0.x;

#line 434
        }
        else
        {

#line 434
            patternCoverage_0 = footprint_0.y;

#line 434
        }

#line 434
        float _S496 = max(patternCoverage_0, 0.00009999999747379f);

#line 434
        patternCoverage_0 = max(1.0f - smoothstep(onLength_0 - _S496, onLength_0 + _S496, patternCoordinate_0), smoothstep(period_0 - _S496, period_0, patternCoordinate_0));

#line 431
    }
    else
    {

#line 439
        if(((uint4(kernelContext_17->gooPrimitiveBuffer_0[kernelContext_17->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).w) == 2U)
        {


            float _S497 = _S492 * 0.5f;

#line 443
            float _S498 = max(_S497, 0.00009999999747379f);
            float axial_0 = abs(fmod(along_3 + _S494, period_0) - _S498);



            float _S499 = max(max(footprint_0.x, footprint_0.y), 0.00009999999747379f);

#line 448
            patternCoverage_0 = 1.0f - smoothstep(_S498 - _S499, _S498 + _S499, length(float2(min(axial_0, period_0 - axial_0), abs(across_0 - _S497))));

#line 439
        }
        else
        {

#line 439
            patternCoverage_0 = 1.0f;

#line 439
        }

#line 431
    }

#line 431
    float4 _S500 = borderEdgeColor_0(_S491, kernelContext_17);

#line 451
    kernelContext_17->outColor_0 = _S500 * float4(edgeCoverage_0)  * float4(patternCoverage_0) ;
    return;
}


#line 34 "/work/Goo/Shaders/Vulkan/Source/rounded_rect.slang"
float gooRoundedRectDistance_0(float2 point_27, float2 size_15, float4 cornerRadii_5)
{

#line 34
    bool _S501;

    if((size_15.x) <= 0.0f)
    {

#line 36
        _S501 = true;

#line 36
    }
    else
    {

#line 36
        _S501 = (size_15.y) <= 0.0f;

#line 36
    }

#line 36
    if(_S501)
    {
        return 1.0e+06f;
    }
    float2 _S502 = size_15 * float2(0.5f) ;

#line 40
    float2 centered_5 = point_27 - _S502;

#line 40
    float radius_4;

    if((centered_5.x) < 0.0f)
    {
        if((centered_5.y) < 0.0f)
        {

#line 44
            radius_4 = cornerRadii_5.x;

#line 44
        }
        else
        {

#line 44
            radius_4 = cornerRadii_5.w;

#line 44
        }

#line 42
    }
    else
    {



        if((centered_5.y) < 0.0f)
        {

#line 48
            radius_4 = cornerRadii_5.y;

#line 48
        }
        else
        {

#line 48
            radius_4 = cornerRadii_5.z;

#line 48
        }

#line 42
    }

#line 50
    float2 q_5 = abs(centered_5) - _S502 + float2(radius_4) ;
    return length(max(q_5, float2(0.0f) )) + min(max(q_5.x, q_5.y), 0.0f) - radius_4;
}


#line 454 "/work/Goo/Shaders/Vulkan/Source/batched_ui.frag.slang"
uint borderRoundedEdge_0(float2 point_28, float2 size_16, KernelContext_0 thread* kernelContext_18)
{
    float _S503 = size_16.y;

#line 456
    float _S504 = min(max((float4(kernelContext_18->gooPrimitiveBuffer_0[kernelContext_18->gooPrimitiveRecordOrdinal_0].radii_0) ).x, 0.0f), _S503);
    float _S505 = size_16.x;

#line 457
    float _S506 = min(max((float4(kernelContext_18->gooPrimitiveBuffer_0[kernelContext_18->gooPrimitiveRecordOrdinal_0].radii_0) ).y, 0.0f), _S505);
    float _S507 = min(max((float4(kernelContext_18->gooPrimitiveBuffer_0[kernelContext_18->gooPrimitiveRecordOrdinal_0].radii_0) ).z, 0.0f), max(_S503 - _S504, 0.0f));
    float _S508 = min(max((float4(kernelContext_18->gooPrimitiveBuffer_0[kernelContext_18->gooPrimitiveRecordOrdinal_0].radii_0) ).w, 0.0f), max(_S505 - _S506, 0.0f));


    float distance_14 = point_28.y;

#line 462
    bool _S509;
    if(_S504 > 0.0f)
    {

#line 463
        _S509 = distance_14 < 1.0e+06f;

#line 463
    }
    else
    {

#line 463
        _S509 = false;

#line 463
    }

#line 463
    float best_0;

#line 463
    uint edge_5;

#line 463
    if(_S509)
    {

#line 463
        best_0 = distance_14;

#line 463
        edge_5 = 0U;

#line 463
    }
    else
    {

#line 463
        best_0 = 1.0e+06f;

#line 463
        edge_5 = 4U;

#line 463
    }
    float _S510 = point_28.x;

#line 464
    float distance_15 = _S505 - _S510;
    if(_S506 > 0.0f)
    {

#line 465
        _S509 = distance_15 < best_0;

#line 465
    }
    else
    {

#line 465
        _S509 = false;

#line 465
    }

#line 465
    if(_S509)
    {

#line 465
        best_0 = distance_15;

#line 465
        edge_5 = 1U;

#line 465
    }
    float distance_16 = _S503 - distance_14;
    if(_S507 > 0.0f)
    {

#line 467
        _S509 = distance_16 < best_0;

#line 467
    }
    else
    {

#line 467
        _S509 = false;

#line 467
    }

#line 467
    if(_S509)
    {

#line 467
        best_0 = distance_16;

#line 467
        edge_5 = 2U;

#line 467
    }

    if(_S508 > 0.0f)
    {

#line 469
        _S509 = _S510 < best_0;

#line 469
    }
    else
    {

#line 469
        _S509 = false;

#line 469
    }

#line 469
    if(_S509)
    {

#line 469
        edge_5 = 3U;

#line 469
    }
    return edge_5;
}

float borderEllipseArc_0(float2 radii_7, float angle_1)
{
    float _S511 = radii_7.x;

#line 475
    if(_S511 == (radii_7.y))
    {

#line 475
        return _S511 * angle_1;
    }

#line 475
    int sample_2 = int(0);

#line 475
    float sum_4 = 0.0f;


    for(;;)
    {

#line 478
        if(sample_2 <= int(8))
        {
        }
        else
        {

#line 478
            break;
        }
        float t_11 = angle_1 * float(sample_2) / 8.0f;
        float speed_0 = length(radii_7 * float2(sin(t_11), cos(t_11)));

#line 481
        bool _S512;
        if(sample_2 == int(0))
        {

#line 482
            _S512 = true;

#line 482
        }
        else
        {

#line 482
            _S512 = sample_2 == int(8);

#line 482
        }

#line 482
        float _S513;

#line 482
        if(_S512)
        {

#line 482
            _S513 = 1.0f;

#line 482
        }
        else
        {

#line 482
            if((sample_2 % int(2)) == int(0))
            {

#line 482
                _S513 = 2.0f;

#line 482
            }
            else
            {

#line 482
                _S513 = 4.0f;

#line 482
            }

#line 482
        }

#line 482
        float sum_5 = sum_4 + speed_0 * _S513;

#line 478
        sample_2 = sample_2 + int(1);

#line 478
        sum_4 = sum_5;

#line 478
    }

#line 484
    return sum_4 * angle_1 / 24.0f;
}

float3 borderRoundedContour_0(float2 point_29, float2 size_17, float4 radii_8, float4 widths_0, float2 thread* normal_3)
{

#line 487
    float2 _S514 = float2(0.5f) ;

    float2 inset_3 = widths_0.wx * _S514;
    float2 _S515 = widths_0.yz * _S514;

#line 490
    float2 _S516 = float2(0.0f) ;

#line 490
    float2 extent_4 = max(size_17 - inset_3 - _S515, _S516);
    float2 p_0 = point_29 - inset_3;


    float2 _S517 = max(float2(radii_8.y)  - widths_0.yx * _S514, _S516);
    float2 _S518 = max(float2(radii_8.z)  - _S515, _S516);
    float2 _S519 = max(float2(radii_8.w)  - widths_0.wz * _S514, _S516);

#line 492
    thread array<float2, int(4)> r_0;

#line 492
    r_0[int(0)] = max(float2(radii_8.x)  - inset_3, _S516);

#line 492
    r_0[int(1)] = _S517;

#line 492
    r_0[int(2)] = _S518;

#line 492
    r_0[int(3)] = _S519;

#line 492
    int i_0 = int(0);

#line 498
    for(;;)
    {

#line 498
        if(i_0 < int(4))
        {
        }
        else
        {

#line 498
            break;
        }
        if((min(r_0[i_0].x, r_0[i_0].y)) <= 0.0f)
        {

#line 500
            r_0[i_0] = _S516;

#line 500
        }

#line 498
        i_0 = i_0 + int(1);

#line 498
    }



    float _S520 = extent_4.x;

#line 502
    float _S521 = extent_4.y;

#line 502
    float4 sides_0 = max(float4(_S520, _S521, _S520, _S521) - float4(r_0[int(0)].x + r_0[int(1)].x, r_0[int(1)].y + r_0[int(2)].y, r_0[int(2)].x + r_0[int(3)].x, r_0[int(3)].y + r_0[int(0)].y), float4(0.0f) );

    float _S522 = borderEllipseArc_0(r_0[int(1)].yx, 1.57079637050628662f);
    float _S523 = borderEllipseArc_0(r_0[int(2)], 1.57079637050628662f);

#line 505
    float _S524 = borderEllipseArc_0(r_0[int(3)].yx, 1.57079637050628662f);
    float perimeter_0 = dot(sides_0 + float4(borderEllipseArc_0(r_0[int(0)], 1.57079637050628662f), _S522, _S523, _S524), float4(1.0f) );
    float _S525 = sides_0.x + _S522;

#line 507
    float _S526 = _S525 + sides_0.y + _S523;

#line 507
    float4 starts_0 = float4(0.0f, _S525, _S526, _S526 + sides_0.z + _S524);

    float _S527 = p_0.y;

#line 509
    float _S528 = p_0.x;

#line 509
    float _S529 = _S520 - _S528;

#line 509
    float _S530 = _S521 - _S527;

#line 509
    float4 distances_1 = float4(_S527, _S529, _S530, _S528);

#line 509
    bool _S531;
    if(_S527 <= _S529)
    {

#line 510
        _S531 = _S527 <= _S530;

#line 510
    }
    else
    {

#line 510
        _S531 = false;

#line 510
    }

#line 510
    if(_S531)
    {

#line 510
        _S531 = _S527 <= _S528;

#line 510
    }
    else
    {

#line 510
        _S531 = false;

#line 510
    }

#line 510
    uint side_2;

#line 510
    if(_S531)
    {

#line 510
        side_2 = 0U;

#line 510
    }
    else
    {

#line 511
        if(_S529 <= _S530)
        {

#line 511
            _S531 = _S529 <= _S528;

#line 511
        }
        else
        {

#line 511
            _S531 = false;

#line 511
        }

#line 511
        if(_S531)
        {

#line 511
            side_2 = 1U;

#line 511
        }
        else
        {

#line 511
            if(_S530 <= _S528)
            {

#line 511
                side_2 = 2U;

#line 511
            }
            else
            {

#line 511
                side_2 = 3U;

#line 511
            }

#line 511
        }

#line 510
    }

    float4 coordinates_0 = float4(_S528 - r_0[int(0)].x, _S527 - r_0[int(1)].y, _S520 - r_0[int(2)].x - _S528, _S521 - r_0[int(3)].y - _S527);
    array<float2, int(4)> normals_0 = { float2(0.0f, -1.0f), float2(1.0f, 0.0f), float2(0.0f, 1.0f), float2(-1.0f, 0.0f) };
    *normal_3 = normals_0[side_2];
    float _S532 = starts_0[side_2] + clamp(coordinates_0[side_2], 0.0f, sides_0[side_2]);
    float _S533 = - distances_1[side_2];
    float2 _S534 = r_0[int(0)];

#line 517
    float _S535 = _S520 - r_0[int(1)].x;

#line 517
    float _S536 = r_0[int(1)].y;

#line 517
    float2 _S537 = extent_4 - r_0[int(2)];

#line 517
    float _S538 = r_0[int(3)].x;

#line 517
    float _S539 = _S521 - r_0[int(3)].y;

#line 517
    array<float2, int(4)> centers_0 = { r_0[int(0)], float2(_S535, _S536), _S537, float2(_S538, _S539) };
    if(_S528 < (r_0[int(0)].x))
    {

#line 518
        _S531 = _S527 < (_S534.y);

#line 518
    }
    else
    {

#line 518
        _S531 = false;

#line 518
    }

#line 518
    int corner_2;

#line 518
    if(_S531)
    {

#line 518
        corner_2 = int(0);

#line 518
    }
    else
    {

#line 519
        if(_S528 > _S535)
        {

#line 519
            _S531 = _S527 < _S536;

#line 519
        }
        else
        {

#line 519
            _S531 = false;

#line 519
        }

#line 519
        if(_S531)
        {

#line 519
            i_0 = int(1);

#line 519
        }
        else
        {

#line 520
            if(_S528 > (_S537.x))
            {

#line 520
                _S531 = _S527 > (_S537.y);

#line 520
            }
            else
            {

#line 520
                _S531 = false;

#line 520
            }

#line 520
            if(_S531)
            {

#line 520
                i_0 = int(2);

#line 520
            }
            else
            {

#line 521
                if(_S528 < _S538)
                {

#line 521
                    _S531 = _S527 > _S539;

#line 521
                }
                else
                {

#line 521
                    _S531 = false;

#line 521
                }

#line 521
                if(_S531)
                {

#line 521
                    i_0 = int(3);

#line 521
                }
                else
                {

#line 521
                    i_0 = int(-1);

#line 521
                }

#line 520
            }

#line 519
        }

#line 519
        corner_2 = i_0;

#line 518
    }



    if(corner_2 >= int(0))
    {

#line 522
        _S531 = (min(r_0[corner_2].x, r_0[corner_2].y)) > 0.0f;

#line 522
    }
    else
    {

#line 522
        _S531 = false;

#line 522
    }

#line 522
    float along_4;

#line 522
    float across_1;

#line 522
    if(_S531)
    {
        float2 q_6 = p_0 - centers_0[corner_2];
        float2 axes_1 = r_0[corner_2];
        float2 local_2 = abs(q_6);
        float _S540 = local_2.y;

#line 527
        float _S541 = local_2.x;

#line 527
        float _S542 = atan2(_S540, _S541);
        float _S543 = r_0[corner_2].x;

#line 528
        float _S544 = r_0[corner_2].y;

#line 528
        if(_S543 != _S544)
        {

#line 528
            along_4 = atan2(_S540 / _S544, _S541 / _S543);

#line 528
            int iteration_2 = int(0);



            for(;;)
            {

#line 532
                if(iteration_2 < int(4))
                {
                }
                else
                {

#line 532
                    break;
                }
                float _S545 = cos(along_4);

#line 534
                float _S546 = sin(along_4);
                float2 tangent_7 = axes_1 * float2(- _S546, _S545);
                float2 _S547 = axes_1 * float2(_S545, _S546);

#line 536
                float2 delta_1 = _S547 - local_2;

                float _S548 = clamp(along_4 - dot(delta_1, tangent_7) / max(dot(tangent_7, tangent_7) - dot(delta_1, _S547), 0.00009999999747379f), 0.0f, 1.57079637050628662f);

#line 532
                int _S549 = iteration_2 + int(1);

#line 532
                along_4 = _S548;

#line 532
                iteration_2 = _S549;

#line 532
            }

#line 540
            float2 radial_0 = float2(cos(along_4), sin(along_4));
            float2 _S550 = normalize(radial_0 / axes_1) * float2((vec<int,2>(sign((q_6)))));

#line 541
            *normal_3 = _S550;

#line 541
            across_1 = dot(local_2 - axes_1 * radial_0, abs(_S550));

#line 528
        }
        else
        {

#line 546
            float distance_17 = length(q_6);
            *normal_3 = q_6 / float2(distance_17) ;
            float _S551 = distance_17 - _S543;

#line 548
            along_4 = _S542;

#line 548
            across_1 = _S551;

#line 528
        }

#line 550
        uint previousSide_0 = (uint(corner_2) + 3U) & 3U;
        bool _S552 = (corner_2 & int(1)) == int(0);

#line 551
        float turn_1;

#line 551
        if(_S552)
        {

#line 551
            turn_1 = along_4;

#line 551
        }
        else
        {

#line 551
            turn_1 = 1.57079637050628662f - along_4;

#line 551
        }

#line 551
        float2 arcRadii_0;
        if(_S552)
        {

#line 552
            arcRadii_0 = axes_1;

#line 552
        }
        else
        {

#line 552
            arcRadii_0 = axes_1.yx;

#line 552
        }

#line 552
        along_4 = starts_0[previousSide_0] + sides_0[previousSide_0] + borderEllipseArc_0(arcRadii_0, turn_1);

#line 522
    }
    else
    {

#line 522
        along_4 = _S532;

#line 522
        across_1 = _S533;

#line 522
    }

#line 555
    return float3(along_4, perimeter_0, across_1);
}

void shadeBorder_0(float2 point_30, float2 pointDx_7, float2 pointDy_7, KernelContext_0 thread* kernelContext_19)
{
    float2 size_18 = (float4(kernelContext_19->gooPrimitiveBuffer_0[kernelContext_19->gooPrimitiveRecordOrdinal_0].rect_0) ).zw;
    float2 footprint_1 = abs(pointDx_7) + abs(pointDy_7);
    if((max(max((float4(kernelContext_19->gooPrimitiveBuffer_0[kernelContext_19->gooPrimitiveRecordOrdinal_0].stopPositions_0) ).x, (float4(kernelContext_19->gooPrimitiveBuffer_0[kernelContext_19->gooPrimitiveRecordOrdinal_0].stopPositions_0) ).y), max((float4(kernelContext_19->gooPrimitiveBuffer_0[kernelContext_19->gooPrimitiveRecordOrdinal_0].stopPositions_0) ).z, (float4(kernelContext_19->gooPrimitiveBuffer_0[kernelContext_19->gooPrimitiveRecordOrdinal_0].stopPositions_0) ).w))) <= 0.0f)
    {

#line 562
        borderRenderRectangular_0(point_30, size_18, footprint_1, kernelContext_19);


        return;
    }

    float4 outerRadii_0 = gooNormalizeRadii_0(size_18, float4(kernelContext_19->gooPrimitiveBuffer_0[kernelContext_19->gooPrimitiveRecordOrdinal_0].stopPositions_0) );
    float _S553 = size_18.y;

#line 569
    float _S554 = min(max((float4(kernelContext_19->gooPrimitiveBuffer_0[kernelContext_19->gooPrimitiveRecordOrdinal_0].radii_0) ).x, 0.0f), _S553);
    float _S555 = size_18.x;

#line 570
    float _S556 = min(max((float4(kernelContext_19->gooPrimitiveBuffer_0[kernelContext_19->gooPrimitiveRecordOrdinal_0].radii_0) ).y, 0.0f), _S555);
    float _S557 = min(max((float4(kernelContext_19->gooPrimitiveBuffer_0[kernelContext_19->gooPrimitiveRecordOrdinal_0].radii_0) ).z, 0.0f), max(_S553 - _S554, 0.0f));
    float _S558 = min(max((float4(kernelContext_19->gooPrimitiveBuffer_0[kernelContext_19->gooPrimitiveRecordOrdinal_0].radii_0) ).w, 0.0f), max(_S555 - _S556, 0.0f));

    float _S559 = max(_S554, _S556);

#line 574
    float _S560 = max(_S557, _S558);

#line 574
    float _S561 = max(_S559, _S560);

#line 574
    float2 _S562 = float2((max(max(max(outerRadii_0.x, outerRadii_0.y), max(outerRadii_0.z, outerRadii_0.w)), _S561) + length(footprint_1))) ;

#line 574
    bool _S563;

    if(all(point_30 > _S562))
    {

#line 576
        _S563 = all(point_30 < (size_18 - _S562));

#line 576
    }
    else
    {

#line 576
        _S563 = false;

#line 576
    }

#line 576
    if(_S563)
    {
        kernelContext_19->outColor_0 = float4(0.0f) ;
        return;
    }
    float outerDistance_0 = gooRoundedRectDistance_0(point_30, size_18, outerRadii_0);
    float outerCoverage_0 = gooRoundedRectCoverage_0(point_30, size_18, outerRadii_0, pointDx_7, pointDy_7);
    float2 innerSize_1 = max(size_18 - float2(_S558 + _S556, _S554 + _S557), float2(0.0f) );

#line 583
    uint _S564 = borderRoundedEdge_0(point_30, size_18, kernelContext_19);

#line 583
    float _S565 = borderEdgeWidth_0(_S564, size_18, kernelContext_19);


    float _S566 = max(_S565, 0.00009999999747379f);
    if((innerSize_1.x) > 0.0f)
    {

#line 587
        _S563 = (innerSize_1.y) > 0.0f;

#line 587
    }
    else
    {

#line 587
        _S563 = false;

#line 587
    }

#line 587
    float innerCoverage_0;

#line 587
    float conditionalCoverage_0;

#line 587
    if(_S563)
    {


        float4 innerRadii_0 = gooNormalizeRadii_0(innerSize_1, max(outerRadii_0 - float4(max(_S554, _S558), _S559, max(_S557, _S556), _S560), float4(0.0f) ));
        float2 _S567 = point_30 - float2(_S558, _S554);
        float innerCoverage_1 = 1.0f - gooRoundedRectCoverage_0(_S567, innerSize_1, innerRadii_0, pointDx_7, pointDy_7);
        if((gooRoundedRectDistance_0(_S567, innerSize_1, innerRadii_0)) > outerDistance_0)
        {

#line 594
            innerCoverage_0 = innerCoverage_1;

#line 594
        }
        else
        {

#line 594
            innerCoverage_0 = 0.0f;

#line 594
        }

#line 594
        float _S568 = innerCoverage_0;

#line 594
        innerCoverage_0 = innerCoverage_1;

#line 594
        conditionalCoverage_0 = _S568;

#line 587
    }
    else
    {

#line 587
        innerCoverage_0 = 1.0f;

#line 587
        conditionalCoverage_0 = 1.0f;

#line 587
    }

#line 596
    float _S569 = max(outerCoverage_0 - (1.0f - innerCoverage_0), 0.0f);

#line 596
    float coverage_12;
    if(((uint4(kernelContext_19->gooPrimitiveBuffer_0[kernelContext_19->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).z) != 0U)
    {
        if(outerCoverage_0 > 0.0f)
        {

#line 599
            innerCoverage_0 = _S569 / outerCoverage_0;

#line 599
        }
        else
        {

#line 599
            innerCoverage_0 = conditionalCoverage_0;

#line 599
        }

#line 599
        coverage_12 = innerCoverage_0;

#line 597
    }
    else
    {

#line 597
        coverage_12 = _S569;

#line 597
    }

#line 597
    uint _S570 = borderRoundedEdge_0(point_30, size_18, kernelContext_19);

#line 602
    if(_S570 == 4U)
    {
        kernelContext_19->outColor_0 = float4(0.0f) ;
        return;
    }

    if(((uint4(kernelContext_19->gooPrimitiveBuffer_0[kernelContext_19->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).w) == 1U)
    {

#line 608
        _S563 = true;

#line 608
    }
    else
    {

#line 608
        _S563 = ((uint4(kernelContext_19->gooPrimitiveBuffer_0[kernelContext_19->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).w) == 2U;

#line 608
    }

#line 608
    float patternCoverage_1;

#line 608
    if(_S563)
    {
        thread float2 normal_4;
        float3 contour_0 = borderRoundedContour_0(point_30, size_18, outerRadii_0, float4(_S554, _S556, _S557, _S558), &normal_4);
        float _S571 = max(_S561, 0.00009999999747379f);
        if(((uint4(kernelContext_19->gooPrimitiveBuffer_0[kernelContext_19->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).w) == 1U)
        {

#line 613
            innerCoverage_0 = 6.0f;

#line 613
        }
        else
        {

#line 613
            innerCoverage_0 = 3.0f;

#line 613
        }
        float _S572 = contour_0.y;
        float _S573 = max(_S572 / max(round(_S572 / (_S571 * innerCoverage_0)), 1.0f), 0.00009999999747379f);
        float coordinate_3 = fract(contour_0.x / _S573) * _S573;

        float _S574 = max(dot(abs(float2(- normal_4.y, normal_4.x)), footprint_1), 0.00009999999747379f);
        if(((uint4(kernelContext_19->gooPrimitiveBuffer_0[kernelContext_19->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).w) == 1U)
        {
            float _S575 = _S573 * 0.5f;

#line 621
            patternCoverage_1 = max(1.0f - smoothstep(_S575 - _S574, _S575 + _S574, coordinate_3), smoothstep(_S573 - _S574, _S573, coordinate_3));

#line 619
        }
        else
        {

#line 629
            float _S576 = max(max(_S574, dot(abs(normal_4), footprint_1)), 0.00009999999747379f);
            float dotRadius_0 = _S566 * 0.5f;

#line 630
            patternCoverage_1 = 1.0f - smoothstep(dotRadius_0 - _S576, dotRadius_0 + _S576, length(float2(min(coordinate_3, _S573 - coordinate_3), contour_0.z)));

#line 619
        }

#line 608
    }
    else
    {

#line 608
        patternCoverage_1 = 1.0f;

#line 608
    }

#line 608
    float4 _S577 = borderEdgeColor_0(_S570, kernelContext_19);

#line 634
    kernelContext_19->outColor_0 = _S577 * float4(coverage_12)  * float4(patternCoverage_1) ;
    return;
}


#line 4 "/work/Goo/Shaders/Vulkan/Source/primitive_record.slang"
struct GooPrimitiveRecord_0
{
    float4 rect_0;
    float4 transform0_0;
    float4 transform1_0;
    float4 radii_0;
    float4 params_0;
    float4 stopPositions_0;
    uint4 packedColors_0;
    uint4 packedColorsExtra_0;
};


#line 652 "/work/Goo/Shaders/Vulkan/Source/batched_ui.frag.slang"
float gradientStopPosition_0(uint index_20, KernelContext_0 thread* kernelContext_20)
{

#line 16
    GooPrimitiveRecord_natural_0 _S578 = kernelContext_20->gooPrimitiveBuffer_0[kernelContext_20->gooPrimitiveRecordOrdinal_0];

#line 16
    float4 _S579 = float4(_S578.rect_0) ;

#line 16
    float4 _S580 = float4(_S578.transform0_0) ;

#line 16
    float4 _S581 = float4(_S578.transform1_0) ;

#line 16
    float4 _S582 = float4(_S578.radii_0) ;

#line 16
    float4 _S583 = float4(_S578.params_0) ;

#line 16
    float4 _S584 = float4(_S578.stopPositions_0) ;

#line 16
    uint4 _S585 = uint4(_S578.packedColors_0) ;

#line 16
    uint4 _S586 = uint4(_S578.packedColorsExtra_0) ;

#line 16
    GooPrimitiveRecord_0 stops_0;

#line 16
    uint _S587;

#line 655
    if(((uint4(kernelContext_20->gooPrimitiveBuffer_0[kernelContext_20->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).z) > 4U)
    {
        GooPrimitiveRecord_natural_0 _S588 = kernelContext_20->gooPrimitiveBuffer_0[(uint4(kernelContext_20->gooPrimitiveBuffer_0[kernelContext_20->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).w + index_20 / 4U];

#line 657
        float4 _S589 = float4(_S588.transform0_0) ;

#line 657
        float4 _S590 = float4(_S588.transform1_0) ;

#line 657
        float4 _S591 = float4(_S588.radii_0) ;

#line 657
        float4 _S592 = float4(_S588.params_0) ;

#line 657
        float4 _S593 = float4(_S588.stopPositions_0) ;

#line 657
        uint4 _S594 = uint4(_S588.packedColors_0) ;

#line 657
        uint4 _S595 = uint4(_S588.packedColorsExtra_0) ;
        uint _S596 = index_20 % 4U;

#line 658
        (&stops_0)->rect_0 = float4(_S588.rect_0) ;

#line 658
        (&stops_0)->transform0_0 = _S589;

#line 658
        (&stops_0)->transform1_0 = _S590;

#line 658
        (&stops_0)->radii_0 = _S591;

#line 658
        (&stops_0)->params_0 = _S592;

#line 658
        (&stops_0)->stopPositions_0 = _S593;

#line 658
        (&stops_0)->packedColors_0 = _S594;

#line 658
        (&stops_0)->packedColorsExtra_0 = _S595;

#line 658
        _S587 = _S596;

#line 655
    }
    else
    {

#line 655
        (&stops_0)->rect_0 = _S579;

#line 655
        (&stops_0)->transform0_0 = _S580;

#line 655
        (&stops_0)->transform1_0 = _S581;

#line 655
        (&stops_0)->radii_0 = _S582;

#line 655
        (&stops_0)->params_0 = _S583;

#line 655
        (&stops_0)->stopPositions_0 = _S584;

#line 655
        (&stops_0)->packedColors_0 = _S585;

#line 655
        (&stops_0)->packedColorsExtra_0 = _S586;

#line 655
        _S587 = index_20;

#line 655
    }

#line 660
    if(_S587 == 0U)
    {

#line 660
        return stops_0.stopPositions_0.x;
    }

#line 661
    if(_S587 == 1U)
    {

#line 661
        return stops_0.stopPositions_0.y;
    }

#line 662
    if(_S587 == 2U)
    {

#line 662
        return stops_0.stopPositions_0.z;
    }

#line 663
    return stops_0.stopPositions_0.w;
}


#line 638
float4 gradientStopColor_0(uint index_21, KernelContext_0 thread* kernelContext_21)
{

#line 16
    GooPrimitiveRecord_natural_0 _S597 = kernelContext_21->gooPrimitiveBuffer_0[kernelContext_21->gooPrimitiveRecordOrdinal_0];

#line 16
    float4 _S598 = float4(_S597.rect_0) ;

#line 16
    float4 _S599 = float4(_S597.transform0_0) ;

#line 16
    float4 _S600 = float4(_S597.transform1_0) ;

#line 16
    float4 _S601 = float4(_S597.radii_0) ;

#line 16
    float4 _S602 = float4(_S597.params_0) ;

#line 16
    float4 _S603 = float4(_S597.stopPositions_0) ;

#line 16
    uint4 _S604 = uint4(_S597.packedColors_0) ;

#line 16
    uint4 _S605 = uint4(_S597.packedColorsExtra_0) ;

#line 16
    GooPrimitiveRecord_0 stops_1;

#line 16
    uint _S606;

#line 641
    if(((uint4(kernelContext_21->gooPrimitiveBuffer_0[kernelContext_21->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).z) > 4U)
    {
        GooPrimitiveRecord_natural_0 _S607 = kernelContext_21->gooPrimitiveBuffer_0[(uint4(kernelContext_21->gooPrimitiveBuffer_0[kernelContext_21->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).w + index_21 / 4U];

#line 643
        float4 _S608 = float4(_S607.transform0_0) ;

#line 643
        float4 _S609 = float4(_S607.transform1_0) ;

#line 643
        float4 _S610 = float4(_S607.radii_0) ;

#line 643
        float4 _S611 = float4(_S607.params_0) ;

#line 643
        float4 _S612 = float4(_S607.stopPositions_0) ;

#line 643
        uint4 _S613 = uint4(_S607.packedColors_0) ;

#line 643
        uint4 _S614 = uint4(_S607.packedColorsExtra_0) ;
        uint _S615 = index_21 % 4U;

#line 644
        (&stops_1)->rect_0 = float4(_S607.rect_0) ;

#line 644
        (&stops_1)->transform0_0 = _S608;

#line 644
        (&stops_1)->transform1_0 = _S609;

#line 644
        (&stops_1)->radii_0 = _S610;

#line 644
        (&stops_1)->params_0 = _S611;

#line 644
        (&stops_1)->stopPositions_0 = _S612;

#line 644
        (&stops_1)->packedColors_0 = _S613;

#line 644
        (&stops_1)->packedColorsExtra_0 = _S614;

#line 644
        _S606 = _S615;

#line 641
    }
    else
    {

#line 641
        (&stops_1)->rect_0 = _S598;

#line 641
        (&stops_1)->transform0_0 = _S599;

#line 641
        (&stops_1)->transform1_0 = _S600;

#line 641
        (&stops_1)->radii_0 = _S601;

#line 641
        (&stops_1)->params_0 = _S602;

#line 641
        (&stops_1)->stopPositions_0 = _S603;

#line 641
        (&stops_1)->packedColors_0 = _S604;

#line 641
        (&stops_1)->packedColorsExtra_0 = _S605;

#line 641
        _S606 = index_21;

#line 641
    }

#line 646
    if(_S606 == 0U)
    {

#line 646
        return unpackColor_0(stops_1.packedColors_0.x, stops_1.packedColors_0.w, 0U);
    }

#line 647
    if(_S606 == 1U)
    {

#line 647
        return unpackColor_0(stops_1.packedColors_0.y, stops_1.packedColors_0.w, 1U);
    }

#line 648
    if(_S606 == 2U)
    {

#line 648
        return unpackColor_0(stops_1.packedColors_0.z, stops_1.packedColors_0.w, 2U);
    }

#line 649
    return unpackColor_0(stops_1.packedColorsExtra_0.x, stops_1.packedColorsExtra_0.y, 0U);
}


#line 666
float4 gradientInterpolateStops_0(float value_13, KernelContext_0 thread* kernelContext_22)
{
    uint count_9 = (uint4(kernelContext_22->gooPrimitiveBuffer_0[kernelContext_22->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).z;

#line 668
    float _S616 = gradientStopPosition_0(0U, kernelContext_22);
    if(value_13 < _S616)
    {

#line 669
        float4 _S617 = gradientStopColor_0(0U, kernelContext_22);

#line 669
        return _S617;
    }

#line 669
    uint low_5 = 1U;

#line 669
    uint high_6 = count_9;


    for(;;)
    {

#line 672
        if(low_5 < high_6)
        {
        }
        else
        {

#line 672
            break;
        }
        uint middle_3 = low_5 + (high_6 - low_5) / 2U;

#line 674
        float _S618 = gradientStopPosition_0(middle_3, kernelContext_22);
        if(_S618 <= value_13)
        {

#line 675
            low_5 = middle_3 + 1U;

#line 675
        }
        else
        {

#line 675
            high_6 = middle_3;

#line 675
        }

#line 672
    }

#line 678
    if(low_5 == count_9)
    {

#line 678
        float4 _S619 = gradientStopColor_0(count_9 - 1U, kernelContext_22);

#line 678
        return _S619;
    }

#line 679
    uint _S620 = low_5 - 1U;

#line 679
    float _S621 = gradientStopPosition_0(_S620, kernelContext_22);

#line 679
    float _S622 = gradientStopPosition_0(low_5, kernelContext_22);

#line 679
    float4 _S623 = gradientStopColor_0(_S620, kernelContext_22);

#line 679
    float4 _S624 = gradientStopColor_0(low_5, kernelContext_22);

    return mix(_S623, _S624, float4(clamp((value_13 - _S621) / (_S622 - _S621), 0.0f, 1.0f)) );
}

float4 ditherBatchedGradient_0(float4 color_1, KernelContext_0 thread* kernelContext_23)
{
    float _S625 = color_1.w;

#line 686
    if(_S625 <= 0.0f)
    {

#line 686
        return color_1;
    }

#line 686
    float3 _S626 = float3(_S625) ;

#line 691
    return float4(saturate(saturate(color_1.xyz / _S626) + float3(((fract(52.98291778564453125f * fract(dot(floor(kernelContext_23->gooFragmentPosition_0.xy + kernelContext_23->gooScrollDither_0), float2(0.06711056083440781f, 0.00583714991807938f)))) - 0.5f) / 255.0f)) ) * _S626, _S625);
}

void shadeLinearGradient_0(float2 point_31, float2 pointDx_8, float2 pointDy_8, KernelContext_0 thread* kernelContext_24)
{
    float2 direction_7 = (float4(kernelContext_24->gooPrimitiveBuffer_0[kernelContext_24->gooPrimitiveRecordOrdinal_0].params_0) ).zw - (float4(kernelContext_24->gooPrimitiveBuffer_0[kernelContext_24->gooPrimitiveRecordOrdinal_0].params_0) ).xy;

    float rounded_0 = gooRoundedRectCoverage_0(point_31, (float4(kernelContext_24->gooPrimitiveBuffer_0[kernelContext_24->gooPrimitiveRecordOrdinal_0].rect_0) ).zw, float4(kernelContext_24->gooPrimitiveBuffer_0[kernelContext_24->gooPrimitiveRecordOrdinal_0].radii_0) , pointDx_8, pointDy_8);

#line 698
    float4 _S627 = gradientInterpolateStops_0(clamp(dot(kernelContext_24->uv_0 - (float4(kernelContext_24->gooPrimitiveBuffer_0[kernelContext_24->gooPrimitiveRecordOrdinal_0].params_0) ).xy, direction_7) / max(dot(direction_7, direction_7), 0.00009999999747379f), 0.0f, 1.0f), kernelContext_24);

#line 698
    float4 _S628 = ditherBatchedGradient_0(_S627, kernelContext_24);
    kernelContext_24->outColor_0 = _S628 * float4(rounded_0) ;

    return;
}


#line 703
void shadeRadialGradient_0(float2 point_32, float2 pointDx_9, float2 pointDy_9, KernelContext_0 thread* kernelContext_25)
{


    float rounded_1 = gooRoundedRectCoverage_0(point_32, (float4(kernelContext_25->gooPrimitiveBuffer_0[kernelContext_25->gooPrimitiveRecordOrdinal_0].rect_0) ).zw, float4(kernelContext_25->gooPrimitiveBuffer_0[kernelContext_25->gooPrimitiveRecordOrdinal_0].radii_0) , pointDx_9, pointDy_9);

#line 707
    float4 _S629 = gradientInterpolateStops_0(clamp(length((kernelContext_25->uv_0 - (float4(kernelContext_25->gooPrimitiveBuffer_0[kernelContext_25->gooPrimitiveRecordOrdinal_0].params_0) ).xy) / max((float4(kernelContext_25->gooPrimitiveBuffer_0[kernelContext_25->gooPrimitiveRecordOrdinal_0].params_0) ).zw, float2(0.00009999999747379f) )), 0.0f, 1.0f), kernelContext_25);

#line 707
    float4 _S630 = ditherBatchedGradient_0(_S629, kernelContext_25);
    kernelContext_25->outColor_0 = _S630 * float4(rounded_1) ;

    return;
}

void shadeSampledImage_0(float2 uvDx_0, float2 uvDy_0, KernelContext_0 thread* kernelContext_26)
{
    float2 sourceUv_0 = (float4(kernelContext_26->gooPrimitiveBuffer_0[kernelContext_26->gooPrimitiveRecordOrdinal_0].params_0) ).xy + kernelContext_26->uv_0 * (float4(kernelContext_26->gooPrimitiveBuffer_0[kernelContext_26->gooPrimitiveRecordOrdinal_0].params_0) ).zw;
    float2 uvScale_0 = (float4(kernelContext_26->gooPrimitiveBuffer_0[kernelContext_26->gooPrimitiveRecordOrdinal_0].params_0) ).zw;

#line 716
    bool _S631;
    if(((float4(kernelContext_26->gooPrimitiveBuffer_0[kernelContext_26->gooPrimitiveRecordOrdinal_0].radii_0) ).y) > 0.5f)
    {

#line 717
        _S631 = any(((float4(kernelContext_26->gooPrimitiveBuffer_0[kernelContext_26->gooPrimitiveRecordOrdinal_0].stopPositions_0) ).xy) != (float2(1.0f) ));

#line 717
    }
    else
    {

#line 717
        _S631 = false;

#line 717
    }

#line 717
    float2 sourceUv_1;

#line 717
    float2 uvScale_1;

#line 717
    if(_S631)
    {
        float2 edge_6 = (as_type<float2>(((uint4(kernelContext_26->gooPrimitiveBuffer_0[kernelContext_26->gooPrimitiveRecordOrdinal_0].packedColors_0) ).xy)));

        float2 uvScale_2 = uvScale_0 * (float4(kernelContext_26->gooPrimitiveBuffer_0[kernelContext_26->gooPrimitiveRecordOrdinal_0].stopPositions_0) ).xy;

#line 721
        sourceUv_1 = clamp(sourceUv_0 * (float4(kernelContext_26->gooPrimitiveBuffer_0[kernelContext_26->gooPrimitiveRecordOrdinal_0].stopPositions_0) ).xy, edge_6, (float4(kernelContext_26->gooPrimitiveBuffer_0[kernelContext_26->gooPrimitiveRecordOrdinal_0].stopPositions_0) ).xy - edge_6);

#line 721
        uvScale_1 = uvScale_2;

#line 717
    }
    else
    {

#line 717
        sourceUv_1 = sourceUv_0;

#line 717
        uvScale_1 = uvScale_0;

#line 717
    }

#line 723
    float4 _S632 = ((kernelContext_26->imageTexture_texture_0).sample((kernelContext_26->imageTexture_sampler_0), (sourceUv_1), gradient2d((uvDx_0 * uvScale_1), (uvDy_0 * uvScale_1))));
    float opacity_0 = clamp((float4(kernelContext_26->gooPrimitiveBuffer_0[kernelContext_26->gooPrimitiveRecordOrdinal_0].radii_0) ).x, 0.0f, 1.0f);
    float alpha_0 = _S632.w * opacity_0;

#line 725
    float colorScale_0;
    if(((float4(kernelContext_26->gooPrimitiveBuffer_0[kernelContext_26->gooPrimitiveRecordOrdinal_0].radii_0) ).y) > 0.5f)
    {

#line 726
        colorScale_0 = opacity_0;

#line 726
    }
    else
    {

#line 726
        colorScale_0 = alpha_0;

#line 726
    }
    kernelContext_26->outColor_0 = float4(_S632.xyz * float3(colorScale_0) , alpha_0);
    return;
}


#line 739
struct BatchedUiFragmentOutput_0
{
    float4 color_2 [[color(0)]];
};


#line 739
struct pixelInput_0
{
    float2 uv_1 [[user(_SLANG_ATTR)]];
    [[flat]] float2 scrollDither_0 [[user(_SLANG_ATTR_1)]];
    [[flat]] uint scissorChainId_0 [[user(_SLANG_ATTR_2)]];
    [[flat]] uint primitiveRecordOrdinal_0 [[user(_SLANG_ATTR_3)]];
};


#line 745
[[fragment]] BatchedUiFragmentOutput_0 main_0(pixelInput_0 _S633 [[stage_in]], float4 position_1 [[position]], uint device* gooScissorBuffer_1 [[buffer(2)]], uint device* gooClipPathBuffer_1 [[buffer(3)]], GooPrimitiveRecord_natural_0 device* gooPrimitiveBuffer_1 [[buffer(0)]], uint device* gooStrokeBuffer_1 [[buffer(1)]], texture2d<float, access::sample> imageTexture_texture_1 [[texture(0)]], sampler imageTexture_sampler_1 [[sampler(0)]])
{

#line 745
    thread KernelContext_0 kernelContext_27;

#line 745
    (&kernelContext_27)->gooScissorBuffer_0 = gooScissorBuffer_1;

#line 745
    (&kernelContext_27)->gooClipPathBuffer_0 = gooClipPathBuffer_1;

#line 745
    (&kernelContext_27)->gooPrimitiveBuffer_0 = gooPrimitiveBuffer_1;

#line 745
    (&kernelContext_27)->gooStrokeBuffer_0 = gooStrokeBuffer_1;

#line 745
    (&kernelContext_27)->imageTexture_texture_0 = imageTexture_texture_1;

#line 745
    (&kernelContext_27)->imageTexture_sampler_0 = imageTexture_sampler_1;

    (&kernelContext_27)->uv_0 = _S633.uv_1;
    (&kernelContext_27)->gooScrollDither_0 = _S633.scrollDither_0;
    (&kernelContext_27)->gooClipDrawOrdinal_0 = _S633.scissorChainId_0;
    (&kernelContext_27)->gooPrimitiveRecordOrdinal_0 = _S633.primitiveRecordOrdinal_0;
    (&kernelContext_27)->gooFragmentPosition_0 = position_1;


    float2 uvDx_1 = dfdx(_S633.uv_1);
    float2 uvDy_1 = dfdy(_S633.uv_1);

#line 755
    float _S634 = gooClipCoverage_0(&kernelContext_27);

    if(_S634 <= 0.0f)
    {
        discard_fragment();

#line 757
    }



    float2 point_33 = _S633.uv_1 * (float4((&kernelContext_27)->gooPrimitiveBuffer_0[(&kernelContext_27)->gooPrimitiveRecordOrdinal_0].rect_0) ).zw;
    float2 pointDx_10 = uvDx_1 * (float4((&kernelContext_27)->gooPrimitiveBuffer_0[(&kernelContext_27)->gooPrimitiveRecordOrdinal_0].rect_0) ).zw;
    float2 pointDy_10 = uvDy_1 * (float4((&kernelContext_27)->gooPrimitiveBuffer_0[(&kernelContext_27)->gooPrimitiveRecordOrdinal_0].rect_0) ).zw;



    switch(((as_type<uint>(((float4((&kernelContext_27)->gooPrimitiveBuffer_0[(&kernelContext_27)->gooPrimitiveRecordOrdinal_0].transform1_0) ).w))) >> 1U) & 7U)
    {
    case 0U:
        {

#line 767
            shadeSolid_0(point_33, pointDx_10, pointDy_10, &kernelContext_27);



            break;
        }
    case 1U:
        {

#line 771
            shadeShadow_0(point_33, pointDx_10, pointDy_10, &kernelContext_27);


            break;
        }
    case 2U:
        {

#line 774
            shadeBorder_0(point_33, pointDx_10, pointDy_10, &kernelContext_27);


            break;
        }
    case 3U:
        {

#line 777
            shadeLinearGradient_0(point_33, pointDx_10, pointDy_10, &kernelContext_27);


            break;
        }
    case 4U:
        {

#line 780
            shadeRadialGradient_0(point_33, pointDx_10, pointDy_10, &kernelContext_27);


            break;
        }
    default:
        {

#line 783
            shadeSampledImage_0(uvDx_1, uvDy_1, &kernelContext_27);


            break;
        }
    }

#line 786
    bool _S635;

    if(((&kernelContext_27)->outColor_0.w) <= 0.0f)
    {

#line 788
        _S635 = all(((&kernelContext_27)->outColor_0.xyz) <= (float3(0.0f) ));

#line 788
    }
    else
    {

#line 788
        _S635 = false;

#line 788
    }

#line 788
    if(_S635)
    {
        discard_fragment();

#line 788
    }



    thread BatchedUiFragmentOutput_0 output_0;
    (&output_0)->color_2 = (&kernelContext_27)->outColor_0 * float4(_S634) ;
    return output_0;
}

