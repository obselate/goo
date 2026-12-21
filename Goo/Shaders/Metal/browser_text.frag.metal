#include <metal_stdlib>
#include <metal_math>
#include <metal_texture>
using namespace metal;

#line 304 "/work/Goo.Wasm/Shaders/Source/browser_text.frag.slang"
constant array<float, int(8)> weights_0 = { 0.12384139746427536f, 0.12384139746427536f, 0.12384139746427536f, 0.12384139746427536f, 0.07511360943317413f, 0.07511360943317413f, 0.07511360943317413f, 0.07511360943317413f };

#line 294
constant array<float2, int(8)> directions_0 = { float2(1.0f, 0.0f), float2(-1.0f, 0.0f), float2(0.0f, 1.0f), float2(0.0f, -1.0f), float2(1.0f, 1.0f), float2(-1.0f, 1.0f), float2(1.0f, -1.0f), float2(-1.0f, -1.0f) };

#line 272
constant array<float2, int(8)> directions_1 = { float2(1.0f, 0.0f), float2(-1.0f, 0.0f), float2(0.0f, 1.0f), float2(0.0f, -1.0f), float2(0.70710676908493042f, 0.70710676908493042f), float2(-0.70710676908493042f, 0.70710676908493042f), float2(0.70710676908493042f, -0.70710676908493042f), float2(-0.70710676908493042f, -0.70710676908493042f) };

#line 190
constant array<float2, int(4)> offsets_0 = { float2(-1.0f, -1.0f), float2(1.0f, -1.0f), float2(1.0f, 1.0f), float2(-1.0f, 1.0f) };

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
struct KernelContext_0
{
    uint device* gooScissorBuffer_0;
    uint device* gooClipPathBuffer_0;
    texture2d<int, access::sample> hb_gpu_atlas_0;
};


#line 73 "/work/Goo/Shaders/Vulkan/Source/batched_scissor.slang"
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

#line 96
    bool _S218;


    if(_S213 > 0.0f)
    {

#line 99
        _S218 = _S217 > 0.0f;

#line 99
    }
    else
    {

#line 99
        _S218 = false;

#line 99
    }

#line 99
    float borderCoverage_0;

#line 99
    if(_S218)
    {
        float3 borderH_0 = float3(screen_0, 1.0f);

#line 106
        float borderCoverage_1 = gooRoundedRectCoverage_0(float2(dot(float3(_S210, _S211, _S212), borderH_0), dot(float3(_S214, _S215, _S216), borderH_0)), float2(_S213, _S217), float4(0.0f) , float2(_S210, _S214), float2(_S211, _S215));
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

#line 140
    bool _S223;

#line 140
    if(_S222 < (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0]))))
    {

#line 140
        _S223 = true;

#line 140
    }
    else
    {

#line 140
        _S223 = (screen_1.y) < _S219;

#line 140
    }
    if(_S223)
    {

#line 141
        _S223 = true;

#line 141
    }
    else
    {

#line 141
        _S223 = _S222 >= _S220;

#line 141
    }

#line 141
    if(_S223)
    {

#line 141
        _S223 = true;

#line 141
    }
    else
    {

#line 141
        _S223 = (screen_1.y) >= _S221;

#line 141
    }

#line 140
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

#line 152
            _S223 = (screen_1.y) >= _S224;

#line 152
        }
        else
        {

#line 152
            _S223 = false;

#line 152
        }
        if(_S223)
        {

#line 153
            _S223 = _S222 <= _S225;

#line 153
        }
        else
        {

#line 153
            _S223 = false;

#line 153
        }

#line 153
        if(_S223)
        {

#line 153
            _S223 = (screen_1.y) <= _S226;

#line 153
        }
        else
        {

#line 153
            _S223 = false;

#line 153
        }

#line 152
        if(_S223)
        {

            return 1.0f;
        }

        float _S227 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 4U])));
        float _S228 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 5U])));



        float _S229 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 8U])));
        float _S230 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 9U])));

#line 172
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

#line 186
            _S223 = (screen_1.y) >= _S231;

#line 186
        }
        else
        {

#line 186
            _S223 = false;

#line 186
        }
        if(_S223)
        {

#line 187
            _S223 = _S222 <= _S232;

#line 187
        }
        else
        {

#line 187
            _S223 = false;

#line 187
        }

#line 187
        if(_S223)
        {

#line 187
            _S223 = (screen_1.y) <= _S233;

#line 187
        }
        else
        {

#line 187
            _S223 = false;

#line 187
        }

#line 186
        if(_S223)
        {

            return 1.0f;
        }

#line 195
        float _S234 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 7U])));

#line 200
        float _S235 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 11U])));

        float _S236 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 12U])));
        float _S237 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 13U])));
        float _S238 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 14U])));
        float _S239 = (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 15U])));
        float3 screenH_2 = float3(screen_1, 1.0f);
        float _S240 = dot(float3((as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 4U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 5U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 6U])))), screenH_2);

#line 207
        float _S241 = dot(float3((as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 8U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 9U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[entryBase_0 + 10U])))), screenH_2);

#line 207
        float cov_0;


        if(_S239 > 0.0f)
        {

#line 210
            cov_0 = saturate(_S240 / _S239);

#line 210
        }
        else
        {

#line 210
            cov_0 = 1.0f;

#line 210
        }
        if(_S236 > 0.0f)
        {

#line 211
            cov_0 = cov_0 * saturate(_S241 / _S236);

#line 211
        }
        if(_S237 > 0.0f)
        {

#line 212
            cov_0 = cov_0 * saturate((_S234 - _S240) / _S237);

#line 212
        }
        if(_S238 > 0.0f)
        {

#line 213
            cov_0 = cov_0 * saturate((_S235 - _S241) / _S238);

#line 213
        }
        return cov_0;
    }

#line 214
    float _S242 = gooEvaluateScissorPathRecord_0(entryBase_0, screen_1, kernelContext_1);

#line 219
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

#line 248
        return 0.0f;
    }
    uint _S243 = min(kernelContext_2->gooScissorBuffer_0[chainBase_0], 10U);
    if(_S243 == 0U)
    {
        return 1.0f;
    }

#line 262
    float2 _S244 = fragPos_0 * float2((as_type<float>((kernelContext_2->gooScissorBuffer_0[chainBase_0 + 12U]))), (as_type<float>((kernelContext_2->gooScissorBuffer_0[chainBase_0 + 13U])))) + float2((as_type<float>((kernelContext_2->gooScissorBuffer_0[chainBase_0 + 14U]))), (as_type<float>((kernelContext_2->gooScissorBuffer_0[chainBase_0 + 15U]))));

#line 262
    uint index_6 = 0U;

#line 262
    float coverage_0 = 1.0f;

#line 268
    for(;;)
    {

#line 268
        if(index_6 < _S243)
        {
        }
        else
        {

#line 268
            break;
        }

#line 268
        float _S245 = gooScissorRecordCoverage_0(kernelContext_2->gooScissorBuffer_0[chainBase_0 + 1U + index_6], _S244, kernelContext_2);


        float coverage_1 = coverage_0 * _S245;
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


#line 14 "/work/Goo.Wasm/Shaders/Source/browser_text.frag.slang"
int4 texelFetch_0(texture2d<int, access::sample> atlas_0, int offset_6)
{
    int3 _S246 = int3(offset_6 % int(1024), offset_6 / int(1024), int(0));

#line 16
    return ((atlas_0).read(vec<uint,2>(((_S246)).xy), uint(((_S246)).z)));
}


#line 71 "/work/tools/Goo.ShaderGen/Vendored/HarfBuzz-14.3.1/src/hb-gpu-fragment.glsl"
int4 hb_gpu_fetch_0(int offset_7, KernelContext_0 thread* kernelContext_3)
{
    return texelFetch_0(kernelContext_3->hb_gpu_atlas_0, offset_7);
}


#line 71
int4 hb_gpu_fetch_1(int offset_8, KernelContext_0 thread* kernelContext_4)
{
    return texelFetch_0(kernelContext_4->hb_gpu_atlas_0, offset_8);
}



uint _hb_gpu_calc_root_code_0(float y1_0, float y2_0, float y3_0)
{

#line 87
    return (11892U >> ((((as_type<uint>((y3_0))) >> 29U) & 4U) | (((((as_type<uint>((y2_0))) >> 30U) & 2U) | (((as_type<uint>((y1_0))) >> 31U) & 4294967293U)) & 4294967291U))) & 257U;
}

float2 _hb_gpu_solve_horiz_poly_0(float2 a_1, float2 b_1, float2 p1_0)
{
    float _S247 = a_1.y;

#line 92
    float ra_0 = 1.0f / _S247;
    float _S248 = b_1.y;

#line 93
    float rb_0 = 0.5f / _S248;

    float _S249 = p1_0.y;

#line 95
    float d_0 = sqrt(max(_S248 * _S248 - _S247 * _S249, 0.0f));
    float _S250 = (_S248 - d_0) * ra_0;
    float _S251 = (_S248 + d_0) * ra_0;

#line 97
    float t1_0;

#line 97
    float t2_0;

    if(_S247 == 0.0f)
    {

#line 100
        float t2_1 = _S249 * rb_0;

#line 100
        t1_0 = t2_1;

#line 100
        t2_0 = t2_1;

#line 99
    }
    else
    {

#line 99
        t1_0 = _S250;

#line 99
        t2_0 = _S251;

#line 99
    }


    float _S252 = a_1.x;

#line 102
    float _S253 = b_1.x * 2.0f;

#line 102
    float _S254 = p1_0.x;

#line 102
    return float2((_S252 * t1_0 - _S253) * t1_0 + _S254, (_S252 * t2_0 - _S253) * t2_0 + _S254);
}


float2 _hb_gpu_solve_vert_poly_0(float2 a_2, float2 b_2, float2 p1_1)
{
    float _S255 = a_2.x;

#line 108
    float ra_1 = 1.0f / _S255;
    float _S256 = b_2.x;

#line 109
    float rb_1 = 0.5f / _S256;

    float _S257 = p1_1.x;

#line 111
    float d_1 = sqrt(max(_S256 * _S256 - _S255 * _S257, 0.0f));
    float _S258 = (_S256 - d_1) * ra_1;
    float _S259 = (_S256 + d_1) * ra_1;

#line 113
    float t1_1;

#line 113
    float t2_2;

    if(_S255 == 0.0f)
    {

#line 116
        float t2_3 = _S257 * rb_1;

#line 116
        t1_1 = t2_3;

#line 116
        t2_2 = t2_3;

#line 115
    }
    else
    {

#line 115
        t1_1 = _S258;

#line 115
        t2_2 = _S259;

#line 115
    }


    float _S260 = a_2.y;

#line 118
    float _S261 = b_2.y * 2.0f;

#line 118
    float _S262 = p1_1.y;

#line 118
    return float2((_S260 * t1_1 - _S261) * t1_1 + _S262, (_S260 * t2_2 - _S261) * t2_2 + _S262);
}


float _hb_gpu_calc_coverage_0(float xcov_0, float ycov_0, float xwgt_0, float ywgt_0)
{

#line 128
    return clamp(max(abs(xcov_0 * xwgt_0 + ycov_0 * ywgt_0) / max(xwgt_0 + ywgt_0, 0.0000152587890625f), min(abs(xcov_0), abs(ycov_0))), 0.0f, 1.0f);
}


#line 23 "/work/Goo.Wasm/Shaders/Source/browser_text.frag.slang"
float gooSlugSampleHoisted_0(float2 renderCoord_0, float2 pixelsPerEm_0, int glyphLoc_0, int bandBase_0, int numHBands_0, int numVBands_0, float2 bandScale_0, float2 bandOffset_0, int thread* cachedHBand_0, int4 thread* hbandData_0, int thread* cachedVBand_0, int4 thread* vbandData_0, KernelContext_0 thread* kernelContext_5)
{

#line 35
    float ywgt_1;

#line 35
    float ycov_1;

#line 35
    float ywgt_2;

#line 35
    float ycov_2;

#line 35
    float2 cov_1;

    int2 bandIndex_0 = clamp(int2(renderCoord_0 * bandScale_0 + bandOffset_0), int2(int(0), int(0)), int2(numVBands_0 - int(1), numHBands_0 - int(1)));

#line 42
    int _S263 = bandIndex_0.y;

#line 42
    if(_S263 != (*cachedHBand_0))
    {

#line 42
        int4 _S264 = hb_gpu_fetch_1(bandBase_0 + _S263, kernelContext_5);

        *hbandData_0 = _S264;
        *cachedHBand_0 = _S263;

#line 42
    }

#line 50
    int _S265 = (*hbandData_0).x;

    bool hLeftRay_0 = (renderCoord_0.x) < (float((*hbandData_0).w) * 0.25f);

#line 52
    int ci_0;
    if(hLeftRay_0)
    {

#line 53
        ci_0 = (*hbandData_0).z;

#line 53
    }
    else
    {

#line 53
        ci_0 = (*hbandData_0).y;

#line 53
    }

#line 53
    int _S266 = ci_0 + int(32768);

#line 53
    float xwgt_1 = 0.0f;

#line 53
    ci_0 = int(0);

#line 53
    float xcov_1 = 0.0f;

    for(;;)
    {

#line 55
        if(ci_0 < _S265)
        {
        }
        else
        {

#line 55
            break;
        }

#line 55
        int4 _S267 = hb_gpu_fetch_1(glyphLoc_0 + _S266 + ci_0, kernelContext_5);


        int _S268 = glyphLoc_0 + (_S267.x + int(32768));

#line 58
        int4 _S269 = hb_gpu_fetch_1(_S268, kernelContext_5);

#line 58
        int4 _S270 = hb_gpu_fetch_1(_S268 + int(1), kernelContext_5);

        float4 q12_0 = float4(_S269) * float4(0.25f) ;
        float2 q3_0 = float2(_S270.xy) * float2(0.25f) ;
        float4 p12_0 = q12_0 - float4(renderCoord_0, renderCoord_0);
        float2 p3_0 = q3_0 - renderCoord_0;
        if(hLeftRay_0)
        {
            if((min(min(p12_0.x, p12_0.z), p3_0.x) * pixelsPerEm_0.x) > 0.5f)
            {

#line 66
                break;
            }

#line 64
        }
        else
        {



            if((max(max(p12_0.x, p12_0.z), p3_0.x) * pixelsPerEm_0.x) < -0.5f)
            {

#line 70
                break;
            }

#line 64
        }

#line 72
        uint code_1 = _hb_gpu_calc_root_code_0(p12_0.y, p12_0.w, p3_0.y);
        if(code_1 != 0U)
        {
            float2 _S271 = q12_0.xy;

#line 75
            float2 _S272 = q12_0.zw;

            float2 r_0 = _hb_gpu_solve_horiz_poly_0(_S271 - _S272 * float2(2.0f)  + q3_0, _S271 - _S272, p12_0.xy) * float2(pixelsPerEm_0.x) ;
            if(hLeftRay_0)
            {

#line 78
                cov_1 = clamp(float2(0.5f)  - r_0, float2(0.0f) , float2(1.0f) );

#line 78
            }
            else
            {

#line 78
                cov_1 = clamp(r_0 + float2(0.5f) , float2(0.0f) , float2(1.0f) );

#line 78
            }
            if((code_1 & 1U) != 0U)
            {
                float xcov_2 = xcov_1 + cov_1.x;

#line 81
                ywgt_1 = max(xwgt_1, clamp(1.0f - abs(r_0.x) * 2.0f, 0.0f, 1.0f));

#line 81
                ycov_1 = xcov_2;

#line 79
            }
            else
            {

#line 79
                ywgt_1 = xwgt_1;

#line 79
                ycov_1 = xcov_1;

#line 79
            }

#line 84
            if(code_1 > 1U)
            {
                float xcov_3 = ycov_1 - cov_1.y;

#line 86
                ywgt_2 = max(ywgt_1, clamp(1.0f - abs(r_0.y) * 2.0f, 0.0f, 1.0f));

#line 86
                ycov_2 = xcov_3;

#line 84
            }
            else
            {

#line 84
                ywgt_2 = ywgt_1;

#line 84
                ycov_2 = ycov_1;

#line 84
            }

#line 84
            xwgt_1 = ywgt_2;

#line 84
            xcov_1 = ycov_2;

#line 73
        }

#line 55
        ci_0 = ci_0 + int(1);

#line 55
    }

#line 91
    if(hLeftRay_0)
    {

#line 91
        xcov_1 = - xcov_1;

#line 91
    }

    int _S273 = bandIndex_0.x;

#line 93
    if(_S273 != (*cachedVBand_0))
    {

#line 93
        int4 _S274 = hb_gpu_fetch_1(bandBase_0 + numHBands_0 + _S273, kernelContext_5);

        *vbandData_0 = _S274;
        *cachedVBand_0 = _S273;

#line 93
    }

#line 101
    int _S275 = (*vbandData_0).x;

    bool vLeftRay_0 = (renderCoord_0.y) < (float((*vbandData_0).w) * 0.25f);
    if(vLeftRay_0)
    {

#line 104
        ci_0 = (*vbandData_0).z;

#line 104
    }
    else
    {

#line 104
        ci_0 = (*vbandData_0).y;

#line 104
    }

#line 104
    int _S276 = ci_0 + int(32768);

#line 104
    ywgt_1 = 0.0f;

#line 104
    ci_0 = int(0);

#line 104
    ycov_1 = 0.0f;

    for(;;)
    {

#line 106
        if(ci_0 < _S275)
        {
        }
        else
        {

#line 106
            break;
        }

#line 106
        int4 _S277 = hb_gpu_fetch_1(glyphLoc_0 + _S276 + ci_0, kernelContext_5);


        int _S278 = glyphLoc_0 + (_S277.x + int(32768));

#line 109
        int4 _S279 = hb_gpu_fetch_1(_S278, kernelContext_5);

#line 109
        int4 _S280 = hb_gpu_fetch_1(_S278 + int(1), kernelContext_5);

        float4 q12_1 = float4(_S279) * float4(0.25f) ;
        float2 q3_1 = float2(_S280.xy) * float2(0.25f) ;
        float4 p12_1 = q12_1 - float4(renderCoord_0, renderCoord_0);
        float2 p3_1 = q3_1 - renderCoord_0;
        if(vLeftRay_0)
        {
            if((min(min(p12_1.y, p12_1.w), p3_1.y) * pixelsPerEm_0.y) > 0.5f)
            {

#line 117
                break;
            }

#line 115
        }
        else
        {



            if((max(max(p12_1.y, p12_1.w), p3_1.y) * pixelsPerEm_0.y) < -0.5f)
            {

#line 121
                break;
            }

#line 115
        }

#line 123
        uint code_2 = _hb_gpu_calc_root_code_0(p12_1.x, p12_1.z, p3_1.x);
        if(code_2 != 0U)
        {
            float2 _S281 = q12_1.xy;

#line 126
            float2 _S282 = q12_1.zw;

            float2 r_1 = _hb_gpu_solve_vert_poly_0(_S281 - _S282 * float2(2.0f)  + q3_1, _S281 - _S282, p12_1.xy) * float2(pixelsPerEm_0.y) ;
            if(vLeftRay_0)
            {

#line 129
                cov_1 = clamp(float2(0.5f)  - r_1, float2(0.0f) , float2(1.0f) );

#line 129
            }
            else
            {

#line 129
                cov_1 = clamp(r_1 + float2(0.5f) , float2(0.0f) , float2(1.0f) );

#line 129
            }
            if((code_2 & 1U) != 0U)
            {
                float ycov_3 = ycov_1 - cov_1.x;

#line 132
                ywgt_2 = max(ywgt_1, clamp(1.0f - abs(r_1.x) * 2.0f, 0.0f, 1.0f));

#line 132
                ycov_2 = ycov_3;

#line 130
            }
            else
            {

#line 130
                ywgt_2 = ywgt_1;

#line 130
                ycov_2 = ycov_1;

#line 130
            }

#line 130
            float ywgt_3;

#line 130
            float ycov_4;

#line 135
            if(code_2 > 1U)
            {
                float ycov_5 = ycov_2 + cov_1.y;

#line 137
                ywgt_3 = max(ywgt_2, clamp(1.0f - abs(r_1.y) * 2.0f, 0.0f, 1.0f));

#line 137
                ycov_4 = ycov_5;

#line 135
            }
            else
            {

#line 135
                ywgt_3 = ywgt_2;

#line 135
                ycov_4 = ycov_2;

#line 135
            }

#line 135
            ywgt_1 = ywgt_3;

#line 135
            ycov_1 = ycov_4;

#line 124
        }

#line 106
        ci_0 = ci_0 + int(1);

#line 106
    }

#line 142
    if(vLeftRay_0)
    {

#line 142
        ycov_1 = - ycov_1;

#line 142
    }

    return _hb_gpu_calc_coverage_0(xcov_1, ycov_1, xwgt_1, ywgt_1);
}

float gooEvaluateSlugGlyph_0(float2 texcoord_0, float2 emsPerPixel_0, float2 pixelsPerEm_1, float2 dx_0, float2 dy_0, uint glyphLocU_0, bool thread* discarded_0, KernelContext_0 thread* kernelContext_6)
{

#line 156
    *discarded_0 = false;
    int glyphLoc_1 = int(glyphLocU_0);

#line 157
    int4 _S283 = hb_gpu_fetch_0(glyphLoc_1, kernelContext_6);

#line 157
    int4 _S284 = hb_gpu_fetch_0(glyphLoc_1 + int(1), kernelContext_6);


    float4 ext_0 = float4(_S283) * float4(0.25f) ;
    float2 pad_0 = abs(dx_0) + abs(dy_0) + float2(0.5f)  / max(pixelsPerEm_1, float2(0.00009999999747379f) );
    int numHBands_1 = _S284.x;
    int numVBands_1 = _S284.y;

#line 163
    bool _S285;
    if(numHBands_1 <= int(0))
    {

#line 164
        _S285 = true;

#line 164
    }
    else
    {

#line 164
        _S285 = numVBands_1 <= int(0);

#line 164
    }
    if(_S285)
    {

#line 165
        _S285 = true;

#line 165
    }
    else
    {

#line 165
        _S285 = (texcoord_0.x + pad_0.x) < (ext_0.x);

#line 165
    }

#line 165
    if(_S285)
    {

#line 165
        _S285 = true;

#line 165
    }
    else
    {

#line 165
        _S285 = (texcoord_0.x - pad_0.x) > (ext_0.z);

#line 165
    }
    if(_S285)
    {

#line 166
        _S285 = true;

#line 166
    }
    else
    {

#line 166
        _S285 = (texcoord_0.y + pad_0.y) < (ext_0.y);

#line 166
    }

#line 166
    if(_S285)
    {

#line 166
        _S285 = true;

#line 166
    }
    else
    {

#line 166
        _S285 = (texcoord_0.y - pad_0.y) > (ext_0.w);

#line 166
    }

#line 164
    if(_S285)
    {


        *discarded_0 = true;
        return 0.0f;
    }

    float2 _S286 = ext_0.xy;
    float2 bandScale_1 = float2(float(numVBands_1), float(numHBands_1)) / max(ext_0.zw - _S286, float2(0.0000152587890625f) );
    float2 bandOffset_1 = - _S286 * bandScale_1;
    int bandBase_1 = glyphLoc_1 + int(2);
    thread int cachedHBand_1 = int(-1);
    thread int cachedVBand_1 = int(-1);
    int4 _S287 = int4(int(0)) ;

#line 178
    thread int4 hbandData_1 = _S287;
    thread int4 vbandData_1 = _S287;

    float ppem_0 = min(float(_S284.z), float(_S284.w)) / max(max(emsPerPixel_0.x, emsPerPixel_0.y), 9.99999997475242708e-07f);
    if(ppem_0 >= 16.0f)
    {

#line 182
        float _S288 = gooSlugSampleHoisted_0(texcoord_0, pixelsPerEm_1, glyphLoc_1, bandBase_1, numHBands_1, numVBands_1, bandScale_1, bandOffset_1, &cachedHBand_1, &hbandData_1, &cachedVBand_1, &vbandData_1, kernelContext_6);

        return _S288;
    }



    float2 _S289 = pixelsPerEm_1 * float2(2.0f) ;

#line 189
    int sampleIndex_0 = int(0);

#line 189
    float msaa_0 = 0.0f;

#line 197
    for(;;)
    {

#line 197
        if(sampleIndex_0 < int(4))
        {
        }
        else
        {

#line 197
            break;
        }

#line 197
        float _S290 = gooSlugSampleHoisted_0(texcoord_0 + float2(offsets_0[sampleIndex_0].x)  * dx_0 + float2(offsets_0[sampleIndex_0].y)  * dy_0, _S289, glyphLoc_1, bandBase_1, numHBands_1, numVBands_1, bandScale_1, bandOffset_1, &cachedHBand_1, &hbandData_1, &cachedVBand_1, &vbandData_1, kernelContext_6);

        float msaa_1 = msaa_0 + _S290;

#line 197
        sampleIndex_0 = sampleIndex_0 + int(1);

#line 197
        msaa_0 = msaa_1;

#line 197
    }

#line 204
    float msaa_2 = msaa_0 * 0.25f;
    if(ppem_0 <= 8.0f)
    {
        return msaa_2;
    }

#line 207
    float _S291 = gooSlugSampleHoisted_0(texcoord_0, pixelsPerEm_1, glyphLoc_1, bandBase_1, numHBands_1, numVBands_1, bandScale_1, bandOffset_1, &cachedHBand_1, &hbandData_1, &cachedVBand_1, &vbandData_1, kernelContext_6);

#line 213
    return mix(_S291, msaa_2, smoothstep(16.0f, 8.0f, ppem_0));
}


#line 132 "/work/tools/Goo.ShaderGen/Vendored/HarfBuzz-14.3.1/src/hb-gpu-fragment.glsl"
struct _hb_gpu_glyph_info_0
{
    int glyphLoc_2;
    int bandBase_2;
    int2 bandIndex_1;
    int numHBands_2;
    int numVBands_2;
    float2 scale_1;
};

_hb_gpu_glyph_info_0 _hb_gpu_decode_glyph_0(float2 renderCoord_1, uint glyphLoc_3, KernelContext_0 thread* kernelContext_7)
{
    thread _hb_gpu_glyph_info_0 gi_0;
    int _S292 = int(glyphLoc_3);

#line 145
    (&gi_0)->glyphLoc_2 = _S292;

#line 145
    int4 _S293 = hb_gpu_fetch_0(_S292, kernelContext_7);

#line 145
    int4 _S294 = hb_gpu_fetch_0(_S292 + int(1), kernelContext_7);



    float4 ext_1 = float4(_S293) * float4(0.25f) ;
    int _S295 = _S294.x;

#line 150
    (&gi_0)->numHBands_2 = _S295;
    int _S296 = _S294.y;

#line 151
    (&gi_0)->numVBands_2 = _S296;
    (&gi_0)->scale_1 = float2(float(_S294.z), float(_S294.w));

    float2 _S297 = ext_1.xy;
    float2 bandScale_2 = float2(float(_S296), float(_S295)) / max(ext_1.zw - _S297, float2(0.0000152587890625f) );


    (&gi_0)->bandIndex_1 = clamp(int2(renderCoord_1 * bandScale_2 + - _S297 * bandScale_2), int2(int(0), int(0)), int2(_S296 - int(1), _S295 - int(1)));



    (&gi_0)->bandBase_2 = _S292 + int(2);
    return gi_0;
}


#line 185
float _hb_gpu_slug_single_0(float2 renderCoord_2, float2 pixelsPerEm_2, uint glyphLoc_4, KernelContext_0 thread* kernelContext_8)
{

#line 185
    float ywgt_4;

#line 185
    float ycov_6;

#line 185
    float ywgt_5;

#line 185
    float ycov_7;

#line 185
    float2 cov_2;

#line 185
    _hb_gpu_glyph_info_0 _S298 = _hb_gpu_decode_glyph_0(renderCoord_2, glyphLoc_4, kernelContext_8);

#line 185
    int4 _S299 = hb_gpu_fetch_1(_S298.bandBase_2 + _S298.bandIndex_1.y, kernelContext_8);

#line 197
    int _S300 = _S299.x;


    bool hLeftRay_1 = (renderCoord_2.x) < (float(_S299.w) * 0.25f);

#line 200
    int ci_1;
    if(hLeftRay_1)
    {

#line 201
        ci_1 = _S299.z;

#line 201
    }
    else
    {

#line 201
        ci_1 = _S299.y;

#line 201
    }

#line 201
    int _S301 = ci_1 + int(32768);

#line 201
    float xwgt_2 = 0.0f;

#line 201
    ci_1 = int(0);

#line 201
    float xcov_4 = 0.0f;

    for(;;)
    {

#line 203
        if(ci_1 < _S300)
        {
        }
        else
        {

#line 203
            break;
        }

#line 203
        int4 _S302 = hb_gpu_fetch_1(_S298.glyphLoc_2 + _S301 + ci_1, kernelContext_8);



        int _S303 = _S298.glyphLoc_2 + (_S302.x + int(32768));

#line 207
        int4 _S304 = hb_gpu_fetch_1(_S303, kernelContext_8);

#line 207
        int4 _S305 = hb_gpu_fetch_1(_S303 + int(1), kernelContext_8);


        float4 q12_2 = float4(_S304) * float4(0.25f) ;
        float2 q3_2 = float2(_S305.xy) * float2(0.25f) ;

        float4 p12_2 = q12_2 - float4(renderCoord_2, renderCoord_2);
        float2 p3_2 = q3_2 - renderCoord_2;

        if(hLeftRay_1)
        {

#line 217
            if((min(min(p12_2.x, p12_2.z), p3_2.x) * pixelsPerEm_2.x) > 0.5f)
            {

#line 217
                break;
            }

#line 216
        }
        else
        {
            if((max(max(p12_2.x, p12_2.z), p3_2.x) * pixelsPerEm_2.x) < -0.5f)
            {

#line 219
                break;
            }

#line 216
        }

#line 222
        uint code_3 = _hb_gpu_calc_root_code_0(p12_2.y, p12_2.w, p3_2.y);
        if(code_3 != 0U)
        {
            float2 _S306 = q12_2.xy;

#line 225
            float2 _S307 = q12_2.zw;

            float2 r_2 = _hb_gpu_solve_horiz_poly_0(_S306 - _S307 * float2(2.0f)  + q3_2, _S306 - _S307, p12_2.xy) * float2(pixelsPerEm_2.x) ;

            if(hLeftRay_1)
            {

#line 229
                cov_2 = clamp(float2(0.5f)  - r_2, float2(0.0f) , float2(1.0f) );

#line 229
            }
            else
            {

#line 229
                cov_2 = clamp(r_2 + float2(0.5f) , float2(0.0f) , float2(1.0f) );

#line 229
            }


            if((code_3 & 1U) != 0U)
            {
                float xcov_5 = xcov_4 + cov_2.x;

#line 234
                ywgt_4 = max(xwgt_2, clamp(1.0f - abs(r_2.x) * 2.0f, 0.0f, 1.0f));

#line 234
                ycov_6 = xcov_5;

#line 232
            }
            else
            {

#line 232
                ywgt_4 = xwgt_2;

#line 232
                ycov_6 = xcov_4;

#line 232
            }

#line 238
            if(code_3 > 1U)
            {
                float xcov_6 = ycov_6 - cov_2.y;

#line 240
                ywgt_5 = max(ywgt_4, clamp(1.0f - abs(r_2.y) * 2.0f, 0.0f, 1.0f));

#line 240
                ycov_7 = xcov_6;

#line 238
            }
            else
            {

#line 238
                ywgt_5 = ywgt_4;

#line 238
                ycov_7 = ycov_6;

#line 238
            }

#line 238
            xwgt_2 = ywgt_5;

#line 238
            xcov_4 = ycov_7;

#line 223
        }

#line 203
        ci_1 = ci_1 + int(1);

#line 203
    }

#line 249
    if(hLeftRay_1)
    {

#line 249
        xcov_4 = - xcov_4;

#line 249
    }

#line 249
    int4 _S308 = hb_gpu_fetch_1(_S298.bandBase_2 + _S298.numHBands_2 + _S298.bandIndex_1.x, kernelContext_8);

#line 256
    int _S309 = _S308.x;

    bool vLeftRay_1 = (renderCoord_2.y) < (float(_S308.w) * 0.25f);
    if(vLeftRay_1)
    {

#line 259
        ci_1 = _S308.z;

#line 259
    }
    else
    {

#line 259
        ci_1 = _S308.y;

#line 259
    }

#line 259
    int _S310 = ci_1 + int(32768);

#line 259
    ywgt_4 = 0.0f;

#line 259
    ci_1 = int(0);

#line 259
    ycov_6 = 0.0f;

    for(;;)
    {

#line 261
        if(ci_1 < _S309)
        {
        }
        else
        {

#line 261
            break;
        }

#line 261
        int4 _S311 = hb_gpu_fetch_1(_S298.glyphLoc_2 + _S310 + ci_1, kernelContext_8);



        int _S312 = _S298.glyphLoc_2 + (_S311.x + int(32768));

#line 265
        int4 _S313 = hb_gpu_fetch_1(_S312, kernelContext_8);

#line 265
        int4 _S314 = hb_gpu_fetch_1(_S312 + int(1), kernelContext_8);


        float4 q12_3 = float4(_S313) * float4(0.25f) ;
        float2 q3_3 = float2(_S314.xy) * float2(0.25f) ;

        float4 p12_3 = q12_3 - float4(renderCoord_2, renderCoord_2);
        float2 p3_3 = q3_3 - renderCoord_2;

        if(vLeftRay_1)
        {

#line 275
            if((min(min(p12_3.y, p12_3.w), p3_3.y) * pixelsPerEm_2.y) > 0.5f)
            {

#line 275
                break;
            }

#line 274
        }
        else
        {
            if((max(max(p12_3.y, p12_3.w), p3_3.y) * pixelsPerEm_2.y) < -0.5f)
            {

#line 277
                break;
            }

#line 274
        }

#line 280
        uint code_4 = _hb_gpu_calc_root_code_0(p12_3.x, p12_3.z, p3_3.x);
        if(code_4 != 0U)
        {
            float2 _S315 = q12_3.xy;

#line 283
            float2 _S316 = q12_3.zw;

            float2 r_3 = _hb_gpu_solve_vert_poly_0(_S315 - _S316 * float2(2.0f)  + q3_3, _S315 - _S316, p12_3.xy) * float2(pixelsPerEm_2.y) ;
            if(vLeftRay_1)
            {

#line 286
                cov_2 = clamp(float2(0.5f)  - r_3, float2(0.0f) , float2(1.0f) );

#line 286
            }
            else
            {

#line 286
                cov_2 = clamp(r_3 + float2(0.5f) , float2(0.0f) , float2(1.0f) );

#line 286
            }


            if((code_4 & 1U) != 0U)
            {
                float ycov_8 = ycov_6 - cov_2.x;

#line 291
                ywgt_5 = max(ywgt_4, clamp(1.0f - abs(r_3.x) * 2.0f, 0.0f, 1.0f));

#line 291
                ycov_7 = ycov_8;

#line 289
            }
            else
            {

#line 289
                ywgt_5 = ywgt_4;

#line 289
                ycov_7 = ycov_6;

#line 289
            }

#line 289
            float ywgt_6;

#line 289
            float ycov_9;

#line 295
            if(code_4 > 1U)
            {
                float ycov_10 = ycov_7 + cov_2.y;

#line 297
                ywgt_6 = max(ywgt_5, clamp(1.0f - abs(r_3.y) * 2.0f, 0.0f, 1.0f));

#line 297
                ycov_9 = ycov_10;

#line 295
            }
            else
            {

#line 295
                ywgt_6 = ywgt_5;

#line 295
                ycov_9 = ycov_7;

#line 295
            }

#line 295
            ywgt_4 = ywgt_6;

#line 295
            ycov_6 = ycov_9;

#line 281
        }

#line 261
        ci_1 = ci_1 + int(1);

#line 261
    }

#line 304
    if(vLeftRay_1)
    {

#line 304
        ycov_6 = - ycov_6;

#line 304
    }


    return _hb_gpu_calc_coverage_0(xcov_4, ycov_6, xwgt_2, ywgt_4);
}


#line 314
float _hb_gpu_slug_0(float2 renderCoord_3, float2 pixelsPerEm_3, uint glyphLoc_5, KernelContext_0 thread* kernelContext_9)
{

#line 314
    float _S317 = _hb_gpu_slug_single_0(renderCoord_3, pixelsPerEm_3, glyphLoc_5, kernelContext_9);

#line 335
    return _S317;
}


#line 216 "/work/Goo.Wasm/Shaders/Source/browser_text.frag.slang"
float gooTextContrast_0(float coverage_2, float3 foreground_0)
{

    float brightness_0 = dot(foreground_0, float3(0.30000001192092896f, 0.5899999737739563f, 0.10999999940395355f));
    float contrast_0 = clamp(4.0f * (0.75f - brightness_0), 0.0f, 1.0f);
    float alpha_0 = coverage_2 * (contrast_0 + 1.0f) / (coverage_2 * contrast_0 + 1.0f);

    return alpha_0 + alpha_0 * (1.0f - alpha_0) * ((0.14805442094802856f * brightness_0 + -0.89459449052810669f) * alpha_0 + 1.47590804100036621f * brightness_0 + -0.32466822862625122f);
}


#line 223
struct pixelOutput_0
{
    float4 output_0 [[color(0)]];
};


#line 2818 "core.meta.slang"
struct pixelInput_0
{
    float2 texcoord_1 [[user(_SLANG_ATTR)]];
    [[flat]] uint glyphLoc_6 [[user(_SLANG_ATTR_1)]];
    [[flat]] uint2 clipChains_0 [[user(_SLANG_ATTR_2)]];
    [[flat]] float4 effectAndOrigin_0 [[user(_SLANG_ATTR_3)]];
    [[flat]] float4 foreground_1 [[user(_SLANG_ATTR_4)]];
};


#line 227 "/work/Goo.Wasm/Shaders/Source/browser_text.frag.slang"
[[fragment]] pixelOutput_0 main_0(pixelInput_0 _S318 [[stage_in]], float4 fragPos_1 [[position]], uint device* gooScissorBuffer_1 [[buffer(0)]], uint device* gooClipPathBuffer_1 [[buffer(1)]], texture2d<int, access::sample> hb_gpu_atlas_1 [[texture(0)]])
{

#line 233
    thread KernelContext_0 kernelContext_10;

#line 233
    (&kernelContext_10)->gooScissorBuffer_0 = gooScissorBuffer_1;

#line 233
    (&kernelContext_10)->gooClipPathBuffer_0 = gooClipPathBuffer_1;

#line 233
    (&kernelContext_10)->hb_gpu_atlas_0 = hb_gpu_atlas_1;

#line 3 "/work/Goo/Shaders/Vulkan/Source/slang_compat.slang"
    float2 _S319 = dfdx(_S318.texcoord_1);

#line 3
    float2 _S320 = dfdy(_S318.texcoord_1);

#line 3
    float2 emsPerPixel_1 = abs(_S319) + abs(_S320);

#line 236 "/work/Goo.Wasm/Shaders/Source/browser_text.frag.slang"
    float2 pixelsPerEm_4 = float2(1.0f)  / emsPerPixel_1;

#line 236
    float2 _S321 = float2(0.25f) ;
    float2 dx_1 = _S319 * _S321;
    float2 dy_1 = _S320 * _S321;


    uint _S322 = _S318.clipChains_0.x;

#line 241
    float clipCoverage_0;

#line 241
    if(_S322 != 0U)
    {

#line 241
        float _S323 = gooScissorChainCoverage_0(_S322, fragPos_1.xy, &kernelContext_10);

#line 241
        clipCoverage_0 = _S323;

#line 241
    }
    else
    {

#line 241
        clipCoverage_0 = 1.0f;

#line 241
    }

#line 241
    bool _S324;



    if(clipCoverage_0 > 0.0f)
    {

#line 245
        _S324 = (_S318.clipChains_0.y) != 0U;

#line 245
    }
    else
    {

#line 245
        _S324 = false;

#line 245
    }

#line 245
    if(_S324)
    {

#line 245
        float _S325 = gooScissorChainCoverage_0(_S318.clipChains_0.y, fragPos_1.xy, &kernelContext_10);

#line 245
        clipCoverage_0 = clipCoverage_0 * _S325;

#line 245
    }



    if(clipCoverage_0 <= 0.0f)
    {
        discard_fragment();

#line 249
    }

#line 254
    uint effectMode_0 = (as_type<uint>((_S318.effectAndOrigin_0.y)));

#line 254
    float coverage_3;

    if(effectMode_0 == 0U)
    {
        thread bool discarded_1 = false;

#line 258
        float _S326 = gooEvaluateSlugGlyph_0(_S318.texcoord_1, emsPerPixel_1, pixelsPerEm_4, dx_1, dy_1, _S318.glyphLoc_6, &discarded_1, &kernelContext_10);


        if(discarded_1)
        {
            discard_fragment();

#line 261
        }

#line 261
        coverage_3 = _S326;

#line 256
    }
    else
    {

#line 256
        float _S327 = _hb_gpu_slug_0(_S318.texcoord_1, pixelsPerEm_4, _S318.glyphLoc_6, &kernelContext_10);

#line 256
        coverage_3 = _S327;

#line 256
    }

#line 270
    if(effectMode_0 == 2U)
    {

#line 270
        _S324 = (_S318.effectAndOrigin_0.x) > 0.0f;

#line 270
    }
    else
    {

#line 270
        _S324 = false;

#line 270
    }

#line 270
    int index_7;

#line 270
    if(_S324)
    {

#line 270
        index_7 = int(0);

#line 282
        for(;;)
        {

#line 282
            if(index_7 < int(8))
            {
            }
            else
            {

#line 282
                break;
            }

#line 282
            float _S328 = _hb_gpu_slug_0(_S318.texcoord_1 + directions_1[index_7] * float2(_S318.effectAndOrigin_0.x) , pixelsPerEm_4, _S318.glyphLoc_6, &kernelContext_10);

            float _S329 = max(coverage_3, _S328);

#line 282
            int _S330 = index_7 + int(1);

#line 282
            coverage_3 = _S329;

#line 282
            index_7 = _S330;

#line 282
        }

#line 270
    }
    else
    {

#line 290
        if(effectMode_0 == 3U)
        {

#line 290
            _S324 = (_S318.effectAndOrigin_0.x) > 0.0f;

#line 290
        }
        else
        {

#line 290
            _S324 = false;

#line 290
        }

#line 290
        if(_S324)
        {

            float2 _S331 = float2(max(_S318.effectAndOrigin_0.x * 0.5f, 0.00009999999747379f))  / max(pixelsPerEm_4, float2(0.00009999999747379f) );

#line 314
            float _S332 = coverage_3 * 0.20417995750904083f;

#line 314
            index_7 = int(0);

#line 314
            float blurred_0 = _S332;
            for(;;)
            {

#line 315
                if(index_7 < int(8))
                {
                }
                else
                {

#line 315
                    break;
                }

#line 315
                float _S333 = _hb_gpu_slug_0(_S318.texcoord_1 + directions_0[index_7] * _S331, pixelsPerEm_4, _S318.glyphLoc_6, &kernelContext_10);

                float blurred_1 = blurred_0 + _S333 * weights_0[index_7];

#line 315
                index_7 = index_7 + int(1);

#line 315
                blurred_0 = blurred_1;

#line 315
            }

#line 315
            coverage_3 = blurred_0;

#line 290
        }

#line 270
    }

#line 324
    if(coverage_3 <= 0.0f)
    {
        discard_fragment();

#line 324
    }



    if(effectMode_0 != 3U)
    {

#line 328
        _S324 = (_S318.foreground_1.w) > 0.0f;

#line 328
    }
    else
    {

#line 328
        _S324 = false;

#line 328
    }

#line 328
    if(_S324)
    {

#line 328
        coverage_3 = gooTextContrast_0(coverage_3, _S318.foreground_1.xyz / float3(_S318.foreground_1.w) );

#line 328
    }

#line 328
    pixelOutput_0 _S334 = { float4(_S318.foreground_1.xyz * float3(coverage_3) , _S318.foreground_1.w * coverage_3) * float4(clipCoverage_0)  };



    return _S334;
}

