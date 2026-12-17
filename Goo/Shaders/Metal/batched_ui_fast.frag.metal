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


#line 205 "/work/Goo/Shaders/Vulkan/Source/batched_scissor.slang"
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


#line 205
struct KernelContext_0
{
    uint device* gooScissorBuffer_0;
    GooPrimitiveRecord_natural_0 device* gooPrimitiveBuffer_0;
    texture2d<float, access::sample> imageTexture_texture_0;
    sampler imageTexture_sampler_0;
    float2 uv_0;
    float2 gooScrollDither_0;
    uint gooClipDrawOrdinal_0;
    uint gooPrimitiveRecordOrdinal_0;
    float4 gooFragmentPosition_0;
    float4 outColor_0;
};


#line 97
float gooScissorRecordCoverage_0(uint recordIndex_0, float2 screen_0, KernelContext_0 thread* kernelContext_0)
{

    uint recordTableBase_0 = kernelContext_0->gooScissorBuffer_0[3U];
    if(recordIndex_0 >= (kernelContext_0->gooScissorBuffer_0)[2U])
    {
        return 0.0f;
    }
    uint entryBase_0 = recordTableBase_0 + recordIndex_0 * 24U;
    uint kind_0 = kernelContext_0->gooScissorBuffer_0[entryBase_0 + 20U];
    if(kind_0 == 0U)
    {
        return 0.0f;
    }


    float _S45 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 1U])));
    float _S46 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 2U])));
    float _S47 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 3U])));
    float _S48 = screen_0.x;

#line 116
    bool _S49;

#line 116
    if(_S48 < (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0]))))
    {

#line 116
        _S49 = true;

#line 116
    }
    else
    {

#line 116
        _S49 = (screen_0.y) < _S45;

#line 116
    }
    if(_S49)
    {

#line 117
        _S49 = true;

#line 117
    }
    else
    {

#line 117
        _S49 = _S48 >= _S46;

#line 117
    }

#line 117
    if(_S49)
    {

#line 117
        _S49 = true;

#line 117
    }
    else
    {

#line 117
        _S49 = (screen_0.y) >= _S47;

#line 117
    }

#line 116
    if(_S49)
    {

        return 0.0f;
    }
    if(kind_0 == 1U)
    {


        float _S50 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 17U])));
        float _S51 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 18U])));
        float _S52 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 19U])));
        if(_S48 >= (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 16U]))))
        {

#line 128
            _S49 = (screen_0.y) >= _S50;

#line 128
        }
        else
        {

#line 128
            _S49 = false;

#line 128
        }
        if(_S49)
        {

#line 129
            _S49 = _S48 <= _S51;

#line 129
        }
        else
        {

#line 129
            _S49 = false;

#line 129
        }

#line 129
        if(_S49)
        {

#line 129
            _S49 = (screen_0.y) <= _S52;

#line 129
        }
        else
        {

#line 129
            _S49 = false;

#line 129
        }

#line 128
        if(_S49)
        {

            return 1.0f;
        }

        float _S53 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 4U])));
        float _S54 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 5U])));



        float _S55 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 8U])));
        float _S56 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 9U])));

#line 148
        float3 screenH_0 = float3(screen_0, 1.0f);

        float2 size_3 = float2((as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 7U]))), (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 11U]))));


        return gooRoundedRectCoverage_0(float2(dot(float3(_S53, _S54, (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 6U])))), screenH_0), dot(float3(_S55, _S56, (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 10U])))), screenH_0)), size_3, gooNormalizeRadii_0(size_3, float4((as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 12U]))), (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 13U]))), (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 14U]))), (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 15U]))))), float2(_S53, _S55), float2(_S54, _S56));
    }
    if(kind_0 == 3U)
    {


        float _S57 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 17U])));
        float _S58 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 18U])));
        float _S59 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 19U])));
        if(_S48 >= (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 16U]))))
        {

#line 162
            _S49 = (screen_0.y) >= _S57;

#line 162
        }
        else
        {

#line 162
            _S49 = false;

#line 162
        }
        if(_S49)
        {

#line 163
            _S49 = _S48 <= _S58;

#line 163
        }
        else
        {

#line 163
            _S49 = false;

#line 163
        }

#line 163
        if(_S49)
        {

#line 163
            _S49 = (screen_0.y) <= _S59;

#line 163
        }
        else
        {

#line 163
            _S49 = false;

#line 163
        }

#line 162
        if(_S49)
        {

            return 1.0f;
        }

#line 171
        float _S60 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 7U])));

#line 176
        float _S61 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 11U])));

        float _S62 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 12U])));
        float _S63 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 13U])));
        float _S64 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 14U])));
        float _S65 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 15U])));
        float3 screenH_1 = float3(screen_0, 1.0f);
        float _S66 = dot(float3((as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 4U]))), (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 5U]))), (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 6U])))), screenH_1);

#line 183
        float _S67 = dot(float3((as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 8U]))), (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 9U]))), (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 10U])))), screenH_1);

#line 183
        float cov_0;


        if(_S65 > 0.0f)
        {

#line 186
            cov_0 = saturate(_S66 / _S65);

#line 186
        }
        else
        {

#line 186
            cov_0 = 1.0f;

#line 186
        }
        if(_S62 > 0.0f)
        {

#line 187
            cov_0 = cov_0 * saturate(_S67 / _S62);

#line 187
        }
        if(_S63 > 0.0f)
        {

#line 188
            cov_0 = cov_0 * saturate((_S60 - _S66) / _S63);

#line 188
        }
        if(_S64 > 0.0f)
        {

#line 189
            cov_0 = cov_0 * saturate((_S61 - _S67) / _S64);

#line 189
        }
        return cov_0;
    }

    return 1.0f;
}




float gooScissorChainCoverage_0(uint chainId_0, float2 fragPos_0, KernelContext_0 thread* kernelContext_1)
{
    if(chainId_0 == 0U)
    {
        return 1.0f;
    }

    if(kernelContext_1->gooScissorBuffer_0[2U] == 0U)
    {
        return 1.0f;
    }

    uint chainTableBase_0 = kernelContext_1->gooScissorBuffer_0[1U];
    if(chainId_0 >= (kernelContext_1->gooScissorBuffer_0)[0U])
    {
        return 0.0f;
    }
    uint chainBase_0 = chainTableBase_0 + chainId_0 * 16U;
    if(kernelContext_1->gooScissorBuffer_0[chainBase_0 + 11U] == 2U)
    {
        return 0.0f;
    }
    uint _S68 = min(kernelContext_1->gooScissorBuffer_0[chainBase_0], 10U);
    if(_S68 == 0U)
    {
        return 1.0f;
    }

#line 232
    float2 _S69 = fragPos_0 * float2((as_type<float>((kernelContext_1->gooScissorBuffer_0[chainBase_0 + 12U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[chainBase_0 + 13U])))) + float2((as_type<float>((kernelContext_1->gooScissorBuffer_0[chainBase_0 + 14U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[chainBase_0 + 15U]))));

#line 232
    uint index_0 = 0U;

#line 232
    float coverage_0 = 1.0f;


    for(;;)
    {

#line 235
        if(index_0 < _S68)
        {
        }
        else
        {

#line 235
            break;
        }

#line 235
        float _S70 = gooScissorRecordCoverage_0(kernelContext_1->gooScissorBuffer_0[chainBase_0 + 1U + index_0], _S69, kernelContext_1);


        float coverage_1 = coverage_0 * _S70;
        if(coverage_1 <= 0.0f)
        {
            return 0.0f;
        }

#line 235
        index_0 = index_0 + 1U;

#line 235
        coverage_0 = coverage_1;

#line 235
    }

#line 244
    return coverage_0;
}


#line 8 "/work/Goo/Shaders/Vulkan/Source/clip_chain.slang"
float gooClipCoverage_0(KernelContext_0 thread* kernelContext_2)
{

#line 8
    float _S71 = gooScissorChainCoverage_0(kernelContext_2->gooClipDrawOrdinal_0, kernelContext_2->gooFragmentPosition_0.xy, kernelContext_2);

    return _S71;
}


#line 114 "/work/Goo/Shaders/Vulkan/Source/batched_ui_fast.frag.slang"
void shadeSampledImage_0(float2 uvDx_0, float2 uvDy_0, KernelContext_0 thread* kernelContext_3)
{
    float2 sourceUv_0 = (float4(kernelContext_3->gooPrimitiveBuffer_0[kernelContext_3->gooPrimitiveRecordOrdinal_0].params_0) ).xy + kernelContext_3->uv_0 * (float4(kernelContext_3->gooPrimitiveBuffer_0[kernelContext_3->gooPrimitiveRecordOrdinal_0].params_0) ).zw;
    float2 uvScale_0 = (float4(kernelContext_3->gooPrimitiveBuffer_0[kernelContext_3->gooPrimitiveRecordOrdinal_0].params_0) ).zw;

#line 117
    bool _S72;
    if(((float4(kernelContext_3->gooPrimitiveBuffer_0[kernelContext_3->gooPrimitiveRecordOrdinal_0].radii_0) ).y) > 0.5f)
    {

#line 118
        _S72 = any(((float4(kernelContext_3->gooPrimitiveBuffer_0[kernelContext_3->gooPrimitiveRecordOrdinal_0].stopPositions_0) ).xy) != (float2(1.0f) ));

#line 118
    }
    else
    {

#line 118
        _S72 = false;

#line 118
    }

#line 118
    float2 sourceUv_1;

#line 118
    float2 uvScale_1;

#line 118
    if(_S72)
    {
        float2 edge_0 = (as_type<float2>(((uint4(kernelContext_3->gooPrimitiveBuffer_0[kernelContext_3->gooPrimitiveRecordOrdinal_0].packedColors_0) ).xy)));

        float2 uvScale_2 = uvScale_0 * (float4(kernelContext_3->gooPrimitiveBuffer_0[kernelContext_3->gooPrimitiveRecordOrdinal_0].stopPositions_0) ).xy;

#line 122
        sourceUv_1 = clamp(sourceUv_0 * (float4(kernelContext_3->gooPrimitiveBuffer_0[kernelContext_3->gooPrimitiveRecordOrdinal_0].stopPositions_0) ).xy, edge_0, (float4(kernelContext_3->gooPrimitiveBuffer_0[kernelContext_3->gooPrimitiveRecordOrdinal_0].stopPositions_0) ).xy - edge_0);

#line 122
        uvScale_1 = uvScale_2;

#line 118
    }
    else
    {

#line 118
        sourceUv_1 = sourceUv_0;

#line 118
        uvScale_1 = uvScale_0;

#line 118
    }

#line 124
    float4 _S73 = ((kernelContext_3->imageTexture_texture_0).sample((kernelContext_3->imageTexture_sampler_0), (sourceUv_1), gradient2d((uvDx_0 * uvScale_1), (uvDy_0 * uvScale_1))));
    float opacity_0 = clamp((float4(kernelContext_3->gooPrimitiveBuffer_0[kernelContext_3->gooPrimitiveRecordOrdinal_0].radii_0) ).x, 0.0f, 1.0f);
    float alpha_0 = _S73.w * opacity_0;

#line 126
    float colorScale_0;
    if(((float4(kernelContext_3->gooPrimitiveBuffer_0[kernelContext_3->gooPrimitiveRecordOrdinal_0].radii_0) ).y) > 0.5f)
    {

#line 127
        colorScale_0 = opacity_0;

#line 127
    }
    else
    {

#line 127
        colorScale_0 = alpha_0;

#line 127
    }
    kernelContext_3->outColor_0 = float4(_S73.xyz * float3(colorScale_0) , alpha_0);
    return;
}


#line 22
float4 unpackColor_0(uint packedRgb_0, uint packedAlpha_0, uint alphaIndex_0)
{
    return float4(float(packedRgb_0 & 2047U) / 2047.0f, float((packedRgb_0 >> 11U) & 2047U) / 2047.0f, float((packedRgb_0 >> 22U) & 1023U) / 1023.0f, float((packedAlpha_0 >> (alphaIndex_0 * 10U)) & 1023U) / 1023.0f);
}


#line 34 "/work/Goo/Shaders/Vulkan/Source/rounded_rect.slang"
float gooRoundedRectDistance_0(float2 point_2, float2 size_4, float4 cornerRadii_2)
{

#line 34
    bool _S74;

    if((size_4.x) <= 0.0f)
    {

#line 36
        _S74 = true;

#line 36
    }
    else
    {

#line 36
        _S74 = (size_4.y) <= 0.0f;

#line 36
    }

#line 36
    if(_S74)
    {
        return 1.0e+06f;
    }
    float2 _S75 = size_4 * float2(0.5f) ;

#line 40
    float2 centered_2 = point_2 - _S75;

#line 40
    float radius_2;

    if((centered_2.x) < 0.0f)
    {
        if((centered_2.y) < 0.0f)
        {

#line 44
            radius_2 = cornerRadii_2.x;

#line 44
        }
        else
        {

#line 44
            radius_2 = cornerRadii_2.w;

#line 44
        }

#line 42
    }
    else
    {



        if((centered_2.y) < 0.0f)
        {

#line 48
            radius_2 = cornerRadii_2.y;

#line 48
        }
        else
        {

#line 48
            radius_2 = cornerRadii_2.z;

#line 48
        }

#line 42
    }

#line 50
    float2 q_1 = abs(centered_2) - _S75 + float2(radius_2) ;
    return length(max(q_1, float2(0.0f) )) + min(max(q_1.x, q_1.y), 0.0f) - radius_2;
}


#line 39 "/work/Goo/Shaders/Vulkan/Source/batched_ui_fast.frag.slang"
uint borderRoundedEdge_0(float2 point_3, float2 size_5, KernelContext_0 thread* kernelContext_4)
{
    float _S76 = size_5.y;

#line 41
    float _S77 = min(max((float4(kernelContext_4->gooPrimitiveBuffer_0[kernelContext_4->gooPrimitiveRecordOrdinal_0].radii_0) ).x, 0.0f), _S76);
    float _S78 = size_5.x;

#line 42
    float _S79 = min(max((float4(kernelContext_4->gooPrimitiveBuffer_0[kernelContext_4->gooPrimitiveRecordOrdinal_0].radii_0) ).y, 0.0f), _S78);
    float _S80 = min(max((float4(kernelContext_4->gooPrimitiveBuffer_0[kernelContext_4->gooPrimitiveRecordOrdinal_0].radii_0) ).z, 0.0f), max(_S76 - _S77, 0.0f));
    float _S81 = min(max((float4(kernelContext_4->gooPrimitiveBuffer_0[kernelContext_4->gooPrimitiveRecordOrdinal_0].radii_0) ).w, 0.0f), max(_S78 - _S79, 0.0f));


    float distance_1 = point_3.y;

#line 47
    bool _S82;
    if(_S77 > 0.0f)
    {

#line 48
        _S82 = distance_1 < 1.0e+06f;

#line 48
    }
    else
    {

#line 48
        _S82 = false;

#line 48
    }

#line 48
    float best_0;

#line 48
    uint edge_1;

#line 48
    if(_S82)
    {

#line 48
        best_0 = distance_1;

#line 48
        edge_1 = 0U;

#line 48
    }
    else
    {

#line 48
        best_0 = 1.0e+06f;

#line 48
        edge_1 = 4U;

#line 48
    }
    float _S83 = point_3.x;

#line 49
    float distance_2 = _S78 - _S83;
    if(_S79 > 0.0f)
    {

#line 50
        _S82 = distance_2 < best_0;

#line 50
    }
    else
    {

#line 50
        _S82 = false;

#line 50
    }

#line 50
    if(_S82)
    {

#line 50
        best_0 = distance_2;

#line 50
        edge_1 = 1U;

#line 50
    }
    float distance_3 = _S76 - distance_1;
    if(_S80 > 0.0f)
    {

#line 52
        _S82 = distance_3 < best_0;

#line 52
    }
    else
    {

#line 52
        _S82 = false;

#line 52
    }

#line 52
    if(_S82)
    {

#line 52
        best_0 = distance_3;

#line 52
        edge_1 = 2U;

#line 52
    }

    if(_S81 > 0.0f)
    {

#line 54
        _S82 = _S83 < best_0;

#line 54
    }
    else
    {

#line 54
        _S82 = false;

#line 54
    }

#line 54
    if(_S82)
    {

#line 54
        edge_1 = 3U;

#line 54
    }
    return edge_1;
}


#line 31
float4 borderEdgeColor_0(uint edge_2, KernelContext_0 thread* kernelContext_5)
{
    if(edge_2 == 0U)
    {

#line 33
        return unpackColor_0((uint4(kernelContext_5->gooPrimitiveBuffer_0[kernelContext_5->gooPrimitiveRecordOrdinal_0].packedColors_0) ).x, (uint4(kernelContext_5->gooPrimitiveBuffer_0[kernelContext_5->gooPrimitiveRecordOrdinal_0].packedColors_0) ).w, 0U);
    }

#line 34
    if(edge_2 == 1U)
    {

#line 34
        return unpackColor_0((uint4(kernelContext_5->gooPrimitiveBuffer_0[kernelContext_5->gooPrimitiveRecordOrdinal_0].packedColors_0) ).y, (uint4(kernelContext_5->gooPrimitiveBuffer_0[kernelContext_5->gooPrimitiveRecordOrdinal_0].packedColors_0) ).w, 1U);
    }

#line 35
    if(edge_2 == 2U)
    {

#line 35
        return unpackColor_0((uint4(kernelContext_5->gooPrimitiveBuffer_0[kernelContext_5->gooPrimitiveRecordOrdinal_0].packedColors_0) ).z, (uint4(kernelContext_5->gooPrimitiveBuffer_0[kernelContext_5->gooPrimitiveRecordOrdinal_0].packedColors_0) ).w, 2U);
    }

#line 36
    return unpackColor_0((uint4(kernelContext_5->gooPrimitiveBuffer_0[kernelContext_5->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).x, (uint4(kernelContext_5->gooPrimitiveBuffer_0[kernelContext_5->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).y, 0U);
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


#line 72 "/work/Goo/Shaders/Vulkan/Source/batched_ui_fast.frag.slang"
float gradientStopPosition_0(uint index_1, KernelContext_0 thread* kernelContext_6)
{

#line 15
    GooPrimitiveRecord_natural_0 _S84 = kernelContext_6->gooPrimitiveBuffer_0[kernelContext_6->gooPrimitiveRecordOrdinal_0];

#line 15
    float4 _S85 = float4(_S84.rect_0) ;

#line 15
    float4 _S86 = float4(_S84.transform0_0) ;

#line 15
    float4 _S87 = float4(_S84.transform1_0) ;

#line 15
    float4 _S88 = float4(_S84.radii_0) ;

#line 15
    float4 _S89 = float4(_S84.params_0) ;

#line 15
    float4 _S90 = float4(_S84.stopPositions_0) ;

#line 15
    uint4 _S91 = uint4(_S84.packedColors_0) ;

#line 15
    uint4 _S92 = uint4(_S84.packedColorsExtra_0) ;

#line 15
    GooPrimitiveRecord_0 stops_0;

#line 15
    uint _S93;

#line 75
    if(((uint4(kernelContext_6->gooPrimitiveBuffer_0[kernelContext_6->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).z) > 4U)
    {
        GooPrimitiveRecord_natural_0 _S94 = kernelContext_6->gooPrimitiveBuffer_0[(uint4(kernelContext_6->gooPrimitiveBuffer_0[kernelContext_6->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).w + index_1 / 4U];

#line 77
        float4 _S95 = float4(_S94.transform0_0) ;

#line 77
        float4 _S96 = float4(_S94.transform1_0) ;

#line 77
        float4 _S97 = float4(_S94.radii_0) ;

#line 77
        float4 _S98 = float4(_S94.params_0) ;

#line 77
        float4 _S99 = float4(_S94.stopPositions_0) ;

#line 77
        uint4 _S100 = uint4(_S94.packedColors_0) ;

#line 77
        uint4 _S101 = uint4(_S94.packedColorsExtra_0) ;
        uint _S102 = index_1 % 4U;

#line 78
        (&stops_0)->rect_0 = float4(_S94.rect_0) ;

#line 78
        (&stops_0)->transform0_0 = _S95;

#line 78
        (&stops_0)->transform1_0 = _S96;

#line 78
        (&stops_0)->radii_0 = _S97;

#line 78
        (&stops_0)->params_0 = _S98;

#line 78
        (&stops_0)->stopPositions_0 = _S99;

#line 78
        (&stops_0)->packedColors_0 = _S100;

#line 78
        (&stops_0)->packedColorsExtra_0 = _S101;

#line 78
        _S93 = _S102;

#line 75
    }
    else
    {

#line 75
        (&stops_0)->rect_0 = _S85;

#line 75
        (&stops_0)->transform0_0 = _S86;

#line 75
        (&stops_0)->transform1_0 = _S87;

#line 75
        (&stops_0)->radii_0 = _S88;

#line 75
        (&stops_0)->params_0 = _S89;

#line 75
        (&stops_0)->stopPositions_0 = _S90;

#line 75
        (&stops_0)->packedColors_0 = _S91;

#line 75
        (&stops_0)->packedColorsExtra_0 = _S92;

#line 75
        _S93 = index_1;

#line 75
    }

#line 80
    if(_S93 == 0U)
    {

#line 80
        return stops_0.stopPositions_0.x;
    }

#line 81
    if(_S93 == 1U)
    {

#line 81
        return stops_0.stopPositions_0.y;
    }

#line 82
    if(_S93 == 2U)
    {

#line 82
        return stops_0.stopPositions_0.z;
    }

#line 83
    return stops_0.stopPositions_0.w;
}


#line 58
float4 gradientStopColor_0(uint index_2, KernelContext_0 thread* kernelContext_7)
{

#line 15
    GooPrimitiveRecord_natural_0 _S103 = kernelContext_7->gooPrimitiveBuffer_0[kernelContext_7->gooPrimitiveRecordOrdinal_0];

#line 15
    float4 _S104 = float4(_S103.rect_0) ;

#line 15
    float4 _S105 = float4(_S103.transform0_0) ;

#line 15
    float4 _S106 = float4(_S103.transform1_0) ;

#line 15
    float4 _S107 = float4(_S103.radii_0) ;

#line 15
    float4 _S108 = float4(_S103.params_0) ;

#line 15
    float4 _S109 = float4(_S103.stopPositions_0) ;

#line 15
    uint4 _S110 = uint4(_S103.packedColors_0) ;

#line 15
    uint4 _S111 = uint4(_S103.packedColorsExtra_0) ;

#line 15
    GooPrimitiveRecord_0 stops_1;

#line 15
    uint _S112;

#line 61
    if(((uint4(kernelContext_7->gooPrimitiveBuffer_0[kernelContext_7->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).z) > 4U)
    {
        GooPrimitiveRecord_natural_0 _S113 = kernelContext_7->gooPrimitiveBuffer_0[(uint4(kernelContext_7->gooPrimitiveBuffer_0[kernelContext_7->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).w + index_2 / 4U];

#line 63
        float4 _S114 = float4(_S113.transform0_0) ;

#line 63
        float4 _S115 = float4(_S113.transform1_0) ;

#line 63
        float4 _S116 = float4(_S113.radii_0) ;

#line 63
        float4 _S117 = float4(_S113.params_0) ;

#line 63
        float4 _S118 = float4(_S113.stopPositions_0) ;

#line 63
        uint4 _S119 = uint4(_S113.packedColors_0) ;

#line 63
        uint4 _S120 = uint4(_S113.packedColorsExtra_0) ;
        uint _S121 = index_2 % 4U;

#line 64
        (&stops_1)->rect_0 = float4(_S113.rect_0) ;

#line 64
        (&stops_1)->transform0_0 = _S114;

#line 64
        (&stops_1)->transform1_0 = _S115;

#line 64
        (&stops_1)->radii_0 = _S116;

#line 64
        (&stops_1)->params_0 = _S117;

#line 64
        (&stops_1)->stopPositions_0 = _S118;

#line 64
        (&stops_1)->packedColors_0 = _S119;

#line 64
        (&stops_1)->packedColorsExtra_0 = _S120;

#line 64
        _S112 = _S121;

#line 61
    }
    else
    {

#line 61
        (&stops_1)->rect_0 = _S104;

#line 61
        (&stops_1)->transform0_0 = _S105;

#line 61
        (&stops_1)->transform1_0 = _S106;

#line 61
        (&stops_1)->radii_0 = _S107;

#line 61
        (&stops_1)->params_0 = _S108;

#line 61
        (&stops_1)->stopPositions_0 = _S109;

#line 61
        (&stops_1)->packedColors_0 = _S110;

#line 61
        (&stops_1)->packedColorsExtra_0 = _S111;

#line 61
        _S112 = index_2;

#line 61
    }

#line 66
    if(_S112 == 0U)
    {

#line 66
        return unpackColor_0(stops_1.packedColors_0.x, stops_1.packedColors_0.w, 0U);
    }

#line 67
    if(_S112 == 1U)
    {

#line 67
        return unpackColor_0(stops_1.packedColors_0.y, stops_1.packedColors_0.w, 1U);
    }

#line 68
    if(_S112 == 2U)
    {

#line 68
        return unpackColor_0(stops_1.packedColors_0.z, stops_1.packedColors_0.w, 2U);
    }

#line 69
    return unpackColor_0(stops_1.packedColorsExtra_0.x, stops_1.packedColorsExtra_0.y, 0U);
}


#line 86
float4 gradientInterpolateStops_0(float value_0, KernelContext_0 thread* kernelContext_8)
{
    uint count_0 = (uint4(kernelContext_8->gooPrimitiveBuffer_0[kernelContext_8->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).z;

#line 88
    float _S122 = gradientStopPosition_0(0U, kernelContext_8);
    if(value_0 < _S122)
    {

#line 89
        float4 _S123 = gradientStopColor_0(0U, kernelContext_8);

#line 89
        return _S123;
    }

#line 89
    uint low_1 = 1U;

#line 89
    uint high_1 = count_0;


    for(;;)
    {

#line 92
        if(low_1 < high_1)
        {
        }
        else
        {

#line 92
            break;
        }
        uint middle_0 = low_1 + (high_1 - low_1) / 2U;

#line 94
        float _S124 = gradientStopPosition_0(middle_0, kernelContext_8);
        if(_S124 <= value_0)
        {

#line 95
            low_1 = middle_0 + 1U;

#line 95
        }
        else
        {

#line 95
            high_1 = middle_0;

#line 95
        }

#line 92
    }

#line 98
    if(low_1 == count_0)
    {

#line 98
        float4 _S125 = gradientStopColor_0(count_0 - 1U, kernelContext_8);

#line 98
        return _S125;
    }

#line 99
    uint _S126 = low_1 - 1U;

#line 99
    float _S127 = gradientStopPosition_0(_S126, kernelContext_8);

#line 99
    float _S128 = gradientStopPosition_0(low_1, kernelContext_8);

#line 99
    float4 _S129 = gradientStopColor_0(_S126, kernelContext_8);

#line 99
    float4 _S130 = gradientStopColor_0(low_1, kernelContext_8);

    return mix(_S129, _S130, float4(clamp((value_0 - _S127) / (_S128 - _S127), 0.0f, 1.0f)) );
}

float4 ditherBatchedGradient_0(float4 color_0, KernelContext_0 thread* kernelContext_9)
{
    float _S131 = color_0.w;

#line 106
    if(_S131 <= 0.0f)
    {

#line 106
        return color_0;
    }

#line 106
    float3 _S132 = float3(_S131) ;

#line 111
    return float4(saturate(saturate(color_0.xyz / _S132) + float3(((fract(52.98291778564453125f * fract(dot(floor(kernelContext_9->gooFragmentPosition_0.xy + kernelContext_9->gooScrollDither_0), float2(0.06711056083440781f, 0.00583714991807938f)))) - 0.5f) / 255.0f)) ) * _S132, _S131);
}


#line 140
struct BatchedUiFragmentOutput_0
{
    float4 color_1 [[color(0)]];
};


#line 140
struct pixelInput_0
{
    float2 uv_1 [[user(_SLANG_ATTR)]];
    [[flat]] float2 scrollDither_0 [[user(_SLANG_ATTR_1)]];
    [[flat]] uint scissorChainId_0 [[user(_SLANG_ATTR_2)]];
    [[flat]] uint primitiveRecordOrdinal_0 [[user(_SLANG_ATTR_3)]];
};


#line 146
[[fragment]] BatchedUiFragmentOutput_0 main_0(pixelInput_0 _S133 [[stage_in]], float4 position_0 [[position]], uint device* gooScissorBuffer_1 [[buffer(1)]], GooPrimitiveRecord_natural_0 device* gooPrimitiveBuffer_1 [[buffer(0)]], texture2d<float, access::sample> imageTexture_texture_1 [[texture(0)]], sampler imageTexture_sampler_1 [[sampler(0)]])
{

#line 146
    thread KernelContext_0 kernelContext_10;

#line 146
    (&kernelContext_10)->gooScissorBuffer_0 = gooScissorBuffer_1;

#line 146
    (&kernelContext_10)->gooPrimitiveBuffer_0 = gooPrimitiveBuffer_1;

#line 146
    (&kernelContext_10)->imageTexture_texture_0 = imageTexture_texture_1;

#line 146
    (&kernelContext_10)->imageTexture_sampler_0 = imageTexture_sampler_1;

    (&kernelContext_10)->uv_0 = _S133.uv_1;
    (&kernelContext_10)->gooScrollDither_0 = _S133.scrollDither_0;
    (&kernelContext_10)->gooClipDrawOrdinal_0 = _S133.scissorChainId_0;
    (&kernelContext_10)->gooPrimitiveRecordOrdinal_0 = _S133.primitiveRecordOrdinal_0;
    (&kernelContext_10)->gooFragmentPosition_0 = position_0;

    float2 uvDx_1 = dfdx(_S133.uv_1);
    float2 uvDy_1 = dfdy(_S133.uv_1);

#line 155
    float _S134 = gooClipCoverage_0(&kernelContext_10);

    if(_S134 <= 0.0f)
    {
        discard_fragment();

#line 157
    }

#line 163
    uint kind_1 = ((as_type<uint>(((float4((&kernelContext_10)->gooPrimitiveBuffer_0[(&kernelContext_10)->gooPrimitiveRecordOrdinal_0].transform1_0) ).w))) >> 1U) & 7U;

#line 163
    bool needInner_0;
    if(kind_1 > 4U)
    {

#line 164
        shadeSampledImage_0(uvDx_1, uvDy_1, &kernelContext_10);

#line 164
    }
    else
    {



        float2 size_6 = (float4((&kernelContext_10)->gooPrimitiveBuffer_0[(&kernelContext_10)->gooPrimitiveRecordOrdinal_0].rect_0) ).zw;
        float2 point_4 = _S133.uv_1 * size_6;
        float2 pointDx_2 = uvDx_1 * size_6;
        float2 pointDy_2 = uvDy_1 * size_6;

        bool _S135 = kind_1 == 2U;

#line 175
        float4 outerRadii_0;
        if(_S135)
        {

#line 176
            outerRadii_0 = gooNormalizeRadii_0(size_6, float4((&kernelContext_10)->gooPrimitiveBuffer_0[(&kernelContext_10)->gooPrimitiveRecordOrdinal_0].stopPositions_0) );

#line 176
        }
        else
        {

#line 177
            if(kind_1 == 0U)
            {

#line 177
                outerRadii_0 = gooNormalizeRadii_0(size_6, float4((&kernelContext_10)->gooPrimitiveBuffer_0[(&kernelContext_10)->gooPrimitiveRecordOrdinal_0].radii_0) );

#line 177
            }
            else
            {

#line 177
                outerRadii_0 = float4((&kernelContext_10)->gooPrimitiveBuffer_0[(&kernelContext_10)->gooPrimitiveRecordOrdinal_0].radii_0) ;

#line 177
            }

#line 176
        }

#line 184
        float2 _S136 = float2(0.0f) ;

        float4 _S137 = float4(0.0f) ;

#line 186
        float4 innerRadii_0;

#line 186
        float2 innerInset_0;

#line 186
        float2 innerSize_0;

        if(_S135)
        {

            float _S138 = size_6.y;

#line 191
            float _S139 = min(max((float4((&kernelContext_10)->gooPrimitiveBuffer_0[(&kernelContext_10)->gooPrimitiveRecordOrdinal_0].radii_0) ).x, 0.0f), _S138);
            float _S140 = size_6.x;

#line 192
            float _S141 = min(max((float4((&kernelContext_10)->gooPrimitiveBuffer_0[(&kernelContext_10)->gooPrimitiveRecordOrdinal_0].radii_0) ).y, 0.0f), _S140);
            float _S142 = min(max((float4((&kernelContext_10)->gooPrimitiveBuffer_0[(&kernelContext_10)->gooPrimitiveRecordOrdinal_0].radii_0) ).z, 0.0f), max(_S138 - _S139, 0.0f));
            float _S143 = min(max((float4((&kernelContext_10)->gooPrimitiveBuffer_0[(&kernelContext_10)->gooPrimitiveRecordOrdinal_0].radii_0) ).w, 0.0f), max(_S140 - _S141, 0.0f));

            float _S144 = max(_S139, _S141);

#line 196
            float _S145 = max(_S142, _S143);

#line 196
            float2 _S146 = float2((max(max(max(outerRadii_0.x, outerRadii_0.y), max(outerRadii_0.z, outerRadii_0.w)), max(_S144, _S145)) + length(abs(pointDx_2) + abs(pointDy_2)))) ;

            if(all(point_4 > _S146))
            {

#line 198
                needInner_0 = all(point_4 < (size_6 - _S146));

#line 198
            }
            else
            {

#line 198
                needInner_0 = false;

#line 198
            }

#line 198
            if(needInner_0)
            {
                discard_fragment();

#line 198
            }



            float2 _S147 = float2(_S143, _S139);
            float2 innerSize_1 = max(size_6 - float2(_S143 + _S141, _S139 + _S142), _S136);
            if((innerSize_1.x) > 0.0f)
            {

#line 204
                needInner_0 = (innerSize_1.y) > 0.0f;

#line 204
            }
            else
            {

#line 204
                needInner_0 = false;

#line 204
            }
            if(needInner_0)
            {

#line 205
                innerRadii_0 = gooNormalizeRadii_0(innerSize_1, max(outerRadii_0 - float4(max(_S139, _S143), _S144, max(_S142, _S141), _S145), _S137));

#line 205
            }
            else
            {

#line 205
                innerRadii_0 = _S137;

#line 205
            }

#line 205
            innerInset_0 = _S147;

#line 205
            innerSize_0 = innerSize_1;

#line 188
        }
        else
        {

#line 211
            if(kind_1 == 0U)
            {

#line 211
                needInner_0 = ((float4((&kernelContext_10)->gooPrimitiveBuffer_0[(&kernelContext_10)->gooPrimitiveRecordOrdinal_0].params_0) ).x) > 0.0f;

#line 211
            }
            else
            {

#line 211
                needInner_0 = false;

#line 211
            }

#line 211
            if(needInner_0)
            {

#line 211
                needInner_0 = ((float4((&kernelContext_10)->gooPrimitiveBuffer_0[(&kernelContext_10)->gooPrimitiveRecordOrdinal_0].params_0) ).y) > 0.0f;

#line 211
            }
            else
            {

#line 211
                needInner_0 = false;

#line 211
            }

#line 211
            if(needInner_0)
            {
                float2 innerInset_1 = (float4((&kernelContext_10)->gooPrimitiveBuffer_0[(&kernelContext_10)->gooPrimitiveRecordOrdinal_0].params_0) ).xy;
                float2 innerSize_2 = max(size_6 - innerInset_1 * float2(2.0f) , _S136);
                if((innerSize_2.x) > 0.0f)
                {

#line 215
                    needInner_0 = (innerSize_2.y) > 0.0f;

#line 215
                }
                else
                {

#line 215
                    needInner_0 = false;

#line 215
                }
                if(needInner_0)
                {

#line 216
                    innerRadii_0 = gooNormalizeRadii_0(innerSize_2, max(outerRadii_0 - float4(max(innerInset_1.x, innerInset_1.y)) , _S137));

#line 216
                }
                else
                {

#line 216
                    innerRadii_0 = _S137;

#line 216
                }

#line 216
                innerInset_0 = innerInset_1;

#line 216
                innerSize_0 = innerSize_2;

#line 211
            }
            else
            {

#line 211
                needInner_0 = false;

#line 211
                innerInset_0 = _S136;

#line 211
                innerSize_0 = _S136;

#line 211
                innerRadii_0 = _S137;

#line 211
            }

#line 188
        }

#line 223
        float outerCoverage_0 = gooRoundedRectCoverage_0(point_4, size_6, outerRadii_0, pointDx_2, pointDy_2);

#line 223
        float innerMask_0;

        if(needInner_0)
        {

#line 225
            innerMask_0 = 1.0f - gooRoundedRectCoverage_0(point_4 - innerInset_0, innerSize_0, innerRadii_0, pointDx_2, pointDy_2);

#line 225
        }
        else
        {

#line 225
            innerMask_0 = 1.0f;

#line 225
        }

#line 225
        float backgroundCoverage_0;


        if(kind_1 == 0U)
        {

            if(((float4((&kernelContext_10)->gooPrimitiveBuffer_0[(&kernelContext_10)->gooPrimitiveRecordOrdinal_0].params_0) ).x) > 0.0f)
            {

#line 231
                needInner_0 = ((float4((&kernelContext_10)->gooPrimitiveBuffer_0[(&kernelContext_10)->gooPrimitiveRecordOrdinal_0].params_0) ).y) > 0.0f;

#line 231
            }
            else
            {

#line 231
                needInner_0 = false;

#line 231
            }

#line 231
            if(needInner_0)
            {
                float _S148 = min(1.0f - innerMask_0, outerCoverage_0);

                float remaining_0 = 1.0f - max(outerCoverage_0 - _S148, 0.0f);
                if(remaining_0 > 0.00000999999974738f)
                {

#line 236
                    innerMask_0 = _S148 / remaining_0;

#line 236
                }
                else
                {

#line 236
                    innerMask_0 = 1.0f;

#line 236
                }

#line 236
                backgroundCoverage_0 = innerMask_0;

#line 231
            }
            else
            {

#line 231
                backgroundCoverage_0 = outerCoverage_0;

#line 231
            }

#line 238
            (&kernelContext_10)->outColor_0 = unpackColor_0((uint4((&kernelContext_10)->gooPrimitiveBuffer_0[(&kernelContext_10)->gooPrimitiveRecordOrdinal_0].packedColors_0) ).x, (uint4((&kernelContext_10)->gooPrimitiveBuffer_0[(&kernelContext_10)->gooPrimitiveRecordOrdinal_0].packedColors_0) ).w, 0U) * float4(backgroundCoverage_0) ;

#line 228
        }
        else
        {

#line 240
            if(_S135)
            {
                float _S149 = max(outerCoverage_0 - (1.0f - innerMask_0), 0.0f);
                if(((uint4((&kernelContext_10)->gooPrimitiveBuffer_0[(&kernelContext_10)->gooPrimitiveRecordOrdinal_0].packedColorsExtra_0) ).z) != 0U)
                {

                    if(needInner_0)
                    {


                        if((gooRoundedRectDistance_0(point_4 - innerInset_0, innerSize_0, innerRadii_0)) > (gooRoundedRectDistance_0(point_4, size_6, outerRadii_0)))
                        {
                        }
                        else
                        {

#line 250
                            innerMask_0 = 0.0f;

#line 250
                        }

#line 250
                        backgroundCoverage_0 = innerMask_0;

#line 246
                    }
                    else
                    {

#line 246
                        backgroundCoverage_0 = 1.0f;

#line 246
                    }

#line 252
                    if(outerCoverage_0 > 0.0f)
                    {

#line 252
                        innerMask_0 = _S149 / outerCoverage_0;

#line 252
                    }
                    else
                    {

#line 252
                        innerMask_0 = backgroundCoverage_0;

#line 252
                    }

#line 252
                    backgroundCoverage_0 = innerMask_0;

#line 243
                }
                else
                {

#line 243
                    backgroundCoverage_0 = _S149;

#line 243
                }

#line 243
                uint _S150 = borderRoundedEdge_0(point_4, size_6, &kernelContext_10);

#line 255
                if(_S150 == 4U)
                {
                    discard_fragment();

#line 255
                }

#line 255
                float4 _S151 = borderEdgeColor_0(_S150, &kernelContext_10);



                (&kernelContext_10)->outColor_0 = _S151 * float4(backgroundCoverage_0) ;

#line 240
            }
            else
            {

#line 264
                if(kind_1 == 3U)
                {
                    float2 direction_0 = (float4((&kernelContext_10)->gooPrimitiveBuffer_0[(&kernelContext_10)->gooPrimitiveRecordOrdinal_0].params_0) ).zw - (float4((&kernelContext_10)->gooPrimitiveBuffer_0[(&kernelContext_10)->gooPrimitiveRecordOrdinal_0].params_0) ).xy;

#line 266
                    backgroundCoverage_0 = dot((&kernelContext_10)->uv_0 - (float4((&kernelContext_10)->gooPrimitiveBuffer_0[(&kernelContext_10)->gooPrimitiveRecordOrdinal_0].params_0) ).xy, direction_0) / max(dot(direction_0, direction_0), 0.00009999999747379f);

#line 264
                }
                else
                {

#line 264
                    backgroundCoverage_0 = length(((&kernelContext_10)->uv_0 - (float4((&kernelContext_10)->gooPrimitiveBuffer_0[(&kernelContext_10)->gooPrimitiveRecordOrdinal_0].params_0) ).xy) / max((float4((&kernelContext_10)->gooPrimitiveBuffer_0[(&kernelContext_10)->gooPrimitiveRecordOrdinal_0].params_0) ).zw, float2(0.00009999999747379f) ));

#line 264
                }

#line 264
                float4 _S152 = gradientInterpolateStops_0(clamp(backgroundCoverage_0, 0.0f, 1.0f), &kernelContext_10);

#line 264
                float4 _S153 = ditherBatchedGradient_0(_S152, &kernelContext_10);

#line 274
                (&kernelContext_10)->outColor_0 = _S153 * float4(outerCoverage_0) ;

#line 240
            }

#line 228
        }

#line 164
    }

#line 278
    if(((&kernelContext_10)->outColor_0.w) <= 0.0f)
    {

#line 278
        needInner_0 = all(((&kernelContext_10)->outColor_0.xyz) <= (float3(0.0f) ));

#line 278
    }
    else
    {

#line 278
        needInner_0 = false;

#line 278
    }

#line 278
    if(needInner_0)
    {
        discard_fragment();

#line 278
    }



    thread BatchedUiFragmentOutput_0 output_0;
    (&output_0)->color_1 = (&kernelContext_10)->outColor_0 * float4(_S134) ;
    return output_0;
}

