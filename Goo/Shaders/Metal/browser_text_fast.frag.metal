#include <metal_stdlib>
#include <metal_math>
#include <metal_texture>
using namespace metal;

#line 191 "/work/Goo.Wasm/Shaders/Source/browser_text_fast.frag.slang"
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


#line 229 "/work/Goo/Shaders/Vulkan/Source/batched_scissor.slang"
struct KernelContext_0
{
    uint device* gooScissorBuffer_0;
    texture2d<int, access::sample> hb_gpu_atlas_0;
};


#line 121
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

#line 140
    bool _S49;

#line 140
    if(_S48 < (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0]))))
    {

#line 140
        _S49 = true;

#line 140
    }
    else
    {

#line 140
        _S49 = (screen_0.y) < _S45;

#line 140
    }
    if(_S49)
    {

#line 141
        _S49 = true;

#line 141
    }
    else
    {

#line 141
        _S49 = _S48 >= _S46;

#line 141
    }

#line 141
    if(_S49)
    {

#line 141
        _S49 = true;

#line 141
    }
    else
    {

#line 141
        _S49 = (screen_0.y) >= _S47;

#line 141
    }

#line 140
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

#line 152
            _S49 = (screen_0.y) >= _S50;

#line 152
        }
        else
        {

#line 152
            _S49 = false;

#line 152
        }
        if(_S49)
        {

#line 153
            _S49 = _S48 <= _S51;

#line 153
        }
        else
        {

#line 153
            _S49 = false;

#line 153
        }

#line 153
        if(_S49)
        {

#line 153
            _S49 = (screen_0.y) <= _S52;

#line 153
        }
        else
        {

#line 153
            _S49 = false;

#line 153
        }

#line 152
        if(_S49)
        {

            return 1.0f;
        }

        float _S53 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 4U])));
        float _S54 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 5U])));



        float _S55 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 8U])));
        float _S56 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 9U])));

#line 172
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

#line 186
            _S49 = (screen_0.y) >= _S57;

#line 186
        }
        else
        {

#line 186
            _S49 = false;

#line 186
        }
        if(_S49)
        {

#line 187
            _S49 = _S48 <= _S58;

#line 187
        }
        else
        {

#line 187
            _S49 = false;

#line 187
        }

#line 187
        if(_S49)
        {

#line 187
            _S49 = (screen_0.y) <= _S59;

#line 187
        }
        else
        {

#line 187
            _S49 = false;

#line 187
        }

#line 186
        if(_S49)
        {

            return 1.0f;
        }

#line 195
        float _S60 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 7U])));

#line 200
        float _S61 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 11U])));

        float _S62 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 12U])));
        float _S63 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 13U])));
        float _S64 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 14U])));
        float _S65 = (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 15U])));
        float3 screenH_1 = float3(screen_0, 1.0f);
        float _S66 = dot(float3((as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 4U]))), (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 5U]))), (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 6U])))), screenH_1);

#line 207
        float _S67 = dot(float3((as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 8U]))), (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 9U]))), (as_type<float>((kernelContext_0->gooScissorBuffer_0[entryBase_0 + 10U])))), screenH_1);

#line 207
        float cov_0;


        if(_S65 > 0.0f)
        {

#line 210
            cov_0 = saturate(_S66 / _S65);

#line 210
        }
        else
        {

#line 210
            cov_0 = 1.0f;

#line 210
        }
        if(_S62 > 0.0f)
        {

#line 211
            cov_0 = cov_0 * saturate(_S67 / _S62);

#line 211
        }
        if(_S63 > 0.0f)
        {

#line 212
            cov_0 = cov_0 * saturate((_S60 - _S66) / _S63);

#line 212
        }
        if(_S64 > 0.0f)
        {

#line 213
            cov_0 = cov_0 * saturate((_S61 - _S67) / _S64);

#line 213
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

#line 248
        return 0.0f;
    }
    uint _S68 = min(kernelContext_1->gooScissorBuffer_0[chainBase_0], 10U);
    if(_S68 == 0U)
    {
        return 1.0f;
    }

#line 262
    float2 _S69 = fragPos_0 * float2((as_type<float>((kernelContext_1->gooScissorBuffer_0[chainBase_0 + 12U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[chainBase_0 + 13U])))) + float2((as_type<float>((kernelContext_1->gooScissorBuffer_0[chainBase_0 + 14U]))), (as_type<float>((kernelContext_1->gooScissorBuffer_0[chainBase_0 + 15U]))));

#line 262
    uint index_0 = 0U;

#line 262
    float coverage_0 = 1.0f;

#line 268
    for(;;)
    {

#line 268
        if(index_0 < _S68)
        {
        }
        else
        {

#line 268
            break;
        }

#line 268
        float _S70 = gooScissorRecordCoverage_0(kernelContext_1->gooScissorBuffer_0[chainBase_0 + 1U + index_0], _S69, kernelContext_1);


        float coverage_1 = coverage_0 * _S70;
        if(coverage_1 <= 0.0f)
        {
            return 0.0f;
        }

#line 268
        index_0 = index_0 + 1U;

#line 268
        coverage_0 = coverage_1;

#line 268
    }

#line 277
    return coverage_0;
}


#line 15 "/work/Goo.Wasm/Shaders/Source/browser_text_fast.frag.slang"
int4 texelFetch_0(texture2d<int, access::sample> atlas_0, int offset_2)
{
    int3 _S71 = int3(offset_2 % int(1024), offset_2 / int(1024), int(0));

#line 17
    return ((atlas_0).read(vec<uint,2>(((_S71)).xy), uint(((_S71)).z)));
}


#line 71 "/work/tools/Goo.ShaderGen/Vendored/HarfBuzz-14.3.1/src/hb-gpu-fragment.glsl"
int4 hb_gpu_fetch_0(int offset_3, KernelContext_0 thread* kernelContext_2)
{
    return texelFetch_0(kernelContext_2->hb_gpu_atlas_0, offset_3);
}


#line 71
int4 hb_gpu_fetch_1(int offset_4, KernelContext_0 thread* kernelContext_3)
{
    return texelFetch_0(kernelContext_3->hb_gpu_atlas_0, offset_4);
}



uint _hb_gpu_calc_root_code_0(float y1_0, float y2_0, float y3_0)
{

#line 87
    return (11892U >> ((((as_type<uint>((y3_0))) >> 29U) & 4U) | (((((as_type<uint>((y2_0))) >> 30U) & 2U) | (((as_type<uint>((y1_0))) >> 31U) & 4294967293U)) & 4294967291U))) & 257U;
}

float2 _hb_gpu_solve_horiz_poly_0(float2 a_0, float2 b_0, float2 p1_0)
{
    float _S72 = a_0.y;

#line 92
    float ra_0 = 1.0f / _S72;
    float _S73 = b_0.y;

#line 93
    float rb_0 = 0.5f / _S73;

    float _S74 = p1_0.y;

#line 95
    float d_0 = sqrt(max(_S73 * _S73 - _S72 * _S74, 0.0f));
    float _S75 = (_S73 - d_0) * ra_0;
    float _S76 = (_S73 + d_0) * ra_0;

#line 97
    float t1_0;

#line 97
    float t2_0;

    if(_S72 == 0.0f)
    {

#line 100
        float t2_1 = _S74 * rb_0;

#line 100
        t1_0 = t2_1;

#line 100
        t2_0 = t2_1;

#line 99
    }
    else
    {

#line 99
        t1_0 = _S75;

#line 99
        t2_0 = _S76;

#line 99
    }


    float _S77 = a_0.x;

#line 102
    float _S78 = b_0.x * 2.0f;

#line 102
    float _S79 = p1_0.x;

#line 102
    return float2((_S77 * t1_0 - _S78) * t1_0 + _S79, (_S77 * t2_0 - _S78) * t2_0 + _S79);
}


float2 _hb_gpu_solve_vert_poly_0(float2 a_1, float2 b_1, float2 p1_1)
{
    float _S80 = a_1.x;

#line 108
    float ra_1 = 1.0f / _S80;
    float _S81 = b_1.x;

#line 109
    float rb_1 = 0.5f / _S81;

    float _S82 = p1_1.x;

#line 111
    float d_1 = sqrt(max(_S81 * _S81 - _S80 * _S82, 0.0f));
    float _S83 = (_S81 - d_1) * ra_1;
    float _S84 = (_S81 + d_1) * ra_1;

#line 113
    float t1_1;

#line 113
    float t2_2;

    if(_S80 == 0.0f)
    {

#line 116
        float t2_3 = _S82 * rb_1;

#line 116
        t1_1 = t2_3;

#line 116
        t2_2 = t2_3;

#line 115
    }
    else
    {

#line 115
        t1_1 = _S83;

#line 115
        t2_2 = _S84;

#line 115
    }


    float _S85 = a_1.y;

#line 118
    float _S86 = b_1.y * 2.0f;

#line 118
    float _S87 = p1_1.y;

#line 118
    return float2((_S85 * t1_1 - _S86) * t1_1 + _S87, (_S85 * t2_2 - _S86) * t2_2 + _S87);
}


float _hb_gpu_calc_coverage_0(float xcov_0, float ycov_0, float xwgt_0, float ywgt_0)
{

#line 128
    return clamp(max(abs(xcov_0 * xwgt_0 + ycov_0 * ywgt_0) / max(xwgt_0 + ywgt_0, 0.0000152587890625f), min(abs(xcov_0), abs(ycov_0))), 0.0f, 1.0f);
}


#line 24 "/work/Goo.Wasm/Shaders/Source/browser_text_fast.frag.slang"
float gooSlugSampleHoisted_0(float2 renderCoord_0, float2 pixelsPerEm_0, int glyphLoc_0, int bandBase_0, int numHBands_0, int numVBands_0, float2 bandScale_0, float2 bandOffset_0, int thread* cachedHBand_0, int4 thread* hbandData_0, int thread* cachedVBand_0, int4 thread* vbandData_0, KernelContext_0 thread* kernelContext_4)
{

#line 36
    float ywgt_1;

#line 36
    float ycov_1;

#line 36
    float ywgt_2;

#line 36
    float ycov_2;

#line 36
    float2 cov_1;

    int2 bandIndex_0 = clamp(int2(renderCoord_0 * bandScale_0 + bandOffset_0), int2(int(0), int(0)), int2(numVBands_0 - int(1), numHBands_0 - int(1)));

#line 43
    int _S88 = bandIndex_0.y;

#line 43
    if(_S88 != (*cachedHBand_0))
    {

#line 43
        int4 _S89 = hb_gpu_fetch_1(bandBase_0 + _S88, kernelContext_4);

        *hbandData_0 = _S89;
        *cachedHBand_0 = _S88;

#line 43
    }

#line 51
    int _S90 = (*hbandData_0).x;

    bool hLeftRay_0 = (renderCoord_0.x) < (float((*hbandData_0).w) * 0.25f);

#line 53
    int ci_0;
    if(hLeftRay_0)
    {

#line 54
        ci_0 = (*hbandData_0).z;

#line 54
    }
    else
    {

#line 54
        ci_0 = (*hbandData_0).y;

#line 54
    }

#line 54
    int _S91 = ci_0 + int(32768);

#line 54
    float xwgt_1 = 0.0f;

#line 54
    ci_0 = int(0);

#line 54
    float xcov_1 = 0.0f;

    for(;;)
    {

#line 56
        if(ci_0 < _S90)
        {
        }
        else
        {

#line 56
            break;
        }

#line 56
        int4 _S92 = hb_gpu_fetch_1(glyphLoc_0 + _S91 + ci_0, kernelContext_4);


        int _S93 = glyphLoc_0 + (_S92.x + int(32768));

#line 59
        int4 _S94 = hb_gpu_fetch_1(_S93, kernelContext_4);

#line 59
        int4 _S95 = hb_gpu_fetch_1(_S93 + int(1), kernelContext_4);

        float4 q12_0 = float4(_S94) * float4(0.25f) ;
        float2 q3_0 = float2(_S95.xy) * float2(0.25f) ;
        float4 p12_0 = q12_0 - float4(renderCoord_0, renderCoord_0);
        float2 p3_0 = q3_0 - renderCoord_0;
        if(hLeftRay_0)
        {
            if((min(min(p12_0.x, p12_0.z), p3_0.x) * pixelsPerEm_0.x) > 0.5f)
            {

#line 67
                break;
            }

#line 65
        }
        else
        {



            if((max(max(p12_0.x, p12_0.z), p3_0.x) * pixelsPerEm_0.x) < -0.5f)
            {

#line 71
                break;
            }

#line 65
        }

#line 73
        uint code_0 = _hb_gpu_calc_root_code_0(p12_0.y, p12_0.w, p3_0.y);
        if(code_0 != 0U)
        {
            float2 _S96 = q12_0.xy;

#line 76
            float2 _S97 = q12_0.zw;

            float2 r_0 = _hb_gpu_solve_horiz_poly_0(_S96 - _S97 * float2(2.0f)  + q3_0, _S96 - _S97, p12_0.xy) * float2(pixelsPerEm_0.x) ;
            if(hLeftRay_0)
            {

#line 79
                cov_1 = clamp(float2(0.5f)  - r_0, float2(0.0f) , float2(1.0f) );

#line 79
            }
            else
            {

#line 79
                cov_1 = clamp(r_0 + float2(0.5f) , float2(0.0f) , float2(1.0f) );

#line 79
            }
            if((code_0 & 1U) != 0U)
            {
                float xcov_2 = xcov_1 + cov_1.x;

#line 82
                ywgt_1 = max(xwgt_1, clamp(1.0f - abs(r_0.x) * 2.0f, 0.0f, 1.0f));

#line 82
                ycov_1 = xcov_2;

#line 80
            }
            else
            {

#line 80
                ywgt_1 = xwgt_1;

#line 80
                ycov_1 = xcov_1;

#line 80
            }

#line 85
            if(code_0 > 1U)
            {
                float xcov_3 = ycov_1 - cov_1.y;

#line 87
                ywgt_2 = max(ywgt_1, clamp(1.0f - abs(r_0.y) * 2.0f, 0.0f, 1.0f));

#line 87
                ycov_2 = xcov_3;

#line 85
            }
            else
            {

#line 85
                ywgt_2 = ywgt_1;

#line 85
                ycov_2 = ycov_1;

#line 85
            }

#line 85
            xwgt_1 = ywgt_2;

#line 85
            xcov_1 = ycov_2;

#line 74
        }

#line 56
        ci_0 = ci_0 + int(1);

#line 56
    }

#line 92
    if(hLeftRay_0)
    {

#line 92
        xcov_1 = - xcov_1;

#line 92
    }

    int _S98 = bandIndex_0.x;

#line 94
    if(_S98 != (*cachedVBand_0))
    {

#line 94
        int4 _S99 = hb_gpu_fetch_1(bandBase_0 + numHBands_0 + _S98, kernelContext_4);

        *vbandData_0 = _S99;
        *cachedVBand_0 = _S98;

#line 94
    }

#line 102
    int _S100 = (*vbandData_0).x;

    bool vLeftRay_0 = (renderCoord_0.y) < (float((*vbandData_0).w) * 0.25f);
    if(vLeftRay_0)
    {

#line 105
        ci_0 = (*vbandData_0).z;

#line 105
    }
    else
    {

#line 105
        ci_0 = (*vbandData_0).y;

#line 105
    }

#line 105
    int _S101 = ci_0 + int(32768);

#line 105
    ywgt_1 = 0.0f;

#line 105
    ci_0 = int(0);

#line 105
    ycov_1 = 0.0f;

    for(;;)
    {

#line 107
        if(ci_0 < _S100)
        {
        }
        else
        {

#line 107
            break;
        }

#line 107
        int4 _S102 = hb_gpu_fetch_1(glyphLoc_0 + _S101 + ci_0, kernelContext_4);


        int _S103 = glyphLoc_0 + (_S102.x + int(32768));

#line 110
        int4 _S104 = hb_gpu_fetch_1(_S103, kernelContext_4);

#line 110
        int4 _S105 = hb_gpu_fetch_1(_S103 + int(1), kernelContext_4);

        float4 q12_1 = float4(_S104) * float4(0.25f) ;
        float2 q3_1 = float2(_S105.xy) * float2(0.25f) ;
        float4 p12_1 = q12_1 - float4(renderCoord_0, renderCoord_0);
        float2 p3_1 = q3_1 - renderCoord_0;
        if(vLeftRay_0)
        {
            if((min(min(p12_1.y, p12_1.w), p3_1.y) * pixelsPerEm_0.y) > 0.5f)
            {

#line 118
                break;
            }

#line 116
        }
        else
        {



            if((max(max(p12_1.y, p12_1.w), p3_1.y) * pixelsPerEm_0.y) < -0.5f)
            {

#line 122
                break;
            }

#line 116
        }

#line 124
        uint code_1 = _hb_gpu_calc_root_code_0(p12_1.x, p12_1.z, p3_1.x);
        if(code_1 != 0U)
        {
            float2 _S106 = q12_1.xy;

#line 127
            float2 _S107 = q12_1.zw;

            float2 r_1 = _hb_gpu_solve_vert_poly_0(_S106 - _S107 * float2(2.0f)  + q3_1, _S106 - _S107, p12_1.xy) * float2(pixelsPerEm_0.y) ;
            if(vLeftRay_0)
            {

#line 130
                cov_1 = clamp(float2(0.5f)  - r_1, float2(0.0f) , float2(1.0f) );

#line 130
            }
            else
            {

#line 130
                cov_1 = clamp(r_1 + float2(0.5f) , float2(0.0f) , float2(1.0f) );

#line 130
            }
            if((code_1 & 1U) != 0U)
            {
                float ycov_3 = ycov_1 - cov_1.x;

#line 133
                ywgt_2 = max(ywgt_1, clamp(1.0f - abs(r_1.x) * 2.0f, 0.0f, 1.0f));

#line 133
                ycov_2 = ycov_3;

#line 131
            }
            else
            {

#line 131
                ywgt_2 = ywgt_1;

#line 131
                ycov_2 = ycov_1;

#line 131
            }

#line 131
            float ywgt_3;

#line 131
            float ycov_4;

#line 136
            if(code_1 > 1U)
            {
                float ycov_5 = ycov_2 + cov_1.y;

#line 138
                ywgt_3 = max(ywgt_2, clamp(1.0f - abs(r_1.y) * 2.0f, 0.0f, 1.0f));

#line 138
                ycov_4 = ycov_5;

#line 136
            }
            else
            {

#line 136
                ywgt_3 = ywgt_2;

#line 136
                ycov_4 = ycov_2;

#line 136
            }

#line 136
            ywgt_1 = ywgt_3;

#line 136
            ycov_1 = ycov_4;

#line 125
        }

#line 107
        ci_0 = ci_0 + int(1);

#line 107
    }

#line 143
    if(vLeftRay_0)
    {

#line 143
        ycov_1 = - ycov_1;

#line 143
    }

    return _hb_gpu_calc_coverage_0(xcov_1, ycov_1, xwgt_1, ywgt_1);
}

float gooEvaluateSlugGlyph_0(float2 texcoord_0, float2 emsPerPixel_0, float2 pixelsPerEm_1, float2 dx_0, float2 dy_0, uint glyphLocU_0, bool thread* discarded_0, KernelContext_0 thread* kernelContext_5)
{

#line 157
    *discarded_0 = false;
    int glyphLoc_1 = int(glyphLocU_0);

#line 158
    int4 _S108 = hb_gpu_fetch_0(glyphLoc_1, kernelContext_5);

#line 158
    int4 _S109 = hb_gpu_fetch_0(glyphLoc_1 + int(1), kernelContext_5);


    float4 ext_0 = float4(_S108) * float4(0.25f) ;
    float2 pad_0 = abs(dx_0) + abs(dy_0) + float2(0.5f)  / max(pixelsPerEm_1, float2(0.00009999999747379f) );
    int numHBands_1 = _S109.x;
    int numVBands_1 = _S109.y;

#line 164
    bool _S110;
    if(numHBands_1 <= int(0))
    {

#line 165
        _S110 = true;

#line 165
    }
    else
    {

#line 165
        _S110 = numVBands_1 <= int(0);

#line 165
    }
    if(_S110)
    {

#line 166
        _S110 = true;

#line 166
    }
    else
    {

#line 166
        _S110 = (texcoord_0.x + pad_0.x) < (ext_0.x);

#line 166
    }

#line 166
    if(_S110)
    {

#line 166
        _S110 = true;

#line 166
    }
    else
    {

#line 166
        _S110 = (texcoord_0.x - pad_0.x) > (ext_0.z);

#line 166
    }
    if(_S110)
    {

#line 167
        _S110 = true;

#line 167
    }
    else
    {

#line 167
        _S110 = (texcoord_0.y + pad_0.y) < (ext_0.y);

#line 167
    }

#line 167
    if(_S110)
    {

#line 167
        _S110 = true;

#line 167
    }
    else
    {

#line 167
        _S110 = (texcoord_0.y - pad_0.y) > (ext_0.w);

#line 167
    }

#line 165
    if(_S110)
    {


        *discarded_0 = true;
        return 0.0f;
    }

    float2 _S111 = ext_0.xy;
    float2 bandScale_1 = float2(float(numVBands_1), float(numHBands_1)) / max(ext_0.zw - _S111, float2(0.0000152587890625f) );
    float2 bandOffset_1 = - _S111 * bandScale_1;
    int bandBase_1 = glyphLoc_1 + int(2);
    thread int cachedHBand_1 = int(-1);
    thread int cachedVBand_1 = int(-1);
    int4 _S112 = int4(int(0)) ;

#line 179
    thread int4 hbandData_1 = _S112;
    thread int4 vbandData_1 = _S112;

    float ppem_0 = min(float(_S109.z), float(_S109.w)) / max(max(emsPerPixel_0.x, emsPerPixel_0.y), 9.99999997475242708e-07f);
    if(ppem_0 >= 16.0f)
    {

#line 183
        float _S113 = gooSlugSampleHoisted_0(texcoord_0, pixelsPerEm_1, glyphLoc_1, bandBase_1, numHBands_1, numVBands_1, bandScale_1, bandOffset_1, &cachedHBand_1, &hbandData_1, &cachedVBand_1, &vbandData_1, kernelContext_5);

        return _S113;
    }



    float2 _S114 = pixelsPerEm_1 * float2(2.0f) ;

#line 190
    int sampleIndex_0 = int(0);

#line 190
    float msaa_0 = 0.0f;

#line 198
    for(;;)
    {

#line 198
        if(sampleIndex_0 < int(4))
        {
        }
        else
        {

#line 198
            break;
        }

#line 198
        float _S115 = gooSlugSampleHoisted_0(texcoord_0 + float2(offsets_0[sampleIndex_0].x)  * dx_0 + float2(offsets_0[sampleIndex_0].y)  * dy_0, _S114, glyphLoc_1, bandBase_1, numHBands_1, numVBands_1, bandScale_1, bandOffset_1, &cachedHBand_1, &hbandData_1, &cachedVBand_1, &vbandData_1, kernelContext_5);

        float msaa_1 = msaa_0 + _S115;

#line 198
        sampleIndex_0 = sampleIndex_0 + int(1);

#line 198
        msaa_0 = msaa_1;

#line 198
    }

#line 205
    float msaa_2 = msaa_0 * 0.25f;
    if(ppem_0 <= 8.0f)
    {
        return msaa_2;
    }

#line 208
    float _S116 = gooSlugSampleHoisted_0(texcoord_0, pixelsPerEm_1, glyphLoc_1, bandBase_1, numHBands_1, numVBands_1, bandScale_1, bandOffset_1, &cachedHBand_1, &hbandData_1, &cachedVBand_1, &vbandData_1, kernelContext_5);

#line 214
    return mix(_S116, msaa_2, smoothstep(16.0f, 8.0f, ppem_0));
}

float gooTextContrast_0(float coverage_2, float3 foreground_0)
{

    float brightness_0 = dot(foreground_0, float3(0.30000001192092896f, 0.5899999737739563f, 0.10999999940395355f));
    float contrast_0 = clamp(4.0f * (0.75f - brightness_0), 0.0f, 1.0f);
    float alpha_0 = coverage_2 * (contrast_0 + 1.0f) / (coverage_2 * contrast_0 + 1.0f);

    return alpha_0 + alpha_0 * (1.0f - alpha_0) * ((0.14805442094802856f * brightness_0 + -0.89459449052810669f) * alpha_0 + 1.47590804100036621f * brightness_0 + -0.32466822862625122f);
}


#line 224
struct pixelOutput_0
{
    float4 output_0 [[color(0)]];
};


#line 2818 "core.meta.slang"
struct pixelInput_0
{
    float2 texcoord_1 [[user(_SLANG_ATTR)]];
    [[flat]] uint glyphLoc_2 [[user(_SLANG_ATTR_1)]];
    [[flat]] uint2 clipChains_0 [[user(_SLANG_ATTR_2)]];
    [[flat]] float4 effectAndOrigin_0 [[user(_SLANG_ATTR_3)]];
    [[flat]] float4 foreground_1 [[user(_SLANG_ATTR_4)]];
};


#line 228 "/work/Goo.Wasm/Shaders/Source/browser_text_fast.frag.slang"
[[fragment]] pixelOutput_0 main_0(pixelInput_0 _S117 [[stage_in]], float4 fragPos_1 [[position]], uint device* gooScissorBuffer_1 [[buffer(0)]], texture2d<int, access::sample> hb_gpu_atlas_1 [[texture(0)]])
{

#line 234
    thread KernelContext_0 kernelContext_6;

#line 234
    (&kernelContext_6)->gooScissorBuffer_0 = gooScissorBuffer_1;

#line 234
    (&kernelContext_6)->hb_gpu_atlas_0 = hb_gpu_atlas_1;

#line 3 "/work/Goo/Shaders/Vulkan/Source/slang_compat.slang"
    float2 _S118 = dfdx(_S117.texcoord_1);

#line 3
    float2 _S119 = dfdy(_S117.texcoord_1);

#line 3
    float2 emsPerPixel_1 = abs(_S118) + abs(_S119);

#line 237 "/work/Goo.Wasm/Shaders/Source/browser_text_fast.frag.slang"
    float2 pixelsPerEm_2 = float2(1.0f)  / emsPerPixel_1;

#line 237
    float2 _S120 = float2(0.25f) ;
    float2 dx_1 = _S118 * _S120;
    float2 dy_1 = _S119 * _S120;


    uint _S121 = _S117.clipChains_0.x;

#line 242
    float clipCoverage_0;

#line 242
    if(_S121 != 0U)
    {

#line 242
        float _S122 = gooScissorChainCoverage_0(_S121, fragPos_1.xy, &kernelContext_6);

#line 242
        clipCoverage_0 = _S122;

#line 242
    }
    else
    {

#line 242
        clipCoverage_0 = 1.0f;

#line 242
    }

#line 242
    bool _S123;



    if(clipCoverage_0 > 0.0f)
    {

#line 246
        _S123 = (_S117.clipChains_0.y) != 0U;

#line 246
    }
    else
    {

#line 246
        _S123 = false;

#line 246
    }

#line 246
    if(_S123)
    {

#line 246
        float _S124 = gooScissorChainCoverage_0(_S117.clipChains_0.y, fragPos_1.xy, &kernelContext_6);

#line 246
        clipCoverage_0 = clipCoverage_0 * _S124;

#line 246
    }



    if(clipCoverage_0 <= 0.0f)
    {
        discard_fragment();

#line 250
    }

#line 255
    thread bool discarded_1 = false;

#line 255
    float _S125 = gooEvaluateSlugGlyph_0(_S117.texcoord_1, emsPerPixel_1, pixelsPerEm_2, dx_1, dy_1, _S117.glyphLoc_2, &discarded_1, &kernelContext_6);


    if(discarded_1)
    {

#line 258
        _S123 = true;

#line 258
    }
    else
    {

#line 258
        _S123 = _S125 <= 0.0f;

#line 258
    }

#line 258
    if(_S123)
    {
        discard_fragment();

#line 258
    }

#line 263
    float alpha_1 = clamp(_S117.foreground_1.w, 0.0f, 1.0f);

#line 263
    float3 rgb_0;
    if(alpha_1 > 0.0f)
    {

#line 264
        rgb_0 = clamp(_S117.foreground_1.xyz / float3(alpha_1) , float3(0.0f) , float3(1.0f) );

#line 264
    }
    else
    {

#line 264
        rgb_0 = float3(0.0f) ;

#line 264
    }

#line 264
    pixelOutput_0 _S126 = { _S117.foreground_1 * float4((gooTextContrast_0(clamp(_S125, 0.0f, 1.0f), rgb_0) * clipCoverage_0))  };

    return _S126;
}

