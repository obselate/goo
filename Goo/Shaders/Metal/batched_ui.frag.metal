#include <metal_stdlib>
#include <metal_math>
#include <metal_texture>
using namespace metal;

#line 120 "/work/Goo/Shaders/Vulkan/Source/batched_ui.frag.slang"
constant array<float2, int(8)> shadowOffsets_0 = { float2(1.0f, 0.0f), float2(-1.0f, 0.0f), float2(0.0f, 1.0f), float2(0.0f, -1.0f), float2(1.0f, 1.0f), float2(-1.0f, 1.0f), float2(1.0f, -1.0f), float2(-1.0f, -1.0f) };

#line 391 "/work/Goo/Shaders/Vulkan/Source/path_stroke_eval.slang"
constant array<float2, int(8)> gooStrokeSampleOffsets_0 = { float2(-0.375f, -0.25f), float2(-0.125f, -0.25f), float2(0.125f, -0.25f), float2(0.375f, -0.25f), float2(-0.375f, 0.25f), float2(-0.125f, 0.25f), float2(0.125f, 0.25f), float2(0.375f, 0.25f) };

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


#line 659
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
    bool _S249;

    if(((float4(kernelContext_4->gooPrimitiveBuffer_0[kernelContext_4->gooPrimitiveRecordOrdinal_0].params_0) ).x) > 0.0f)
    {

#line 40
        _S249 = ((float4(kernelContext_4->gooPrimitiveBuffer_0[kernelContext_4->gooPrimitiveRecordOrdinal_0].params_0) ).y) > 0.0f;

#line 40
    }
    else
    {

#line 40
        _S249 = false;

#line 40
    }

#line 40
    float backgroundCoverage_0;

#line 40
    if(_S249)
    {
        float2 inset_0 = (float4(kernelContext_4->gooPrimitiveBuffer_0[kernelContext_4->gooPrimitiveRecordOrdinal_0].params_0) ).xy;
        float2 innerSize_0 = max((float4(kernelContext_4->gooPrimitiveBuffer_0[kernelContext_4->gooPrimitiveRecordOrdinal_0].rect_0) ).zw - inset_0 * float2(2.0f) , float2(0.0f) );

        if((innerSize_0.x) > 0.0f)
        {

#line 45
            _S249 = (innerSize_0.y) > 0.0f;

#line 45
        }
        else
        {

#line 45
            _S249 = false;

#line 45
        }

#line 45
        if(_S249)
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
        float _S250 = min(1.0f - backgroundCoverage_0, coverage_2);

        float remaining_0 = 1.0f - max(coverage_2 - _S250, 0.0f);
        if(remaining_0 > 0.00000999999974738f)
        {

#line 54
            backgroundCoverage_0 = _S250 / remaining_0;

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


#line 37 "/work/Goo/Shaders/Vulkan/Source/batched_scissor.slang"
float2 gooScissorScreenPosition_0(uint chainId_1, float2 fragPos_1, KernelContext_0 thread* kernelContext_5)
{

    if(chainId_1 == 0U)
    {
        return fragPos_1;
    }

    uint chainCount_0 = kernelContext_5->gooScissorBuffer_0[0U];
    uint chainBase_1 = kernelContext_5->gooScissorBuffer_0[1U];

#line 46
    bool _S251;
    if(chainCount_0 == 0U)
    {

#line 47
        _S251 = true;

#line 47
    }
    else
    {

#line 47
        _S251 = chainId_1 >= chainCount_0;

#line 47
    }

#line 47
    if(_S251)
    {
        return fragPos_1;
    }
    uint entry_0 = chainBase_1 + chainId_1 * 16U;

#line 66
    return fragPos_1 * float2((as_type<float>((kernelContext_5->gooScissorBuffer_0[entry_0 + 12U]))), (as_type<float>((kernelContext_5->gooScissorBuffer_0[entry_0 + 13U])))) + float2((as_type<float>((kernelContext_5->gooScissorBuffer_0[entry_0 + 14U]))), (as_type<float>((kernelContext_5->gooScissorBuffer_0[entry_0 + 15U]))));
}


#line 3 "/work/Goo/Shaders/Vulkan/Source/clip_chain.slang"
float2 gooClipScreenPosition_0(KernelContext_0 thread* kernelContext_6)
{

#line 3
    float2 _S252 = gooScissorScreenPosition_0(kernelContext_6->gooClipDrawOrdinal_0, kernelContext_6->gooFragmentPosition_0.xy, kernelContext_6);

    return _S252;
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
    uint _S253 = state_0->localMetrics_0;

#line 30
    float _S254;


    if((state_0->localMetrics_0) != 0U)
    {

#line 33
        _S254 = gooPathFloat_0(pathBuffer_25, baseWord_17, _S253 + index_7 * 2U) * state_0->metricScale_0;

#line 33
    }
    else
    {

#line 33
        _S254 = gooStrokeFloat_0(strokeBuffer_1, state_0->metrics_0 + index_7 * 2U);

#line 33
    }

#line 32
    return _S254;
}


#line 1 "/work/Goo/Shaders/Vulkan/Source/path_stroke_math.slang"
float2 strokePoint_0(float2 a_1, float2 b_1, float2 c_0, float t_3)
{
    float2 _S255 = float2(t_3) ;

#line 3
    return mix(mix(a_1, b_1, _S255), mix(b_1, c_0, _S255), _S255);
}


#line 378 "/work/Goo/Shaders/Vulkan/Source/path_stroke_eval.slang"
float gooStrokeMinimumY_0(const GooQuadraticCurve_0 thread* curve_12)
{

#line 378
    float2 _S256 = curve_12->start_0;

    float _S257 = curve_12->start_0.y;

#line 380
    float2 _S258 = curve_12->finish_0;

#line 380
    float _S259 = curve_12->finish_0.y;

#line 380
    float _S260 = min(_S257, _S259);

#line 380
    float2 _S261 = curve_12->control_0;
    float _S262 = curve_12->control_0.y;

#line 381
    float denominator_0 = _S257 - 2.0f * _S262 + _S259;

#line 381
    float result_4;
    if((abs(denominator_0)) > 9.99999968265522539e-21f)
    {
        float t_4 = (_S257 - _S262) / denominator_0;

#line 384
        bool _S263;
        if(t_4 > 0.0f)
        {

#line 385
            _S263 = t_4 < 1.0f;

#line 385
        }
        else
        {

#line 385
            _S263 = false;

#line 385
        }

#line 385
        if(_S263)
        {

#line 385
            result_4 = min(_S260, strokePoint_0(_S256, _S261, _S258, t_4).y);

#line 385
        }
        else
        {

#line 385
            result_4 = _S260;

#line 385
        }

#line 382
    }
    else
    {

#line 382
        result_4 = _S260;

#line 382
    }

#line 387
    return result_4;
}


#line 37
float gooStrokeCurveLength_0(uint device* pathBuffer_26, uint device* strokeBuffer_2, uint baseWord_18, const GooStrokeState_0 thread* state_1, uint index_8)
{

#line 37
    uint _S264 = state_1->localMetrics_0;

#line 37
    float _S265;


    if((state_1->localMetrics_0) != 0U)
    {

#line 40
        _S265 = gooPathFloat_0(pathBuffer_26, baseWord_18, _S264 + index_8 * 2U + 1U) * state_1->metricScale_0;

#line 40
    }
    else
    {

#line 40
        _S265 = gooStrokeFloat_0(strokeBuffer_2, state_1->metrics_0 + index_8 * 2U + 1U);

#line 40
    }

#line 39
    return _S265;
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
    float _S266 = a_2 * t_5;

#line 17
    float x_0 = _S266 + b_2;

    float _S267 = max(a_2 * c_1 - b_2 * b_2, 0.0f);
    float _S268 = 2.0f * a_2;

#line 20
    float value_9 = x_0 * sqrt(max(_S266 * t_5 + 2.0f * b_2 * t_5 + c_1, 0.0f)) / _S268;

#line 20
    float value_10;
    if(_S267 > 1.00000001335143196e-10f)
    {
        float ratio_0 = x_0 / sqrt(_S267);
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
        value_10 = value_9 + _S267 * (value_10 * log(abs(ratio_0) + sqrt(ratio_0 * ratio_0 + 1.0f))) / (_S268 * sqrt(a_2));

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
    float2 _S269 = float2(2.0f) ;

    float2 linear_0 = _S269 * (p1_0 - p0_0);
    float2 quadratic_1 = _S269 * (p0_0 - _S269 * p1_0 + p2_0);
    float _S270 = max(max(abs(linear_0.x), abs(linear_0.y)), max(abs(quadratic_1.x), abs(quadratic_1.y)));

#line 35
    float result_5;

    if(_S270 >= 9.99999968265522539e-21f)
    {

#line 37
        float2 _S271 = float2(_S270) ;

        float2 linear_1 = linear_0 / _S271;
        float2 quadratic_2 = quadratic_1 / _S271;
        float a_3 = dot(quadratic_2, quadratic_2);
        float b_3 = dot(quadratic_2, linear_1);
        float c_2 = dot(linear_1, linear_1);
        if(a_3 < 1.00000001335143196e-10f)
        {

#line 44
            result_5 = sqrt(c_2) * _S270 * t_6;

#line 44
        }
        else
        {

#line 44
            result_5 = max(strokeLengthPrimitive_0(a_3, b_3, c_2, t_6) - strokeLengthPrimitive_0(a_3, b_3, c_2, 0.0f), 0.0f) * _S270;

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
            float2 _S272 = c_3 - a_4;

#line 62
            if((dot(bend_0, bend_0)) < (1.00000001335143196e-10f * max(dot(_S272, _S272), 9.99999968265522539e-21f)))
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
    uint _S273 = state_3->dashCount_0;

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
        float _S274 = state_3->dashTotal_0;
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
            phase_2 = _S274;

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
            bool _S275;

#line 60
            if(index_10 < _S273)
            {

#line 60
                _S275 = !matched_0;

#line 60
            }
            else
            {

#line 60
                _S275 = false;

#line 60
            }

#line 60
            if(_S275)
            {
            }
            else
            {

#line 60
                break;
            }

#line 60
            uint _S276 = state_3->dashes_0;

            float end_0 = cursor_0 + gooStrokeFloat_0(strokeBuffer_3, state_3->dashes_0 + index_10);

#line 62
            bool _S277;
            if(before_0)
            {

#line 63
                if(phase_2 > cursor_0)
                {

#line 63
                    _S277 = phase_2 <= end_0;

#line 63
                }
                else
                {

#line 63
                    _S277 = false;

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
                    _S277 = phase_2 < end_0;

#line 63
                }
                else
                {

#line 63
                    _S277 = false;

#line 63
                }

#line 63
            }

#line 63
            if(_S277)
            {
                *previous_0 = phase_2 - cursor_0;
                *next_0 = end_0 - phase_2;
                bool on_1 = (index_10 & 1U) == 0U;
                if(!on_1)
                {
                    uint _S278 = (index_10 + _S273 - 1U) % _S273;

#line 70
                    *previousDot_0 = (gooStrokeFloat_0(strokeBuffer_3, _S276 + _S278)) == 0.0f;
                    uint _S279 = (index_10 + 1U) % _S273;

#line 71
                    *nextDot_0 = (gooStrokeFloat_0(strokeBuffer_3, _S276 + _S279)) == 0.0f;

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
    bool _S280 = gooStrokeDash_0(strokeBuffer_4, state_4, distance_5, before_1, &previous_1, &next_1, &previousDot_1, &nextDot_1);
    return _S280;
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
    float2 _S281 = float2(1.0f, 0.0f);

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
        result_7 = _S281;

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
    float2 _S282 = float2(0.0f) ;

#line 218
    setup_0->h1_0 = _S282;
    setup_0->h2_0 = _S282;
    setup_0->low_2 = 0.0f;
    setup_0->high_3 = 1.0f;
    setup_0->hasStartCap_0 = false;
    setup_0->hasEndCap_0 = false;
    setup_0->hasJoin_0 = false;
    setup_0->startCapOffset_0 = _S282;
    float2 _S283 = float2(1.0f, 0.0f);

#line 226
    setup_0->startCapOutward_0 = _S283;
    setup_0->endCapOffset_0 = _S282;
    setup_0->endCapOutward_0 = _S283;
    setup_0->joinBefore_0 = _S283;
    setup_0->joinAfter_0 = _S283;

#line 230
    uint _S284 = ctx_11->baseWord_9;

    uint curveWords_0 = gooPathCurveBase_0(pathBuffer_27, ctx_11->baseWord_9) + index_13 * 8U;
    uint flags_1 = gooPathWord_0(pathBuffer_27, _S284, curveWords_0 + 6U);

#line 233
    bool active_0;
    if((flags_1 & 8U) == 0U)
    {
        uint _S285 = totalCurves_0 - 1U;

#line 236
        uint _S286 = min(gooPathWord_0(pathBuffer_27, _S284, curveWords_0 + 7U), _S285);
        uint _S287 = min(flags_1 >> 4U, _S285);

#line 237
        bool _S288 = state_5->measured_0;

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
            float _S289 = gooStrokePrefix_0(pathBuffer_27, strokeBuffer_5, _S284, state_5, index_13);

#line 239
            float _S290 = gooStrokeCurveLength_0(pathBuffer_27, strokeBuffer_5, _S284, state_5, index_13);

#line 239
            float _S291 = gooStrokePrefix_0(pathBuffer_27, strokeBuffer_5, _S284, state_5, _S286);

#line 239
            float _S292 = gooStrokePrefix_0(pathBuffer_27, strokeBuffer_5, _S284, state_5, _S287);

#line 239
            float _S293 = gooStrokeCurveLength_0(pathBuffer_27, strokeBuffer_5, _S284, state_5, _S287);

#line 245
            float _S294 = _S292 + _S293;

#line 245
            contourStart_0 = _S291;

#line 245
            prefix_1 = _S289;

#line 245
            total_2 = _S290;

#line 245
            contourEnd_0 = _S294;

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
        float _S295 = state_5->trimStart_0;

#line 247
        float _S296 = max(contourStart_0, state_5->trimStart_0);
        float _S297 = max(state_5->trimStart_0 - prefix_1, 0.0f);

#line 248
        float _S298 = state_5->trimEnd_0;
        float _S299 = min(state_5->trimEnd_0 - prefix_1, total_2);
        if(_S299 < _S297)
        {

#line 250
            active_0 = true;

#line 250
        }
        else
        {

#line 250
            if(_S299 == _S297)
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
                active_0 = _S295 <= contourStart_0;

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
                active_0 = _S298 >= contourEnd_0;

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
                uint local_0 = gooPathWord_0(pathBuffer_27, _S284, 7U) + 1U;

#line 255
                active_0 = (gooPathFloat_0(pathBuffer_27, _S284, local_0 + _S286 * 2U)) != (gooPathFloat_0(pathBuffer_27, _S284, local_0 + (_S287 + 1U) * 2U));

#line 253
            }

#line 253
            float2 _S300 = curve_13->start_0;

#line 253
            float2 _S301 = gooStrokeHost_0(curve_13->control_0 - curve_13->start_0, state_5);

#line 253
            float2 _S302 = gooStrokeHost_0(curve_13->finish_0 - _S300, state_5);

#line 253
            float low_3;

#line 261
            if(_S288)
            {

#line 261
                low_3 = strokeParameter_0(_S282, _S301, _S302, _S297, total_2);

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
            if(_S288)
            {

#line 262
                high_4 = strokeParameter_0(_S282, _S301, _S302, _S299, total_2);

#line 262
            }
            else
            {

#line 262
                high_4 = 1.0f;

#line 262
            }
            float lowAlong_0 = prefix_1 + _S297 - _S296;
            float highAlong_0 = prefix_1 + _S299 - _S296;

#line 264
            bool _S303 = gooStrokeDashOn_0(strokeBuffer_5, state_5, lowAlong_0, false);

#line 264
            bool _S304 = gooStrokeDashOn_0(strokeBuffer_5, state_5, highAlong_0, true);


            if(_S297 > 0.0f)
            {

#line 267
                startCap_0 = true;

#line 267
            }
            else
            {

#line 267
                if(index_13 == _S286)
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
                if(_S288)
                {

#line 268
                    startCap_0 = _S295 == prefix_1;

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
                        startCap_0 = index_13 == _S286;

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
                if(_S303)
                {

#line 269
                    bool _S305 = gooStrokeDashOn_0(strokeBuffer_5, state_5, lowAlong_0, true);

#line 269
                    startCap_0 = !_S305;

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
            if(_S299 < total_2)
            {

#line 270
                endCap_0 = true;

#line 270
            }
            else
            {

#line 270
                if(index_13 == _S287)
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
                if(_S288)
                {

#line 271
                    endCap_0 = _S298 == (prefix_1 + total_2);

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
                        endCap_0 = index_13 == _S287;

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
                if(_S304)
                {

#line 272
                    bool _S306 = gooStrokeDashOn_0(strokeBuffer_5, state_5, highAlong_0, false);

#line 272
                    endCap_0 = !_S306;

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
            bool closing_0 = index_13 == _S287;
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
                if(!_S288)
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
                    active_0 = !(_S298 <= (prefix_1 + total_2));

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
                active_0 = _S304;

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
                bool _S307 = gooStrokeDashOn_0(strokeBuffer_5, state_5, contourStart_0, false);

#line 276
                hasJoin_1 = _S307;

#line 276
            }
            else
            {

#line 276
                hasJoin_1 = false;

#line 276
            }
            setup_0->first_8 = _S286;
            setup_0->last_1 = _S287;
            setup_0->prefix_0 = prefix_1;
            setup_0->total_1 = total_2;
            setup_0->dashStart_0 = _S296;
            setup_0->lowDistance_0 = _S297;
            setup_0->highDistance_0 = _S299;
            setup_0->h1_0 = _S301;
            setup_0->h2_0 = _S302;
            setup_0->low_2 = low_3;
            setup_0->high_3 = high_4;
            if(startCap_0)
            {

#line 288
                active_0 = _S303;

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
                active_0 = _S304;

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
                setup_0->startCapOffset_0 = strokePoint_0(_S282, _S301, _S302, low_3);
                setup_0->startCapOutward_0 = - strokeTangent_0(_S282, _S301, _S302, low_3);

#line 291
            }

#line 296
            if(setup_0->hasEndCap_0)
            {
                setup_0->endCapOffset_0 = strokePoint_0(_S282, _S301, _S302, high_4);
                setup_0->endCapOutward_0 = strokeTangent_0(_S282, _S301, _S302, high_4);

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
                    nextIndex_0 = _S286;

#line 303
                }
                else
                {

#line 303
                    nextIndex_0 = index_13 + 1U;

#line 303
                }

#line 303
                GooQuadraticCurve_0 _S308 = gooCurveAt_0(pathBuffer_27, ctx_11, nextIndex_0);

                setup_0->joinBefore_0 = strokeTangent_0(_S282, _S301, _S302, 1.0f);

#line 305
                float2 _S309 = gooStrokeHost_0(_S308.control_0 - _S308.start_0, state_5);

#line 305
                float2 _S310 = gooStrokeHost_0(_S308.finish_0 - _S308.start_0, state_5);
                setup_0->joinAfter_0 = strokeTangent_0(_S282, _S309, _S310, 0.0f);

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

    float _S311 = set_0->first_9.x;
    float _S312 = set_0->first_9.y;

#line 112
    float _S313;
    if((set_0->count_4) == 2U)
    {

#line 113
        _S313 = value_11;

#line 113
    }
    else
    {

#line 113
        _S313 = set_0->first_9.z;

#line 113
    }

#line 113
    float _S314;
    if(slot_7 == 3U)
    {

#line 114
        _S314 = value_11;

#line 114
    }
    else
    {

#line 114
        _S314 = set_0->first_9.w;

#line 114
    }

#line 110
    set_0->first_9 = float4(_S311, _S312, _S313, _S314);

#line 116
    if(slot_7 == 4U)
    {

#line 116
        _S313 = value_11;

#line 116
    }
    else
    {

#line 116
        _S313 = set_0->second_7.x;

#line 116
    }
    if(slot_7 == 5U)
    {

#line 117
        _S314 = value_11;

#line 117
    }
    else
    {

#line 117
        _S314 = set_0->second_7.y;

#line 117
    }

#line 117
    float _S315;
    if(slot_7 == 6U)
    {

#line 118
        _S315 = value_11;

#line 118
    }
    else
    {

#line 118
        _S315 = set_0->second_7.z;

#line 118
    }

#line 115
    set_0->second_7 = float4(_S313, _S314, _S315, set_0->second_7.w);

#line 115
    bool _S316;

#line 120
    if(markNormal_0)
    {

#line 120
        _S316 = slot_7 < 7U;

#line 120
    }
    else
    {

#line 120
        _S316 = false;

#line 120
    }

#line 120
    if(_S316)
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
    float _S317;


    if(index_14 == 0U)
    {

#line 134
        _S317 = value_12;

#line 134
    }
    else
    {

#line 134
        _S317 = (*partitions_0).x;

#line 134
    }

#line 134
    float _S318;
    if(index_14 == 1U)
    {

#line 135
        _S318 = value_12;

#line 135
    }
    else
    {

#line 135
        _S318 = (*partitions_0).y;

#line 135
    }

#line 135
    float _S319;
    if(index_14 == 2U)
    {

#line 136
        _S319 = value_12;

#line 136
    }
    else
    {

#line 136
        _S319 = (*partitions_0).z;

#line 136
    }

#line 136
    float _S320;
    if(index_14 >= 3U)
    {

#line 137
        _S320 = value_12;

#line 137
    }
    else
    {

#line 137
        _S320 = (*partitions_0).w;

#line 137
    }

#line 133
    *partitions_0 = float4(_S317, _S318, _S319, _S320);

#line 138
    return;
}


#line 124
float gooStrokePartitionGet_0(float4 partitions_1, uint index_15)
{

#line 124
    float _S321;


    if(index_15 < 2U)
    {

#line 127
        if(index_15 == 0U)
        {

#line 127
            _S321 = partitions_1.x;

#line 127
        }
        else
        {

#line 127
            _S321 = partitions_1.y;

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
            _S321 = partitions_1.z;

#line 128
        }
        else
        {

#line 128
            _S321 = partitions_1.w;

#line 128
        }

#line 127
    }

#line 126
    return _S321;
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
    float _S322 = max(max(abs(h1_1.x), abs(h1_1.y)), max(abs(h2_1.x), abs(h2_1.y)));
    if(_S322 >= 9.99999968265522539e-21f)
    {

#line 148
        float2 _S323 = float2(max(max(abs(a_6.x), abs(a_6.y)), _S322)) ;


        float2 _S324 = a_6 / _S323;
        float2 _S325 = float2(2.0f)  * h1_1;

#line 152
        float2 linear_2 = _S325 / _S323;
        float2 quadratic_3 = (h2_1 - _S325) / _S323;
        float _S326 = 2.0f * dot(quadratic_3, quadratic_3);

#line 154
        float _S327 = 3.0f * dot(linear_2, quadratic_3);
        float _S328 = dot(linear_2, linear_2) + 2.0f * dot(_S324, quadratic_3);

#line 155
        float _S329 = dot(_S324, linear_2);
        float4 coefficients_1 = float4(_S326, _S327, _S328, _S329) / float4(max(max(max(abs(_S326), abs(_S327)), max(abs(_S328), abs(_S329))), 1.00000000317107685e-30f)) ;

        float _S330 = coefficients_1.x;

#line 158
        float second_8;

#line 158
        bool _S331;

#line 158
        if((abs(_S330)) < 1.00000001168609742e-07f)
        {
            float _S332 = coefficients_1.y;

#line 160
            if((abs(_S332)) < 1.00000001168609742e-07f)
            {
                float _S333 = coefficients_1.z;

#line 162
                if((abs(_S333)) > 9.99999968265522539e-21f)
                {
                    float root_10 = - coefficients_1.w / _S333;
                    if(root_10 >= low_4)
                    {

#line 165
                        _S331 = root_10 <= high_5;

#line 165
                    }
                    else
                    {

#line 165
                        _S331 = false;

#line 165
                    }

#line 165
                    if(_S331)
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
                float _S334 = coefficients_1.z;

#line 170
                float _S335 = coefficients_1.w;

#line 170
                float discriminant_1 = _S334 * _S334 - 4.0f * _S332 * _S335;
                if(discriminant_1 >= 0.0f)
                {
                    float root_11 = sqrt(discriminant_1);
                    if(_S334 < 0.0f)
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
                    float q_2 = -0.5f * (_S334 + second_8);
                    float first_10 = q_2 / _S332;
                    if(q_2 == 0.0f)
                    {

#line 176
                        second_8 = 0.0f;

#line 176
                    }
                    else
                    {

#line 176
                        second_8 = _S335 / q_2;

#line 176
                    }
                    if(first_10 >= low_4)
                    {

#line 177
                        _S331 = first_10 <= high_5;

#line 177
                    }
                    else
                    {

#line 177
                        _S331 = false;

#line 177
                    }

#line 177
                    if(_S331)
                    {

#line 177
                        gooStrokeCandidatePush_0(&set_1, first_10, true);

#line 177
                    }
                    if(second_8 >= low_4)
                    {

#line 178
                        _S331 = second_8 <= high_5;

#line 178
                    }
                    else
                    {

#line 178
                        _S331 = false;

#line 178
                    }

#line 178
                    if(_S331)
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

            float _S336 = coefficients_1.y;

#line 186
            float _S337 = 3.0f * _S330;

#line 186
            float _S338 = coefficients_1.z;

#line 186
            float discriminant_2 = _S336 * _S336 - _S337 * _S338;

#line 186
            uint count_5;
            if(discriminant_2 >= 0.0f)
            {
                float root_12 = sqrt(discriminant_2);
                float _S339 = - _S336;

#line 190
                if(_S336 < 0.0f)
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
                float q_3 = _S339 - second_8;
                float farRoot_1 = q_3 / _S337;
                if(q_3 == 0.0f)
                {

#line 192
                    second_8 = 0.0f;

#line 192
                }
                else
                {

#line 192
                    second_8 = _S338 / q_3;

#line 192
                }
                float _S340 = min(farRoot_1, second_8);
                float _S341 = max(farRoot_1, second_8);
                if(_S340 > low_4)
                {

#line 195
                    _S331 = _S340 < high_5;

#line 195
                }
                else
                {

#line 195
                    _S331 = false;

#line 195
                }

#line 195
                if(_S331)
                {
                    gooStrokePartitionSet_0(&partitions_2, 1U, _S340);

                    gooStrokeCandidatePush_0(&set_1, _S340, false);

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
                if(_S341 > low_4)
                {

#line 201
                    _S331 = _S341 < high_5;

#line 201
                }
                else
                {

#line 201
                    _S331 = false;

#line 201
                }

#line 201
                if(_S331)
                {
                    gooStrokePartitionSet_0(&partitions_2, count_5, _S341);
                    uint count_6 = count_5 + 1U;
                    gooStrokeCandidatePush_0(&set_1, _S341, false);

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
                float _S342 = strokePolynomial_0(coefficients_1, left_0);

#line 214
                if(!((_S342 * strokePolynomial_0(coefficients_1, right_0)) > 0.0f))
                {

#line 214
                    second_8 = left_0;

#line 214
                    float right_1 = right_0;

#line 214
                    float leftValue_0 = _S342;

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
                        float _S343 = strokePolynomial_0(coefficients_1, middle_2);

#line 220
                        if((leftValue_0 * _S343) <= 0.0f)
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
                            leftValue_0 = _S343;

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
        uint _S344 = state_6->cap_0;

        if((state_6->cap_0) == 1U)
        {

#line 94
            hit_0 = (dot(center_0, center_0)) <= (state_6->halfWidth_0 * state_6->halfWidth_0);

#line 94
        }
        else
        {



            if(_S344 == 2U)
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
        uint _S345 = state_7->cap_0;

        if((state_7->cap_0) == 1U)
        {

#line 94
            hit_1 = (dot(center_1, center_1)) <= (state_7->halfWidth_0 * state_7->halfWidth_0);

#line 94
        }
        else
        {



            if(_S345 == 2U)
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
        float2 _S346 = float2(0.0f) ;

#line 166
        float t_9 = strokeParameter_0(_S346, h1_2, h2_2, distance_6, total_3);
        float2 point_15 = a_8 + strokePoint_0(_S346, h1_2, h2_2, t_9);
        float2 tangent_6 = strokeTangent_0(_S346, h1_2, h2_2, t_9);

#line 168
        float2 _S347;
        if(start_2)
        {

#line 169
            _S347 = - tangent_6;

#line 169
        }
        else
        {

#line 169
            _S347 = tangent_6;

#line 169
        }

#line 169
        bool _S348 = gooStrokeCap_1(point_15, _S347, state_8);
        if(!_S348)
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
                _S347 = tangent_6;

#line 170
            }
            else
            {

#line 170
                _S347 = - tangent_6;

#line 170
            }

#line 170
            bool _S349 = gooStrokeCap_1(point_15, _S347, state_8);

#line 170
            hit_2 = _S349;

#line 170
        }
        else
        {

#line 170
            hit_2 = _S348;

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

    float2 _S350 = b_7 - a_9;

#line 110
    bool hit_3;

#line 110
    if((abs(gooStrokeCross_0(_S350, c_5 - a_9))) >= 9.99999968265522539e-21f)
    {
        float ab_0 = gooStrokeCross_0(_S350, - a_9);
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
        uint _S351 = state_9->join_0;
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
            float _S352 = state_9->halfWidth_0;

#line 134
            float2 _S353 = float2(state_9->halfWidth_0) ;

#line 141
            float2 p0_1 = center_2 + n0_0 * _S353;
            float2 p1_1 = center_2 + n1_0 * _S353;
            float denominator_1 = 1.0f + dot(n0_0, n1_0);

            if(_S351 == 0U)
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
                float2 miter_0 = (n0_0 + n1_0) * _S353 / float2(denominator_1) ;
                if((length(miter_0)) <= (_S352 * state_9->miterLimit_0))
                {
                    float2 _S354 = center_2 + miter_0;

#line 150
                    if(gooStrokeTriangle_0(center_2, p0_1, _S354))
                    {

#line 150
                        mitered_0 = true;

#line 150
                    }
                    else
                    {

#line 150
                        mitered_0 = gooStrokeTriangle_0(center_2, _S354, p1_1);

#line 150
                    }

#line 150
                    bool _S355 = mitered_0;

#line 150
                    mitered_0 = true;

#line 150
                    hit_4 = _S355;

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
    bool _S356;

#line 316
    float2 _S357 = setup_1->h1_0;

#line 316
    float2 _S358 = setup_1->h2_0;


    GooStrokeCandidates_0 _S359 = strokeParameters_0(a_10, setup_1->h1_0, setup_1->h2_0, setup_1->low_2, setup_1->high_3);

#line 319
    bool hit_5 = false;

#line 319
    uint slot_8 = 0U;
    for(;;)
    {

#line 320
        if(slot_8 < (_S359.count_4))
        {

#line 320
            _S356 = !hit_5;

#line 320
        }
        else
        {

#line 320
            _S356 = false;

#line 320
        }

#line 320
        if(_S356)
        {
        }
        else
        {

#line 320
            break;
        }

#line 320
        thread GooStrokeCandidates_0 _S360 = _S359;

#line 320
        float _S361 = gooStrokeCandidateGet_0(&_S360, slot_8);


        float2 _S362 = float2(0.0f) ;

#line 323
        float2 position_0 = a_10 + strokePoint_0(_S362, _S357, _S358, _S361);

#line 323
        bool normalHit_0;

        if(((_S359.normalMask_0) & (1U << slot_8)) != 0U)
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



            float distance_7 = strokeLength_0(_S362, _S357, _S358, _S361);
            float along_2 = setup_1->prefix_0 + distance_7 - setup_1->dashStart_0;
            thread float previous_2 = 0.0f;

#line 334
            thread float next_2 = 0.0f;
            thread bool previousDot_2 = false;

#line 335
            thread bool nextDot_2 = false;

#line 335
            bool _S363 = gooStrokeDash_0(strokeBuffer_6, state_10, along_2, false, &previous_2, &next_2, &previousDot_2, &nextDot_2);

#line 335
            bool _S364;

            if(_S363)
            {

#line 337
                _S364 = normalHit_0;

#line 337
            }
            else
            {

#line 337
                _S364 = false;

#line 337
            }

#line 337
            bool hit_6;

#line 337
            if(_S364)
            {

#line 337
                hit_6 = true;

#line 337
            }
            else
            {

                bool _S365 = !_S363;

#line 341
                bool _S366;

#line 341
                if(_S365)
                {

#line 341
                    _S366 = (state_10->cap_0) != 0U;

#line 341
                }
                else
                {

#line 341
                    _S366 = false;

#line 341
                }

#line 341
                bool _S367;

#line 341
                if(_S366)
                {

#line 341
                    _S367 = true;

#line 341
                }
                else
                {

#line 341
                    _S367 = (state_10->cap_0) == 2U;

#line 341
                }

#line 341
                if(_S367)
                {
                    float endDistance_0 = distance_7 - previous_2;
                    float startDistance_0 = distance_7 + next_2;

#line 344
                    bool _S368;
                    if(endDistance_0 > 0.0f)
                    {

#line 345
                        _S368 = true;

#line 345
                    }
                    else
                    {

#line 345
                        _S368 = (setup_1->index_12) == (setup_1->first_8);

#line 345
                    }

#line 345
                    bool _S369;
                    if(_S368)
                    {

#line 346
                        bool _S370 = gooStrokeDashCap_0(a_10, _S357, _S358, endDistance_0, setup_1->total_1, _S363, previousDot_2, setup_1->lowDistance_0, setup_1->highDistance_0, state_10);

#line 346
                        _S369 = _S370;

#line 346
                    }
                    else
                    {

#line 346
                        _S369 = false;

#line 346
                    }

#line 345
                    if(_S369)
                    {

#line 345
                        hit_6 = true;

#line 345
                    }
                    else
                    {

#line 345
                        float _S371 = setup_1->total_1;

#line 345
                        bool _S372;

#line 351
                        if(startDistance_0 < (setup_1->total_1))
                        {

#line 351
                            _S372 = true;

#line 351
                        }
                        else
                        {

#line 351
                            _S372 = (setup_1->index_12) == (setup_1->last_1);

#line 351
                        }

#line 351
                        bool _S373;
                        if(_S372)
                        {

#line 352
                            bool _S374 = gooStrokeDashCap_0(a_10, _S357, _S358, startDistance_0, _S371, _S365, nextDot_2, setup_1->lowDistance_0, setup_1->highDistance_0, state_10);

#line 352
                            _S373 = _S374;

#line 352
                        }
                        else
                        {

#line 352
                            _S373 = false;

#line 352
                        }

#line 351
                        if(_S373)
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
            bool _S375 = gooStrokeCap_0(a_10 + setup_1->startCapOffset_0, setup_1->startCapOutward_0, state_10);

#line 362
            _S356 = _S375;

#line 362
        }
        else
        {

#line 362
            _S356 = false;

#line 362
        }

#line 362
        if(_S356)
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
                bool _S376 = gooStrokeCap_0(a_10 + setup_1->endCapOffset_0, setup_1->endCapOutward_0, state_10);

#line 366
                _S356 = _S376;

#line 366
            }
            else
            {

#line 366
                _S356 = false;

#line 366
            }

#line 366
            if(_S356)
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
                    bool _S377 = gooStrokeJoin_0(a_10 + _S358, setup_1->joinBefore_0, setup_1->joinAfter_0, state_10);

#line 370
                    hit_5 = _S377;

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
    bool _S378;


    if(gooValidPathHeader_0(pathBuffer_28, baseWord_19, fillRule_4))
    {

#line 414
        _S378 = strokeOffset_0 != 0U;

#line 414
    }
    else
    {

#line 414
        _S378 = false;

#line 414
    }

#line 414
    uint coverage_3;

#line 414
    if(_S378)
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
        uint _S379 = strokeBuffer_7[style_0 + 2U];

#line 431
        (&state_11)->dashCount_0 = _S379;
        (&state_11)->cap_0 = strokeBuffer_7[style_0 + 3U];
        (&state_11)->halfWidth_0 = gooStrokeFloat_0(strokeBuffer_7, style_0 + 4U) * 0.5f;
        (&state_11)->miterLimit_0 = gooStrokeFloat_0(strokeBuffer_7, style_0 + 5U);
        (&state_11)->trimStart_0 = gooStrokeFloat_0(strokeBuffer_7, style_0 + 6U);
        (&state_11)->trimEnd_0 = gooStrokeFloat_0(strokeBuffer_7, style_0 + 7U);
        if(_S379 != 0U)
        {

#line 437
            _S378 = true;

#line 437
        }
        else
        {

#line 437
            _S378 = ((&state_11)->trimStart_0) != 0.0f;

#line 437
        }

#line 437
        if(_S378)
        {

#line 437
            _S378 = true;

#line 437
        }
        else
        {

#line 437
            _S378 = ((&state_11)->trimEnd_0) != 1.0f;

#line 437
        }

#line 437
        (&state_11)->measured_0 = _S378;
        uint totalCurves_1 = gooPathCurveCount_0(pathBuffer_28, baseWord_19);
        if(_S378)
        {
            if(((&state_11)->metricScale_0) > 0.0f)
            {
                uint local_1 = gooPathWord_0(pathBuffer_28, baseWord_19, 7U);
                (&state_11)->localMetrics_0 = local_1 + 1U;
                (&state_11)->metricScale_0 = (&state_11)->metricScale_0 * gooPathFloat_0(pathBuffer_28, baseWord_19, local_1);

#line 441
            }

#line 441
            thread GooStrokeState_0 _S380 = state_11;

#line 441
            float _S381 = gooStrokePrefix_0(pathBuffer_28, strokeBuffer_7, baseWord_19, &_S380, totalCurves_1);

#line 448
            (&state_11)->trimStart_0 = (&state_11)->trimStart_0 * _S381;
            (&state_11)->trimEnd_0 = (&state_11)->trimEnd_0 * _S381;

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
        float _S382 = pathPos_1.y;

#line 455
        float _S383 = abs(sampleWindow_0.y);

#line 455
        float _S384 = _S382 - _S383;

#line 455
        thread GooPathContext_0 _S385 = ctx_12;

#line 455
        uint _S386 = gooBandIndexAt_0(pathBuffer_28, &_S385, _S384, false, 0.0f);
        float _S387 = _S382 + _S383;

#line 456
        thread GooPathContext_0 _S388 = ctx_12;

#line 456
        uint _S389 = gooBandIndexAt_0(pathBuffer_28, &_S388, _S387, false, 0.0f);

#line 456
        uint bandIndex_0 = _S386;

#line 456
        uint coverage_4 = 0U;
        for(;;)
        {

#line 457
            if(bandIndex_0 <= _S389)
            {

#line 457
                _S378 = coverage_4 != 255U;

#line 457
            }
            else
            {

#line 457
                _S378 = false;

#line 457
            }

#line 457
            if(_S378)
            {
            }
            else
            {

#line 457
                break;
            }
            uint _S390 = gooPathBandBase_0(pathBuffer_28, baseWord_19, false) + bandIndex_0 * 8U;

#line 459
            thread GooPathContext_0 _S391 = ctx_12;

#line 459
            GooAnalyticBand_0 _S392 = gooReadBand_0(pathBuffer_28, &_S391, _S390);

#line 459
            bool _S393;

            if((_S392.maximum_0) < _S384)
            {

#line 461
                _S393 = true;

#line 461
            }
            else
            {

#line 461
                _S393 = (_S392.minimum_0) > _S387;

#line 461
            }

#line 460
            if(!_S393)
            {

#line 460
                uint candidate_0 = 0U;

#line 460
                uint coverage_5 = coverage_4;


                for(;;)
                {

#line 463
                    bool _S394;

#line 463
                    if(candidate_0 < (_S392.forwardCount_0))
                    {

#line 463
                        _S394 = coverage_5 != 255U;

#line 463
                    }
                    else
                    {

#line 463
                        _S394 = false;

#line 463
                    }

#line 463
                    if(_S394)
                    {
                    }
                    else
                    {

#line 463
                        break;
                    }
                    uint index_18 = gooPathWord_0(pathBuffer_28, baseWord_19, gooPathIndexBase_0(pathBuffer_28, baseWord_19, false) + _S392.forwardStart_0 + candidate_0);
                    if(index_18 < totalCurves_1)
                    {

#line 466
                        thread GooPathContext_0 _S395 = ctx_12;

#line 466
                        GooQuadraticCurve_0 _S396 = gooCurveAt_0(pathBuffer_28, &_S395, index_18);

#line 466
                        bool duplicateBand_0;



                        if(bandIndex_0 > _S386)
                        {

#line 470
                            thread GooQuadraticCurve_0 _S397 = _S396;

#line 470
                            float _S398 = gooStrokeMinimumY_0(&_S397);

#line 470
                            uint _S399 = gooPathBandBase_0(pathBuffer_28, baseWord_19, false) + (bandIndex_0 - 1U) * 8U;

#line 470
                            thread GooPathContext_0 _S400 = ctx_12;

#line 470
                            GooAnalyticBand_0 _S401 = gooReadBand_0(pathBuffer_28, &_S400, _S399);

#line 470
                            duplicateBand_0 = _S398 <= (_S401.maximum_0);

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
                            float _S402 = _S396.start_0.x;

#line 473
                            float _S403 = _S396.control_0.x;

#line 473
                            float _S404 = _S396.finish_0.x;
                            float _S405 = max(max(_S402, _S403), _S404);
                            float _S406 = pathPos_1.x;

#line 475
                            float _S407 = abs(sampleWindow_0.x);

#line 475
                            bool _S408;
                            if(_S406 < (min(min(_S402, _S403), _S404) - _S407))
                            {

#line 476
                                _S408 = true;

#line 476
                            }
                            else
                            {

#line 476
                                _S408 = _S406 > (_S405 + _S407);

#line 476
                            }

#line 475
                            if(!_S408)
                            {

#line 475
                                thread GooPathContext_0 _S409 = ctx_12;

#line 475
                                thread GooQuadraticCurve_0 _S410 = _S396;

#line 475
                                thread GooStrokeState_0 _S411 = state_11;


                                thread GooStrokeCurveSetup_0 setup_2;

#line 478
                                bool _S412 = gooPrepareStrokeCurve_0(pathBuffer_28, strokeBuffer_7, &_S409, index_18, totalCurves_1, &_S410, &_S411, &setup_2);
                                if(_S412)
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

                                            float _S413 = gooStrokeSampleOffsets_0[sample_1].x;

#line 487
                                            float _S414 = gooStrokeSampleOffsets_0[sample_1].y;

                                            float2 _S415 = float2(_S402 - (_S406 + stepX_0.x * _S413 + stepY_0.x * _S414), _S396.start_0.y - (_S382 + stepX_0.y * _S413 + stepY_0.y * _S414));

#line 489
                                            thread GooStrokeState_0 _S416 = state_11;

#line 489
                                            float2 _S417 = gooStrokeHost_0(_S415, &_S416);

#line 489
                                            thread GooStrokeCurveSetup_0 _S418 = setup_2;

#line 489
                                            thread GooStrokeState_0 _S419 = state_11;

#line 489
                                            bool _S420 = gooStrokeSampleHit_0(strokeBuffer_7, &_S418, _S417, &_S419);

#line 489
                                            uint coverage_6;
                                            if(_S420)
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


#line 63 "/work/Goo/Shaders/Vulkan/Source/batched_ui.frag.slang"
float shapeMaskSample_0(float2 screenPoint_0, KernelContext_0 thread* kernelContext_7)
{

    uint packedMask_0 = (uint4(kernelContext_7->gooPrimitiveBuffer_0[kernelContext_7->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).y;

#line 66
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


                float _S421 = (as_type<float>((kernelContext_7->gooScissorBuffer_0[entryBase_1 + 1U])));
                float _S422 = (as_type<float>((kernelContext_7->gooScissorBuffer_0[entryBase_1 + 2U])));
                float _S423 = (as_type<float>((kernelContext_7->gooScissorBuffer_0[entryBase_1 + 3U])));
                float _S424 = screenPoint_0.x;

#line 83
                bool _S425;

#line 83
                if(_S424 >= (as_type<float>((kernelContext_7->gooScissorBuffer_0[entryBase_1]))))
                {

#line 83
                    _S425 = (screenPoint_0.y) >= _S421;

#line 83
                }
                else
                {

#line 83
                    _S425 = false;

#line 83
                }
                if(_S425)
                {

#line 84
                    _S425 = _S424 < _S422;

#line 84
                }
                else
                {

#line 84
                    _S425 = false;

#line 84
                }

#line 84
                if(_S425)
                {

#line 84
                    _S425 = (screenPoint_0.y) < _S423;

#line 84
                }
                else
                {

#line 84
                    _S425 = false;

#line 84
                }

#line 83
                if(_S425)
                {

                    uint strokeEntryPlusOne_0 = kernelContext_7->gooScissorBuffer_0[entryBase_1 + 23U];
                    if(strokeEntryPlusOne_0 == 0U)
                    {

#line 87
                        float _S426 = gooScissorRecordCoverage_0(recordIndex_1, screenPoint_0, kernelContext_7);

#line 87
                        result_8 = _S426;

#line 87
                    }
                    else
                    {

#line 94
                        float _S427 = (as_type<float>((kernelContext_7->gooScissorBuffer_0[entryBase_1 + 4U])));
                        float _S428 = (as_type<float>((kernelContext_7->gooScissorBuffer_0[entryBase_1 + 5U])));



                        float _S429 = (as_type<float>((kernelContext_7->gooScissorBuffer_0[entryBase_1 + 8U])));
                        float _S430 = (as_type<float>((kernelContext_7->gooScissorBuffer_0[entryBase_1 + 9U])));


                        float3 screenH_3 = float3(screenPoint_0, 1.0f);

#line 110
                        float _S431 = gooEvaluatePathStroke_0(kernelContext_7->gooClipPathBuffer_0, kernelContext_7->gooStrokeBuffer_0, kernelContext_7->gooScissorBuffer_0[entryBase_1 + 21U], strokeEntryPlusOne_0, kernelContext_7->gooScissorBuffer_0[entryBase_1 + 22U], float2(dot(float3(_S427, _S428, (as_type<float>((kernelContext_7->gooScissorBuffer_0[entryBase_1 + 6U])))), screenH_3), dot(float3(_S429, _S430, (as_type<float>((kernelContext_7->gooScissorBuffer_0[entryBase_1 + 10U])))), screenH_3)), float2(_S427, _S429), float2(_S428, _S430), (float4(kernelContext_7->gooPrimitiveBuffer_0[kernelContext_7->gooPrimitiveRecordOrdinal_0].stopPositions_0) ).zw);

#line 110
                        result_8 = _S431;

#line 87
                    }

#line 83
                }
                else
                {

#line 83
                    result_8 = 0.0f;

#line 83
                }

#line 76
            }
            else
            {

#line 76
                result_8 = 0.0f;

#line 76
            }

#line 72
        }
        else
        {

#line 72
            result_8 = 0.0f;

#line 72
        }

#line 67
    }
    else
    {

#line 67
        result_8 = 0.0f;

#line 67
    }

#line 116
    return result_8;
}


#line 63
float shapeMaskSample_1(float2 screenPoint_1, KernelContext_0 thread* kernelContext_8)
{

    uint packedMask_1 = (uint4(kernelContext_8->gooPrimitiveBuffer_0[kernelContext_8->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).y;

#line 66
    float result_9;
    if((packedMask_1 & 1U) != 0U)
    {
        uint recordIndex_2 = packedMask_1 >> 1U;

        uint recordTableBase_2 = kernelContext_8->gooScissorBuffer_0[3U];
        if(recordIndex_2 < (kernelContext_8->gooScissorBuffer_0)[2U])
        {
            uint entryBase_2 = recordTableBase_2 + recordIndex_2 * 24U;

            if(kernelContext_8->gooScissorBuffer_0[entryBase_2 + 20U] != 0U)
            {


                float _S432 = (as_type<float>((kernelContext_8->gooScissorBuffer_0[entryBase_2 + 1U])));
                float _S433 = (as_type<float>((kernelContext_8->gooScissorBuffer_0[entryBase_2 + 2U])));
                float _S434 = (as_type<float>((kernelContext_8->gooScissorBuffer_0[entryBase_2 + 3U])));
                float _S435 = screenPoint_1.x;

#line 83
                bool _S436;

#line 83
                if(_S435 >= (as_type<float>((kernelContext_8->gooScissorBuffer_0[entryBase_2]))))
                {

#line 83
                    _S436 = (screenPoint_1.y) >= _S432;

#line 83
                }
                else
                {

#line 83
                    _S436 = false;

#line 83
                }
                if(_S436)
                {

#line 84
                    _S436 = _S435 < _S433;

#line 84
                }
                else
                {

#line 84
                    _S436 = false;

#line 84
                }

#line 84
                if(_S436)
                {

#line 84
                    _S436 = (screenPoint_1.y) < _S434;

#line 84
                }
                else
                {

#line 84
                    _S436 = false;

#line 84
                }

#line 83
                if(_S436)
                {

                    uint strokeEntryPlusOne_1 = kernelContext_8->gooScissorBuffer_0[entryBase_2 + 23U];
                    if(strokeEntryPlusOne_1 == 0U)
                    {

#line 87
                        float _S437 = gooScissorRecordCoverage_0(recordIndex_2, screenPoint_1, kernelContext_8);

#line 87
                        result_9 = _S437;

#line 87
                    }
                    else
                    {

#line 94
                        float _S438 = (as_type<float>((kernelContext_8->gooScissorBuffer_0[entryBase_2 + 4U])));
                        float _S439 = (as_type<float>((kernelContext_8->gooScissorBuffer_0[entryBase_2 + 5U])));



                        float _S440 = (as_type<float>((kernelContext_8->gooScissorBuffer_0[entryBase_2 + 8U])));
                        float _S441 = (as_type<float>((kernelContext_8->gooScissorBuffer_0[entryBase_2 + 9U])));


                        float3 screenH_4 = float3(screenPoint_1, 1.0f);

#line 110
                        float _S442 = gooEvaluatePathStroke_0(kernelContext_8->gooClipPathBuffer_0, kernelContext_8->gooStrokeBuffer_0, kernelContext_8->gooScissorBuffer_0[entryBase_2 + 21U], strokeEntryPlusOne_1, kernelContext_8->gooScissorBuffer_0[entryBase_2 + 22U], float2(dot(float3(_S438, _S439, (as_type<float>((kernelContext_8->gooScissorBuffer_0[entryBase_2 + 6U])))), screenH_4), dot(float3(_S440, _S441, (as_type<float>((kernelContext_8->gooScissorBuffer_0[entryBase_2 + 10U])))), screenH_4)), float2(_S438, _S440), float2(_S439, _S441), (float4(kernelContext_8->gooPrimitiveBuffer_0[kernelContext_8->gooPrimitiveRecordOrdinal_0].stopPositions_0) ).zw);

#line 110
                        result_9 = _S442;

#line 87
                    }

#line 83
                }
                else
                {

#line 83
                    result_9 = 0.0f;

#line 83
                }

#line 76
            }
            else
            {

#line 76
                result_9 = 0.0f;

#line 76
            }

#line 72
        }
        else
        {

#line 72
            result_9 = 0.0f;

#line 72
        }

#line 67
    }
    else
    {

#line 67
        result_9 = 0.0f;

#line 67
    }

#line 116
    return result_9;
}


#line 127
float evaluateShapeShadowCoverage_0(float2 point_16, float spread_0, float blur_0, KernelContext_0 thread* kernelContext_9)
{

#line 127
    float _S443;

    bool hasBlur_0 = blur_0 > 0.0f;

#line 129
    int _S444;
    if(hasBlur_0)
    {

#line 130
        _S444 = int(9);

#line 130
    }
    else
    {

#line 130
        _S444 = int(1);

#line 130
    }

#line 130
    int _S445;
    if(spread_0 != 0.0f)
    {

#line 131
        _S445 = int(9);

#line 131
    }
    else
    {

#line 131
        _S445 = int(1);

#line 131
    }
    float _S446 = abs(spread_0);
    float _S447 = max(blur_0 * 0.75f, 0.5f);

#line 133
    int outer_0 = int(0);

#line 133
    float accum_0 = 0.0f;



    for(;;)
    {

#line 137
        if(outer_0 < _S444)
        {
        }
        else
        {

#line 137
            break;
        }
        bool _S448 = outer_0 == int(0);

#line 139
        float2 _S449;
        if(_S448)
        {

#line 140
            _S449 = point_16;

#line 140
        }
        else
        {

#line 140
            _S449 = point_16 + shadowOffsets_0[outer_0 - int(1)] * float2(_S447) ;

#line 140
        }

#line 140
        float spreadVal_0 = 0.0f;

#line 140
        int inner_0 = int(0);



        for(;;)
        {

#line 144
            if(inner_0 < _S445)
            {
            }
            else
            {

#line 144
                break;
            }
            bool _S450 = inner_0 == int(0);

#line 146
            float2 samplePoint_0;
            if(_S450)
            {

#line 147
                samplePoint_0 = _S449;

#line 147
            }
            else
            {

#line 148
                int _S451 = inner_0 - int(1);

#line 148
                if(inner_0 <= int(4))
                {

#line 148
                    _S443 = _S446;

#line 148
                }
                else
                {

#line 148
                    _S443 = _S446 * 0.70710676908493042f;

#line 148
                }

#line 148
                samplePoint_0 = _S449 + shadowOffsets_0[_S451] * float2(_S443) ;

#line 147
            }

#line 147
            float _S452 = shapeMaskSample_1(samplePoint_0, kernelContext_9);


            if(_S450)
            {

#line 150
                spreadVal_0 = _S452;

#line 150
            }
            else
            {



                if(spread_0 > 0.0f)
                {

#line 156
                    _S443 = max(spreadVal_0, _S452);

#line 156
                }
                else
                {

#line 156
                    _S443 = min(spreadVal_0, _S452);

#line 156
                }

#line 156
                spreadVal_0 = _S443;

#line 150
            }

#line 144
            inner_0 = inner_0 + int(1);

#line 144
        }

#line 160
        if(!hasBlur_0)
        {

#line 160
            return spreadVal_0;
        }

#line 161
        if(_S448)
        {

#line 161
            _S443 = 0.25f;

#line 161
        }
        else
        {

#line 161
            if(outer_0 <= int(4))
            {

#line 161
                _S443 = 0.125f;

#line 161
            }
            else
            {

#line 161
                _S443 = 0.0625f;

#line 161
            }

#line 161
        }

#line 161
        float accum_1 = accum_0 + spreadVal_0 * _S443;

#line 137
        outer_0 = outer_0 + int(1);

#line 137
        accum_0 = accum_1;

#line 137
    }

#line 164
    return clamp(accum_0, 0.0f, 1.0f);
}


#line 1 "/work/Goo/Shaders/Vulkan/Source/box_shadow.slang"
float normalizedShadowRadiusScale_0(float2 size_4, float4 cornerRadii_2)
{
    float _S453 = max(size_4.x, 0.0f);
    float _S454 = max(size_4.y, 0.0f);
    float _S455 = cornerRadii_2.x;

#line 5
    float _S456 = cornerRadii_2.y;

#line 5
    float _S457 = cornerRadii_2.w;

#line 5
    float _S458 = cornerRadii_2.z;

#line 5
    float _S459 = max(_S455 + _S456, _S457 + _S458);
    float _S460 = max(_S455 + _S457, _S456 + _S458);

#line 6
    bool _S461;

    if(_S459 > _S453)
    {

#line 8
        _S461 = _S459 > 0.0f;

#line 8
    }
    else
    {

#line 8
        _S461 = false;

#line 8
    }

#line 8
    float _S462;

#line 8
    if(_S461)
    {

#line 8
        _S462 = _S453 / _S459;

#line 8
    }
    else
    {

#line 8
        _S462 = 1.0f;

#line 8
    }
    if(_S460 > _S454)
    {

#line 9
        _S461 = _S460 > 0.0f;

#line 9
    }
    else
    {

#line 9
        _S461 = false;

#line 9
    }

#line 9
    float _S463;

#line 9
    if(_S461)
    {

#line 9
        _S463 = _S454 / _S460;

#line 9
    }
    else
    {

#line 9
        _S463 = 1.0f;

#line 9
    }
    return clamp(min(_S462, _S463), 0.0f, 1.0f);
}

float shadowRoundedDistance_0(float2 point_17, float2 size_5, float4 cornerRadii_3)
{
    float2 _S464 = size_5 * float2(0.5f) ;

#line 15
    float2 centered_2 = point_17 - _S464;
    bool left_1 = (centered_2.x) < 0.0f;

    float4 normalizedRadii_0 = cornerRadii_3 * float4(normalizedShadowRadiusScale_0(size_5, cornerRadii_3)) ;

#line 18
    float radius_2;
    if((centered_2.y) < 0.0f)
    {

#line 19
        if(left_1)
        {

#line 19
            radius_2 = normalizedRadii_0.x;

#line 19
        }
        else
        {

#line 19
            radius_2 = normalizedRadii_0.y;

#line 19
        }

#line 19
    }
    else
    {

#line 20
        if(left_1)
        {

#line 20
            radius_2 = normalizedRadii_0.w;

#line 20
        }
        else
        {

#line 20
            radius_2 = normalizedRadii_0.z;

#line 20
        }

#line 19
    }

    float radius_3 = clamp(radius_2, 0.0f, min(size_5.x, size_5.y) * 0.5f);
    float2 q_4 = abs(centered_2) - _S464 + float2(radius_3) ;
    return length(max(q_4, float2(0.0f) )) + min(max(q_4.x, q_4.y), 0.0f) - radius_3;
}

float shadowCanonicalEdge_0(float2 point_18, float2 size_6, float4 radii_2, float distance_8, float2 pointDx_3, float2 pointDy_3, KernelContext_0 thread* kernelContext_10)
{

    float2 direction_5 = float2(1.0f)  - float2(2.0f)  * float2(int2(floor(kernelContext_10->gooFragmentPosition_0.xy + kernelContext_10->gooScrollDither_0)) & (int2(int(1)) ));

    float _S465 = direction_5.x;
    float _S466 = direction_5.y;
    return max(abs((shadowRoundedDistance_0(point_18 + pointDx_3 * float2(_S465) , size_6, radii_2) - distance_8) * _S465) + abs((shadowRoundedDistance_0(point_18 + pointDy_3 * float2(_S466) , size_6, radii_2) - distance_8) * _S466), min(length(pointDx_3), length(pointDy_3)));
}


#line 26
float shadowCanonicalEdge_1(float2 point_19, float2 size_7, float4 radii_3, float distance_9, float2 pointDx_4, float2 pointDy_4, KernelContext_0 thread* kernelContext_11)
{

    float2 direction_6 = float2(1.0f)  - float2(2.0f)  * float2(int2(floor(kernelContext_11->gooFragmentPosition_0.xy + kernelContext_11->gooScrollDither_0)) & (int2(int(1)) ));

    float _S467 = direction_6.x;
    float _S468 = direction_6.y;
    return max(abs((shadowRoundedDistance_0(point_19 + pointDx_4 * float2(_S467) , size_7, radii_3) - distance_9) * _S467) + abs((shadowRoundedDistance_0(point_19 + pointDy_4 * float2(_S468) , size_7, radii_3) - distance_9) * _S468), min(length(pointDx_4), length(pointDy_4)));
}


#line 4 "/work/Goo/Shaders/Vulkan/Source/slang_compat.slang"
float gooEdgeCoverage_0(float distance_10, float width_1)
{

#line 4
    return saturate(0.5f - distance_10 / width_1);
}


#line 36 "/work/Goo/Shaders/Vulkan/Source/box_shadow.slang"
float shadowGaussianCoverageInv_0(float distance_11, float invBlurSqrt2_0)
{
    float x_1 = distance_11 * invBlurSqrt2_0;
    if(x_1 >= 3.20000004768371582f)
    {

#line 39
        return 0.0f;
    }

#line 40
    if(x_1 <= -3.20000004768371582f)
    {

#line 40
        return 1.0f;
    }

#line 41
    float absoluteX_0 = abs(x_1);
    float t_10 = 1.0f / (1.0f + 0.32759109139442444f * absoluteX_0);


    float erfAbsoluteX_0 = 1.0f - t_10 * (0.25482958555221558f + t_10 * (-0.2844967246055603f + t_10 * (1.42141377925872803f + t_10 * (-1.45315206050872803f + t_10 * 1.06140542030334473f)))) * exp(- absoluteX_0 * absoluteX_0);

#line 45
    float erfX_0;
    if(x_1 < 0.0f)
    {

#line 46
        erfX_0 = - erfAbsoluteX_0;

#line 46
    }
    else
    {

#line 46
        erfX_0 = erfAbsoluteX_0;

#line 46
    }
    return 0.5f * (1.0f - erfX_0);
}

float shadowBlurredRowCoverage_0(float2 centered_3, float2 halfSize_0, float4 radii_4, float invBlurSqrt2_1)
{
    float _S469 = centered_3.y;

#line 52
    float2 corner_1;

#line 52
    if(_S469 < 0.0f)
    {

#line 52
        corner_1 = radii_4.xy;

#line 52
    }
    else
    {

#line 52
        corner_1 = radii_4.wz;

#line 52
    }
    float2 _S470 = float2(0.0f) ;

#line 53
    float2 delta_0 = min(float2(halfSize_0.y)  - corner_1 - float2(abs(_S469)) , _S470);
    float2 extent_3 = float2(halfSize_0.x)  - corner_1 + sqrt(max(corner_1 * corner_1 - delta_0 * delta_0, _S470));
    float _S471 = centered_3.x;

#line 55
    return shadowGaussianCoverageInv_0(_S471 - extent_3.y, invBlurSqrt2_1) - shadowGaussianCoverageInv_0(_S471 + extent_3.x, invBlurSqrt2_1);
}


float shadowBlurredRoundedCoverage_0(float2 point_20, float2 size_8, float4 cornerRadii_4, float distance_12, float blur_1)
{
    float sigma_0 = blur_1 * 0.5f;
    if(distance_12 >= (2.90000009536743164f * sigma_0))
    {

#line 62
        return 0.0f;
    }

#line 63
    if(distance_12 <= (-3.59999990463256836f * sigma_0))
    {

#line 63
        return 1.0f;
    }

#line 64
    float invBlurSqrt2_2 = 1.41421353816986084f / blur_1;
    float2 halfSize_1 = size_8 * float2(0.5f) ;
    float _S472 = halfSize_1.x;

#line 66
    float _S473 = halfSize_1.y;

#line 66
    float4 radii_5 = min(cornerRadii_4 * float4(normalizedShadowRadiusScale_0(size_8, cornerRadii_4)) , float4(min(_S472, _S473)) );
    float2 centered_4 = point_20 - halfSize_1;
    float _S474 = centered_4.x;
    float rectangleRow_0 = shadowGaussianCoverageInv_0(_S474 - _S472, invBlurSqrt2_2) - shadowGaussianCoverageInv_0(_S474 + _S472, invBlurSqrt2_2);

    float _S475 = centered_4.y;

#line 71
    float coverage_7 = rectangleRow_0 * (shadowGaussianCoverageInv_0(_S475 - _S473, invBlurSqrt2_2) - shadowGaussianCoverageInv_0(_S475 + _S473, invBlurSqrt2_2));

    float _S476 = max(radii_5.x, radii_5.y);

#line 73
    float _S477 = max(radii_5.z, radii_5.w);

#line 73
    float2 bands_0 = float2(_S476, _S477);
    float _S478 = max(_S476, _S477);

#line 74
    bool _S479;

    if(_S478 <= 0.0f)
    {

#line 76
        _S479 = true;

#line 76
    }
    else
    {

#line 76
        _S479 = (abs(_S474) + 3.0f * sigma_0) < (_S472 - _S478);

#line 76
    }
    if(_S479)
    {

#line 77
        _S479 = true;

#line 77
    }
    else
    {

#line 77
        _S479 = (abs(_S475) + 3.0f * sigma_0) < (_S473 - _S478);

#line 77
    }

#line 75
    if(_S479)
    {
        return coverage_7;
    }

#line 77
    int band_5 = int(0);

#line 77
    float coverage_8 = coverage_7;

    for(;;)
    {

#line 79
        if(band_5 < int(2))
        {
        }
        else
        {

#line 79
            break;
        }

#line 79
        float side_1;

        if(band_5 == int(0))
        {

#line 81
            side_1 = -1.0f;

#line 81
        }
        else
        {

#line 81
            side_1 = 1.0f;

#line 81
        }
        float pointDepth_0 = _S473 - side_1 * _S475;
        float _S480 = 3.0f * sigma_0;

#line 79
        int _S481 = band_5;



        float lowRoot_0 = sqrt(clamp(pointDepth_0 - _S480, 0.0f, bands_0[band_5]));
        float highRoot_0 = sqrt(clamp(pointDepth_0 + _S480, 0.0f, bands_0[band_5]));
        if(highRoot_0 <= lowRoot_0)
        {

#line 85
            band_5 = band_5 + int(1);

#line 79
            continue;
        }

#line 86
        float _S482 = highRoot_0 - lowRoot_0;

#line 86
        int count_8 = int(clamp(ceil(_S482 * sqrt(2.0f * bands_0[_S481]) / sigma_0), 2.0f, 8.0f));
        float _S483 = _S482 / float(count_8);

#line 87
        float previous_3 = shadowGaussianCoverageInv_0(lowRoot_0 * lowRoot_0 - pointDepth_0, invBlurSqrt2_2);

#line 87
        int index_19 = int(0);

#line 87
        float coverage_9 = coverage_8;


        for(;;)
        {

#line 90
            if(index_19 < count_8)
            {
            }
            else
            {

#line 90
                break;
            }
            float rowRoot_0 = lowRoot_0 + (float(index_19) + 0.5f) * _S483;
            int _S484 = index_19 + int(1);

#line 93
            float boundaryRoot_0 = lowRoot_0 + float(_S484) * _S483;
            float next_3 = shadowGaussianCoverageInv_0(boundaryRoot_0 * boundaryRoot_0 - pointDepth_0, invBlurSqrt2_2);
            float coverage_10 = coverage_9 + (shadowBlurredRowCoverage_0(float2(_S474, side_1 * (_S473 - rowRoot_0 * rowRoot_0)), halfSize_1, radii_5, invBlurSqrt2_2) - rectangleRow_0) * (previous_3 - next_3);

#line 90
            previous_3 = next_3;

#line 90
            index_19 = _S484;

#line 90
            coverage_9 = coverage_10;

#line 90
        }

#line 90
        coverage_8 = coverage_9;

#line 79
        band_5 = band_5 + int(1);

#line 79
    }

#line 100
    return coverage_8;
}

float shadowRoundedCoverage_0(float2 point_21, float2 size_9, float4 radii_6, float distance_13, float blur_2, float2 pointDx_5, float2 pointDy_5, KernelContext_0 thread* kernelContext_12)
{

    if(blur_2 <= 0.0f)
    {

#line 106
        float _S485 = shadowCanonicalEdge_1(point_21, size_9, radii_6, distance_13, pointDx_5, pointDy_5, kernelContext_12);

#line 106
        return gooEdgeCoverage_0(distance_13, _S485);
    }

#line 107
    return shadowBlurredRoundedCoverage_0(point_21, size_9, radii_6, distance_13, blur_2);
}

void shadeBoxShadow_0(float2 point_22, float2 pointDx_6, float2 pointDy_6, KernelContext_0 thread* kernelContext_13)
{
    float spread_1 = (float4(kernelContext_13->gooPrimitiveBuffer_0[kernelContext_13->gooPrimitiveRecordOrdinal_0].params_0) ).x;
    float blur_3 = (float4(kernelContext_13->gooPrimitiveBuffer_0[kernelContext_13->gooPrimitiveRecordOrdinal_0].params_0) ).y;
    float offsetX_0 = (float4(kernelContext_13->gooPrimitiveBuffer_0[kernelContext_13->gooPrimitiveRecordOrdinal_0].params_0) ).z;
    float offsetY_0 = (float4(kernelContext_13->gooPrimitiveBuffer_0[kernelContext_13->gooPrimitiveRecordOrdinal_0].params_0) ).w;

#line 115
    float blurExtent_0;
    if(blur_3 > 0.0f)
    {

#line 116
        blurExtent_0 = blur_3 * 2.0f + 2.0f;

#line 116
    }
    else
    {

#line 116
        blurExtent_0 = 0.0f;

#line 116
    }

#line 145
    bool inset_1 = ((uint4(kernelContext_13->gooPrimitiveBuffer_0[kernelContext_13->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).x) == 1U;

#line 145
    float expansion_0;

    if(inset_1)
    {

#line 147
        expansion_0 = max(blurExtent_0, max(abs(offsetX_0), abs(offsetY_0)));

#line 147
    }
    else
    {

#line 147
        expansion_0 = blurExtent_0 + max(spread_1, 0.0f);

#line 147
    }



    float2 baseOffset_0 = float2(expansion_0 - offsetX_0, expansion_0 - offsetY_0);

#line 151
    float baseCoverage_0;

#line 151
    float exterior_0;
    if(inset_1)
    {
        float2 baseSize_0 = max((float4(kernelContext_13->gooPrimitiveBuffer_0[kernelContext_13->gooPrimitiveRecordOrdinal_0].rect_0) ).zw - float2((expansion_0 * 2.0f)) , float2(0.00009999999747379f) );
        float2 _S486 = point_22 - baseOffset_0;

#line 155
        float baseDistance_0 = shadowRoundedDistance_0(_S486, baseSize_0, float4(kernelContext_13->gooPrimitiveBuffer_0[kernelContext_13->gooPrimitiveRecordOrdinal_0].radii_0) );

#line 155
        float _S487 = shadowCanonicalEdge_0(_S486, baseSize_0, float4(kernelContext_13->gooPrimitiveBuffer_0[kernelContext_13->gooPrimitiveRecordOrdinal_0].radii_0) , baseDistance_0, pointDx_6, pointDy_6, kernelContext_13);

#line 155
        baseCoverage_0 = gooEdgeCoverage_0(baseDistance_0, _S487);

#line 155
        exterior_0 = 1.0f;

#line 152
    }
    else
    {

#line 161
        float2 boxSize_0 = (float4(kernelContext_13->gooPrimitiveBuffer_0[kernelContext_13->gooPrimitiveRecordOrdinal_0].rect_0) ).zw - float2((expansion_0 * 2.0f)) ;
        float2 _S488 = point_22 - baseOffset_0;

#line 162
        float boxDistance_0 = shadowRoundedDistance_0(_S488, boxSize_0, float4(kernelContext_13->gooPrimitiveBuffer_0[kernelContext_13->gooPrimitiveRecordOrdinal_0].radii_0) );
        float step_1 = length(pointDx_6) + length(pointDy_6);

        if(boxDistance_0 < (-1.54999995231628418f * step_1))
        {
            kernelContext_13->outColor_0 = float4(0.0f) ;
            return;
        }

        if(boxDistance_0 < (1.54999995231628418f * step_1))
        {

#line 171
            float _S489 = shadowCanonicalEdge_0(_S488, boxSize_0, float4(kernelContext_13->gooPrimitiveBuffer_0[kernelContext_13->gooPrimitiveRecordOrdinal_0].radii_0) , boxDistance_0, pointDx_6, pointDy_6, kernelContext_13);

            float exterior_1 = saturate(1.5f + boxDistance_0 / _S489);

            if(exterior_1 <= 0.0f)
            {
                kernelContext_13->outColor_0 = float4(0.0f) ;
                return;
            }

#line 178
            baseCoverage_0 = exterior_1;

#line 171
        }
        else
        {

#line 171
            baseCoverage_0 = 1.0f;

#line 171
        }

#line 149
        float _S490 = baseCoverage_0;

#line 149
        baseCoverage_0 = 1.0f;

#line 149
        exterior_0 = _S490;


    }

#line 184
    bool _S491 = !inset_1;

#line 184
    bool _S492;

#line 184
    if(_S491)
    {

#line 184
        _S492 = true;

#line 184
    }
    else
    {

#line 184
        _S492 = baseCoverage_0 > 0.0f;

#line 184
    }

#line 184
    float coverage_11;

#line 184
    if(_S492)
    {
        if(inset_1)
        {

#line 186
            blurExtent_0 = expansion_0 + spread_1;

#line 186
        }
        else
        {

#line 186
            blurExtent_0 = expansion_0 - spread_1;

#line 186
        }

#line 186
        float2 shapeOffset_0 = float2(blurExtent_0) ;
        float2 shapeSize_0 = (float4(kernelContext_13->gooPrimitiveBuffer_0[kernelContext_13->gooPrimitiveRecordOrdinal_0].rect_0) ).zw - shapeOffset_0 * float2(2.0f) ;

#line 187
        float4 shapeRadii_0;
        if(inset_1)
        {

#line 188
            shapeRadii_0 = max(float4(kernelContext_13->gooPrimitiveBuffer_0[kernelContext_13->gooPrimitiveRecordOrdinal_0].radii_0)  - float4(spread_1) , float4(0.0f) );

#line 188
        }
        else
        {

#line 188
            shapeRadii_0 = float4(kernelContext_13->gooPrimitiveBuffer_0[kernelContext_13->gooPrimitiveRecordOrdinal_0].radii_0) ;

#line 188
        }
        if(_S491)
        {

#line 189
            _S492 = true;

#line 189
        }
        else
        {

#line 189
            if((shapeSize_0.x) > 0.0f)
            {

#line 189
                _S492 = (shapeSize_0.y) > 0.0f;

#line 189
            }
            else
            {

#line 189
                _S492 = false;

#line 189
            }

#line 189
        }

#line 189
        if(_S492)
        {
            float2 _S493 = point_22 - shapeOffset_0;

#line 191
            float _S494 = shadowRoundedCoverage_0(_S493, shapeSize_0, shapeRadii_0, shadowRoundedDistance_0(_S493, shapeSize_0, shapeRadii_0), blur_3, pointDx_6, pointDy_6, kernelContext_13);

#line 191
            coverage_11 = _S494;

#line 189
        }
        else
        {

#line 189
            coverage_11 = 0.0f;

#line 189
        }

#line 195
        if(inset_1)
        {

#line 195
            coverage_11 = baseCoverage_0 * (1.0f - coverage_11);

#line 195
        }

#line 184
    }
    else
    {

#line 184
        coverage_11 = 0.0f;

#line 184
    }

#line 201
    if(coverage_11 <= 0.0f)
    {
        kernelContext_13->outColor_0 = float4(0.0f) ;
        return;
    }
    float4 color_0 = unpackColor_0((uint4(kernelContext_13->gooPrimitiveBuffer_0[kernelContext_13->gooPrimitiveRecordOrdinal_0].packedColors_0) ).x, (uint4(kernelContext_13->gooPrimitiveBuffer_0[kernelContext_13->gooPrimitiveRecordOrdinal_0].packedColors_0) ).w, 0U);



    kernelContext_13->outColor_0 = color_0 * float4(saturate(coverage_11 + (fract(52.98291778564453125f * fract(dot(floor(kernelContext_13->gooFragmentPosition_0.xy + kernelContext_13->gooScrollDither_0), float2(0.06711056083440781f, 0.00583714991807938f)))) - 0.5f) / (255.0f * max(color_0.w, 0.00400000018998981f))))  * float4(exterior_0) ;
    return;
}


#line 167 "/work/Goo/Shaders/Vulkan/Source/batched_ui.frag.slang"
void shadeShadow_0(float2 point_23, float2 pointDx_7, float2 pointDy_7, KernelContext_0 thread* kernelContext_14)
{
    if((((uint4(kernelContext_14->gooPrimitiveBuffer_0[kernelContext_14->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).y) & 1U) != 0U)
    {
        float spread_2 = (float4(kernelContext_14->gooPrimitiveBuffer_0[kernelContext_14->gooPrimitiveRecordOrdinal_0].params_0) ).x;
        float blur_4 = (float4(kernelContext_14->gooPrimitiveBuffer_0[kernelContext_14->gooPrimitiveRecordOrdinal_0].params_0) ).y;
        float offsetX_1 = (float4(kernelContext_14->gooPrimitiveBuffer_0[kernelContext_14->gooPrimitiveRecordOrdinal_0].params_0) ).z;
        float offsetY_1 = (float4(kernelContext_14->gooPrimitiveBuffer_0[kernelContext_14->gooPrimitiveRecordOrdinal_0].params_0) ).w;

#line 174
        float2 _S495 = gooClipScreenPosition_0(kernelContext_14);

        float2 sourcePoint_0 = _S495 - float2(offsetX_1, offsetY_1);
        bool inset_2 = ((uint4(kernelContext_14->gooPrimitiveBuffer_0[kernelContext_14->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).x) == 1U;

#line 177
        float coverage_12;

        if(inset_2)
        {

#line 179
            float _S496 = shapeMaskSample_0(_S495, kernelContext_14);

#line 179
            coverage_12 = _S496;

#line 179
        }
        else
        {

#line 179
            coverage_12 = 1.0f;

#line 179
        }
        if(coverage_12 > 0.0f)
        {

#line 180
            float _S497;

            if(inset_2)
            {

#line 182
                _S497 = - spread_2;

#line 182
            }
            else
            {

#line 182
                _S497 = spread_2;

#line 182
            }

#line 182
            float _S498 = evaluateShapeShadowCoverage_0(sourcePoint_0, _S497, blur_4, kernelContext_14);
            if(inset_2)
            {

#line 183
                _S497 = 1.0f - _S498;

#line 183
            }
            else
            {

#line 183
                _S497 = _S498;

#line 183
            }

#line 183
            coverage_12 = coverage_12 * _S497;

#line 180
        }

#line 186
        kernelContext_14->outColor_0 = unpackColor_0((uint4(kernelContext_14->gooPrimitiveBuffer_0[kernelContext_14->gooPrimitiveRecordOrdinal_0].packedColors_0) ).x, (uint4(kernelContext_14->gooPrimitiveBuffer_0[kernelContext_14->gooPrimitiveRecordOrdinal_0].packedColors_0) ).w, 0U) * float4(coverage_12) ;
        return;
    }

#line 187
    shadeBoxShadow_0(point_23, pointDx_7, pointDy_7, kernelContext_14);


    return;
}


#line 213
uint borderSelectedEdge_0(float2 point_24, float2 size_10, KernelContext_0 thread* kernelContext_15)
{
    float _S499 = size_10.y;

#line 215
    float _S500 = min(max((float4(kernelContext_15->gooPrimitiveBuffer_0[kernelContext_15->gooPrimitiveRecordOrdinal_0].radii_0) ).x, 0.0f), _S499);
    float _S501 = size_10.x;

#line 216
    float _S502 = min(max((float4(kernelContext_15->gooPrimitiveBuffer_0[kernelContext_15->gooPrimitiveRecordOrdinal_0].radii_0) ).y, 0.0f), _S501);
    float _S503 = min(max((float4(kernelContext_15->gooPrimitiveBuffer_0[kernelContext_15->gooPrimitiveRecordOrdinal_0].radii_0) ).z, 0.0f), max(_S499 - _S500, 0.0f));
    float _S504 = _S501 - _S502;

#line 218
    float _S505 = min(max((float4(kernelContext_15->gooPrimitiveBuffer_0[kernelContext_15->gooPrimitiveRecordOrdinal_0].radii_0) ).w, 0.0f), max(_S504, 0.0f));

#line 218
    bool _S506;
    if(_S500 > 0.0f)
    {

#line 219
        _S506 = (point_24.y) < _S500;

#line 219
    }
    else
    {

#line 219
        _S506 = false;

#line 219
    }

#line 219
    if(_S506)
    {

#line 219
        return 0U;
    }

#line 220
    if(_S503 > 0.0f)
    {

#line 220
        _S506 = (point_24.y) >= (_S499 - _S503);

#line 220
    }
    else
    {

#line 220
        _S506 = false;

#line 220
    }

#line 220
    if(_S506)
    {

#line 220
        return 2U;
    }

#line 221
    if(_S502 > 0.0f)
    {

#line 221
        _S506 = (point_24.x) >= _S504;

#line 221
    }
    else
    {

#line 221
        _S506 = false;

#line 221
    }

#line 221
    if(_S506)
    {

#line 221
        return 1U;
    }

#line 222
    if(_S505 > 0.0f)
    {

#line 222
        _S506 = (point_24.x) < _S505;

#line 222
    }
    else
    {

#line 222
        _S506 = false;

#line 222
    }

#line 222
    if(_S506)
    {

#line 222
        return 3U;
    }

#line 223
    return 4U;
}


#line 201
float borderEdgeWidth_0(uint edge_0, float2 size_11, KernelContext_0 thread* kernelContext_16)
{
    float _S507 = size_11.y;

#line 203
    float _S508 = min(max((float4(kernelContext_16->gooPrimitiveBuffer_0[kernelContext_16->gooPrimitiveRecordOrdinal_0].radii_0) ).x, 0.0f), _S507);
    float _S509 = size_11.x;

#line 204
    float _S510 = min(max((float4(kernelContext_16->gooPrimitiveBuffer_0[kernelContext_16->gooPrimitiveRecordOrdinal_0].radii_0) ).y, 0.0f), _S509);
    float _S511 = min(max((float4(kernelContext_16->gooPrimitiveBuffer_0[kernelContext_16->gooPrimitiveRecordOrdinal_0].radii_0) ).z, 0.0f), max(_S507 - _S508, 0.0f));
    float _S512 = min(max((float4(kernelContext_16->gooPrimitiveBuffer_0[kernelContext_16->gooPrimitiveRecordOrdinal_0].radii_0) ).w, 0.0f), max(_S509 - _S510, 0.0f));
    if(edge_0 == 0U)
    {

#line 207
        return _S508;
    }

#line 208
    if(edge_0 == 1U)
    {

#line 208
        return _S510;
    }

#line 209
    if(edge_0 == 2U)
    {

#line 209
        return _S511;
    }

#line 210
    return _S512;
}


#line 226
float borderEdgeAlong_0(uint edge_1, float2 point_25, float2 size_12)
{
    if(edge_1 == 0U)
    {

#line 228
        return point_25.x;
    }

#line 229
    if(edge_1 == 1U)
    {

#line 229
        return point_25.y;
    }

#line 230
    if(edge_1 == 2U)
    {

#line 230
        return size_12.x - point_25.x;
    }

#line 231
    return size_12.y - point_25.y;
}

float borderEdgeAcross_0(uint edge_2, float2 point_26, float2 size_13)
{
    if(edge_2 == 0U)
    {

#line 236
        return point_26.y;
    }

#line 237
    if(edge_2 == 1U)
    {

#line 237
        return size_13.x - point_26.x;
    }

#line 238
    if(edge_2 == 2U)
    {

#line 238
        return size_13.y - point_26.y;
    }

#line 239
    return point_26.x;
}

float borderEdgePhase_0(uint edge_3, KernelContext_0 thread* kernelContext_17)
{
    if(edge_3 == 1U)
    {

#line 244
        return (float4(kernelContext_17->gooPrimitiveBuffer_0[kernelContext_17->gooPrimitiveRecordOrdinal_0].params_0) ).y;
    }

#line 245
    if(edge_3 == 2U)
    {

#line 245
        return (float4(kernelContext_17->gooPrimitiveBuffer_0[kernelContext_17->gooPrimitiveRecordOrdinal_0].params_0) ).z;
    }

#line 246
    if(edge_3 == 3U)
    {

#line 246
        return (float4(kernelContext_17->gooPrimitiveBuffer_0[kernelContext_17->gooPrimitiveRecordOrdinal_0].params_0) ).w;
    }

#line 247
    return 0.0f;
}


#line 193
float4 borderEdgeColor_0(uint edge_4, KernelContext_0 thread* kernelContext_18)
{
    if(edge_4 == 0U)
    {

#line 195
        return unpackColor_0((uint4(kernelContext_18->gooPrimitiveBuffer_0[kernelContext_18->gooPrimitiveRecordOrdinal_0].packedColors_0) ).x, (uint4(kernelContext_18->gooPrimitiveBuffer_0[kernelContext_18->gooPrimitiveRecordOrdinal_0].packedColors_0) ).w, 0U);
    }

#line 196
    if(edge_4 == 1U)
    {

#line 196
        return unpackColor_0((uint4(kernelContext_18->gooPrimitiveBuffer_0[kernelContext_18->gooPrimitiveRecordOrdinal_0].packedColors_0) ).y, (uint4(kernelContext_18->gooPrimitiveBuffer_0[kernelContext_18->gooPrimitiveRecordOrdinal_0].packedColors_0) ).w, 1U);
    }

#line 197
    if(edge_4 == 2U)
    {

#line 197
        return unpackColor_0((uint4(kernelContext_18->gooPrimitiveBuffer_0[kernelContext_18->gooPrimitiveRecordOrdinal_0].packedColors_0) ).z, (uint4(kernelContext_18->gooPrimitiveBuffer_0[kernelContext_18->gooPrimitiveRecordOrdinal_0].packedColors_0) ).w, 2U);
    }

#line 198
    return unpackColor_0((uint4(kernelContext_18->gooPrimitiveBuffer_0[kernelContext_18->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).x, (uint4(kernelContext_18->gooPrimitiveBuffer_0[kernelContext_18->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).y, 0U);
}


#line 250
void borderRenderRectangular_0(float2 point_27, float2 size_14, float2 footprint_0, KernelContext_0 thread* kernelContext_19)
{

#line 250
    uint _S513 = borderSelectedEdge_0(point_27, size_14, kernelContext_19);


    if(_S513 == 4U)
    {
        kernelContext_19->outColor_0 = float4(0.0f) ;
        return;
    }

#line 256
    float _S514 = borderEdgeWidth_0(_S513, size_14, kernelContext_19);


    float _S515 = max(_S514, 0.00009999999747379f);

#line 259
    float period_0;
    if(((uint4(kernelContext_19->gooPrimitiveBuffer_0[kernelContext_19->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).w) == 1U)
    {

#line 260
        period_0 = _S515 * 6.0f;

#line 260
    }
    else
    {

#line 260
        period_0 = _S515 * 3.0f;

#line 260
    }

#line 260
    float onLength_0;
    if(((uint4(kernelContext_19->gooPrimitiveBuffer_0[kernelContext_19->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).w) == 1U)
    {

#line 261
        onLength_0 = _S515 * 3.0f;

#line 261
    }
    else
    {

#line 261
        onLength_0 = _S515;

#line 261
    }
    float along_3 = borderEdgeAlong_0(_S513, point_27, size_14);
    float across_0 = borderEdgeAcross_0(_S513, point_27, size_14);

#line 263
    float _S516 = borderEdgePhase_0(_S513, kernelContext_19);

    bool _S517 = (_S513 & 1U) == 0U;

#line 265
    float patternCoverage_0;

#line 265
    if(_S517)
    {

#line 265
        patternCoverage_0 = footprint_0.y;

#line 265
    }
    else
    {

#line 265
        patternCoverage_0 = footprint_0.x;

#line 265
    }
    float edgeCoverage_0 = gooEdgeCoverage_0(across_0 - _S514, max(patternCoverage_0, 0.00009999999747379f));

    if(((uint4(kernelContext_19->gooPrimitiveBuffer_0[kernelContext_19->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).w) == 1U)
    {
        float patternCoordinate_0 = fmod(along_3 + _S516, period_0);
        if(_S517)
        {

#line 271
            patternCoverage_0 = footprint_0.x;

#line 271
        }
        else
        {

#line 271
            patternCoverage_0 = footprint_0.y;

#line 271
        }

#line 271
        float _S518 = max(patternCoverage_0, 0.00009999999747379f);

#line 271
        patternCoverage_0 = max(1.0f - smoothstep(onLength_0 - _S518, onLength_0 + _S518, patternCoordinate_0), smoothstep(period_0 - _S518, period_0, patternCoordinate_0));

#line 268
    }
    else
    {

#line 276
        if(((uint4(kernelContext_19->gooPrimitiveBuffer_0[kernelContext_19->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).w) == 2U)
        {


            float _S519 = _S514 * 0.5f;

#line 280
            float _S520 = max(_S519, 0.00009999999747379f);
            float axial_0 = abs(fmod(along_3 + _S516, period_0) - _S520);



            float _S521 = max(max(footprint_0.x, footprint_0.y), 0.00009999999747379f);

#line 285
            patternCoverage_0 = 1.0f - smoothstep(_S520 - _S521, _S520 + _S521, length(float2(min(axial_0, period_0 - axial_0), abs(across_0 - _S519))));

#line 276
        }
        else
        {

#line 276
            patternCoverage_0 = 1.0f;

#line 276
        }

#line 268
    }

#line 268
    float4 _S522 = borderEdgeColor_0(_S513, kernelContext_19);

#line 288
    kernelContext_19->outColor_0 = _S522 * float4(edgeCoverage_0)  * float4(patternCoverage_0) ;
    return;
}


#line 34 "/work/Goo/Shaders/Vulkan/Source/rounded_rect.slang"
float gooRoundedRectDistance_0(float2 point_28, float2 size_15, float4 cornerRadii_5)
{

#line 34
    bool _S523;

    if((size_15.x) <= 0.0f)
    {

#line 36
        _S523 = true;

#line 36
    }
    else
    {

#line 36
        _S523 = (size_15.y) <= 0.0f;

#line 36
    }

#line 36
    if(_S523)
    {
        return 1.0e+06f;
    }
    float2 _S524 = size_15 * float2(0.5f) ;

#line 40
    float2 centered_5 = point_28 - _S524;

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
    float2 q_5 = abs(centered_5) - _S524 + float2(radius_4) ;
    return length(max(q_5, float2(0.0f) )) + min(max(q_5.x, q_5.y), 0.0f) - radius_4;
}


#line 291 "/work/Goo/Shaders/Vulkan/Source/batched_ui.frag.slang"
uint borderRoundedEdge_0(float2 point_29, float2 size_16, KernelContext_0 thread* kernelContext_20)
{
    float _S525 = size_16.y;

#line 293
    float _S526 = min(max((float4(kernelContext_20->gooPrimitiveBuffer_0[kernelContext_20->gooPrimitiveRecordOrdinal_0].radii_0) ).x, 0.0f), _S525);
    float _S527 = size_16.x;

#line 294
    float _S528 = min(max((float4(kernelContext_20->gooPrimitiveBuffer_0[kernelContext_20->gooPrimitiveRecordOrdinal_0].radii_0) ).y, 0.0f), _S527);
    float _S529 = min(max((float4(kernelContext_20->gooPrimitiveBuffer_0[kernelContext_20->gooPrimitiveRecordOrdinal_0].radii_0) ).z, 0.0f), max(_S525 - _S526, 0.0f));
    float _S530 = min(max((float4(kernelContext_20->gooPrimitiveBuffer_0[kernelContext_20->gooPrimitiveRecordOrdinal_0].radii_0) ).w, 0.0f), max(_S527 - _S528, 0.0f));


    float distance_14 = point_29.y;

#line 299
    bool _S531;
    if(_S526 > 0.0f)
    {

#line 300
        _S531 = distance_14 < 1.0e+06f;

#line 300
    }
    else
    {

#line 300
        _S531 = false;

#line 300
    }

#line 300
    float best_0;

#line 300
    uint edge_5;

#line 300
    if(_S531)
    {

#line 300
        best_0 = distance_14;

#line 300
        edge_5 = 0U;

#line 300
    }
    else
    {

#line 300
        best_0 = 1.0e+06f;

#line 300
        edge_5 = 4U;

#line 300
    }
    float _S532 = point_29.x;

#line 301
    float distance_15 = _S527 - _S532;
    if(_S528 > 0.0f)
    {

#line 302
        _S531 = distance_15 < best_0;

#line 302
    }
    else
    {

#line 302
        _S531 = false;

#line 302
    }

#line 302
    if(_S531)
    {

#line 302
        best_0 = distance_15;

#line 302
        edge_5 = 1U;

#line 302
    }
    float distance_16 = _S525 - distance_14;
    if(_S529 > 0.0f)
    {

#line 304
        _S531 = distance_16 < best_0;

#line 304
    }
    else
    {

#line 304
        _S531 = false;

#line 304
    }

#line 304
    if(_S531)
    {

#line 304
        best_0 = distance_16;

#line 304
        edge_5 = 2U;

#line 304
    }

    if(_S530 > 0.0f)
    {

#line 306
        _S531 = _S532 < best_0;

#line 306
    }
    else
    {

#line 306
        _S531 = false;

#line 306
    }

#line 306
    if(_S531)
    {

#line 306
        edge_5 = 3U;

#line 306
    }
    return edge_5;
}

float borderEllipseArc_0(float2 radii_7, float angle_1)
{
    float _S533 = radii_7.x;

#line 312
    if(_S533 == (radii_7.y))
    {

#line 312
        return _S533 * angle_1;
    }

#line 312
    int sample_2 = int(0);

#line 312
    float sum_4 = 0.0f;


    for(;;)
    {

#line 315
        if(sample_2 <= int(8))
        {
        }
        else
        {

#line 315
            break;
        }
        float t_11 = angle_1 * float(sample_2) / 8.0f;
        float speed_0 = length(radii_7 * float2(sin(t_11), cos(t_11)));

#line 318
        bool _S534;
        if(sample_2 == int(0))
        {

#line 319
            _S534 = true;

#line 319
        }
        else
        {

#line 319
            _S534 = sample_2 == int(8);

#line 319
        }

#line 319
        float _S535;

#line 319
        if(_S534)
        {

#line 319
            _S535 = 1.0f;

#line 319
        }
        else
        {

#line 319
            if((sample_2 % int(2)) == int(0))
            {

#line 319
                _S535 = 2.0f;

#line 319
            }
            else
            {

#line 319
                _S535 = 4.0f;

#line 319
            }

#line 319
        }

#line 319
        float sum_5 = sum_4 + speed_0 * _S535;

#line 315
        sample_2 = sample_2 + int(1);

#line 315
        sum_4 = sum_5;

#line 315
    }

#line 321
    return sum_4 * angle_1 / 24.0f;
}

float3 borderRoundedContour_0(float2 point_30, float2 size_17, float4 radii_8, float4 widths_0, float2 thread* normal_3)
{

#line 324
    float2 _S536 = float2(0.5f) ;

    float2 inset_3 = widths_0.wx * _S536;
    float2 _S537 = widths_0.yz * _S536;

#line 327
    float2 _S538 = float2(0.0f) ;

#line 327
    float2 extent_4 = max(size_17 - inset_3 - _S537, _S538);
    float2 p_0 = point_30 - inset_3;


    float2 _S539 = max(float2(radii_8.y)  - widths_0.yx * _S536, _S538);
    float2 _S540 = max(float2(radii_8.z)  - _S537, _S538);
    float2 _S541 = max(float2(radii_8.w)  - widths_0.wz * _S536, _S538);

#line 329
    thread array<float2, int(4)> r_0;

#line 329
    r_0[int(0)] = max(float2(radii_8.x)  - inset_3, _S538);

#line 329
    r_0[int(1)] = _S539;

#line 329
    r_0[int(2)] = _S540;

#line 329
    r_0[int(3)] = _S541;

#line 329
    int i_0 = int(0);

#line 335
    for(;;)
    {

#line 335
        if(i_0 < int(4))
        {
        }
        else
        {

#line 335
            break;
        }
        if((min(r_0[i_0].x, r_0[i_0].y)) <= 0.0f)
        {

#line 337
            r_0[i_0] = _S538;

#line 337
        }

#line 335
        i_0 = i_0 + int(1);

#line 335
    }



    float _S542 = extent_4.x;

#line 339
    float _S543 = extent_4.y;

#line 339
    float4 sides_0 = max(float4(_S542, _S543, _S542, _S543) - float4(r_0[int(0)].x + r_0[int(1)].x, r_0[int(1)].y + r_0[int(2)].y, r_0[int(2)].x + r_0[int(3)].x, r_0[int(3)].y + r_0[int(0)].y), float4(0.0f) );

    float _S544 = borderEllipseArc_0(r_0[int(1)].yx, 1.57079637050628662f);
    float _S545 = borderEllipseArc_0(r_0[int(2)], 1.57079637050628662f);

#line 342
    float _S546 = borderEllipseArc_0(r_0[int(3)].yx, 1.57079637050628662f);
    float perimeter_0 = dot(sides_0 + float4(borderEllipseArc_0(r_0[int(0)], 1.57079637050628662f), _S544, _S545, _S546), float4(1.0f) );
    float _S547 = sides_0.x + _S544;

#line 344
    float _S548 = _S547 + sides_0.y + _S545;

#line 344
    float4 starts_0 = float4(0.0f, _S547, _S548, _S548 + sides_0.z + _S546);

    float _S549 = p_0.y;

#line 346
    float _S550 = p_0.x;

#line 346
    float _S551 = _S542 - _S550;

#line 346
    float _S552 = _S543 - _S549;

#line 346
    float4 distances_1 = float4(_S549, _S551, _S552, _S550);

#line 346
    bool _S553;
    if(_S549 <= _S551)
    {

#line 347
        _S553 = _S549 <= _S552;

#line 347
    }
    else
    {

#line 347
        _S553 = false;

#line 347
    }

#line 347
    if(_S553)
    {

#line 347
        _S553 = _S549 <= _S550;

#line 347
    }
    else
    {

#line 347
        _S553 = false;

#line 347
    }

#line 347
    uint side_2;

#line 347
    if(_S553)
    {

#line 347
        side_2 = 0U;

#line 347
    }
    else
    {

#line 348
        if(_S551 <= _S552)
        {

#line 348
            _S553 = _S551 <= _S550;

#line 348
        }
        else
        {

#line 348
            _S553 = false;

#line 348
        }

#line 348
        if(_S553)
        {

#line 348
            side_2 = 1U;

#line 348
        }
        else
        {

#line 348
            if(_S552 <= _S550)
            {

#line 348
                side_2 = 2U;

#line 348
            }
            else
            {

#line 348
                side_2 = 3U;

#line 348
            }

#line 348
        }

#line 347
    }

    float4 coordinates_0 = float4(_S550 - r_0[int(0)].x, _S549 - r_0[int(1)].y, _S542 - r_0[int(2)].x - _S550, _S543 - r_0[int(3)].y - _S549);
    array<float2, int(4)> normals_0 = { float2(0.0f, -1.0f), float2(1.0f, 0.0f), float2(0.0f, 1.0f), float2(-1.0f, 0.0f) };
    *normal_3 = normals_0[side_2];
    float _S554 = starts_0[side_2] + clamp(coordinates_0[side_2], 0.0f, sides_0[side_2]);
    float _S555 = - distances_1[side_2];
    float2 _S556 = r_0[int(0)];

#line 354
    float _S557 = _S542 - r_0[int(1)].x;

#line 354
    float _S558 = r_0[int(1)].y;

#line 354
    float2 _S559 = extent_4 - r_0[int(2)];

#line 354
    float _S560 = r_0[int(3)].x;

#line 354
    float _S561 = _S543 - r_0[int(3)].y;

#line 354
    array<float2, int(4)> centers_0 = { r_0[int(0)], float2(_S557, _S558), _S559, float2(_S560, _S561) };
    if(_S550 < (r_0[int(0)].x))
    {

#line 355
        _S553 = _S549 < (_S556.y);

#line 355
    }
    else
    {

#line 355
        _S553 = false;

#line 355
    }

#line 355
    int corner_2;

#line 355
    if(_S553)
    {

#line 355
        corner_2 = int(0);

#line 355
    }
    else
    {

#line 356
        if(_S550 > _S557)
        {

#line 356
            _S553 = _S549 < _S558;

#line 356
        }
        else
        {

#line 356
            _S553 = false;

#line 356
        }

#line 356
        if(_S553)
        {

#line 356
            i_0 = int(1);

#line 356
        }
        else
        {

#line 357
            if(_S550 > (_S559.x))
            {

#line 357
                _S553 = _S549 > (_S559.y);

#line 357
            }
            else
            {

#line 357
                _S553 = false;

#line 357
            }

#line 357
            if(_S553)
            {

#line 357
                i_0 = int(2);

#line 357
            }
            else
            {

#line 358
                if(_S550 < _S560)
                {

#line 358
                    _S553 = _S549 > _S561;

#line 358
                }
                else
                {

#line 358
                    _S553 = false;

#line 358
                }

#line 358
                if(_S553)
                {

#line 358
                    i_0 = int(3);

#line 358
                }
                else
                {

#line 358
                    i_0 = int(-1);

#line 358
                }

#line 357
            }

#line 356
        }

#line 356
        corner_2 = i_0;

#line 355
    }



    if(corner_2 >= int(0))
    {

#line 359
        _S553 = (min(r_0[corner_2].x, r_0[corner_2].y)) > 0.0f;

#line 359
    }
    else
    {

#line 359
        _S553 = false;

#line 359
    }

#line 359
    float along_4;

#line 359
    float across_1;

#line 359
    if(_S553)
    {
        float2 q_6 = p_0 - centers_0[corner_2];
        float2 axes_1 = r_0[corner_2];
        float2 local_2 = abs(q_6);
        float _S562 = local_2.y;

#line 364
        float _S563 = local_2.x;

#line 364
        float _S564 = atan2(_S562, _S563);
        float _S565 = r_0[corner_2].x;

#line 365
        float _S566 = r_0[corner_2].y;

#line 365
        if(_S565 != _S566)
        {

#line 365
            along_4 = atan2(_S562 / _S566, _S563 / _S565);

#line 365
            int iteration_2 = int(0);



            for(;;)
            {

#line 369
                if(iteration_2 < int(4))
                {
                }
                else
                {

#line 369
                    break;
                }
                float _S567 = cos(along_4);

#line 371
                float _S568 = sin(along_4);
                float2 tangent_7 = axes_1 * float2(- _S568, _S567);
                float2 _S569 = axes_1 * float2(_S567, _S568);

#line 373
                float2 delta_1 = _S569 - local_2;

                float _S570 = clamp(along_4 - dot(delta_1, tangent_7) / max(dot(tangent_7, tangent_7) - dot(delta_1, _S569), 0.00009999999747379f), 0.0f, 1.57079637050628662f);

#line 369
                int _S571 = iteration_2 + int(1);

#line 369
                along_4 = _S570;

#line 369
                iteration_2 = _S571;

#line 369
            }

#line 377
            float2 radial_0 = float2(cos(along_4), sin(along_4));
            float2 _S572 = normalize(radial_0 / axes_1) * float2((vec<int,2>(sign((q_6)))));

#line 378
            *normal_3 = _S572;

#line 378
            across_1 = dot(local_2 - axes_1 * radial_0, abs(_S572));

#line 365
        }
        else
        {

#line 383
            float distance_17 = length(q_6);
            *normal_3 = q_6 / float2(distance_17) ;
            float _S573 = distance_17 - _S565;

#line 385
            along_4 = _S564;

#line 385
            across_1 = _S573;

#line 365
        }

#line 387
        uint previousSide_0 = (uint(corner_2) + 3U) & 3U;
        bool _S574 = (corner_2 & int(1)) == int(0);

#line 388
        float turn_1;

#line 388
        if(_S574)
        {

#line 388
            turn_1 = along_4;

#line 388
        }
        else
        {

#line 388
            turn_1 = 1.57079637050628662f - along_4;

#line 388
        }

#line 388
        float2 arcRadii_0;
        if(_S574)
        {

#line 389
            arcRadii_0 = axes_1;

#line 389
        }
        else
        {

#line 389
            arcRadii_0 = axes_1.yx;

#line 389
        }

#line 389
        along_4 = starts_0[previousSide_0] + sides_0[previousSide_0] + borderEllipseArc_0(arcRadii_0, turn_1);

#line 359
    }
    else
    {

#line 359
        along_4 = _S554;

#line 359
        across_1 = _S555;

#line 359
    }

#line 392
    return float3(along_4, perimeter_0, across_1);
}

void shadeBorder_0(float2 point_31, float2 pointDx_8, float2 pointDy_8, KernelContext_0 thread* kernelContext_21)
{
    float2 size_18 = (float4(kernelContext_21->gooPrimitiveBuffer_0[kernelContext_21->gooPrimitiveRecordOrdinal_0].rect_0) ).zw;
    float2 footprint_1 = abs(pointDx_8) + abs(pointDy_8);
    if((max(max((float4(kernelContext_21->gooPrimitiveBuffer_0[kernelContext_21->gooPrimitiveRecordOrdinal_0].stopPositions_0) ).x, (float4(kernelContext_21->gooPrimitiveBuffer_0[kernelContext_21->gooPrimitiveRecordOrdinal_0].stopPositions_0) ).y), max((float4(kernelContext_21->gooPrimitiveBuffer_0[kernelContext_21->gooPrimitiveRecordOrdinal_0].stopPositions_0) ).z, (float4(kernelContext_21->gooPrimitiveBuffer_0[kernelContext_21->gooPrimitiveRecordOrdinal_0].stopPositions_0) ).w))) <= 0.0f)
    {

#line 399
        borderRenderRectangular_0(point_31, size_18, footprint_1, kernelContext_21);


        return;
    }

    float4 outerRadii_0 = gooNormalizeRadii_0(size_18, float4(kernelContext_21->gooPrimitiveBuffer_0[kernelContext_21->gooPrimitiveRecordOrdinal_0].stopPositions_0) );
    float _S575 = size_18.y;

#line 406
    float _S576 = min(max((float4(kernelContext_21->gooPrimitiveBuffer_0[kernelContext_21->gooPrimitiveRecordOrdinal_0].radii_0) ).x, 0.0f), _S575);
    float _S577 = size_18.x;

#line 407
    float _S578 = min(max((float4(kernelContext_21->gooPrimitiveBuffer_0[kernelContext_21->gooPrimitiveRecordOrdinal_0].radii_0) ).y, 0.0f), _S577);
    float _S579 = min(max((float4(kernelContext_21->gooPrimitiveBuffer_0[kernelContext_21->gooPrimitiveRecordOrdinal_0].radii_0) ).z, 0.0f), max(_S575 - _S576, 0.0f));
    float _S580 = min(max((float4(kernelContext_21->gooPrimitiveBuffer_0[kernelContext_21->gooPrimitiveRecordOrdinal_0].radii_0) ).w, 0.0f), max(_S577 - _S578, 0.0f));

    float _S581 = max(_S576, _S578);

#line 411
    float _S582 = max(_S579, _S580);

#line 411
    float _S583 = max(_S581, _S582);

#line 411
    float2 _S584 = float2((max(max(max(outerRadii_0.x, outerRadii_0.y), max(outerRadii_0.z, outerRadii_0.w)), _S583) + length(footprint_1))) ;

#line 411
    bool _S585;

    if(all(point_31 > _S584))
    {

#line 413
        _S585 = all(point_31 < (size_18 - _S584));

#line 413
    }
    else
    {

#line 413
        _S585 = false;

#line 413
    }

#line 413
    if(_S585)
    {
        kernelContext_21->outColor_0 = float4(0.0f) ;
        return;
    }
    float outerDistance_0 = gooRoundedRectDistance_0(point_31, size_18, outerRadii_0);
    float outerCoverage_0 = gooRoundedRectCoverage_0(point_31, size_18, outerRadii_0, pointDx_8, pointDy_8);
    float2 innerSize_1 = max(size_18 - float2(_S580 + _S578, _S576 + _S579), float2(0.0f) );

#line 420
    uint _S586 = borderRoundedEdge_0(point_31, size_18, kernelContext_21);

#line 420
    float _S587 = borderEdgeWidth_0(_S586, size_18, kernelContext_21);


    float _S588 = max(_S587, 0.00009999999747379f);
    if((innerSize_1.x) > 0.0f)
    {

#line 424
        _S585 = (innerSize_1.y) > 0.0f;

#line 424
    }
    else
    {

#line 424
        _S585 = false;

#line 424
    }

#line 424
    float innerCoverage_0;

#line 424
    float conditionalCoverage_0;

#line 424
    if(_S585)
    {


        float4 innerRadii_0 = gooNormalizeRadii_0(innerSize_1, max(outerRadii_0 - float4(max(_S576, _S580), _S581, max(_S579, _S578), _S582), float4(0.0f) ));
        float2 _S589 = point_31 - float2(_S580, _S576);
        float innerCoverage_1 = 1.0f - gooRoundedRectCoverage_0(_S589, innerSize_1, innerRadii_0, pointDx_8, pointDy_8);
        if((gooRoundedRectDistance_0(_S589, innerSize_1, innerRadii_0)) > outerDistance_0)
        {

#line 431
            innerCoverage_0 = innerCoverage_1;

#line 431
        }
        else
        {

#line 431
            innerCoverage_0 = 0.0f;

#line 431
        }

#line 431
        float _S590 = innerCoverage_0;

#line 431
        innerCoverage_0 = innerCoverage_1;

#line 431
        conditionalCoverage_0 = _S590;

#line 424
    }
    else
    {

#line 424
        innerCoverage_0 = 1.0f;

#line 424
        conditionalCoverage_0 = 1.0f;

#line 424
    }

#line 433
    float _S591 = max(outerCoverage_0 - (1.0f - innerCoverage_0), 0.0f);

#line 433
    float coverage_13;
    if(((uint4(kernelContext_21->gooPrimitiveBuffer_0[kernelContext_21->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).z) != 0U)
    {
        if(outerCoverage_0 > 0.0f)
        {

#line 436
            innerCoverage_0 = _S591 / outerCoverage_0;

#line 436
        }
        else
        {

#line 436
            innerCoverage_0 = conditionalCoverage_0;

#line 436
        }

#line 436
        coverage_13 = innerCoverage_0;

#line 434
    }
    else
    {

#line 434
        coverage_13 = _S591;

#line 434
    }

#line 434
    uint _S592 = borderRoundedEdge_0(point_31, size_18, kernelContext_21);

#line 439
    if(_S592 == 4U)
    {
        kernelContext_21->outColor_0 = float4(0.0f) ;
        return;
    }

    if(((uint4(kernelContext_21->gooPrimitiveBuffer_0[kernelContext_21->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).w) == 1U)
    {

#line 445
        _S585 = true;

#line 445
    }
    else
    {

#line 445
        _S585 = ((uint4(kernelContext_21->gooPrimitiveBuffer_0[kernelContext_21->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).w) == 2U;

#line 445
    }

#line 445
    float patternCoverage_1;

#line 445
    if(_S585)
    {
        thread float2 normal_4;
        float3 contour_0 = borderRoundedContour_0(point_31, size_18, outerRadii_0, float4(_S576, _S578, _S579, _S580), &normal_4);
        float _S593 = max(_S583, 0.00009999999747379f);
        if(((uint4(kernelContext_21->gooPrimitiveBuffer_0[kernelContext_21->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).w) == 1U)
        {

#line 450
            innerCoverage_0 = 6.0f;

#line 450
        }
        else
        {

#line 450
            innerCoverage_0 = 3.0f;

#line 450
        }
        float _S594 = contour_0.y;
        float _S595 = max(_S594 / max(round(_S594 / (_S593 * innerCoverage_0)), 1.0f), 0.00009999999747379f);
        float coordinate_3 = fract(contour_0.x / _S595) * _S595;

        float _S596 = max(dot(abs(float2(- normal_4.y, normal_4.x)), footprint_1), 0.00009999999747379f);
        if(((uint4(kernelContext_21->gooPrimitiveBuffer_0[kernelContext_21->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).w) == 1U)
        {
            float _S597 = _S595 * 0.5f;

#line 458
            patternCoverage_1 = max(1.0f - smoothstep(_S597 - _S596, _S597 + _S596, coordinate_3), smoothstep(_S595 - _S596, _S595, coordinate_3));

#line 456
        }
        else
        {

#line 466
            float _S598 = max(max(_S596, dot(abs(normal_4), footprint_1)), 0.00009999999747379f);
            float dotRadius_0 = _S588 * 0.5f;

#line 467
            patternCoverage_1 = 1.0f - smoothstep(dotRadius_0 - _S598, dotRadius_0 + _S598, length(float2(min(coordinate_3, _S595 - coordinate_3), contour_0.z)));

#line 456
        }

#line 445
    }
    else
    {

#line 445
        patternCoverage_1 = 1.0f;

#line 445
    }

#line 445
    float4 _S599 = borderEdgeColor_0(_S592, kernelContext_21);

#line 471
    kernelContext_21->outColor_0 = _S599 * float4(coverage_13)  * float4(patternCoverage_1) ;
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


#line 489 "/work/Goo/Shaders/Vulkan/Source/batched_ui.frag.slang"
float gradientStopPosition_0(uint index_20, KernelContext_0 thread* kernelContext_22)
{

#line 16
    GooPrimitiveRecord_natural_0 _S600 = kernelContext_22->gooPrimitiveBuffer_0[kernelContext_22->gooPrimitiveRecordOrdinal_0];

#line 16
    float4 _S601 = float4(_S600.rect_0) ;

#line 16
    float4 _S602 = float4(_S600.transform0_0) ;

#line 16
    float4 _S603 = float4(_S600.transform1_0) ;

#line 16
    float4 _S604 = float4(_S600.radii_0) ;

#line 16
    float4 _S605 = float4(_S600.params_0) ;

#line 16
    float4 _S606 = float4(_S600.stopPositions_0) ;

#line 16
    uint4 _S607 = uint4(_S600.packedColors_0) ;

#line 16
    uint4 _S608 = uint4(_S600.packedColorsExtra_0) ;

#line 16
    GooPrimitiveRecord_0 stops_0;

#line 16
    uint _S609;

#line 492
    if(((uint4(kernelContext_22->gooPrimitiveBuffer_0[kernelContext_22->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).z) > 4U)
    {
        GooPrimitiveRecord_natural_0 _S610 = kernelContext_22->gooPrimitiveBuffer_0[(uint4(kernelContext_22->gooPrimitiveBuffer_0[kernelContext_22->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).w + index_20 / 4U];

#line 494
        float4 _S611 = float4(_S610.transform0_0) ;

#line 494
        float4 _S612 = float4(_S610.transform1_0) ;

#line 494
        float4 _S613 = float4(_S610.radii_0) ;

#line 494
        float4 _S614 = float4(_S610.params_0) ;

#line 494
        float4 _S615 = float4(_S610.stopPositions_0) ;

#line 494
        uint4 _S616 = uint4(_S610.packedColors_0) ;

#line 494
        uint4 _S617 = uint4(_S610.packedColorsExtra_0) ;
        uint _S618 = index_20 % 4U;

#line 495
        (&stops_0)->rect_0 = float4(_S610.rect_0) ;

#line 495
        (&stops_0)->transform0_0 = _S611;

#line 495
        (&stops_0)->transform1_0 = _S612;

#line 495
        (&stops_0)->radii_0 = _S613;

#line 495
        (&stops_0)->params_0 = _S614;

#line 495
        (&stops_0)->stopPositions_0 = _S615;

#line 495
        (&stops_0)->packedColors_0 = _S616;

#line 495
        (&stops_0)->packedColorsExtra_0 = _S617;

#line 495
        _S609 = _S618;

#line 492
    }
    else
    {

#line 492
        (&stops_0)->rect_0 = _S601;

#line 492
        (&stops_0)->transform0_0 = _S602;

#line 492
        (&stops_0)->transform1_0 = _S603;

#line 492
        (&stops_0)->radii_0 = _S604;

#line 492
        (&stops_0)->params_0 = _S605;

#line 492
        (&stops_0)->stopPositions_0 = _S606;

#line 492
        (&stops_0)->packedColors_0 = _S607;

#line 492
        (&stops_0)->packedColorsExtra_0 = _S608;

#line 492
        _S609 = index_20;

#line 492
    }

#line 497
    if(_S609 == 0U)
    {

#line 497
        return stops_0.stopPositions_0.x;
    }

#line 498
    if(_S609 == 1U)
    {

#line 498
        return stops_0.stopPositions_0.y;
    }

#line 499
    if(_S609 == 2U)
    {

#line 499
        return stops_0.stopPositions_0.z;
    }

#line 500
    return stops_0.stopPositions_0.w;
}


#line 475
float4 gradientStopColor_0(uint index_21, KernelContext_0 thread* kernelContext_23)
{

#line 16
    GooPrimitiveRecord_natural_0 _S619 = kernelContext_23->gooPrimitiveBuffer_0[kernelContext_23->gooPrimitiveRecordOrdinal_0];

#line 16
    float4 _S620 = float4(_S619.rect_0) ;

#line 16
    float4 _S621 = float4(_S619.transform0_0) ;

#line 16
    float4 _S622 = float4(_S619.transform1_0) ;

#line 16
    float4 _S623 = float4(_S619.radii_0) ;

#line 16
    float4 _S624 = float4(_S619.params_0) ;

#line 16
    float4 _S625 = float4(_S619.stopPositions_0) ;

#line 16
    uint4 _S626 = uint4(_S619.packedColors_0) ;

#line 16
    uint4 _S627 = uint4(_S619.packedColorsExtra_0) ;

#line 16
    GooPrimitiveRecord_0 stops_1;

#line 16
    uint _S628;

#line 478
    if(((uint4(kernelContext_23->gooPrimitiveBuffer_0[kernelContext_23->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).z) > 4U)
    {
        GooPrimitiveRecord_natural_0 _S629 = kernelContext_23->gooPrimitiveBuffer_0[(uint4(kernelContext_23->gooPrimitiveBuffer_0[kernelContext_23->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).w + index_21 / 4U];

#line 480
        float4 _S630 = float4(_S629.transform0_0) ;

#line 480
        float4 _S631 = float4(_S629.transform1_0) ;

#line 480
        float4 _S632 = float4(_S629.radii_0) ;

#line 480
        float4 _S633 = float4(_S629.params_0) ;

#line 480
        float4 _S634 = float4(_S629.stopPositions_0) ;

#line 480
        uint4 _S635 = uint4(_S629.packedColors_0) ;

#line 480
        uint4 _S636 = uint4(_S629.packedColorsExtra_0) ;
        uint _S637 = index_21 % 4U;

#line 481
        (&stops_1)->rect_0 = float4(_S629.rect_0) ;

#line 481
        (&stops_1)->transform0_0 = _S630;

#line 481
        (&stops_1)->transform1_0 = _S631;

#line 481
        (&stops_1)->radii_0 = _S632;

#line 481
        (&stops_1)->params_0 = _S633;

#line 481
        (&stops_1)->stopPositions_0 = _S634;

#line 481
        (&stops_1)->packedColors_0 = _S635;

#line 481
        (&stops_1)->packedColorsExtra_0 = _S636;

#line 481
        _S628 = _S637;

#line 478
    }
    else
    {

#line 478
        (&stops_1)->rect_0 = _S620;

#line 478
        (&stops_1)->transform0_0 = _S621;

#line 478
        (&stops_1)->transform1_0 = _S622;

#line 478
        (&stops_1)->radii_0 = _S623;

#line 478
        (&stops_1)->params_0 = _S624;

#line 478
        (&stops_1)->stopPositions_0 = _S625;

#line 478
        (&stops_1)->packedColors_0 = _S626;

#line 478
        (&stops_1)->packedColorsExtra_0 = _S627;

#line 478
        _S628 = index_21;

#line 478
    }

#line 483
    if(_S628 == 0U)
    {

#line 483
        return unpackColor_0(stops_1.packedColors_0.x, stops_1.packedColors_0.w, 0U);
    }

#line 484
    if(_S628 == 1U)
    {

#line 484
        return unpackColor_0(stops_1.packedColors_0.y, stops_1.packedColors_0.w, 1U);
    }

#line 485
    if(_S628 == 2U)
    {

#line 485
        return unpackColor_0(stops_1.packedColors_0.z, stops_1.packedColors_0.w, 2U);
    }

#line 486
    return unpackColor_0(stops_1.packedColorsExtra_0.x, stops_1.packedColorsExtra_0.y, 0U);
}


#line 503
float4 gradientInterpolateStops_0(float value_13, KernelContext_0 thread* kernelContext_24)
{
    uint count_9 = (uint4(kernelContext_24->gooPrimitiveBuffer_0[kernelContext_24->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).z;

#line 505
    float _S638 = gradientStopPosition_0(0U, kernelContext_24);
    if(value_13 < _S638)
    {

#line 506
        float4 _S639 = gradientStopColor_0(0U, kernelContext_24);

#line 506
        return _S639;
    }

#line 506
    uint low_5 = 1U;

#line 506
    uint high_6 = count_9;


    for(;;)
    {

#line 509
        if(low_5 < high_6)
        {
        }
        else
        {

#line 509
            break;
        }
        uint middle_3 = low_5 + (high_6 - low_5) / 2U;

#line 511
        float _S640 = gradientStopPosition_0(middle_3, kernelContext_24);
        if(_S640 <= value_13)
        {

#line 512
            low_5 = middle_3 + 1U;

#line 512
        }
        else
        {

#line 512
            high_6 = middle_3;

#line 512
        }

#line 509
    }

#line 515
    if(low_5 == count_9)
    {

#line 515
        float4 _S641 = gradientStopColor_0(count_9 - 1U, kernelContext_24);

#line 515
        return _S641;
    }

#line 516
    uint _S642 = low_5 - 1U;

#line 516
    float _S643 = gradientStopPosition_0(_S642, kernelContext_24);

#line 516
    float _S644 = gradientStopPosition_0(low_5, kernelContext_24);

#line 516
    float4 _S645 = gradientStopColor_0(_S642, kernelContext_24);

#line 516
    float4 _S646 = gradientStopColor_0(low_5, kernelContext_24);

    return mix(_S645, _S646, float4(clamp((value_13 - _S643) / (_S644 - _S643), 0.0f, 1.0f)) );
}

float4 ditherBatchedGradient_0(float4 color_1, KernelContext_0 thread* kernelContext_25)
{
    float _S647 = color_1.w;

#line 523
    if(_S647 <= 0.0f)
    {

#line 523
        return color_1;
    }

#line 523
    float3 _S648 = float3(_S647) ;

#line 528
    return float4(saturate(saturate(color_1.xyz / _S648) + float3(((fract(52.98291778564453125f * fract(dot(floor(kernelContext_25->gooFragmentPosition_0.xy + kernelContext_25->gooScrollDither_0), float2(0.06711056083440781f, 0.00583714991807938f)))) - 0.5f) / 255.0f)) ) * _S648, _S647);
}

void shadeLinearGradient_0(float2 point_32, float2 pointDx_9, float2 pointDy_9, KernelContext_0 thread* kernelContext_26)
{
    float2 direction_7 = (float4(kernelContext_26->gooPrimitiveBuffer_0[kernelContext_26->gooPrimitiveRecordOrdinal_0].params_0) ).zw - (float4(kernelContext_26->gooPrimitiveBuffer_0[kernelContext_26->gooPrimitiveRecordOrdinal_0].params_0) ).xy;

    float rounded_0 = gooRoundedRectCoverage_0(point_32, (float4(kernelContext_26->gooPrimitiveBuffer_0[kernelContext_26->gooPrimitiveRecordOrdinal_0].rect_0) ).zw, float4(kernelContext_26->gooPrimitiveBuffer_0[kernelContext_26->gooPrimitiveRecordOrdinal_0].radii_0) , pointDx_9, pointDy_9);

#line 535
    float4 _S649 = gradientInterpolateStops_0(clamp(dot(kernelContext_26->uv_0 - (float4(kernelContext_26->gooPrimitiveBuffer_0[kernelContext_26->gooPrimitiveRecordOrdinal_0].params_0) ).xy, direction_7) / max(dot(direction_7, direction_7), 0.00009999999747379f), 0.0f, 1.0f), kernelContext_26);

#line 535
    float4 _S650 = ditherBatchedGradient_0(_S649, kernelContext_26);
    kernelContext_26->outColor_0 = _S650 * float4(rounded_0) ;

    return;
}


#line 540
void shadeRadialGradient_0(float2 point_33, float2 pointDx_10, float2 pointDy_10, KernelContext_0 thread* kernelContext_27)
{


    float rounded_1 = gooRoundedRectCoverage_0(point_33, (float4(kernelContext_27->gooPrimitiveBuffer_0[kernelContext_27->gooPrimitiveRecordOrdinal_0].rect_0) ).zw, float4(kernelContext_27->gooPrimitiveBuffer_0[kernelContext_27->gooPrimitiveRecordOrdinal_0].radii_0) , pointDx_10, pointDy_10);

#line 544
    float4 _S651 = gradientInterpolateStops_0(clamp(length((kernelContext_27->uv_0 - (float4(kernelContext_27->gooPrimitiveBuffer_0[kernelContext_27->gooPrimitiveRecordOrdinal_0].params_0) ).xy) / max((float4(kernelContext_27->gooPrimitiveBuffer_0[kernelContext_27->gooPrimitiveRecordOrdinal_0].params_0) ).zw, float2(0.00009999999747379f) )), 0.0f, 1.0f), kernelContext_27);

#line 544
    float4 _S652 = ditherBatchedGradient_0(_S651, kernelContext_27);
    kernelContext_27->outColor_0 = _S652 * float4(rounded_1) ;

    return;
}

void shadeSampledImage_0(float2 uvDx_0, float2 uvDy_0, KernelContext_0 thread* kernelContext_28)
{
    float2 sourceUv_0 = (float4(kernelContext_28->gooPrimitiveBuffer_0[kernelContext_28->gooPrimitiveRecordOrdinal_0].params_0) ).xy + kernelContext_28->uv_0 * (float4(kernelContext_28->gooPrimitiveBuffer_0[kernelContext_28->gooPrimitiveRecordOrdinal_0].params_0) ).zw;
    float2 uvScale_0 = (float4(kernelContext_28->gooPrimitiveBuffer_0[kernelContext_28->gooPrimitiveRecordOrdinal_0].params_0) ).zw;

#line 553
    bool _S653;
    if(((float4(kernelContext_28->gooPrimitiveBuffer_0[kernelContext_28->gooPrimitiveRecordOrdinal_0].radii_0) ).y) > 0.5f)
    {

#line 554
        _S653 = any(((float4(kernelContext_28->gooPrimitiveBuffer_0[kernelContext_28->gooPrimitiveRecordOrdinal_0].stopPositions_0) ).xy) != (float2(1.0f) ));

#line 554
    }
    else
    {

#line 554
        _S653 = false;

#line 554
    }

#line 554
    float2 sourceUv_1;

#line 554
    float2 uvScale_1;

#line 554
    if(_S653)
    {
        float2 edge_6 = (as_type<float2>(((uint4(kernelContext_28->gooPrimitiveBuffer_0[kernelContext_28->gooPrimitiveRecordOrdinal_0].packedColors_0) ).xy)));

        float2 uvScale_2 = uvScale_0 * (float4(kernelContext_28->gooPrimitiveBuffer_0[kernelContext_28->gooPrimitiveRecordOrdinal_0].stopPositions_0) ).xy;

#line 558
        sourceUv_1 = clamp(sourceUv_0 * (float4(kernelContext_28->gooPrimitiveBuffer_0[kernelContext_28->gooPrimitiveRecordOrdinal_0].stopPositions_0) ).xy, edge_6, (float4(kernelContext_28->gooPrimitiveBuffer_0[kernelContext_28->gooPrimitiveRecordOrdinal_0].stopPositions_0) ).xy - edge_6);

#line 558
        uvScale_1 = uvScale_2;

#line 554
    }
    else
    {

#line 554
        sourceUv_1 = sourceUv_0;

#line 554
        uvScale_1 = uvScale_0;

#line 554
    }

#line 560
    float4 _S654 = ((kernelContext_28->imageTexture_texture_0).sample((kernelContext_28->imageTexture_sampler_0), (sourceUv_1), gradient2d((uvDx_0 * uvScale_1), (uvDy_0 * uvScale_1))));
    float opacity_0 = clamp((float4(kernelContext_28->gooPrimitiveBuffer_0[kernelContext_28->gooPrimitiveRecordOrdinal_0].radii_0) ).x, 0.0f, 1.0f);
    float alpha_0 = _S654.w * opacity_0;

#line 562
    float colorScale_0;
    if(((float4(kernelContext_28->gooPrimitiveBuffer_0[kernelContext_28->gooPrimitiveRecordOrdinal_0].radii_0) ).y) > 0.5f)
    {

#line 563
        colorScale_0 = opacity_0;

#line 563
    }
    else
    {

#line 563
        colorScale_0 = alpha_0;

#line 563
    }
    kernelContext_28->outColor_0 = float4(_S654.xyz * float3(colorScale_0) , alpha_0);
    return;
}


#line 576
struct BatchedUiFragmentOutput_0
{
    float4 color_2 [[color(0)]];
};


#line 576
struct pixelInput_0
{
    float2 uv_1 [[user(_SLANG_ATTR)]];
    [[flat]] float2 scrollDither_0 [[user(_SLANG_ATTR_1)]];
    [[flat]] uint scissorChainId_0 [[user(_SLANG_ATTR_2)]];
    [[flat]] uint primitiveRecordOrdinal_0 [[user(_SLANG_ATTR_3)]];
};


#line 582
[[fragment]] BatchedUiFragmentOutput_0 main_0(pixelInput_0 _S655 [[stage_in]], float4 position_1 [[position]], uint device* gooScissorBuffer_1 [[buffer(2)]], uint device* gooClipPathBuffer_1 [[buffer(3)]], GooPrimitiveRecord_natural_0 device* gooPrimitiveBuffer_1 [[buffer(0)]], uint device* gooStrokeBuffer_1 [[buffer(1)]], texture2d<float, access::sample> imageTexture_texture_1 [[texture(0)]], sampler imageTexture_sampler_1 [[sampler(0)]])
{

#line 582
    thread KernelContext_0 kernelContext_29;

#line 582
    (&kernelContext_29)->gooScissorBuffer_0 = gooScissorBuffer_1;

#line 582
    (&kernelContext_29)->gooClipPathBuffer_0 = gooClipPathBuffer_1;

#line 582
    (&kernelContext_29)->gooPrimitiveBuffer_0 = gooPrimitiveBuffer_1;

#line 582
    (&kernelContext_29)->gooStrokeBuffer_0 = gooStrokeBuffer_1;

#line 582
    (&kernelContext_29)->imageTexture_texture_0 = imageTexture_texture_1;

#line 582
    (&kernelContext_29)->imageTexture_sampler_0 = imageTexture_sampler_1;

    (&kernelContext_29)->uv_0 = _S655.uv_1;
    (&kernelContext_29)->gooScrollDither_0 = _S655.scrollDither_0;
    (&kernelContext_29)->gooClipDrawOrdinal_0 = _S655.scissorChainId_0;
    (&kernelContext_29)->gooPrimitiveRecordOrdinal_0 = _S655.primitiveRecordOrdinal_0;
    (&kernelContext_29)->gooFragmentPosition_0 = position_1;


    float2 uvDx_1 = dfdx(_S655.uv_1);
    float2 uvDy_1 = dfdy(_S655.uv_1);

#line 592
    float _S656 = gooClipCoverage_0(&kernelContext_29);

    if(_S656 <= 0.0f)
    {
        discard_fragment();

#line 594
    }



    float2 point_34 = _S655.uv_1 * (float4((&kernelContext_29)->gooPrimitiveBuffer_0[(&kernelContext_29)->gooPrimitiveRecordOrdinal_0].rect_0) ).zw;
    float2 pointDx_11 = uvDx_1 * (float4((&kernelContext_29)->gooPrimitiveBuffer_0[(&kernelContext_29)->gooPrimitiveRecordOrdinal_0].rect_0) ).zw;
    float2 pointDy_11 = uvDy_1 * (float4((&kernelContext_29)->gooPrimitiveBuffer_0[(&kernelContext_29)->gooPrimitiveRecordOrdinal_0].rect_0) ).zw;



    switch(((as_type<uint>(((float4((&kernelContext_29)->gooPrimitiveBuffer_0[(&kernelContext_29)->gooPrimitiveRecordOrdinal_0].transform1_0) ).w))) >> 1U) & 7U)
    {
    case 0U:
        {

#line 604
            shadeSolid_0(point_34, pointDx_11, pointDy_11, &kernelContext_29);



            break;
        }
    case 1U:
        {

#line 608
            shadeShadow_0(point_34, pointDx_11, pointDy_11, &kernelContext_29);


            break;
        }
    case 2U:
        {

#line 611
            shadeBorder_0(point_34, pointDx_11, pointDy_11, &kernelContext_29);


            break;
        }
    case 3U:
        {

#line 614
            shadeLinearGradient_0(point_34, pointDx_11, pointDy_11, &kernelContext_29);


            break;
        }
    case 4U:
        {

#line 617
            shadeRadialGradient_0(point_34, pointDx_11, pointDy_11, &kernelContext_29);


            break;
        }
    default:
        {

#line 620
            shadeSampledImage_0(uvDx_1, uvDy_1, &kernelContext_29);


            break;
        }
    }

#line 623
    bool _S657;

    if(((&kernelContext_29)->outColor_0.w) <= 0.0f)
    {

#line 625
        _S657 = all(((&kernelContext_29)->outColor_0.xyz) <= (float3(0.0f) ));

#line 625
    }
    else
    {

#line 625
        _S657 = false;

#line 625
    }

#line 625
    if(_S657)
    {
        discard_fragment();

#line 625
    }



    thread BatchedUiFragmentOutput_0 output_0;
    (&output_0)->color_2 = (&kernelContext_29)->outColor_0 * float4(_S656) ;
    return output_0;
}

