#include <metal_stdlib>
#include <metal_math>
#include <metal_texture>
using namespace metal;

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
    bool _S45;

    if(((gooPathWord_0(pathBuffer_4, baseWord_4, 1U)) & requiredRule_0) != 0U)
    {

#line 617
        _S45 = (gooPathHBandCount_0(pathBuffer_4, baseWord_4)) != 0U;

#line 617
    }
    else
    {

#line 617
        _S45 = false;

#line 617
    }
    if(_S45)
    {

#line 618
        _S45 = (gooPathVBandCount_0(pathBuffer_4, baseWord_4)) != 0U;

#line 618
    }
    else
    {

#line 618
        _S45 = false;

#line 618
    }
    if(_S45)
    {

#line 619
        _S45 = (gooPathCurveCount_0(pathBuffer_4, baseWord_4)) != 0U;

#line 619
    }
    else
    {

#line 619
        _S45 = false;

#line 619
    }

#line 616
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


#line 250
uint gooBandIndexAt_0(uint device* pathBuffer_10, const GooPathContext_0 thread* ctx_1, float coordinate_0, bool vertical_5, float offset_2)
{
    uint count_0 = gooPathBandCount_0(pathBuffer_10, ctx_1->baseWord_9, vertical_5);
    uint _S52 = gooPathBandBase_0(pathBuffer_10, ctx_1->baseWord_9, vertical_5);

#line 253
    uint low_1 = 0U;

#line 253
    uint high_1 = count_0;


    for(;;)
    {

#line 256
        if(low_1 < high_1)
        {
        }
        else
        {

#line 256
            break;
        }
        uint middle_0 = low_1 + (high_1 - low_1) / 2U;

#line 258
        GooAnalyticBand_0 _S53 = gooReadBand_0(pathBuffer_10, ctx_1, _S52 + middle_0 * 8U);

        if((_S53.maximum_0 - coordinate_0) >= offset_2)
        {

#line 260
            high_1 = middle_0;

#line 260
        }
        else
        {

#line 260
            low_1 = middle_0 + 1U;

#line 260
        }

#line 256
    }

#line 263
    if(count_0 == 0U)
    {

#line 263
        low_1 = 0U;

#line 263
    }
    else
    {

#line 263
        if(low_1 < count_0)
        {
        }
        else
        {

#line 263
            low_1 = count_0 - 1U;

#line 263
        }

#line 263
    }

#line 263
    return low_1;
}

GooAnalyticBand_0 gooBandAt_0(uint device* pathBuffer_11, const GooPathContext_0 thread* ctx_2, float coordinate_1, bool vertical_6, float offset_3)
{
    uint _S54 = gooPathBandBase_0(pathBuffer_11, ctx_2->baseWord_9, vertical_6);

#line 268
    uint _S55 = gooBandIndexAt_0(pathBuffer_11, ctx_2, coordinate_1, vertical_6, offset_3);

#line 268
    GooAnalyticBand_0 _S56 = gooReadBand_0(pathBuffer_11, ctx_2, _S54 + _S55 * 8U);

#line 268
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
    uint _S59 = ctx_4->baseWord_9;

#line 602
    GooQuadraticCurve_0 _S60 = gooCurveAt_0(pathBuffer_18, ctx_4, gooPathWord_0(pathBuffer_18, ctx_4->baseWord_9, indices_0 + band_0->forwardStart_0));

#line 602
    GooQuadraticCurve_0 _S61 = gooCurveAt_0(pathBuffer_18, ctx_4, gooPathWord_0(pathBuffer_18, _S59, indices_0 + band_0->reverseStart_0));

#line 602
    float3 near_0;


    if(vertical_7)
    {

#line 605
        near_0 = float3(_S60.start_0.y, _S60.control_0.y, _S60.finish_0.y);

#line 605
    }
    else
    {

#line 605
        near_0 = float3(_S60.start_0.x, _S60.control_0.x, _S60.finish_0.x);

#line 605
    }

#line 605
    float3 far_0;

    if(vertical_7)
    {

#line 607
        far_0 = float3(_S61.start_0.y, _S61.control_0.y, _S61.finish_0.y);

#line 607
    }
    else
    {

#line 607
        far_0 = float3(_S61.start_0.x, _S61.control_0.x, _S61.finish_0.x);

#line 607
    }

#line 607
    bool _S62;


    if(coordinate_2 < (min(min(near_0.x, near_0.y), near_0.z) - margin_0))
    {

#line 610
        _S62 = true;

#line 610
    }
    else
    {

#line 610
        _S62 = coordinate_2 > (max(max(far_0.x, far_0.y), far_0.z) + margin_0);

#line 610
    }

#line 609
    return _S62;
}


#line 311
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


#line 318
bool gooNearContourEndpoint_0(const GooQuadraticCurve_0 thread* curve_4, float2 point_3, float2 pixelsPerPath_1, bool vertical_14, float tolerance_0, bool thread* tangent_0)
{


    float2 first_3 = curve_4->start_0 - point_3;
    float2 last_0 = curve_4->finish_0 - point_3;
    float pixels_0 = gooRayCoord_0(pixelsPerPath_1, vertical_14);

#line 324
    bool firstNear_0;

    if((abs(gooSolveCoord_0(first_3, vertical_14))) <= tolerance_0)
    {

#line 326
        firstNear_0 = (abs(gooRayCoord_0(first_3, vertical_14)) * pixels_0) <= 0.5f;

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
    float _S66 = gooDirTolerance_0(curve_4, vertical_14);

#line 328
    float _S67 = gooCurveDeriv_0(curve_4, 0.0f, vertical_14);

    bool firstTangent_0 = (abs(_S67)) <= _S66;

#line 330
    float _S68 = gooCurveDeriv_0(curve_4, 1.0f, vertical_14);
    bool lastTangent_0 = (abs(_S68)) <= _S66;

#line 331
    bool _S69;
    if(firstNear_0)
    {

#line 332
        _S69 = firstTangent_0;

#line 332
    }
    else
    {

#line 332
        _S69 = false;

#line 332
    }

#line 332
    if(_S69)
    {

#line 332
        _S69 = true;

#line 332
    }
    else
    {

#line 332
        if(lastNear_0)
        {

#line 332
            _S69 = lastTangent_0;

#line 332
        }
        else
        {

#line 332
            _S69 = false;

#line 332
        }

#line 332
    }

#line 332
    *tangent_0 = _S69;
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


#line 215
bool gooRootAt_0(const GooAxisRoots_0 thread* roots_0, uint slot_0, float thread* root_1)
{
    *root_1 = 0.0f;

#line 217
    uint _S74 = roots_0->code_0;
    if((roots_0->code_0) == 0U)
    {

#line 218
        return false;
    }

#line 219
    if(slot_0 == 0U)
    {
        if((_S74 & 1U) == 0U)
        {

#line 221
            return false;
        }

#line 222
        *root_1 = roots_0->first_6;
        return true;
    }
    if(_S74 <= 1U)
    {

#line 225
        return false;
    }

#line 226
    *root_1 = roots_0->second_5;
    return true;
}


#line 196
float gooEndpointDirection_0(const GooQuadraticCurve_0 thread* curve_6, float root_2, bool vertical_16)
{
    float parameter_0 = clamp(root_2, 0.0f, 1.0f);

#line 198
    float _S75 = gooCurveDeriv_1(curve_6, parameter_0, vertical_16);


    float _S76 = abs(_S75);

#line 201
    float _S77 = gooDirTolerance_1(curve_6, vertical_16);

#line 201
    bool _S78;

#line 201
    if(_S76 <= _S77)
    {

#line 201
        if(parameter_0 <= 0.0f)
        {

#line 201
            _S78 = true;

#line 201
        }
        else
        {

#line 201
            _S78 = parameter_0 >= 1.0f;

#line 201
        }

#line 201
    }
    else
    {

#line 201
        _S78 = false;

#line 201
    }

#line 201
    float direction_0;

#line 201
    if(_S78)
    {

#line 201
        float _S79 = gooCurveDeriv_1(curve_6, abs(parameter_0 - 0.00009999999747379f), vertical_16);

#line 201
        direction_0 = _S79;

#line 201
    }
    else
    {

#line 201
        direction_0 = _S75;

#line 201
    }

    return direction_0;
}


#line 196
float gooEndpointDirection_1(const GooQuadraticCurve_0 thread* curve_7, float root_3, bool vertical_17)
{
    float parameter_1 = clamp(root_3, 0.0f, 1.0f);

#line 198
    float _S80 = gooCurveDeriv_1(curve_7, parameter_1, vertical_17);


    float _S81 = abs(_S80);

#line 201
    float _S82 = gooDirTolerance_1(curve_7, vertical_17);

#line 201
    bool _S83;

#line 201
    if(_S81 <= _S82)
    {

#line 201
        if(parameter_1 <= 0.0f)
        {

#line 201
            _S83 = true;

#line 201
        }
        else
        {

#line 201
            _S83 = parameter_1 >= 1.0f;

#line 201
        }

#line 201
    }
    else
    {

#line 201
        _S83 = false;

#line 201
    }

#line 201
    float direction_1;

#line 201
    if(_S83)
    {

#line 201
        float _S84 = gooCurveDeriv_1(curve_7, abs(parameter_1 - 0.00009999999747379f), vertical_17);

#line 201
        direction_1 = _S84;

#line 201
    }
    else
    {

#line 201
        direction_1 = _S80;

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
float gooRayDistance_0(const GooQuadraticCurve_0 thread* curve_9, float2 point_5, float root_4, bool forward_0, bool vertical_19)
{

#line 206
    thread GooQuadraticCurve_0 _S85 = *curve_9;

    (&_S85)->start_0 = (&_S85)->start_0 - point_5;
    (&_S85)->control_0 = (&_S85)->control_0 - point_5;
    (&_S85)->finish_0 = (&_S85)->finish_0 - point_5;
    float _S86 = clamp(root_4, 0.0f, 1.0f);

#line 211
    thread GooQuadraticCurve_0 _S87 = _S85;

#line 211
    float _S88 = gooCurveCoord_0(&_S87, _S86, vertical_19);

#line 211
    float _S89;
    if(forward_0)
    {

#line 212
        _S89 = _S88;

#line 212
    }
    else
    {

#line 212
        _S89 = - _S88;

#line 212
    }

#line 212
    return _S89;
}


#line 206
float gooRayDistance_1(const GooQuadraticCurve_0 thread* curve_10, float2 point_6, float root_5, bool forward_1, bool vertical_20)
{

#line 206
    thread GooQuadraticCurve_0 _S90 = *curve_10;

    (&_S90)->start_0 = (&_S90)->start_0 - point_6;
    (&_S90)->control_0 = (&_S90)->control_0 - point_6;
    (&_S90)->finish_0 = (&_S90)->finish_0 - point_6;
    float _S91 = clamp(root_5, 0.0f, 1.0f);

#line 211
    thread GooQuadraticCurve_0 _S92 = _S90;

#line 211
    float _S93 = gooCurveCoord_0(&_S92, _S91, vertical_20);

#line 211
    float _S94;
    if(forward_1)
    {

#line 212
        _S94 = _S93;

#line 212
    }
    else
    {

#line 212
        _S94 = - _S93;

#line 212
    }

#line 212
    return _S94;
}


#line 292
void gooAccumulateRootDirections_0(float distancePixels_0, float rootSign_0, bool includeWeight_0, float thread* value_2, float thread* weight_0, float thread* oppositeValue_0, float thread* oppositeWeight_0)
{
    bool _S95;

    if(isnan(distancePixels_0))
    {

#line 296
        _S95 = true;

#line 296
    }
    else
    {

#line 296
        _S95 = isinf(distancePixels_0);

#line 296
    }

#line 296
    if(_S95)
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
float2 gooNonZeroAxisCoverage_0(uint device* pathBuffer_20, const GooPathContext_0 thread* ctx_6, float2 point_7, float2 pixelsPerPath_2, const GooAnalyticBand_0 thread* band_1, bool vertical_21, float solveOffset_0, float tolerance_2, bool thread* nearEndpoint_0)
{
    float _S96;

#line 407
    bool _S97;

    *nearEndpoint_0 = false;
    bool forward_2 = (gooRayCoord_0(point_7, vertical_21)) < (band_1->split_0);

#line 410
    uint _S98 = ctx_6->baseWord_9;
    uint _S99 = gooPathIndexBase_0(pathBuffer_20, ctx_6->baseWord_9, vertical_21);

#line 411
    uint _S100;
    if(forward_2)
    {

#line 412
        _S100 = band_1->forwardStart_0;

#line 412
    }
    else
    {

#line 412
        _S100 = band_1->reverseStart_0;

#line 412
    }

#line 412
    uint _S101;
    if(forward_2)
    {

#line 413
        _S101 = band_1->forwardCount_0;

#line 413
    }
    else
    {

#line 413
        _S101 = band_1->reverseCount_0;

#line 413
    }
    uint _S102 = gooPathCurveCount_0(pathBuffer_20, _S98);
    thread float value_3 = 0.0f;
    thread float weight_1 = 0.0f;
    thread float oppositeValue_1 = 0.0f;
    thread float oppositeWeight_1 = 0.0f;

#line 418
    uint index_2 = 0U;
    for(;;)
    {

#line 419
        if(index_2 < _S101)
        {
        }
        else
        {

#line 419
            break;
        }
        uint curveIndex_0 = gooPathWord_0(pathBuffer_20, _S98, _S99 + _S100 + index_2);
        if(curveIndex_0 >= _S102)
        {

#line 422
            index_2 = index_2 + 1U;

#line 419
            continue;
        }

#line 419
        GooQuadraticCurve_0 _S103 = gooCurveAt_0(pathBuffer_20, ctx_6, curveIndex_0);

#line 419
        thread GooQuadraticCurve_0 _S104 = _S103;

#line 424
        thread bool tangent_1;

#line 424
        bool _S105 = gooNearContourEndpoint_0(&_S104, point_7, pixelsPerPath_2, vertical_21, tolerance_2, &tangent_1);

        if(*nearEndpoint_0)
        {

#line 426
            _S97 = true;

#line 426
        }
        else
        {

#line 426
            if(solveOffset_0 == 0.0f)
            {

#line 426
                _S97 = _S105;

#line 426
            }
            else
            {

#line 426
                _S97 = false;

#line 426
            }

#line 426
        }

#line 426
        *nearEndpoint_0 = _S97;

#line 426
        thread GooQuadraticCurve_0 _S106 = _S103;

#line 426
        GooAxisRoots_0 _S107 = gooSolveRoots_0(&_S106, point_7, vertical_21, solveOffset_0);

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
            thread GooAxisRoots_0 _S108 = _S107;

            thread float root_6;

#line 431
            bool _S109 = gooRootAt_0(&_S108, slot_1, &root_6);

#line 431
            bool _S110;
            if(_S109)
            {

#line 432
                _S110 = isfinite(root_6);

#line 432
            }
            else
            {

#line 432
                _S110 = false;

#line 432
            }

#line 432
            if(_S110)
            {

#line 432
                thread GooQuadraticCurve_0 _S111 = _S103;

#line 432
                float _S112 = gooEndpointDirection_0(&_S111, root_6, vertical_21);


                float _S113 = abs(_S112);

#line 435
                thread GooQuadraticCurve_0 _S114 = _S103;

#line 435
                float _S115 = gooDirTolerance_0(&_S114, vertical_21);

#line 435
                if(!(_S113 <= _S115))
                {

#line 435
                    thread GooQuadraticCurve_0 _S116 = _S103;

#line 435
                    float _S117 = gooRayDistance_0(&_S116, point_7, root_6, forward_2, vertical_21);


                    float _S118 = _S117 * gooRayCoord_0(pixelsPerPath_2, vertical_21);

#line 438
                    bool _S119;
                    if(vertical_21)
                    {

#line 439
                        _S119 = _S112 < 0.0f;

#line 439
                    }
                    else
                    {

#line 439
                        _S119 = _S112 > 0.0f;

#line 439
                    }

#line 439
                    if(_S119)
                    {

#line 439
                        _S96 = 1.0f;

#line 439
                    }
                    else
                    {

#line 439
                        _S96 = -1.0f;

#line 439
                    }

#line 437
                    gooAccumulateRootDirections_0(_S118, _S96, !tangent_1, &value_3, &weight_1, &oppositeValue_1, &oppositeWeight_1);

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
        _S96 = value_3;

#line 446
    }
    else
    {

#line 446
        _S96 = - value_3;

#line 446
    }

#line 446
    float _S120 = weight_1;

#line 446
    float _S121;
    if(forward_2)
    {

#line 447
        _S121 = - oppositeValue_1;

#line 447
    }
    else
    {

#line 447
        _S121 = oppositeValue_1;

#line 447
    }

#line 447
    float _S122 = oppositeWeight_1;
    if(oppositeWeight_1 > _S120)
    {

#line 448
        _S97 = true;

#line 448
    }
    else
    {

#line 448
        if(_S122 == _S120)
        {

#line 448
            _S97 = (abs(_S121)) > (abs(_S96));

#line 448
        }
        else
        {

#line 448
            _S97 = false;

#line 448
        }

#line 448
    }

#line 448
    if(_S97)
    {
        return float2(_S121, max(_S120, _S122));
    }
    return float2(_S96, max(_S120, _S122));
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
    thread GooRayAccumulator_0 _S123;

    (&_S123)->value_4 = value_5;
    (&_S123)->weight_2 = weight_3;
    (&_S123)->count_1 = count_2;
    (&_S123)->parity_0 = parity_1;
    (&_S123)->overflow_0 = overflow_1;

#line 47
    return _S123;
}


#line 230
bool gooRootHit_0(float2 point_8, const GooQuadraticCurve_0 thread* curve_11, float root_7, bool forward_3, float2 pixelsPerPath_3, bool vertical_22, float thread* distancePixels_1, float thread* direction_2)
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
    float _S124 = gooEndpointDirection_1(curve_11, root_7, vertical_22);
    *direction_2 = _S124;
    float _S125 = abs(_S124);

#line 244
    float _S126 = gooDirTolerance_1(curve_11, vertical_22);

#line 244
    if(_S125 <= _S126)
    {

#line 244
        return false;
    }

#line 244
    float _S127 = gooRayDistance_1(curve_11, point_8, root_7, forward_3, vertical_22);
    float _S128 = _S127 * gooRayCoord_0(pixelsPerPath_3, vertical_22);

#line 245
    *distancePixels_1 = _S128;

#line 245
    bool _S129;
    if(_S128 < -0.5f)
    {

#line 246
        _S129 = true;

#line 246
    }
    else
    {

#line 246
        _S129 = isnan(*distancePixels_1);

#line 246
    }

#line 246
    if(_S129)
    {

#line 246
        _S129 = true;

#line 246
    }
    else
    {

#line 246
        _S129 = isinf(*distancePixels_1);

#line 246
    }

#line 246
    if(_S129)
    {

#line 246
        return false;
    }

#line 247
    return true;
}


#line 282
bool gooRootFollows_0(float distance_1, uint curveIndex_1, uint slot_2, bool hasLast_0, float lastDistance_0, uint lastCurve_0, uint lastSlot_0)
{

#line 283
    bool _S130;

    if(!hasLast_0)
    {

#line 285
        _S130 = true;

#line 285
    }
    else
    {

#line 285
        _S130 = distance_1 > lastDistance_0;

#line 285
    }

#line 285
    if(_S130)
    {

#line 285
        return true;
    }

#line 286
    if(distance_1 < lastDistance_0)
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
bool gooRootPrecedes_0(float distance_2, uint curveIndex_2, uint slot_3, bool found_0, float bestDistance_0, uint bestCurve_0, uint bestSlot_0)
{

#line 273
    bool _S131;

    if(!found_0)
    {

#line 275
        _S131 = true;

#line 275
    }
    else
    {

#line 275
        _S131 = distance_2 < bestDistance_0;

#line 275
    }

#line 275
    if(_S131)
    {

#line 275
        return true;
    }

#line 276
    if(distance_2 > bestDistance_0)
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
void gooAccumulateEvenOddOrdered_0(uint device* pathBuffer_21, const GooPathContext_0 thread* ctx_7, float2 point_9, uint indices_1, uint start_1, uint count_3, bool forward_4, float2 pixelsPerPath_4, bool vertical_23, float solveOffset_1, uint totalParity_0, float thread* value_6, float thread* weight_4)
{

    float bestDistance_1;

#line 339
    float bestDistance_2;

#line 346
    uint _S132 = count_3 * 2U;

#line 346
    uint _S133 = ctx_7->baseWord_9;
    uint _S134 = gooPathCurveCount_0(pathBuffer_21, ctx_7->baseWord_9);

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
        if(iteration_0 < _S132)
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
            uint curveIndex_3 = gooPathWord_0(pathBuffer_21, _S133, indices_1 + start_1 + index_3);

#line 357
            bool found_2;

#line 357
            bool bestTangent_1;

#line 357
            uint bestCurve_2;

#line 357
            uint bestSlot_2;
            if(curveIndex_3 >= _S134)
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
            GooQuadraticCurve_0 _S135 = gooCurveAt_0(pathBuffer_21, ctx_7, curveIndex_3);

#line 355
            float _S136 = gooEndpointTolerance_0(ctx_7, point_9, pixelsPerPath_4, vertical_23);

#line 355
            thread GooQuadraticCurve_0 _S137 = _S135;

#line 360
            thread bool tangent_2;

#line 360
            bool _S138 = gooNearContourEndpoint_0(&_S137, point_9, pixelsPerPath_4, vertical_23, _S136, &tangent_2);

#line 360
            thread GooQuadraticCurve_0 _S139 = _S135;

#line 360
            GooAxisRoots_0 _S140 = gooSolveRoots_0(&_S139, point_9, vertical_23, solveOffset_1);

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
                thread GooAxisRoots_0 _S141 = _S140;

                thread float root_8;

#line 367
                bool _S142 = gooRootAt_0(&_S141, slot_4, &root_8);
                if(!_S142)
                {

#line 368
                    slot_4 = slot_4 + 1U;

#line 365
                    continue;
                }

#line 365
                thread GooQuadraticCurve_0 _S143 = _S135;



                thread float distancePixels_2;
                thread float direction_3;

#line 370
                bool _S144 = gooRootHit_0(point_9, &_S143, root_8, forward_4, pixelsPerPath_4, vertical_23, &distancePixels_2, &direction_3);

#line 370
                bool _S145;


                if(!_S144)
                {

#line 373
                    _S145 = true;

#line 373
                }
                else
                {

#line 373
                    _S145 = distancePixels_2 >= 0.5f;

#line 373
                }

#line 373
                bool _S146;
                if(_S145)
                {

#line 374
                    _S146 = true;

#line 374
                }
                else
                {

#line 374
                    _S146 = !gooRootFollows_0(distancePixels_2, curveIndex_3, slot_4, hasLast_1, lastDistance_1, lastCurve_1, lastSlot_1);

#line 374
                }

#line 371
                if(_S146)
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
        float _S147 = *weight_4;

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
        *weight_4 = max(_S147, bestDistance_2);
        uint _S148 = fractionalCount_0 + 1U;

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
        fractionalCount_0 = _S148;

#line 348
    }

#line 401
    uint _S149 = fractionalCount_0 & 1U;
    if((totalParity_0 ^ _S149) != 0U)
    {

#line 402
        if(_S149 == 0U)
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
float2 gooAxisCoverageAt_0(uint device* pathBuffer_22, const GooPathContext_0 thread* ctx_8, float2 point_10, float2 pixelsPerPath_5, const GooAnalyticBand_0 thread* band_2, bool vertical_24, float solveOffset_2, bool thread* nearEndpoint_1)
{
    GooRayAccumulator_0 forwardRay_0;

#line 457
    uint slot_5;

#line 457
    uint side_0;

#line 457
    bool _S150;

#line 457
    float _S151;

#line 457
    uint insert_0;

    *nearEndpoint_1 = false;

#line 459
    float _S152 = gooEndpointTolerance_0(ctx_8, point_10, pixelsPerPath_5, vertical_24);

    if((ctx_8->fillRule_1) != 1U)
    {

#line 461
        float2 _S153 = gooNonZeroAxisCoverage_0(pathBuffer_22, ctx_8, point_10, pixelsPerPath_5, band_2, vertical_24, solveOffset_2, _S152, nearEndpoint_1);

        return _S153;
    }

    bool forward_5 = (gooRayCoord_0(point_10, vertical_24)) < (band_2->split_0);

#line 466
    uint _S154 = ctx_8->baseWord_9;
    uint _S155 = gooPathIndexBase_0(pathBuffer_22, ctx_8->baseWord_9, vertical_24);
    uint _S156 = gooPathCurveCount_0(pathBuffer_22, _S154);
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
    GooRayAccumulator_0 _S157 = GooRayAccumulator_x24init_0(0.0f, 0.0f, 0U, 0U, false);

#line 470
    uint _S158 = band_2->forwardStart_0;

#line 470
    uint _S159 = band_2->forwardCount_0;

#line 470
    GooRayAccumulator_0 forwardRay_1 = _S157;

#line 470
    GooRayAccumulator_0 reverseRay_0 = _S157;

#line 470
    uint index_5 = 0U;



    for(;;)
    {

#line 474
        if(index_5 < _S159)
        {
        }
        else
        {

#line 474
            break;
        }
        uint curveIndex_4 = gooPathWord_0(pathBuffer_22, _S154, _S155 + _S158 + index_5);
        if(curveIndex_4 >= _S156)
        {

#line 477
            index_5 = index_5 + 1U;

#line 474
            continue;
        }

#line 474
        GooQuadraticCurve_0 _S160 = gooCurveAt_0(pathBuffer_22, ctx_8, curveIndex_4);

#line 474
        thread GooQuadraticCurve_0 _S161 = _S160;

#line 479
        thread bool tangent_3;

#line 479
        bool _S162 = gooNearContourEndpoint_0(&_S161, point_10, pixelsPerPath_5, vertical_24, _S152, &tangent_3);

        if(*nearEndpoint_1)
        {

#line 481
            _S150 = true;

#line 481
        }
        else
        {

#line 481
            if(solveOffset_2 == 0.0f)
            {

#line 481
                _S150 = _S162;

#line 481
            }
            else
            {

#line 481
                _S150 = false;

#line 481
            }

#line 481
        }

#line 481
        *nearEndpoint_1 = _S150;

#line 481
        thread GooQuadraticCurve_0 _S163 = _S160;

#line 481
        GooAxisRoots_0 _S164 = gooSolveRoots_0(&_S163, point_10, vertical_24, solveOffset_2);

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
            thread GooAxisRoots_0 _S165 = _S164;

            thread float root_9;

#line 486
            bool _S166 = gooRootAt_0(&_S165, slot_5, &root_9);

#line 486
            GooRayAccumulator_0 forwardRay_2;

#line 486
            GooRayAccumulator_0 reverseRay_2;
            if(!_S166)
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
                thread GooQuadraticCurve_0 _S167 = _S160;
                thread float distancePixels_3;
                thread float direction_4;

#line 493
                bool _S168 = gooRootHit_0(point_10, &_S167, root_9, forwardSide_0, pixelsPerPath_5, vertical_24, &distancePixels_3, &direction_4);
                if(!_S168)
                {

                    side_0 = side_0 + 1U;

#line 489
                    continue;
                }

#line 499
                thread GooRayAccumulator_0 ray_0;

#line 499
                GooRayAccumulator_0 _S169;

#line 499
                if(forwardSide_0)
                {

#line 499
                    _S169 = forwardRay_2;

#line 499
                }
                else
                {

#line 499
                    _S169 = reverseRay_2;

#line 499
                }

#line 499
                ray_0 = _S169;
                float _S170 = (&ray_0)->weight_2;

#line 500
                if(tangent_3)
                {

#line 500
                    _S151 = 0.0f;

#line 500
                }
                else
                {

#line 500
                    _S151 = clamp(1.0f - abs(distancePixels_3) * 2.0f, 0.0f, 1.0f);

#line 500
                }

#line 500
                (&ray_0)->weight_2 = max(_S170, _S151);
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
                        uint _S171 = (&ray_0)->count_1;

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
                                insert_0 = _S171;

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
                            uint _S172 = base_2 + move_0;

#line 522
                            distances_0[_S172] = distances_0[_S172 - 1U];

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
                index_5 = _S158;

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
                side_0 = _S159;

#line 544
            }
            else
            {

#line 544
                side_0 = band_2->reverseCount_0;

#line 544
            }

#line 544
            gooAccumulateEvenOddOrdered_0(pathBuffer_22, ctx_8, point_10, _S155, index_5, side_0, forwardSide_1, pixelsPerPath_5, vertical_24, solveOffset_2, (&ray_1)->parity_0, &(&ray_1)->value_4, &(&ray_1)->weight_2);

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
                    _S151 = amount_1;

#line 554
                }
                else
                {

#line 554
                    _S151 = - amount_1;

#line 554
                }

#line 554
                (&ray_1)->value_4 = (&ray_1)->value_4 + _S151;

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
                    _S151 = 1.0f;

#line 557
                }
                else
                {

#line 557
                    _S151 = -1.0f;

#line 557
                }

#line 557
                (&ray_1)->value_4 = (&ray_1)->value_4 + _S151;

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
    float _S173 = opposite_0.y;

#line 567
    float _S174 = primary_0.y;

#line 567
    if(_S173 > _S174)
    {

#line 567
        _S150 = true;

#line 567
    }
    else
    {

#line 567
        if(_S173 == _S174)
        {

#line 567
            _S150 = (abs(opposite_0.x)) > (abs(primary_0.x));

#line 567
        }
        else
        {

#line 567
            _S150 = false;

#line 567
        }

#line 567
    }

#line 567
    if(_S150)
    {
        return float2(opposite_0.x, max(_S174, _S173));
    }
    return float2(primary_0.x, max(_S174, _S173));
}

float2 gooAxisCoverage_0(uint device* pathBuffer_23, const GooPathContext_0 thread* ctx_9, float2 point_11, float2 pixelsPerPath_6, const GooAnalyticBand_0 thread* band_3, bool vertical_25)
{

#line 574
    float _S175 = gooEndpointTolerance_0(ctx_9, point_11, pixelsPerPath_6, vertical_25);

    float _S176 = _S175 * 2.0f;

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
        bool _S177 = sample_0 == 0U;

#line 581
        float offset_5;

#line 581
        if(_S177)
        {

#line 581
            offset_5 = 0.0f;

#line 581
        }
        else
        {

#line 581
            if(sample_0 == 1U)
            {

#line 581
                offset_5 = - _S176;

#line 581
            }
            else
            {

#line 581
                offset_5 = _S176;

#line 581
            }

#line 581
        }

#line 581
        GooAnalyticBand_0 sampleBand_0;
        if(_S177)
        {

#line 582
            sampleBand_0 = *band_3;

#line 582
        }
        else
        {

#line 582
            GooAnalyticBand_0 _S178 = gooBandAt_0(pathBuffer_23, ctx_9, gooSolveCoord_0(point_11, vertical_25), vertical_25, offset_5);

#line 582
            sampleBand_0 = _S178;

#line 582
        }

#line 582
        thread GooAnalyticBand_0 _S179 = sampleBand_0;

        thread bool nearEndpoint_2;

#line 584
        float2 _S180 = gooAxisCoverageAt_0(pathBuffer_23, ctx_9, point_11, pixelsPerPath_6, &_S179, vertical_25, offset_5, &nearEndpoint_2);

        if(_S177)
        {
            if(!nearEndpoint_2)
            {

#line 588
                return _S180;
            }

#line 586
        }
        else
        {



            float value_8 = value_7 + _S180.x * 0.5f;

#line 592
            weight_5 = max(weight_5, _S180.y);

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
    (&ctx_10)->extent_2 = float2(gooPathFloat_0(pathBuffer_24, baseWord_16, 10U), gooPathFloat_0(pathBuffer_24, baseWord_16, 11U)) - headerOrigin_0;

#line 631
    float2 point_12;
    if(subtractHeaderOrigin_0)
    {

#line 632
        point_12 = pathPos_0 - headerOrigin_0;

#line 632
    }
    else
    {

#line 632
        point_12 = pathPos_0;

#line 632
    }
    float2 pixels_1 = max(pixelsPerPath_7, float2(0.0000152587890625f) );
    float2 margin_1 = float2(1.0f)  / pixels_1;
    float _S181 = point_12.x;

#line 635
    float _S182 = margin_1.x;

#line 635
    bool _S183;

#line 635
    if(_S181 < (- _S182))
    {

#line 635
        _S183 = true;

#line 635
    }
    else
    {

#line 635
        _S183 = (point_12.y) < (- margin_1.y);

#line 635
    }
    if(_S183)
    {

#line 636
        _S183 = true;

#line 636
    }
    else
    {

#line 636
        _S183 = _S181 > ((&ctx_10)->extent_2.x + _S182);

#line 636
    }

#line 636
    if(_S183)
    {

#line 636
        _S183 = true;

#line 636
    }
    else
    {

#line 636
        _S183 = (point_12.y) > ((&ctx_10)->extent_2.y + margin_1.y);

#line 636
    }

#line 635
    if(_S183)
    {

        return 0.0f;
    }
    float _S184 = point_12.y;

#line 640
    thread GooPathContext_0 _S185 = ctx_10;

#line 640
    GooAnalyticBand_0 _S186 = gooBandAt_0(pathBuffer_24, &_S185, _S184, false, 0.0f);

#line 640
    thread GooPathContext_0 _S187 = ctx_10;

#line 640
    GooAnalyticBand_0 _S188 = gooBandAt_0(pathBuffer_24, &_S187, _S181, true, 0.0f);

    float _S189 = 1.0f / pixels_1.x;

#line 642
    thread GooPathContext_0 _S190 = ctx_10;

#line 642
    thread GooAnalyticBand_0 _S191 = _S186;

#line 642
    bool _S192 = gooOutsideBand_0(pathBuffer_24, &_S190, _S181, _S189, &_S191, false);
    if(_S192)
    {

#line 643
        float _S193 = 1.0f / pixels_1.y;

#line 643
        thread GooPathContext_0 _S194 = ctx_10;

#line 643
        thread GooAnalyticBand_0 _S195 = _S188;

#line 643
        bool _S196 = gooOutsideBand_0(pathBuffer_24, &_S194, _S184, _S193, &_S195, true);

#line 643
        _S183 = _S196;

#line 643
    }
    else
    {

#line 643
        _S183 = false;

#line 643
    }

#line 642
    if(_S183)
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
            band_4 = _S188;

#line 652
        }
        else
        {

#line 652
            band_4 = _S186;

#line 652
        }

#line 652
        thread GooPathContext_0 _S197 = ctx_10;

#line 652
        thread GooAnalyticBand_0 _S198 = band_4;

#line 652
        float2 _S199 = gooAxisCoverage_0(pathBuffer_24, &_S197, point_12, pixels_1, &_S198, vertical_26);
        axes_0[axis_0] = _S199;

#line 649
        axis_0 = axis_0 + 1U;

#line 649
    }

#line 657
    float _S200 = axes_0[int(0)].x;

#line 657
    float _S201 = axes_0[int(0)].y;

#line 657
    float _S202 = axes_0[int(1)].x;

#line 657
    float _S203 = axes_0[int(1)].y;

    return clamp(max(abs(_S200 * _S201 + _S202 * _S203) / max(_S201 + _S203, 0.0000152587890625f), min(abs(_S200), abs(_S202))), 0.0f, 1.0f);
}


#line 659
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


#line 10 "/work/Goo/Shaders/Vulkan/Source/backdrop_blur.frag.slang"
struct BackdropBlurPushConstants_0
{
    float4 grabRect_0;
    float4 pyramidScale_0;
};


#line 5522 "core.meta.slang"
struct KernelContext_0
{
    GooPrimitiveRecord_natural_0 device* gooPrimitiveBuffer_0;
    uint device* gooScissorBuffer_0;
    uint device* gooClipPathBuffer_0;
    BackdropBlurPushConstants_0 constant* blurPc_0;
    texture2d<float, access::sample> backdropPyramid_texture_0;
    sampler backdropPyramid_sampler_0;
    float2 uv_0;
    uint gooClipDrawOrdinal_0;
    uint gooPrimitiveRecordOrdinal_0;
    float4 gooFragmentPosition_0;
    float4 outColor_0;
};


#line 73 "/work/Goo/Shaders/Vulkan/Source/batched_scissor.slang"
float gooEvaluateScissorPathRecord_0(uint recordBase_0, float2 screen_0, KernelContext_0 thread* kernelContext_0)
{

    float _S204 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 4U])));
    float _S205 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 5U])));
    float _S206 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 6U])));
    float _S207 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 7U])));

    float _S208 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 8U])));
    float _S209 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 9U])));
    float _S210 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 10U])));
    float _S211 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 11U])));

    float _S212 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 12U])));
    float _S213 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 13U])));
    float _S214 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 14U])));
    float _S215 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 15U])));

    float _S216 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 16U])));
    float _S217 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 17U])));
    float _S218 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 18U])));
    float _S219 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[recordBase_0 + 19U])));
    uint pathWordOffset_0 = kernelContext_0->gooScissorBuffer_0[recordBase_0 + 21U];
    uint fillRule_3 = kernelContext_0->gooScissorBuffer_0[recordBase_0 + 22U];

#line 96
    bool _S220;


    if(_S215 > 0.0f)
    {

#line 99
        _S220 = _S219 > 0.0f;

#line 99
    }
    else
    {

#line 99
        _S220 = false;

#line 99
    }

#line 99
    float borderCoverage_0;

#line 99
    if(_S220)
    {
        float3 borderH_0 = float3(screen_0, 1.0f);

#line 106
        float borderCoverage_1 = gooRoundedRectCoverage_0(float2(dot(float3(_S212, _S213, _S214), borderH_0), dot(float3(_S216, _S217, _S218), borderH_0)), float2(_S215, _S219), float4(0.0f) , float2(_S212, _S216), float2(_S213, _S217));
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



    return gooEvaluatePathCoverage_0(kernelContext_0->gooClipPathBuffer_0, pathWordOffset_0, fillRule_3, float2(dot(float3(_S204, _S205, _S206), screenH_0), dot(float3(_S208, _S209, _S210), screenH_0)), float2(_S207, _S211), true) * borderCoverage_0;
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


    float _S221 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 1U])));
    float _S222 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 2U])));
    float _S223 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 3U])));
    float _S224 = screen_1.x;

#line 140
    bool _S225;

#line 140
    if(_S224 < (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0]))))
    {

#line 140
        _S225 = true;

#line 140
    }
    else
    {

#line 140
        _S225 = (screen_1.y) < _S221;

#line 140
    }
    if(_S225)
    {

#line 141
        _S225 = true;

#line 141
    }
    else
    {

#line 141
        _S225 = _S224 >= _S222;

#line 141
    }

#line 141
    if(_S225)
    {

#line 141
        _S225 = true;

#line 141
    }
    else
    {

#line 141
        _S225 = (screen_1.y) >= _S223;

#line 141
    }

#line 140
    if(_S225)
    {

        return 0.0f;
    }
    if(kind_0 == 1U)
    {


        float _S226 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 17U])));
        float _S227 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 18U])));
        float _S228 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 19U])));
        if(_S224 >= (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 16U]))))
        {

#line 152
            _S225 = (screen_1.y) >= _S226;

#line 152
        }
        else
        {

#line 152
            _S225 = false;

#line 152
        }
        if(_S225)
        {

#line 153
            _S225 = _S224 <= _S227;

#line 153
        }
        else
        {

#line 153
            _S225 = false;

#line 153
        }

#line 153
        if(_S225)
        {

#line 153
            _S225 = (screen_1.y) <= _S228;

#line 153
        }
        else
        {

#line 153
            _S225 = false;

#line 153
        }

#line 152
        if(_S225)
        {

            return 1.0f;
        }

        float _S229 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 4U])));
        float _S230 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 5U])));



        float _S231 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 8U])));
        float _S232 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 9U])));

#line 172
        float3 screenH_1 = float3(screen_1, 1.0f);

        float2 size_3 = float2((as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 7U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 11U]))));


        return gooRoundedRectCoverage_0(float2(dot(float3(_S229, _S230, (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 6U])))), screenH_1), dot(float3(_S231, _S232, (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 10U])))), screenH_1)), size_3, gooNormalizeRadii_0(size_3, float4((as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 12U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 13U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 14U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 15U]))))), float2(_S229, _S231), float2(_S230, _S232));
    }
    if(kind_0 == 3U)
    {


        float _S233 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 17U])));
        float _S234 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 18U])));
        float _S235 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 19U])));
        if(_S224 >= (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 16U]))))
        {

#line 186
            _S225 = (screen_1.y) >= _S233;

#line 186
        }
        else
        {

#line 186
            _S225 = false;

#line 186
        }
        if(_S225)
        {

#line 187
            _S225 = _S224 <= _S234;

#line 187
        }
        else
        {

#line 187
            _S225 = false;

#line 187
        }

#line 187
        if(_S225)
        {

#line 187
            _S225 = (screen_1.y) <= _S235;

#line 187
        }
        else
        {

#line 187
            _S225 = false;

#line 187
        }

#line 186
        if(_S225)
        {

            return 1.0f;
        }

#line 195
        float _S236 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 7U])));

#line 200
        float _S237 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 11U])));

        float _S238 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 12U])));
        float _S239 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 13U])));
        float _S240 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 14U])));
        float _S241 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 15U])));
        float3 screenH_2 = float3(screen_1, 1.0f);
        float _S242 = dot(float3((as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 4U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 5U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 6U])))), screenH_2);

#line 207
        float _S243 = dot(float3((as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 8U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 9U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 10U])))), screenH_2);

#line 207
        float cov_0;


        if(_S241 > 0.0f)
        {

#line 210
            cov_0 = saturate(_S242 / _S241);

#line 210
        }
        else
        {

#line 210
            cov_0 = 1.0f;

#line 210
        }
        if(_S238 > 0.0f)
        {

#line 211
            cov_0 = cov_0 * saturate(_S243 / _S238);

#line 211
        }
        if(_S239 > 0.0f)
        {

#line 212
            cov_0 = cov_0 * saturate((_S236 - _S242) / _S239);

#line 212
        }
        if(_S240 > 0.0f)
        {

#line 213
            cov_0 = cov_0 * saturate((_S237 - _S243) / _S240);

#line 213
        }
        return cov_0;
    }

#line 214
    float _S244 = gooEvaluateScissorPathRecord_0(entryBase_0, screen_1, kernelContext_1);

#line 219
    return _S244;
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
    uint _S245 = min(kernelContext_2->gooScissorBuffer_0[chainBase_0], 10U);
    if(_S245 == 0U)
    {
        return 1.0f;
    }

#line 262
    float2 _S246 = fragPos_0 * float2((as_type<float>((kernelContext_2->gooScissorBuffer_0[chainBase_0 + 12U]))), (as_type<float>((kernelContext_2->gooScissorBuffer_0[chainBase_0 + 13U])))) + float2((as_type<float>((kernelContext_2->gooScissorBuffer_0[chainBase_0 + 14U]))), (as_type<float>((kernelContext_2->gooScissorBuffer_0[chainBase_0 + 15U]))));

#line 262
    uint index_6 = 0U;

#line 262
    float coverage_0 = 1.0f;

#line 268
    for(;;)
    {

#line 268
        if(index_6 < _S245)
        {
        }
        else
        {

#line 268
            break;
        }

#line 268
        float _S247 = gooScissorRecordCoverage_0(kernelContext_2->gooScissorBuffer_0[chainBase_0 + 1U + index_6], _S246, kernelContext_2);


        float coverage_1 = coverage_0 * _S247;
        if(coverage_1 <= 0.0f)
        {
            return 0.0f;
        }

#line 268
        index_6 = index_6 + 1U;

#line 268
        coverage_0 = coverage_1;

#line 268
    }

#line 277
    return coverage_0;
}


#line 8 "/work/Goo/Shaders/Vulkan/Source/clip_chain.slang"
float gooClipCoverage_0(KernelContext_0 thread* kernelContext_3)
{

#line 8
    float _S248 = gooScissorChainCoverage_0(kernelContext_3->gooClipDrawOrdinal_0, kernelContext_3->gooFragmentPosition_0.xy, kernelContext_3);

    return _S248;
}


#line 27 "/work/Goo/Shaders/Vulkan/Source/backdrop_blur.frag.slang"
void computeAxisKernel_0(float sigma_0, float4 thread* offsets_0, float4 thread* weights_0, int thread* pairCount_0)
{

#line 33
    float4 _S249 = float4(0.0f) ;

#line 33
    *offsets_0 = _S249;
    *weights_0 = _S249;
    *pairCount_0 = int(0);
    if(sigma_0 <= 0.05000000074505806f)
    {
        return;
    }
    float ratio_0 = exp(-0.5f / (sigma_0 * sigma_0));
    float _S250 = ratio_0 * ratio_0;

    float _S251 = min(sigma_0 * 3.0f, 8.0f);

#line 43
    int tap_0 = int(0);

#line 43
    float ratio_1 = ratio_0;

#line 43
    float sampleWeight_0 = 1.0f;

    for(;;)
    {

#line 45
        if(tap_0 < int(4))
        {
        }
        else
        {

#line 45
            break;
        }
        int near_1 = int(1) + tap_0 * int(2);
        float _S252 = float(near_1);

#line 48
        if(_S252 > _S251)
        {
            break;
        }
        float far_1 = float(near_1 + int(1));
        float sampleWeight_1 = sampleWeight_0 * ratio_1;
        float ratio_2 = ratio_1 * _S250;

        float sampleWeight_2 = sampleWeight_1 * ratio_2;
        float ratio_3 = ratio_2 * _S250;

        float pairWeight_0 = sampleWeight_1 + sampleWeight_2;
        if(pairWeight_0 <= 0.0f)
        {
            break;
        }
        float off_0 = (_S252 * sampleWeight_1 + far_1 * sampleWeight_2) / pairWeight_0;
        if(tap_0 == int(0))
        {

#line 65
            (*offsets_0).x = off_0;

#line 65
            (*weights_0).x = pairWeight_0;

#line 65
        }
        else
        {

#line 66
            if(tap_0 == int(1))
            {

#line 66
                (*offsets_0).y = off_0;

#line 66
                (*weights_0).y = pairWeight_0;

#line 66
            }
            else
            {

#line 67
                if(tap_0 == int(2))
                {

#line 67
                    (*offsets_0).z = off_0;

#line 67
                    (*weights_0).z = pairWeight_0;

#line 67
                }
                else
                {

#line 68
                    (*offsets_0).w = off_0;

#line 68
                    (*weights_0).w = pairWeight_0;

#line 67
                }

#line 66
            }

#line 65
        }



        int _S253 = tap_0 + int(1);

#line 69
        *pairCount_0 = _S253;

#line 45
        tap_0 = _S253;

#line 45
        ratio_1 = ratio_3;

#line 45
        sampleWeight_0 = sampleWeight_2;

#line 45
    }

#line 71
    return;
}


#line 19
float axisTap_0(float4 values_0, int index_7)
{
    if(index_7 == int(0))
    {

#line 21
        return values_0.x;
    }

#line 22
    if(index_7 == int(1))
    {

#line 22
        return values_0.y;
    }

#line 23
    if(index_7 == int(2))
    {

#line 23
        return values_0.z;
    }

#line 24
    return values_0.w;
}


#line 73
void shade_0(KernelContext_0 thread* kernelContext_4)
{

#line 73
    float _S254;

    float _S255 = (float4(kernelContext_4->gooPrimitiveBuffer_0[kernelContext_4->gooPrimitiveRecordOrdinal_0].radii_0) ).x;

#line 75
    float _S256 = gooClipCoverage_0(kernelContext_4);

#line 75
    float mask_0 = saturate(_S255 * _S256);
    float2 contentScale_0 = kernelContext_4->blurPc_0->pyramidScale_0.xy;
    float2 invBacking0_0 = kernelContext_4->blurPc_0->pyramidScale_0.zw;

#line 77
    float2 _S257 = float2(0.5f) ;
    float2 edge0_0 = _S257 * invBacking0_0;
    float2 maxUv0_0 = max(edge0_0, contentScale_0 - edge0_0);


    float2 baseUv_0 = (((float4(kernelContext_4->gooPrimitiveBuffer_0[kernelContext_4->gooPrimitiveRecordOrdinal_0].stopPositions_0) ).zw + kernelContext_4->uv_0 * (float4(kernelContext_4->gooPrimitiveBuffer_0[kernelContext_4->gooPrimitiveRecordOrdinal_0].rect_0) ).zw) * (float4(kernelContext_4->gooPrimitiveBuffer_0[kernelContext_4->gooPrimitiveRecordOrdinal_0].stopPositions_0) ).xy - kernelContext_4->blurPc_0->grabRect_0.xy) * kernelContext_4->blurPc_0->grabRect_0.zw;

#line 87
    float sigmaX_0 = (float4(kernelContext_4->gooPrimitiveBuffer_0[kernelContext_4->gooPrimitiveRecordOrdinal_0].radii_0) ).y;
    float sigmaY_0 = (float4(kernelContext_4->gooPrimitiveBuffer_0[kernelContext_4->gooPrimitiveRecordOrdinal_0].radii_0) ).z;
    float _S258 = (float4(kernelContext_4->gooPrimitiveBuffer_0[kernelContext_4->gooPrimitiveRecordOrdinal_0].radii_0) ).w;

#line 89
    bool _S259;
    if(mask_0 <= 0.0f)
    {

#line 90
        _S259 = true;

#line 90
    }
    else
    {

#line 90
        if(sigmaX_0 <= 0.05000000074505806f)
        {

#line 90
            _S259 = sigmaY_0 <= 0.05000000074505806f;

#line 90
        }
        else
        {

#line 90
            _S259 = false;

#line 90
        }

#line 90
    }

#line 90
    if(_S259)
    {
        discard_fragment();

#line 90
    }

#line 90
    float varX_0 = 0.0f;

#line 90
    float varY_0 = 0.0f;

#line 90
    int level_0 = int(0);

#line 90
    float scale_1 = 1.0f;

#line 100
    for(;;)
    {

#line 100
        float _S260 = float(level_0);

#line 100
        _S254 = _S260;

#line 100
        if(_S260 < _S258)
        {
        }
        else
        {

#line 100
            break;
        }
        float _S261 = sigmaX_0 * sigmaX_0;
        float _S262 = sigmaY_0 * sigmaY_0;
        if((max(sqrt(max(0.0f, _S261 - varX_0)) / scale_1, sqrt(max(0.0f, _S262 - varY_0)) / scale_1)) <= 1.45000004768371582f)
        {
            break;
        }
        float stepVar_0 = 0.75f * scale_1 * scale_1;
        float nextVarX_0 = varX_0 + stepVar_0;
        float nextVarY_0 = varY_0 + stepVar_0;
        if(nextVarX_0 > _S261)
        {

#line 111
            _S259 = nextVarY_0 > _S262;

#line 111
        }
        else
        {

#line 111
            _S259 = false;

#line 111
        }

#line 111
        if(_S259)
        {
            break;
        }

        float _S263 = min(nextVarY_0, _S262);
        int _S264 = level_0 + int(1);
        float scale_2 = scale_1 * 2.0f;

#line 118
        varX_0 = min(nextVarX_0, _S261);

#line 118
        varY_0 = _S263;

#line 118
        level_0 = _S264;

#line 118
        scale_1 = scale_2;

#line 100
    }

#line 122
    float residualY_0 = sqrt(max(0.0f, sigmaY_0 * sigmaY_0 - varY_0)) / scale_1;

    float2 texelL_0 = invBacking0_0 * float2(scale_1) ;
    float2 edgeL_0 = _S257 * texelL_0;
    float2 _S265 = max(edgeL_0, contentScale_0 - edgeL_0);


    thread float4 offsetsX_0;
    thread float4 weightsX_0;
    thread int pairsX_0;
    computeAxisKernel_0(sqrt(max(0.0f, sigmaX_0 * sigmaX_0 - varX_0)) / scale_1, &offsetsX_0, &weightsX_0, &pairsX_0);

    thread float4 offsetsY_0;
    thread float4 weightsY_0;
    thread int pairsY_0;
    computeAxisKernel_0(residualY_0, &offsetsY_0, &weightsY_0, &pairsY_0);

    float4 _S266 = float4(0.0f) ;

    int _S267 = pairsX_0 + int(1);
    int _S268 = pairsY_0 + int(1);

#line 142
    int iy_0 = int(0);

#line 142
    float4 total_0 = _S266;

#line 142
    float totalWeight_0 = 0.0f;

    for(;;)
    {

#line 144
        if(iy_0 < _S268)
        {
        }
        else
        {

#line 144
            break;
        }
        bool _S269 = iy_0 == int(0);

#line 146
        if(_S269)
        {

#line 146
            varX_0 = 0.0f;

#line 146
        }
        else
        {

#line 146
            varX_0 = axisTap_0(offsetsY_0, iy_0 - int(1)) * texelL_0.y;

#line 146
        }
        if(_S269)
        {

#line 147
            varY_0 = 1.0f;

#line 147
        }
        else
        {

#line 147
            varY_0 = axisTap_0(weightsY_0, iy_0 - int(1));

#line 147
        }
        if(_S269)
        {

#line 148
            level_0 = int(1);

#line 148
        }
        else
        {

#line 148
            level_0 = int(2);

#line 148
        }

#line 148
        int sy_0 = int(0);

        for(;;)
        {

#line 150
            if(sy_0 < level_0)
            {
            }
            else
            {

#line 150
                break;
            }
            if(sy_0 == int(0))
            {

#line 152
                scale_1 = varX_0;

#line 152
            }
            else
            {

#line 152
                scale_1 = - varX_0;

#line 152
            }

#line 152
            int ix_0 = int(0);

#line 152
            float4 rowSum_0 = _S266;

#line 152
            float rowWeight_0 = 0.0f;



            for(;;)
            {

#line 156
                if(ix_0 < _S267)
                {
                }
                else
                {

#line 156
                    break;
                }
                if(ix_0 == int(0))
                {


                    float rowWeight_1 = rowWeight_0 + 1.0f;

#line 162
                    rowSum_0 = rowSum_0 + ((kernelContext_4->backdropPyramid_texture_0).sample((kernelContext_4->backdropPyramid_sampler_0), (clamp(baseUv_0 + float2(0.0f, scale_1), edgeL_0, _S265)), level((_S254))));

#line 162
                    rowWeight_0 = rowWeight_1;

#line 158
                }
                else
                {

#line 166
                    int _S270 = ix_0 - int(1);

#line 166
                    float dx_0 = axisTap_0(offsetsX_0, _S270) * texelL_0.x;
                    float wx_0 = axisTap_0(weightsX_0, _S270);

#line 172
                    float rowWeight_2 = rowWeight_0 + 2.0f * wx_0;

#line 172
                    rowSum_0 = rowSum_0 + (((kernelContext_4->backdropPyramid_texture_0).sample((kernelContext_4->backdropPyramid_sampler_0), (clamp(baseUv_0 + float2(dx_0, scale_1), edgeL_0, _S265)), level((_S254)))) + ((kernelContext_4->backdropPyramid_texture_0).sample((kernelContext_4->backdropPyramid_sampler_0), (clamp(baseUv_0 + float2(- dx_0, scale_1), edgeL_0, _S265)), level((_S254))))) * float4(wx_0) ;

#line 172
                    rowWeight_0 = rowWeight_2;

#line 158
                }

#line 156
                ix_0 = ix_0 + int(1);

#line 156
            }

#line 175
            float4 total_1 = total_0 + rowSum_0 * float4(varY_0) ;
            float totalWeight_1 = totalWeight_0 + rowWeight_0 * varY_0;

#line 150
            sy_0 = sy_0 + int(1);

#line 150
            total_0 = total_1;

#line 150
            totalWeight_0 = totalWeight_1;

#line 150
        }

#line 144
        iy_0 = iy_0 + int(1);

#line 144
    }

#line 179
    float4 blurred_0 = total_0 / float4(max(totalWeight_0, 9.99999997475242708e-07f)) ;
    if(mask_0 >= 0.99989998340606689f)
    {
        kernelContext_4->outColor_0 = blurred_0;

#line 180
    }
    else
    {

#line 187
        kernelContext_4->outColor_0 = mix(((kernelContext_4->backdropPyramid_texture_0).sample((kernelContext_4->backdropPyramid_sampler_0), (clamp(baseUv_0, edge0_0, maxUv0_0)), level((0.0f)))), blurred_0, float4(mask_0) );

#line 180
    }

#line 189
    return;
}


#line 8 "/work/Goo/Shaders/Vulkan/Source/analytic_fragment_entry.slang"
struct AnalyticFragmentOutput_0
{
    float4 color_0 [[color(0)]];
};


#line 8
struct pixelInput_0
{
    float2 uv_1 [[user(_SLANG_ATTR)]];
    [[flat]] uint clipDrawOrdinal_0 [[user(_SLANG_ATTR_2)]];
    [[flat]] uint primitiveRecordOrdinal_0 [[user(_SLANG_ATTR_3)]];
};


#line 13
[[fragment]] AnalyticFragmentOutput_0 main_0(pixelInput_0 _S271 [[stage_in]], float4 position_0 [[position]], GooPrimitiveRecord_natural_0 device* gooPrimitiveBuffer_1 [[buffer(0)]], uint device* gooScissorBuffer_1 [[buffer(1)]], uint device* gooClipPathBuffer_1 [[buffer(2)]], BackdropBlurPushConstants_0 constant* blurPc_1 [[buffer(3)]], texture2d<float, access::sample> backdropPyramid_texture_1 [[texture(0)]], sampler backdropPyramid_sampler_1 [[sampler(0)]])
{

#line 13
    thread KernelContext_0 kernelContext_5;

#line 13
    (&kernelContext_5)->gooPrimitiveBuffer_0 = gooPrimitiveBuffer_1;

#line 13
    (&kernelContext_5)->gooScissorBuffer_0 = gooScissorBuffer_1;

#line 13
    (&kernelContext_5)->gooClipPathBuffer_0 = gooClipPathBuffer_1;

#line 13
    (&kernelContext_5)->blurPc_0 = blurPc_1;

#line 13
    (&kernelContext_5)->backdropPyramid_texture_0 = backdropPyramid_texture_1;

#line 13
    (&kernelContext_5)->backdropPyramid_sampler_0 = backdropPyramid_sampler_1;

    (&kernelContext_5)->uv_0 = _S271.uv_1;
    (&kernelContext_5)->gooClipDrawOrdinal_0 = _S271.clipDrawOrdinal_0;
    (&kernelContext_5)->gooPrimitiveRecordOrdinal_0 = _S271.primitiveRecordOrdinal_0;
    (&kernelContext_5)->gooFragmentPosition_0 = position_0;

#line 18
    shade_0(&kernelContext_5);

    thread AnalyticFragmentOutput_0 output_0;
    (&output_0)->color_0 = (&kernelContext_5)->outColor_0;
    return output_0;
}

