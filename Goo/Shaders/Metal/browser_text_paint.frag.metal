#include <metal_stdlib>
#include <metal_math>
#include <metal_texture>
using namespace metal;

#line 14 "/work/Goo.Wasm/Shaders/Source/browser_text_paint.frag.slang"
int4 texelFetch_0(texture2d<int, access::sample> atlas_0, int offset_0)
{
    int3 _S1 = int3(offset_0 % int(1024), offset_0 / int(1024), int(0));

#line 16
    return ((atlas_0).read(vec<uint,2>(((_S1)).xy), uint(((_S1)).z)));
}


#line 229 "/work/Goo/Shaders/Vulkan/Source/batched_scissor.slang"
struct KernelContext_0
{
    texture2d<int, access::sample> hb_gpu_atlas_0;
    uint device* gooScissorBuffer_0;
    uint device* gooClipPathBuffer_0;
};


#line 71 "/work/tools/Goo.ShaderGen/Vendored/HarfBuzz-14.3.1/src/hb-gpu-fragment.glsl"
int4 hb_gpu_fetch_0(int offset_1, KernelContext_0 thread* kernelContext_0)
{
    return texelFetch_0(kernelContext_0->hb_gpu_atlas_0, offset_1);
}


#line 71
int4 hb_gpu_fetch_1(int offset_2, KernelContext_0 thread* kernelContext_1)
{
    return texelFetch_0(kernelContext_1->hb_gpu_atlas_0, offset_2);
}


#line 18 "/work/Goo.Wasm/Shaders/Source/browser_text_paint.frag.slang"
bool2 lessThan_0(float2 a_0, float2 b_0)
{

#line 18
    return a_0 < b_0;
}


#line 19
bool2 greaterThan_0(float2 a_1, float2 b_1)
{

#line 19
    return a_1 > b_1;
}


#line 132 "/work/tools/Goo.ShaderGen/Vendored/HarfBuzz-14.3.1/src/hb-gpu-fragment.glsl"
struct _hb_gpu_glyph_info_0
{
    int glyphLoc_0;
    int bandBase_0;
    int2 bandIndex_0;
    int numHBands_0;
    int numVBands_0;
    float2 scale_0;
};

_hb_gpu_glyph_info_0 _hb_gpu_decode_glyph_0(float2 renderCoord_0, uint glyphLoc_1, KernelContext_0 thread* kernelContext_2)
{
    thread _hb_gpu_glyph_info_0 gi_0;
    int _S2 = int(glyphLoc_1);

#line 145
    (&gi_0)->glyphLoc_0 = _S2;

#line 145
    int4 _S3 = hb_gpu_fetch_0(_S2, kernelContext_2);

#line 145
    int4 _S4 = hb_gpu_fetch_0(_S2 + int(1), kernelContext_2);



    float4 ext_0 = float4(_S3) * float4(0.25f) ;
    int _S5 = _S4.x;

#line 150
    (&gi_0)->numHBands_0 = _S5;
    int _S6 = _S4.y;

#line 151
    (&gi_0)->numVBands_0 = _S6;
    (&gi_0)->scale_0 = float2(float(_S4.z), float(_S4.w));

    float2 _S7 = ext_0.xy;
    float2 bandScale_0 = float2(float(_S6), float(_S5)) / max(ext_0.zw - _S7, float2(0.0000152587890625f) );


    (&gi_0)->bandIndex_0 = clamp(int2(renderCoord_0 * bandScale_0 + - _S7 * bandScale_0), int2(int(0), int(0)), int2(_S6 - int(1), _S5 - int(1)));



    (&gi_0)->bandBase_0 = _S2 + int(2);
    return gi_0;
}


#line 78
uint _hb_gpu_calc_root_code_0(float y1_0, float y2_0, float y3_0)
{

#line 87
    return (11892U >> ((((as_type<uint>((y3_0))) >> 29U) & 4U) | (((((as_type<uint>((y2_0))) >> 30U) & 2U) | (((as_type<uint>((y1_0))) >> 31U) & 4294967293U)) & 4294967291U))) & 257U;
}

float2 _hb_gpu_solve_horiz_poly_0(float2 a_2, float2 b_2, float2 p1_0)
{
    float _S8 = a_2.y;

#line 92
    float ra_0 = 1.0f / _S8;
    float _S9 = b_2.y;

#line 93
    float rb_0 = 0.5f / _S9;

    float _S10 = p1_0.y;

#line 95
    float d_0 = sqrt(max(_S9 * _S9 - _S8 * _S10, 0.0f));
    float _S11 = (_S9 - d_0) * ra_0;
    float _S12 = (_S9 + d_0) * ra_0;

#line 97
    float t1_0;

#line 97
    float t2_0;

    if(_S8 == 0.0f)
    {

#line 100
        float t2_1 = _S10 * rb_0;

#line 100
        t1_0 = t2_1;

#line 100
        t2_0 = t2_1;

#line 99
    }
    else
    {

#line 99
        t1_0 = _S11;

#line 99
        t2_0 = _S12;

#line 99
    }


    float _S13 = a_2.x;

#line 102
    float _S14 = b_2.x * 2.0f;

#line 102
    float _S15 = p1_0.x;

#line 102
    return float2((_S13 * t1_0 - _S14) * t1_0 + _S15, (_S13 * t2_0 - _S14) * t2_0 + _S15);
}


float2 _hb_gpu_solve_vert_poly_0(float2 a_3, float2 b_3, float2 p1_1)
{
    float _S16 = a_3.x;

#line 108
    float ra_1 = 1.0f / _S16;
    float _S17 = b_3.x;

#line 109
    float rb_1 = 0.5f / _S17;

    float _S18 = p1_1.x;

#line 111
    float d_1 = sqrt(max(_S17 * _S17 - _S16 * _S18, 0.0f));
    float _S19 = (_S17 - d_1) * ra_1;
    float _S20 = (_S17 + d_1) * ra_1;

#line 113
    float t1_1;

#line 113
    float t2_2;

    if(_S16 == 0.0f)
    {

#line 116
        float t2_3 = _S18 * rb_1;

#line 116
        t1_1 = t2_3;

#line 116
        t2_2 = t2_3;

#line 115
    }
    else
    {

#line 115
        t1_1 = _S19;

#line 115
        t2_2 = _S20;

#line 115
    }


    float _S21 = a_3.y;

#line 118
    float _S22 = b_3.y * 2.0f;

#line 118
    float _S23 = p1_1.y;

#line 118
    return float2((_S21 * t1_1 - _S22) * t1_1 + _S23, (_S21 * t2_2 - _S22) * t2_2 + _S23);
}


float _hb_gpu_calc_coverage_0(float xcov_0, float ycov_0, float xwgt_0, float ywgt_0)
{

#line 128
    return clamp(max(abs(xcov_0 * xwgt_0 + ycov_0 * ywgt_0) / max(xwgt_0 + ywgt_0, 0.0000152587890625f), min(abs(xcov_0), abs(ycov_0))), 0.0f, 1.0f);
}


#line 185
float _hb_gpu_slug_single_0(float2 renderCoord_1, float2 pixelsPerEm_0, uint glyphLoc_2, KernelContext_0 thread* kernelContext_3)
{

#line 185
    float ywgt_1;

#line 185
    float ycov_1;

#line 185
    float ywgt_2;

#line 185
    float ycov_2;

#line 185
    float2 cov_0;

#line 185
    _hb_gpu_glyph_info_0 _S24 = _hb_gpu_decode_glyph_0(renderCoord_1, glyphLoc_2, kernelContext_3);

#line 185
    int4 _S25 = hb_gpu_fetch_1(_S24.bandBase_0 + _S24.bandIndex_0.y, kernelContext_3);

#line 197
    int _S26 = _S25.x;


    bool hLeftRay_0 = (renderCoord_1.x) < (float(_S25.w) * 0.25f);

#line 200
    int ci_0;
    if(hLeftRay_0)
    {

#line 201
        ci_0 = _S25.z;

#line 201
    }
    else
    {

#line 201
        ci_0 = _S25.y;

#line 201
    }

#line 201
    int _S27 = ci_0 + int(32768);

#line 201
    float xwgt_1 = 0.0f;

#line 201
    ci_0 = int(0);

#line 201
    float xcov_1 = 0.0f;

    for(;;)
    {

#line 203
        if(ci_0 < _S26)
        {
        }
        else
        {

#line 203
            break;
        }

#line 203
        int4 _S28 = hb_gpu_fetch_1(_S24.glyphLoc_0 + _S27 + ci_0, kernelContext_3);



        int _S29 = _S24.glyphLoc_0 + (_S28.x + int(32768));

#line 207
        int4 _S30 = hb_gpu_fetch_1(_S29, kernelContext_3);

#line 207
        int4 _S31 = hb_gpu_fetch_1(_S29 + int(1), kernelContext_3);


        float4 q12_0 = float4(_S30) * float4(0.25f) ;
        float2 q3_0 = float2(_S31.xy) * float2(0.25f) ;

        float4 p12_0 = q12_0 - float4(renderCoord_1, renderCoord_1);
        float2 p3_0 = q3_0 - renderCoord_1;

        if(hLeftRay_0)
        {

#line 217
            if((min(min(p12_0.x, p12_0.z), p3_0.x) * pixelsPerEm_0.x) > 0.5f)
            {

#line 217
                break;
            }

#line 216
        }
        else
        {
            if((max(max(p12_0.x, p12_0.z), p3_0.x) * pixelsPerEm_0.x) < -0.5f)
            {

#line 219
                break;
            }

#line 216
        }

#line 222
        uint code_0 = _hb_gpu_calc_root_code_0(p12_0.y, p12_0.w, p3_0.y);
        if(code_0 != 0U)
        {
            float2 _S32 = q12_0.xy;

#line 225
            float2 _S33 = q12_0.zw;

            float2 r_0 = _hb_gpu_solve_horiz_poly_0(_S32 - _S33 * float2(2.0f)  + q3_0, _S32 - _S33, p12_0.xy) * float2(pixelsPerEm_0.x) ;

            if(hLeftRay_0)
            {

#line 229
                cov_0 = clamp(float2(0.5f)  - r_0, float2(0.0f) , float2(1.0f) );

#line 229
            }
            else
            {

#line 229
                cov_0 = clamp(r_0 + float2(0.5f) , float2(0.0f) , float2(1.0f) );

#line 229
            }


            if((code_0 & 1U) != 0U)
            {
                float xcov_2 = xcov_1 + cov_0.x;

#line 234
                ywgt_1 = max(xwgt_1, clamp(1.0f - abs(r_0.x) * 2.0f, 0.0f, 1.0f));

#line 234
                ycov_1 = xcov_2;

#line 232
            }
            else
            {

#line 232
                ywgt_1 = xwgt_1;

#line 232
                ycov_1 = xcov_1;

#line 232
            }

#line 238
            if(code_0 > 1U)
            {
                float xcov_3 = ycov_1 - cov_0.y;

#line 240
                ywgt_2 = max(ywgt_1, clamp(1.0f - abs(r_0.y) * 2.0f, 0.0f, 1.0f));

#line 240
                ycov_2 = xcov_3;

#line 238
            }
            else
            {

#line 238
                ywgt_2 = ywgt_1;

#line 238
                ycov_2 = ycov_1;

#line 238
            }

#line 238
            xwgt_1 = ywgt_2;

#line 238
            xcov_1 = ycov_2;

#line 223
        }

#line 203
        ci_0 = ci_0 + int(1);

#line 203
    }

#line 249
    if(hLeftRay_0)
    {

#line 249
        xcov_1 = - xcov_1;

#line 249
    }

#line 249
    int4 _S34 = hb_gpu_fetch_1(_S24.bandBase_0 + _S24.numHBands_0 + _S24.bandIndex_0.x, kernelContext_3);

#line 256
    int _S35 = _S34.x;

    bool vLeftRay_0 = (renderCoord_1.y) < (float(_S34.w) * 0.25f);
    if(vLeftRay_0)
    {

#line 259
        ci_0 = _S34.z;

#line 259
    }
    else
    {

#line 259
        ci_0 = _S34.y;

#line 259
    }

#line 259
    int _S36 = ci_0 + int(32768);

#line 259
    ywgt_1 = 0.0f;

#line 259
    ci_0 = int(0);

#line 259
    ycov_1 = 0.0f;

    for(;;)
    {

#line 261
        if(ci_0 < _S35)
        {
        }
        else
        {

#line 261
            break;
        }

#line 261
        int4 _S37 = hb_gpu_fetch_1(_S24.glyphLoc_0 + _S36 + ci_0, kernelContext_3);



        int _S38 = _S24.glyphLoc_0 + (_S37.x + int(32768));

#line 265
        int4 _S39 = hb_gpu_fetch_1(_S38, kernelContext_3);

#line 265
        int4 _S40 = hb_gpu_fetch_1(_S38 + int(1), kernelContext_3);


        float4 q12_1 = float4(_S39) * float4(0.25f) ;
        float2 q3_1 = float2(_S40.xy) * float2(0.25f) ;

        float4 p12_1 = q12_1 - float4(renderCoord_1, renderCoord_1);
        float2 p3_1 = q3_1 - renderCoord_1;

        if(vLeftRay_0)
        {

#line 275
            if((min(min(p12_1.y, p12_1.w), p3_1.y) * pixelsPerEm_0.y) > 0.5f)
            {

#line 275
                break;
            }

#line 274
        }
        else
        {
            if((max(max(p12_1.y, p12_1.w), p3_1.y) * pixelsPerEm_0.y) < -0.5f)
            {

#line 277
                break;
            }

#line 274
        }

#line 280
        uint code_1 = _hb_gpu_calc_root_code_0(p12_1.x, p12_1.z, p3_1.x);
        if(code_1 != 0U)
        {
            float2 _S41 = q12_1.xy;

#line 283
            float2 _S42 = q12_1.zw;

            float2 r_1 = _hb_gpu_solve_vert_poly_0(_S41 - _S42 * float2(2.0f)  + q3_1, _S41 - _S42, p12_1.xy) * float2(pixelsPerEm_0.y) ;
            if(vLeftRay_0)
            {

#line 286
                cov_0 = clamp(float2(0.5f)  - r_1, float2(0.0f) , float2(1.0f) );

#line 286
            }
            else
            {

#line 286
                cov_0 = clamp(r_1 + float2(0.5f) , float2(0.0f) , float2(1.0f) );

#line 286
            }


            if((code_1 & 1U) != 0U)
            {
                float ycov_3 = ycov_1 - cov_0.x;

#line 291
                ywgt_2 = max(ywgt_1, clamp(1.0f - abs(r_1.x) * 2.0f, 0.0f, 1.0f));

#line 291
                ycov_2 = ycov_3;

#line 289
            }
            else
            {

#line 289
                ywgt_2 = ywgt_1;

#line 289
                ycov_2 = ycov_1;

#line 289
            }

#line 289
            float ywgt_3;

#line 289
            float ycov_4;

#line 295
            if(code_1 > 1U)
            {
                float ycov_5 = ycov_2 + cov_0.y;

#line 297
                ywgt_3 = max(ywgt_2, clamp(1.0f - abs(r_1.y) * 2.0f, 0.0f, 1.0f));

#line 297
                ycov_4 = ycov_5;

#line 295
            }
            else
            {

#line 295
                ywgt_3 = ywgt_2;

#line 295
                ycov_4 = ycov_2;

#line 295
            }

#line 295
            ywgt_1 = ywgt_3;

#line 295
            ycov_1 = ycov_4;

#line 281
        }

#line 261
        ci_0 = ci_0 + int(1);

#line 261
    }

#line 304
    if(vLeftRay_0)
    {

#line 304
        ycov_1 = - ycov_1;

#line 304
    }


    return _hb_gpu_calc_coverage_0(xcov_1, ycov_1, xwgt_1, ywgt_1);
}


#line 314
float _hb_gpu_slug_0(float2 renderCoord_2, float2 pixelsPerEm_1, uint glyphLoc_3, KernelContext_0 thread* kernelContext_4)
{

#line 314
    float _S43 = _hb_gpu_slug_single_0(renderCoord_2, pixelsPerEm_1, glyphLoc_3, kernelContext_4);

#line 335
    return _S43;
}


#line 254 "/work/tools/Goo.ShaderGen/Vendored/HarfBuzz-14.3.1/src/hb-gpu-paint-fragment.glsl"
float _hb_gpu_slug_clipped_0(float2 renderCoord_3, float2 pixelsPerEm_2, uint glyphLoc_4, KernelContext_0 thread* kernelContext_5)
{

#line 254
    int4 _S44 = hb_gpu_fetch_1(int(glyphLoc_4), kernelContext_5);


    float4 ext_1 = float4(_S44) * float4(0.25f) ;
    float2 margin_0 = float2(2.0f)  / pixelsPerEm_2;

#line 258
    bool _S45;
    if(any(lessThan_0(renderCoord_3, ext_1.xy - margin_0)))
    {

#line 259
        _S45 = true;

#line 259
    }
    else
    {

#line 259
        _S45 = any(greaterThan_0(renderCoord_3, ext_1.zw + margin_0));

#line 259
    }

#line 259
    if(_S45)
    {
        return 0.0f;
    }

#line 261
    float _S46 = _hb_gpu_slug_0(renderCoord_3, pixelsPerEm_2, glyphLoc_4, kernelContext_5);
    return _S46;
}


#line 270
float _hb_gpu_layer_coverage_0(float2 renderCoord_4, float2 pixelsPerEm_3, int base_0, int flags_0, int clip1_payload_0, int clip2_payload_0, int clip3_payload_0, KernelContext_0 thread* kernelContext_6)
{
    float _S47 = _hb_gpu_slug_clipped_0(renderCoord_4, pixelsPerEm_3, uint(base_0 + clip1_payload_0), kernelContext_6);

#line 272
    float cov_1;



    if((flags_0 & int(256)) != int(0))
    {

#line 276
        float _S48 = _hb_gpu_slug_clipped_0(renderCoord_4, pixelsPerEm_3, uint(base_0 + clip2_payload_0), kernelContext_6);

        float cov_2 = _S47 * _S48;

        if((flags_0 & int(512)) != int(0))
        {

#line 280
            float _S49 = _hb_gpu_slug_clipped_0(renderCoord_4, pixelsPerEm_3, uint(base_0 + clip3_payload_0), kernelContext_6);

#line 280
            cov_1 = cov_2 * _S49;

#line 280
        }
        else
        {

#line 280
            cov_1 = cov_2;

#line 280
        }

#line 276
    }
    else
    {

#line 276
        cov_1 = _S47;

#line 276
    }

#line 284
    return cov_1;
}


#line 90
float2 _hb_gpu_apply_minv_0(int4 m_0, float2 v_0)
{
    float4 mf_0 = float4(m_0) * float4(0.0009765625f) ;
    float _S50 = v_0.x;

#line 93
    float _S51 = v_0.y;

#line 93
    return float2(mf_0.x * _S50 + mf_0.y * _S51, mf_0.z * _S50 + mf_0.w * _S51);
}


#line 49
float _hb_gpu_extend_t_0(float t_0, int extend_0)
{
    if(extend_0 == int(1))
    {

#line 52
        return t_0 - floor(t_0);
    }
    else
    {

#line 53
        if(extend_0 == int(2))
        {

#line 54
            float u_0 = t_0 - 2.0f * floor(t_0 * 0.5f);

#line 54
            float _S52;
            if(u_0 > 1.0f)
            {

#line 55
                _S52 = 2.0f - u_0;

#line 55
            }
            else
            {

#line 55
                _S52 = u_0;

#line 55
            }

#line 55
            return _S52;
        }

#line 51
    }

#line 57
    return clamp(t_0, 0.0f, 1.0f);
}


#line 38
float4 _hb_gpu_stop_color_0(int stops_base_0, int i_0, float4 foreground_0, float thread* offset_3, KernelContext_0 thread* kernelContext_7)
{
    int _S53 = stops_base_0 + i_0 * int(2);

#line 40
    int4 _S54 = hb_gpu_fetch_1(_S53, kernelContext_7);
    *offset_3 = float(_S54.x) / 32767.0f;

#line 41
    int4 _S55 = hb_gpu_fetch_1(_S53 + int(1), kernelContext_7);

    if(((_S54.y) & int(1)) != int(0))
    {

#line 44
        return float4(foreground_0.xyz, foreground_0.w * (float(_S55.w) / 32767.0f));
    }

#line 45
    return float4(_S55) / float4(32767.0f) ;
}


#line 62
float4 _hb_gpu_eval_stops_0(int stops_base_1, int stop_count_0, float t_1, float4 foreground_1, KernelContext_0 thread* kernelContext_8)
{
    thread float off_prev_0;

#line 64
    float4 _S56 = _hb_gpu_stop_color_0(stops_base_1, int(0), foreground_1, &off_prev_0, kernelContext_8);

    if(t_1 <= off_prev_0)
    {

#line 67
        return _S56;
    }

#line 67
    float4 col_prev_0 = _S56;

#line 67
    int i_1 = int(1);
    for(;;)
    {

#line 68
        if(i_1 < stop_count_0)
        {
        }
        else
        {

#line 68
            break;
        }
        thread float off_0;

#line 70
        float4 _S57 = _hb_gpu_stop_color_0(stops_base_1, i_1, foreground_1, &off_0, kernelContext_8);

        if(t_1 <= off_0)
        {
            float span_0 = off_0 - off_prev_0;

#line 74
            float f_0;
            if(span_0 > 9.99999997475242708e-07f)
            {

#line 75
                f_0 = (t_1 - off_prev_0) / span_0;

#line 75
            }
            else
            {

#line 75
                f_0 = 0.0f;

#line 75
            }

            float _S58 = col_prev_0.w;
            float _S59 = _S57.w;
            float4 pm_0 = mix(float4(col_prev_0.xyz * float3(_S58) , _S58), float4(_S57.xyz * float3(_S59) , _S59), float4(f_0) );
            float _S60 = pm_0.w;

#line 80
            if(_S60 > 9.99999997475242708e-07f)
            {

#line 80
                col_prev_0 = float4(pm_0.xyz / float3(_S60) , _S60);

#line 80
            }
            else
            {

#line 80
                col_prev_0 = float4(0.0f) ;

#line 80
            }

#line 80
            return col_prev_0;
        }

        off_prev_0 = off_0;

#line 68
        int _S61 = i_1 + int(1);

#line 68
        col_prev_0 = _S57;

#line 68
        i_1 = _S61;

#line 68
    }

#line 85
    return col_prev_0;
}


#line 102
float4 _hb_gpu_sample_linear_0(float2 renderCoord_5, int grad_base_0, int stop_count_1, int extend_1, float4 foreground_2, KernelContext_0 thread* kernelContext_9)
{

#line 103
    int4 _S62 = hb_gpu_fetch_1(grad_base_0, kernelContext_9);

#line 103
    int4 _S63 = hb_gpu_fetch_1(grad_base_0 + int(1), kernelContext_9);



    float2 p0_r_0 = float2(float(_S62.x), float(_S62.y));
    float2 d_2 = float2(float(_S62.z), float(_S62.w));
    float denom_0 = dot(d_2, d_2);
    if(denom_0 < 9.99999997475242708e-07f)
    {

#line 110
        return float4(0.0f) ;
    }

#line 110
    float4 _S64 = _hb_gpu_eval_stops_0(grad_base_0 + int(2), stop_count_1, _hb_gpu_extend_t_0(dot(_hb_gpu_apply_minv_0(_S63, renderCoord_5 - p0_r_0), d_2) / denom_0, extend_1), foreground_2, kernelContext_9);

#line 115
    return _S64;
}


#line 128
float4 _hb_gpu_sample_radial_0(float2 renderCoord_6, int grad_base_1, int stop_count_2, int extend_2, float4 foreground_3, KernelContext_0 thread* kernelContext_10)
{

#line 129
    int4 _S65 = hb_gpu_fetch_1(grad_base_1, kernelContext_10);

#line 129
    int4 _S66 = hb_gpu_fetch_1(grad_base_1 + int(1), kernelContext_10);

#line 129
    int4 _S67 = hb_gpu_fetch_1(grad_base_1 + int(2), kernelContext_10);

#line 135
    float2 cd_0 = float2(float(_S65.z), float(_S65.w));
    float r0_0 = float(_S66.x);


    float dr_0 = float(_S66.y) - r0_0;
    float2 p_0 = _hb_gpu_apply_minv_0(_S67, renderCoord_6 - float2(float(_S65.x), float(_S65.y)));

    float A_0 = dot(cd_0, cd_0) - dr_0 * dr_0;
    float B_0 = -2.0f * (dot(p_0, cd_0) + r0_0 * dr_0);
    float C_0 = dot(p_0, p_0) - r0_0 * r0_0;

#line 144
    float t_2;


    if((abs(A_0)) > 9.99999997475242708e-07f)
    {
        float disc_0 = B_0 * B_0 - 4.0f * A_0 * C_0;
        if(disc_0 < 0.0f)
        {

#line 150
            return float4(0.0f) ;
        }

#line 151
        float sq_0 = sqrt(disc_0);


        float _S68 = - B_0;

#line 154
        float _S69 = 2.0f * A_0;

#line 154
        float t1_2 = (_S68 + sq_0) / _S69;
        float t2_4 = (_S68 - sq_0) / _S69;
        if((r0_0 + t1_2 * dr_0) >= 0.0f)
        {

#line 156
            t_2 = t1_2;

#line 156
        }
        else
        {

#line 156
            t_2 = t2_4;

#line 156
        }

#line 147
    }
    else
    {

#line 160
        if((abs(B_0)) < 9.99999997475242708e-07f)
        {

#line 160
            return float4(0.0f) ;
        }

#line 160
        t_2 = - C_0 / B_0;

#line 147
    }

#line 147
    float4 _S70 = _hb_gpu_eval_stops_0(grad_base_1 + int(3), stop_count_2, _hb_gpu_extend_t_0(t_2, extend_2), foreground_3, kernelContext_10);

#line 165
    return _S70;
}


#line 20 "/work/Goo.Wasm/Shaders/Source/browser_text_paint.frag.slang"
float atan_0(float y_0, float x_0)
{

#line 20
    return atan2(y_0, x_0);
}


#line 173 "/work/tools/Goo.ShaderGen/Vendored/HarfBuzz-14.3.1/src/hb-gpu-paint-fragment.glsl"
float4 _hb_gpu_sample_sweep_0(float2 renderCoord_7, int grad_base_2, int stop_count_3, int extend_3, float4 foreground_4, KernelContext_0 thread* kernelContext_11)
{

#line 174
    int4 _S71 = hb_gpu_fetch_1(grad_base_2, kernelContext_11);

#line 174
    int4 _S72 = hb_gpu_fetch_1(grad_base_2 + int(1), kernelContext_11);



    float2 c_r_0 = float2(float(_S71.x), float(_S71.y));
    float a0_0 = float(_S71.z) / 16384.0f;

    float span_1 = float(_S71.w) / 16384.0f - a0_0;
    if((abs(span_1)) < 9.99999997475242708e-07f)
    {

#line 182
        return float4(0.0f) ;
    }
    float2 p_1 = _hb_gpu_apply_minv_0(_S72, renderCoord_7 - c_r_0);

    float ang_0 = atan_0(p_1.y, p_1.x) / 3.14159274101257324f;

#line 186
    float ang_1;
    if(ang_0 < 0.0f)
    {

#line 187
        ang_1 = ang_0 + 2.0f;

#line 187
    }
    else
    {

#line 187
        ang_1 = ang_0;

#line 187
    }

#line 187
    float4 _S73 = _hb_gpu_eval_stops_0(grad_base_2 + int(2), stop_count_3, _hb_gpu_extend_t_0((ang_1 - a0_0) / span_1, extend_3), foreground_4, kernelContext_11);


    return _S73;
}




float4 _hb_gpu_composite_0(float4 src_0, float4 dst_0, int mode_0)
{
    float _S74 = src_0.w;

#line 198
    float _S75 = 1.0f - _S74;

#line 198
    float4 _S76 = dst_0 * float4(_S75) ;

#line 198
    thread float4 r_2 = src_0 + _S76;

#line 198
    bool _S77;

#line 205
    if(mode_0 == int(14))
    {

#line 205
        _S77 = true;

#line 205
    }
    else
    {

#line 205
        _S77 = mode_0 == int(18);

#line 205
    }

#line 205
    if(_S77)
    {

#line 205
        _S77 = true;

#line 205
    }
    else
    {

#line 205
        _S77 = mode_0 == int(19);

#line 205
    }

#line 205
    int _S78;

#line 205
    if(_S77)
    {

#line 205
        _S78 = int(23);

#line 205
    }
    else
    {

#line 206
        if(mode_0 == int(17))
        {

#line 206
            _S77 = true;

#line 206
        }
        else
        {

#line 206
            _S77 = mode_0 == int(20);

#line 206
        }

#line 206
        if(_S77)
        {

#line 206
            _S78 = int(13);

#line 206
        }
        else
        {

#line 206
            _S78 = mode_0;

#line 206
        }

#line 205
    }


    if(_S78 == int(0))
    {

#line 208
        r_2 = float4(0.0f) ;

#line 208
    }
    else
    {

#line 209
        if(_S78 == int(1))
        {

#line 209
            r_2 = src_0;

#line 209
        }
        else
        {

#line 210
            if(_S78 == int(2))
            {

#line 210
                r_2 = dst_0;

#line 210
            }
            else
            {

#line 211
                if(_S78 == int(4))
                {

#line 211
                    r_2 = dst_0 + src_0 * float4((1.0f - dst_0.w)) ;

#line 211
                }
                else
                {

#line 212
                    if(_S78 == int(5))
                    {

#line 212
                        r_2 = src_0 * float4(dst_0.w) ;

#line 212
                    }
                    else
                    {

#line 213
                        if(_S78 == int(6))
                        {

#line 213
                            r_2 = dst_0 * float4(_S74) ;

#line 213
                        }
                        else
                        {

#line 214
                            if(_S78 == int(7))
                            {

#line 214
                                r_2 = src_0 * float4((1.0f - dst_0.w)) ;

#line 214
                            }
                            else
                            {

#line 215
                                if(_S78 == int(8))
                                {

#line 215
                                    r_2 = _S76;

#line 215
                                }
                                else
                                {

#line 216
                                    if(_S78 == int(9))
                                    {

#line 217
                                        r_2 = src_0 * float4(dst_0.w)  + _S76;

#line 216
                                    }
                                    else
                                    {

#line 218
                                        if(_S78 == int(10))
                                        {

#line 219
                                            r_2 = dst_0 * float4(_S74)  + src_0 * float4((1.0f - dst_0.w)) ;

#line 218
                                        }
                                        else
                                        {

#line 220
                                            if(_S78 == int(11))
                                            {

#line 221
                                                r_2 = src_0 * float4((1.0f - dst_0.w))  + _S76;

#line 220
                                            }
                                            else
                                            {

#line 222
                                                if(_S78 == int(12))
                                                {

#line 223
                                                    r_2 = min(src_0 + dst_0, float4(1.0f) );

#line 222
                                                }
                                                else
                                                {

#line 224
                                                    if(_S78 == int(13))
                                                    {

#line 225
                                                        float3 _S79 = src_0.xyz;

#line 225
                                                        float3 _S80 = dst_0.xyz;

#line 225
                                                        r_2.xyz = _S79 + _S80 - _S79 * _S80;
                                                        float _S81 = dst_0.w;

#line 226
                                                        r_2.w = _S74 + _S81 - _S74 * _S81;

#line 224
                                                    }
                                                    else
                                                    {

                                                        if(_S78 == int(15))
                                                        {

#line 229
                                                            float3 _S82 = src_0.xyz;

#line 229
                                                            float _S83 = dst_0.w;

#line 229
                                                            float3 _S84 = dst_0.xyz;

#line 229
                                                            r_2.xyz = min(_S82 * float3(_S83) , _S84 * float3(_S74) ) + _S82 * float3((1.0f - _S83))  + _S84 * float3(_S75) ;

                                                            r_2.w = _S74 + _S83 - _S74 * _S83;

#line 228
                                                        }
                                                        else
                                                        {


                                                            if(_S78 == int(16))
                                                            {

#line 234
                                                                float3 _S85 = src_0.xyz;

#line 234
                                                                float _S86 = dst_0.w;

#line 234
                                                                float3 _S87 = dst_0.xyz;

#line 234
                                                                r_2.xyz = max(_S85 * float3(_S86) , _S87 * float3(_S74) ) + _S85 * float3((1.0f - _S86))  + _S87 * float3(_S75) ;

                                                                r_2.w = _S74 + _S86 - _S74 * _S86;

#line 233
                                                            }
                                                            else
                                                            {


                                                                if(_S78 == int(23))
                                                                {

#line 239
                                                                    float3 _S88 = src_0.xyz;

#line 239
                                                                    float _S89 = dst_0.w;

#line 239
                                                                    float3 _S90 = dst_0.xyz;

#line 239
                                                                    r_2.xyz = _S88 * float3((1.0f - _S89))  + _S90 * float3(_S75)  + _S88 * _S90;

                                                                    r_2.w = _S74 + _S89 - _S74 * _S89;

#line 238
                                                                }

#line 233
                                                            }

#line 228
                                                        }

#line 224
                                                    }

#line 222
                                                }

#line 220
                                            }

#line 218
                                        }

#line 216
                                    }

#line 215
                                }

#line 214
                            }

#line 213
                        }

#line 212
                    }

#line 211
                }

#line 210
            }

#line 209
        }

#line 208
    }

#line 246
    return r_2;
}


#line 296
float4 hb_gpu_paint_0(float2 renderCoord_8, uint glyphLoc_5, float4 foreground_5, float thread* coverage_0, KernelContext_0 thread* kernelContext_12)
{

#line 302
    float2 _S91 = float2(1.0f)  / (abs(dfdx(renderCoord_8)) + abs(dfdy(renderCoord_8)));

    int base_1 = int(glyphLoc_5);

#line 304
    int4 _S92 = hb_gpu_fetch_0(base_1, kernelContext_12);

#line 304
    int4 _S93 = hb_gpu_fetch_0(base_1 + int(2), kernelContext_12);


    int _S94 = _S92.x;
    int _S95 = base_1 + _S93.x;

    float4 _S96 = float4(0.0f) ;
    thread array<float4, int(4)> group_stack_0;

    *coverage_0 = 0.0f;

#line 313
    float4 acc_0 = _S96;

#line 313
    int i_2 = int(0);

#line 313
    int cursor_0 = _S95;

#line 313
    int sp_0 = int(0);

    for(;;)
    {

#line 315
        if(i_2 < _S94)
        {
        }
        else
        {

#line 315
            break;
        }

#line 315
        int4 _S97 = hb_gpu_fetch_0(cursor_0, kernelContext_12);


        int op_type_0 = _S97.x;
        int aux_0 = _S97.y;
        int payload_0 = ((_S97.z) << 16U) | ((_S97.w) & int(65535));

#line 320
        float4 acc_1;

#line 320
        int cursor_1;

#line 320
        int sp_1;

        if(op_type_0 == int(0))
        {

#line 322
            int4 _S98 = hb_gpu_fetch_0(cursor_0 + int(1), kernelContext_12);

#line 328
            int clip2_payload_1 = ((_S98.x) << 16U) | ((_S98.y) & int(65535));
            int clip3_payload_1 = ((_S98.z) << 16U) | ((_S98.w) & int(65535));

#line 329
            int4 _S99 = hb_gpu_fetch_0(cursor_0 + int(2), kernelContext_12);


            if((aux_0 & int(1)) != int(0))
            {

#line 332
                acc_1 = float4(foreground_5.xyz, foreground_5.w * (float(_S99.w) / 32767.0f));

#line 332
            }
            else
            {

#line 332
                acc_1 = float4(_S99) / float4(32767.0f) ;

#line 332
            }

#line 332
            float _S100 = _hb_gpu_layer_coverage_0(renderCoord_8, _S91, base_1, aux_0, payload_0, clip2_payload_1, clip3_payload_1, kernelContext_12);

#line 338
            *coverage_0 = max(*coverage_0, _S100);
            float _S101 = acc_1.w;

#line 339
            float4 src_1 = float4(acc_1.xyz * float3(_S101) , _S101) * float4(_S100) ;


            int cursor_2 = cursor_0 + int(3);

#line 342
            acc_1 = src_1 + acc_0 * float4((1.0f - src_1.w)) ;

#line 342
            cursor_1 = cursor_2;

#line 342
            sp_1 = sp_0;

#line 322
        }
        else
        {

#line 344
            if(op_type_0 == int(1))
            {

#line 344
                int4 _S102 = hb_gpu_fetch_0(cursor_0 + int(1), kernelContext_12);

#line 350
                int clip2_payload_2 = ((_S102.x) << 16U) | ((_S102.y) & int(65535));
                int clip3_payload_2 = ((_S102.z) << 16U) | ((_S102.w) & int(65535));

#line 351
                int4 _S103 = hb_gpu_fetch_0(cursor_0 + int(2), kernelContext_12);

                int grad_payload_0 = ((_S103.x) << 16U) | ((_S103.y) & int(65535));
                int extend_4 = _S103.z;
                int stop_count_4 = _S103.w;
                int subtype_0 = aux_0 & int(255);


                if(subtype_0 == int(0))
                {

#line 359
                    float4 _S104 = _hb_gpu_sample_linear_0(renderCoord_8, base_1 + grad_payload_0, stop_count_4, extend_4, foreground_5, kernelContext_12);

#line 359
                    acc_1 = _S104;

#line 359
                }
                else
                {

                    if(subtype_0 == int(1))
                    {

#line 363
                        float4 _S105 = _hb_gpu_sample_radial_0(renderCoord_8, base_1 + grad_payload_0, stop_count_4, extend_4, foreground_5, kernelContext_12);

#line 363
                        acc_1 = _S105;

#line 363
                    }
                    else
                    {

                        if(subtype_0 == int(2))
                        {

#line 367
                            float4 _S106 = _hb_gpu_sample_sweep_0(renderCoord_8, base_1 + grad_payload_0, stop_count_4, extend_4, foreground_5, kernelContext_12);

#line 367
                            acc_1 = _S106;

#line 367
                        }
                        else
                        {

#line 367
                            acc_1 = _S96;

#line 367
                        }

#line 363
                    }

#line 359
                }

#line 359
                float _S107 = _hb_gpu_layer_coverage_0(renderCoord_8, _S91, base_1, aux_0, payload_0, clip2_payload_2, clip3_payload_2, kernelContext_12);

#line 375
                *coverage_0 = max(*coverage_0, _S107);
                float _S108 = acc_1.w;

#line 376
                float4 src_2 = float4(acc_1.xyz * float3(_S108) , _S108) * float4(_S107) ;


                int cursor_3 = cursor_0 + int(3);

#line 379
                acc_1 = src_2 + acc_0 * float4((1.0f - src_2.w)) ;

#line 379
                cursor_1 = cursor_3;

#line 379
                sp_1 = sp_0;

#line 344
            }
            else
            {

#line 381
                if(op_type_0 == int(2))
                {
                    if(sp_0 < int(4))
                    {

#line 384
                        group_stack_0[sp_0] = acc_0;

#line 384
                        cursor_1 = sp_0 + int(1);

#line 383
                    }
                    else
                    {

#line 383
                        cursor_1 = sp_0;

#line 383
                    }

#line 388
                    int cursor_4 = cursor_0 + int(1);

#line 312
                    int _S109 = cursor_1;

#line 312
                    acc_1 = _S96;

#line 312
                    cursor_1 = cursor_4;

#line 312
                    sp_1 = _S109;

#line 381
                }
                else
                {

#line 381
                    int _S110 = int(0);

#line 390
                    if(op_type_0 == int(3))
                    {
                        if(sp_0 > int(0))
                        {

#line 393
                            int sp_2 = sp_0 - int(1);

#line 393
                            acc_1 = _hb_gpu_composite_0(acc_0, group_stack_0[sp_2], aux_0);

#line 393
                            cursor_1 = sp_2;

#line 392
                        }
                        else
                        {

#line 392
                            acc_1 = acc_0;

#line 392
                            cursor_1 = sp_0;

#line 392
                        }

#line 392
                        _S110 = cursor_0 + int(1);

#line 390
                    }
                    else
                    {

#line 402
                        break;
                    }

#line 312
                    int _S111 = cursor_1;

#line 312
                    cursor_1 = _S110;

#line 312
                    sp_1 = _S111;

#line 381
                }

#line 344
            }

#line 322
        }

#line 315
        int _S112 = i_2 + int(1);

#line 315
        acc_0 = acc_1;

#line 315
        i_2 = _S112;

#line 315
        cursor_0 = cursor_1;

#line 315
        sp_0 = sp_1;

#line 315
    }

#line 406
    return acc_0;
}


#line 3 "/work/Goo/Shaders/Vulkan/Source/rounded_rect.slang"
float4 gooNormalizeRadii_0(float2 size_0, float4 source_0)
{
    if(all(source_0 <= (float4(0.0f) )))
    {
        return float4(0.0f) ;
    }
    float4 result_0 = max(source_0, float4(0.0f) );

    float _S113 = result_0.x;

#line 11
    float _S114 = result_0.y;

#line 11
    float sum_0 = _S113 + _S114;
    float _S115 = size_0.x;

#line 12
    bool _S116;

#line 12
    if(sum_0 > _S115)
    {

#line 12
        _S116 = sum_0 > 0.0f;

#line 12
    }
    else
    {

#line 12
        _S116 = false;

#line 12
    }

#line 12
    float scale_1;

#line 12
    if(_S116)
    {

#line 12
        scale_1 = min(1.0f, _S115 / sum_0);

#line 12
    }
    else
    {

#line 12
        scale_1 = 1.0f;

#line 12
    }



    float _S117 = result_0.w;

#line 16
    float _S118 = result_0.z;

#line 16
    float sum_1 = _S117 + _S118;
    if(sum_1 > _S115)
    {

#line 17
        _S116 = sum_1 > 0.0f;

#line 17
    }
    else
    {

#line 17
        _S116 = false;

#line 17
    }

#line 17
    if(_S116)
    {

#line 17
        scale_1 = min(scale_1, _S115 / sum_1);

#line 17
    }



    float sum_2 = _S113 + _S117;
    float _S119 = size_0.y;

#line 22
    if(sum_2 > _S119)
    {

#line 22
        _S116 = sum_2 > 0.0f;

#line 22
    }
    else
    {

#line 22
        _S116 = false;

#line 22
    }

#line 22
    if(_S116)
    {

#line 22
        scale_1 = min(scale_1, _S119 / sum_2);

#line 22
    }



    float sum_3 = _S114 + _S118;
    if(sum_3 > _S119)
    {

#line 27
        _S116 = sum_3 > 0.0f;

#line 27
    }
    else
    {

#line 27
        _S116 = false;

#line 27
    }

#line 27
    if(_S116)
    {

#line 27
        scale_1 = min(scale_1, _S119 / sum_3);

#line 27
    }



    return result_0 * float4(scale_1) ;
}


#line 73
float gooTransformedEdgeCoverage_0(float2 point_0, float2 size_1, float4 cornerRadii_0, float2 pointDx_0, float2 pointDy_0)
{
    float2 _S120 = size_1 * float2(0.5f) ;

#line 75
    float2 centered_0 = point_0 - _S120;
    bool _S121 = (centered_0.x) < 0.0f;

#line 76
    float radius_0;
    if(_S121)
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

    float2 q_0 = abs(centered_0) - _S120 + float2(radius_0) ;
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
    float _S122;

    if(_S121)
    {

#line 84
        _S122 = -1.0f;

#line 84
    }
    else
    {

#line 84
        _S122 = 1.0f;

#line 84
    }

#line 84
    float _S123;

#line 84
    if((centered_0.y) < 0.0f)
    {

#line 84
        _S123 = -1.0f;

#line 84
    }
    else
    {

#line 84
        _S123 = 1.0f;

#line 84
    }

#line 84
    float2 normal_2 = normal_1 * float2(_S122, _S123);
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
    float _S124 = gradient_0.x;

#line 92
    float _S125 = gradient_0.y;

#line 92
    float2 span_2 = float2(max(_S124, _S125), max(min(_S124, _S125), 9.99999997475242708e-07f * width_0)) / float2(width_0) ;
    float offset_4 = distance_0 / width_0;
    float _S126 = span_2.x;

#line 94
    float _S127 = span_2.y;

#line 94
    float _S128 = abs(offset_4);

#line 94
    float _S129 = max((_S126 + _S127) * 0.5f - _S128, 0.0f);
    float tail_0 = _S129 * _S129 / (2.0f * _S126 * _S127);
    if(_S128 <= ((_S126 - _S127) * 0.5f))
    {

#line 96
        radius_0 = 0.5f + offset_4 / _S126;

#line 96
    }
    else
    {

#line 96
        if(offset_4 > 0.0f)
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
float gooCornerCut_0(float2 offset_5, float radius_1, float2 extent_0)
{

#line 54
    float2 _S130 = float2(radius_1) ;

    float2 _S131 = offset_5 + _S130;

#line 56
    float2 _S132 = float2(0.0f) ;

#line 56
    float2 low_0 = clamp(_S131 - extent_0, _S132, _S130);
    float2 high_0 = clamp(_S131 + extent_0, _S132, _S130);
    if(any(high_0 <= low_0))
    {
        return 0.0f;
    }
    float _S133 = high_0.y;

#line 62
    float _S134 = low_0.x;

#line 62
    float _S135 = high_0.x;

#line 62
    float first_0 = clamp(sqrt((radius_1 - _S133) * (radius_1 + _S133)), _S134, _S135);
    float _S136 = low_0.y;

#line 63
    float second_0 = clamp(sqrt((radius_1 - _S136) * (radius_1 + _S136)), _S134, _S135);
    float firstHeight_0 = sqrt((radius_1 - first_0) * (radius_1 + first_0));
    float secondHeight_0 = sqrt((radius_1 - second_0) * (radius_1 + second_0));
    float _S137 = second_0 - first_0;

#line 66
    float angle_0 = 2.0f * asin(min(length(float2(_S137, firstHeight_0 - secondHeight_0)) / max(2.0f * radius_1, 9.99999997475242708e-07f), 1.0f));
    float angleSquared_0 = angle_0 * angle_0;

    float _S138 = _S133 - _S136;
    return (_S135 - _S134) * _S138 - (_S138 * (first_0 - _S134) + _S137 * ((firstHeight_0 + secondHeight_0) * 0.5f - _S136) + radius_1 * radius_1 * angle_0 * angleSquared_0 / 12.0f * (1.0f - angleSquared_0 / 20.0f + angleSquared_0 * angleSquared_0 / 840.0f));
}


#line 99
float gooRoundedRectCoverage_0(float2 point_1, float2 size_2, float4 cornerRadii_1, float2 pointDx_1, float2 pointDy_1)
{
    float _S139 = pointDx_1.y;

#line 101
    float _S140 = pointDy_1.x;

#line 101
    float _S141 = pointDx_1.x;

#line 101
    float _S142 = pointDy_1.y;

#line 101
    if((abs(_S139) + abs(_S140)) > (0.00009999999747379f * (abs(_S141) + abs(_S142))))
    {
        return gooTransformedEdgeCoverage_0(point_1, size_2, cornerRadii_1, pointDx_1, pointDy_1);
    }

#line 103
    float2 _S143 = float2(0.5f) ;

    float2 extent_1 = max(_S143 * float2(length(float2(_S141, _S140)), length(float2(_S139, _S142))), float2(0.00009999999747379f) );
    float _S144 = cornerRadii_1.x;

#line 106
    float _S145 = cornerRadii_1.y;

#line 106
    float _S146 = cornerRadii_1.z;

#line 106
    float _S147 = cornerRadii_1.w;

#line 106
    float _S148 = max(max(_S144, _S145), max(_S146, _S147));
    float2 interiorMargin_0 = float2(_S148)  + extent_1;

#line 107
    bool _S149;
    if(all(point_1 >= interiorMargin_0))
    {

#line 108
        _S149 = all(point_1 <= (size_2 - interiorMargin_0));

#line 108
    }
    else
    {

#line 108
        _S149 = false;

#line 108
    }

#line 108
    if(_S149)
    {
        return 1.0f;
    }
    float2 _S150 = size_2 * _S143;

#line 112
    float2 centered_1 = point_1 - _S150;
    float2 _S151 = float2(2.0f)  * extent_1;

#line 113
    float2 overlap_0 = min(saturate(_S143 + (_S150 - abs(centered_1)) / _S151), size_2 / _S151);
    if(_S148 <= 0.0f)
    {
        return saturate(overlap_0.x * overlap_0.y);
    }

#line 122
    float _S152 = centered_1.x;

#line 122
    float _S153 = centered_1.y;

#line 120
    array<float2, int(4)> _S154 = { - centered_1 - _S150, float2(_S152, - _S153) - _S150, centered_1 - _S150, float2(- _S152, _S153) - _S150 };

#line 126
    array<float, int(4)> _S155 = { _S144, _S145, _S146, _S147 };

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
        int _S156 = corner_0;


        if((_S155[corner_0]) > 0.0f)
        {

#line 131
            cut_0 = cut_0 + gooCornerCut_0(_S154[corner_0], _S155[_S156], extent_1);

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
    bool _S157;

    if(((gooPathWord_0(pathBuffer_4, baseWord_4, 1U)) & requiredRule_0) != 0U)
    {

#line 617
        _S157 = (gooPathHBandCount_0(pathBuffer_4, baseWord_4)) != 0U;

#line 617
    }
    else
    {

#line 617
        _S157 = false;

#line 617
    }
    if(_S157)
    {

#line 618
        _S157 = (gooPathVBandCount_0(pathBuffer_4, baseWord_4)) != 0U;

#line 618
    }
    else
    {

#line 618
        _S157 = false;

#line 618
    }
    if(_S157)
    {

#line 619
        _S157 = (gooPathCurveCount_0(pathBuffer_4, baseWord_4)) != 0U;

#line 619
    }
    else
    {

#line 619
        _S157 = false;

#line 619
    }

#line 616
    return _S157;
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
    uint _S158;

    if(vertical_0)
    {

#line 84
        _S158 = gooPathVBandBase_0(pathBuffer_7, baseWord_7);

#line 84
    }
    else
    {

#line 84
        _S158 = gooPathHBandBase_0();

#line 84
    }

#line 84
    return _S158;
}


#line 77
uint gooPathBandCount_0(uint device* pathBuffer_8, uint baseWord_8, bool vertical_1)
{

#line 77
    uint _S159;

    if(vertical_1)
    {

#line 79
        _S159 = gooPathVBandCount_0(pathBuffer_8, baseWord_8);

#line 79
    }
    else
    {

#line 79
        _S159 = gooPathHBandCount_0(pathBuffer_8, baseWord_8);

#line 79
    }

#line 79
    return _S159;
}


#line 92
float gooSolveCoord_0(float2 value_0, bool vertical_2)
{

#line 92
    float _S160;

#line 92
    if(vertical_2)
    {

#line 92
        _S160 = value_0.x;

#line 92
    }
    else
    {

#line 92
        _S160 = value_0.y;

#line 92
    }

#line 92
    return _S160;
}


#line 93
float gooRayCoord_0(float2 value_1, bool vertical_3)
{

#line 93
    float _S161;

#line 93
    if(vertical_3)
    {

#line 93
        _S161 = value_1.y;

#line 93
    }
    else
    {

#line 93
        _S161 = value_1.x;

#line 93
    }

#line 93
    return _S161;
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
    uint flags_1;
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
GooAnalyticBand_0 gooReadBand_0(uint device* pathBuffer_9, const GooPathContext_0 thread* ctx_0, uint base_2)
{

#line 95
    uint _S162 = ctx_0->baseWord_9;


    bool vertical_4 = base_2 >= (gooPathVBandBase_0(pathBuffer_9, ctx_0->baseWord_9));

#line 98
    float2 _S163 = ctx_0->origin_0;
    float origin_1 = gooSolveCoord_0(ctx_0->origin_0, vertical_4);

#line 97
    thread GooAnalyticBand_0 result_1;


    (&result_1)->minimum_0 = gooPathFloat_0(pathBuffer_9, _S162, base_2) - origin_1;
    (&result_1)->maximum_0 = gooPathFloat_0(pathBuffer_9, _S162, base_2 + 1U) - origin_1;
    (&result_1)->split_0 = gooPathFloat_0(pathBuffer_9, _S162, base_2 + 2U) - gooRayCoord_0(_S163, vertical_4);
    (&result_1)->forwardStart_0 = gooPathWord_0(pathBuffer_9, _S162, base_2 + 3U);
    (&result_1)->forwardCount_0 = gooPathWord_0(pathBuffer_9, _S162, base_2 + 4U);
    (&result_1)->reverseStart_0 = gooPathWord_0(pathBuffer_9, _S162, base_2 + 5U);
    (&result_1)->reverseCount_0 = gooPathWord_0(pathBuffer_9, _S162, base_2 + 6U);
    (&result_1)->flags_1 = gooPathWord_0(pathBuffer_9, _S162, base_2 + 7U);
    return result_1;
}


#line 250
uint gooBandIndexAt_0(uint device* pathBuffer_10, const GooPathContext_0 thread* ctx_1, float coordinate_0, bool vertical_5, float offset_6)
{
    uint count_0 = gooPathBandCount_0(pathBuffer_10, ctx_1->baseWord_9, vertical_5);
    uint _S164 = gooPathBandBase_0(pathBuffer_10, ctx_1->baseWord_9, vertical_5);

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
        GooAnalyticBand_0 _S165 = gooReadBand_0(pathBuffer_10, ctx_1, _S164 + middle_0 * 8U);

        if((_S165.maximum_0 - coordinate_0) >= offset_6)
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

GooAnalyticBand_0 gooBandAt_0(uint device* pathBuffer_11, const GooPathContext_0 thread* ctx_2, float coordinate_1, bool vertical_6, float offset_7)
{
    uint _S166 = gooPathBandBase_0(pathBuffer_11, ctx_2->baseWord_9, vertical_6);

#line 268
    uint _S167 = gooBandIndexAt_0(pathBuffer_11, ctx_2, coordinate_1, vertical_6, offset_7);

#line 268
    GooAnalyticBand_0 _S168 = gooReadBand_0(pathBuffer_11, ctx_2, _S166 + _S167 * 8U);

#line 268
    return _S168;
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
    uint _S169 = ctx_3->baseWord_9;

    uint base_3 = gooPathCurveBase_0(pathBuffer_17, ctx_3->baseWord_9) + index_1 * 8U;
    thread GooQuadraticCurve_0 result_2;

#line 114
    float2 _S170 = ctx_3->origin_0;
    (&result_2)->start_0 = float2(gooPathFloat_0(pathBuffer_17, _S169, base_3), gooPathFloat_0(pathBuffer_17, _S169, base_3 + 1U)) - ctx_3->origin_0;
    (&result_2)->control_0 = float2(gooPathFloat_0(pathBuffer_17, _S169, base_3 + 2U), gooPathFloat_0(pathBuffer_17, _S169, base_3 + 3U)) - _S170;
    (&result_2)->finish_0 = float2(gooPathFloat_0(pathBuffer_17, _S169, base_3 + 4U), gooPathFloat_0(pathBuffer_17, _S169, base_3 + 5U)) - _S170;
    return result_2;
}


#line 599
bool gooOutsideBand_0(uint device* pathBuffer_18, const GooPathContext_0 thread* ctx_4, float coordinate_2, float margin_1, const GooAnalyticBand_0 thread* band_0, bool vertical_7)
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
    uint _S171 = ctx_4->baseWord_9;

#line 602
    GooQuadraticCurve_0 _S172 = gooCurveAt_0(pathBuffer_18, ctx_4, gooPathWord_0(pathBuffer_18, ctx_4->baseWord_9, indices_0 + band_0->forwardStart_0));

#line 602
    GooQuadraticCurve_0 _S173 = gooCurveAt_0(pathBuffer_18, ctx_4, gooPathWord_0(pathBuffer_18, _S171, indices_0 + band_0->reverseStart_0));

#line 602
    float3 near_0;


    if(vertical_7)
    {

#line 605
        near_0 = float3(_S172.start_0.y, _S172.control_0.y, _S172.finish_0.y);

#line 605
    }
    else
    {

#line 605
        near_0 = float3(_S172.start_0.x, _S172.control_0.x, _S172.finish_0.x);

#line 605
    }

#line 605
    float3 far_0;

    if(vertical_7)
    {

#line 607
        far_0 = float3(_S173.start_0.y, _S173.control_0.y, _S173.finish_0.y);

#line 607
    }
    else
    {

#line 607
        far_0 = float3(_S173.start_0.x, _S173.control_0.x, _S173.finish_0.x);

#line 607
    }

#line 607
    bool _S174;


    if(coordinate_2 < (min(min(near_0.x, near_0.y), near_0.z) - margin_1))
    {

#line 610
        _S174 = true;

#line 610
    }
    else
    {

#line 610
        _S174 = coordinate_2 > (max(max(far_0.x, far_0.y), far_0.z) + margin_1);

#line 610
    }

#line 609
    return _S174;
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
    uint _S175;

    if(vertical_9)
    {

#line 89
        _S175 = gooPathVIndexBase_0(pathBuffer_19, baseWord_15);

#line 89
    }
    else
    {

#line 89
        _S175 = gooPathHIndexBase_0(pathBuffer_19, baseWord_15);

#line 89
    }

#line 89
    return _S175;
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
float gooCurveDeriv_0(const GooQuadraticCurve_0 thread* curve_2, float t_3, bool vertical_12)
{
    float _S176 = gooSolveCoord_0(curve_2->control_0, vertical_12);

#line 131
    return 2.0f * ((1.0f - t_3) * (_S176 - gooSolveCoord_0(curve_2->start_0, vertical_12)) + t_3 * (gooSolveCoord_0(curve_2->finish_0, vertical_12) - _S176));
}


#line 129
float gooCurveDeriv_1(const GooQuadraticCurve_0 thread* curve_3, float t_4, bool vertical_13)
{
    float _S177 = gooSolveCoord_0(curve_3->control_0, vertical_13);

#line 131
    return 2.0f * ((1.0f - t_4) * (_S177 - gooSolveCoord_0(curve_3->start_0, vertical_13)) + t_4 * (gooSolveCoord_0(curve_3->finish_0, vertical_13) - _S177));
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
    float _S178 = gooDirTolerance_0(curve_4, vertical_14);

#line 328
    float _S179 = gooCurveDeriv_0(curve_4, 0.0f, vertical_14);

    bool firstTangent_0 = (abs(_S179)) <= _S178;

#line 330
    float _S180 = gooCurveDeriv_0(curve_4, 1.0f, vertical_14);
    bool lastTangent_0 = (abs(_S180)) <= _S178;

#line 331
    bool _S181;
    if(firstNear_0)
    {

#line 332
        _S181 = firstTangent_0;

#line 332
    }
    else
    {

#line 332
        _S181 = false;

#line 332
    }

#line 332
    if(_S181)
    {

#line 332
        _S181 = true;

#line 332
    }
    else
    {

#line 332
        if(lastNear_0)
        {

#line 332
            _S181 = lastTangent_0;

#line 332
        }
        else
        {

#line 332
            _S181 = false;

#line 332
        }

#line 332
    }

#line 332
    *tangent_0 = _S181;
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
    uint code_2;
};


#line 158
GooAxisRoots_0 gooSolveRoots_0(const GooQuadraticCurve_0 thread* curve_5, float2 point_4, bool vertical_15, float offset_8)
{
    float first_7 = gooSolveCoord_0(curve_5->start_0 - point_4, vertical_15) - offset_8;
    float second_6 = gooSolveCoord_0(curve_5->control_0 - point_4, vertical_15) - offset_8;
    float third_1 = gooSolveCoord_0(curve_5->finish_0 - point_4, vertical_15) - offset_8;
    thread GooAxisRoots_0 result_3;
    uint _S182 = gooRootCode_0(first_7, second_6, third_1);

#line 164
    (&result_3)->code_2 = _S182;
    (&result_3)->second_5 = -1.0f;

#line 165
    (&result_3)->first_6 = -1.0f;
    if(_S182 == 0U)
    {

#line 166
        return result_3;
    }

#line 167
    float a_4 = first_7 - second_6 * 2.0f + third_1;
    float b_4 = first_7 - second_6;
    float tolerance_1 = gooCoeffTolerance_0(first_7, b_4, a_4);
    if((abs(a_4)) > tolerance_1)
    {
        float discriminant_0 = b_4 * b_4 - a_4 * first_7;
        if(discriminant_0 < 0.0f)
        {
            (&result_3)->code_2 = 0U;
            return result_3;
        }
        float root_0 = sqrt(discriminant_0);
        bool _S183 = b_4 < 0.0f;

#line 179
        float nearRoot_0;

#line 179
        if(_S183)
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
        float q_1 = b_4 + nearRoot_0;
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
        float farRoot_0 = q_1 / a_4;

#line 181
        float _S184;
        if(_S183)
        {

#line 182
            _S184 = farRoot_0;

#line 182
        }
        else
        {

#line 182
            _S184 = nearRoot_0;

#line 182
        }

#line 182
        (&result_3)->first_6 = _S184;
        if(_S183)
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
        if((abs(b_4)) > tolerance_1)
        {
            float _S185 = 0.5f * first_7 / b_4;

#line 187
            (&result_3)->second_5 = _S185;

#line 187
            (&result_3)->first_6 = _S185;

#line 185
        }
        else
        {



            (&result_3)->code_2 = 0U;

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
    uint _S186 = roots_0->code_2;
    if((roots_0->code_2) == 0U)
    {

#line 218
        return false;
    }

#line 219
    if(slot_0 == 0U)
    {
        if((_S186 & 1U) == 0U)
        {

#line 221
            return false;
        }

#line 222
        *root_1 = roots_0->first_6;
        return true;
    }
    if(_S186 <= 1U)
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
    float _S187 = gooCurveDeriv_1(curve_6, parameter_0, vertical_16);


    float _S188 = abs(_S187);

#line 201
    float _S189 = gooDirTolerance_1(curve_6, vertical_16);

#line 201
    bool _S190;

#line 201
    if(_S188 <= _S189)
    {

#line 201
        if(parameter_0 <= 0.0f)
        {

#line 201
            _S190 = true;

#line 201
        }
        else
        {

#line 201
            _S190 = parameter_0 >= 1.0f;

#line 201
        }

#line 201
    }
    else
    {

#line 201
        _S190 = false;

#line 201
    }

#line 201
    float direction_0;

#line 201
    if(_S190)
    {

#line 201
        float _S191 = gooCurveDeriv_1(curve_6, abs(parameter_0 - 0.00009999999747379f), vertical_16);

#line 201
        direction_0 = _S191;

#line 201
    }
    else
    {

#line 201
        direction_0 = _S187;

#line 201
    }

    return direction_0;
}


#line 196
float gooEndpointDirection_1(const GooQuadraticCurve_0 thread* curve_7, float root_3, bool vertical_17)
{
    float parameter_1 = clamp(root_3, 0.0f, 1.0f);

#line 198
    float _S192 = gooCurveDeriv_1(curve_7, parameter_1, vertical_17);


    float _S193 = abs(_S192);

#line 201
    float _S194 = gooDirTolerance_1(curve_7, vertical_17);

#line 201
    bool _S195;

#line 201
    if(_S193 <= _S194)
    {

#line 201
        if(parameter_1 <= 0.0f)
        {

#line 201
            _S195 = true;

#line 201
        }
        else
        {

#line 201
            _S195 = parameter_1 >= 1.0f;

#line 201
        }

#line 201
    }
    else
    {

#line 201
        _S195 = false;

#line 201
    }

#line 201
    float direction_1;

#line 201
    if(_S195)
    {

#line 201
        float _S196 = gooCurveDeriv_1(curve_7, abs(parameter_1 - 0.00009999999747379f), vertical_17);

#line 201
        direction_1 = _S196;

#line 201
    }
    else
    {

#line 201
        direction_1 = _S192;

#line 201
    }

    return direction_1;
}


#line 121
float gooCurveCoord_0(const GooQuadraticCurve_0 thread* curve_8, float t_5, bool vertical_18)
{
    float inverseT_0 = 1.0f - t_5;
    return inverseT_0 * inverseT_0 * gooRayCoord_0(curve_8->start_0, vertical_18) + 2.0f * inverseT_0 * t_5 * gooRayCoord_0(curve_8->control_0, vertical_18) + t_5 * t_5 * gooRayCoord_0(curve_8->finish_0, vertical_18);
}


#line 206
float gooRayDistance_0(const GooQuadraticCurve_0 thread* curve_9, float2 point_5, float root_4, bool forward_0, bool vertical_19)
{

#line 206
    thread GooQuadraticCurve_0 _S197 = *curve_9;

    (&_S197)->start_0 = (&_S197)->start_0 - point_5;
    (&_S197)->control_0 = (&_S197)->control_0 - point_5;
    (&_S197)->finish_0 = (&_S197)->finish_0 - point_5;
    float _S198 = clamp(root_4, 0.0f, 1.0f);

#line 211
    thread GooQuadraticCurve_0 _S199 = _S197;

#line 211
    float _S200 = gooCurveCoord_0(&_S199, _S198, vertical_19);

#line 211
    float _S201;
    if(forward_0)
    {

#line 212
        _S201 = _S200;

#line 212
    }
    else
    {

#line 212
        _S201 = - _S200;

#line 212
    }

#line 212
    return _S201;
}


#line 206
float gooRayDistance_1(const GooQuadraticCurve_0 thread* curve_10, float2 point_6, float root_5, bool forward_1, bool vertical_20)
{

#line 206
    thread GooQuadraticCurve_0 _S202 = *curve_10;

    (&_S202)->start_0 = (&_S202)->start_0 - point_6;
    (&_S202)->control_0 = (&_S202)->control_0 - point_6;
    (&_S202)->finish_0 = (&_S202)->finish_0 - point_6;
    float _S203 = clamp(root_5, 0.0f, 1.0f);

#line 211
    thread GooQuadraticCurve_0 _S204 = _S202;

#line 211
    float _S205 = gooCurveCoord_0(&_S204, _S203, vertical_20);

#line 211
    float _S206;
    if(forward_1)
    {

#line 212
        _S206 = _S205;

#line 212
    }
    else
    {

#line 212
        _S206 = - _S205;

#line 212
    }

#line 212
    return _S206;
}


#line 292
void gooAccumulateRootDirections_0(float distancePixels_0, float rootSign_0, bool includeWeight_0, float thread* value_2, float thread* weight_0, float thread* oppositeValue_0, float thread* oppositeWeight_0)
{
    bool _S207;

    if(isnan(distancePixels_0))
    {

#line 296
        _S207 = true;

#line 296
    }
    else
    {

#line 296
        _S207 = isinf(distancePixels_0);

#line 296
    }

#line 296
    if(_S207)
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
    float _S208;

#line 407
    bool _S209;

    *nearEndpoint_0 = false;
    bool forward_2 = (gooRayCoord_0(point_7, vertical_21)) < (band_1->split_0);

#line 410
    uint _S210 = ctx_6->baseWord_9;
    uint _S211 = gooPathIndexBase_0(pathBuffer_20, ctx_6->baseWord_9, vertical_21);

#line 411
    uint _S212;
    if(forward_2)
    {

#line 412
        _S212 = band_1->forwardStart_0;

#line 412
    }
    else
    {

#line 412
        _S212 = band_1->reverseStart_0;

#line 412
    }

#line 412
    uint _S213;
    if(forward_2)
    {

#line 413
        _S213 = band_1->forwardCount_0;

#line 413
    }
    else
    {

#line 413
        _S213 = band_1->reverseCount_0;

#line 413
    }
    uint _S214 = gooPathCurveCount_0(pathBuffer_20, _S210);
    thread float value_3 = 0.0f;
    thread float weight_1 = 0.0f;
    thread float oppositeValue_1 = 0.0f;
    thread float oppositeWeight_1 = 0.0f;

#line 418
    uint index_2 = 0U;
    for(;;)
    {

#line 419
        if(index_2 < _S213)
        {
        }
        else
        {

#line 419
            break;
        }
        uint curveIndex_0 = gooPathWord_0(pathBuffer_20, _S210, _S211 + _S212 + index_2);
        if(curveIndex_0 >= _S214)
        {

#line 422
            index_2 = index_2 + 1U;

#line 419
            continue;
        }

#line 419
        GooQuadraticCurve_0 _S215 = gooCurveAt_0(pathBuffer_20, ctx_6, curveIndex_0);

#line 419
        thread GooQuadraticCurve_0 _S216 = _S215;

#line 424
        thread bool tangent_1;

#line 424
        bool _S217 = gooNearContourEndpoint_0(&_S216, point_7, pixelsPerPath_2, vertical_21, tolerance_2, &tangent_1);

        if(*nearEndpoint_0)
        {

#line 426
            _S209 = true;

#line 426
        }
        else
        {

#line 426
            if(solveOffset_0 == 0.0f)
            {

#line 426
                _S209 = _S217;

#line 426
            }
            else
            {

#line 426
                _S209 = false;

#line 426
            }

#line 426
        }

#line 426
        *nearEndpoint_0 = _S209;

#line 426
        thread GooQuadraticCurve_0 _S218 = _S215;

#line 426
        GooAxisRoots_0 _S219 = gooSolveRoots_0(&_S218, point_7, vertical_21, solveOffset_0);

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
            thread GooAxisRoots_0 _S220 = _S219;

            thread float root_6;

#line 431
            bool _S221 = gooRootAt_0(&_S220, slot_1, &root_6);

#line 431
            bool _S222;
            if(_S221)
            {

#line 432
                _S222 = isfinite(root_6);

#line 432
            }
            else
            {

#line 432
                _S222 = false;

#line 432
            }

#line 432
            if(_S222)
            {

#line 432
                thread GooQuadraticCurve_0 _S223 = _S215;

#line 432
                float _S224 = gooEndpointDirection_0(&_S223, root_6, vertical_21);


                float _S225 = abs(_S224);

#line 435
                thread GooQuadraticCurve_0 _S226 = _S215;

#line 435
                float _S227 = gooDirTolerance_0(&_S226, vertical_21);

#line 435
                if(!(_S225 <= _S227))
                {

#line 435
                    thread GooQuadraticCurve_0 _S228 = _S215;

#line 435
                    float _S229 = gooRayDistance_0(&_S228, point_7, root_6, forward_2, vertical_21);


                    float _S230 = _S229 * gooRayCoord_0(pixelsPerPath_2, vertical_21);

#line 438
                    bool _S231;
                    if(vertical_21)
                    {

#line 439
                        _S231 = _S224 < 0.0f;

#line 439
                    }
                    else
                    {

#line 439
                        _S231 = _S224 > 0.0f;

#line 439
                    }

#line 439
                    if(_S231)
                    {

#line 439
                        _S208 = 1.0f;

#line 439
                    }
                    else
                    {

#line 439
                        _S208 = -1.0f;

#line 439
                    }

#line 437
                    gooAccumulateRootDirections_0(_S230, _S208, !tangent_1, &value_3, &weight_1, &oppositeValue_1, &oppositeWeight_1);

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
        _S208 = value_3;

#line 446
    }
    else
    {

#line 446
        _S208 = - value_3;

#line 446
    }

#line 446
    float _S232 = weight_1;

#line 446
    float _S233;
    if(forward_2)
    {

#line 447
        _S233 = - oppositeValue_1;

#line 447
    }
    else
    {

#line 447
        _S233 = oppositeValue_1;

#line 447
    }

#line 447
    float _S234 = oppositeWeight_1;
    if(oppositeWeight_1 > _S232)
    {

#line 448
        _S209 = true;

#line 448
    }
    else
    {

#line 448
        if(_S234 == _S232)
        {

#line 448
            _S209 = (abs(_S233)) > (abs(_S208));

#line 448
        }
        else
        {

#line 448
            _S209 = false;

#line 448
        }

#line 448
    }

#line 448
    if(_S209)
    {
        return float2(_S233, max(_S232, _S234));
    }
    return float2(_S208, max(_S232, _S234));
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
    thread GooRayAccumulator_0 _S235;

    (&_S235)->value_4 = value_5;
    (&_S235)->weight_2 = weight_3;
    (&_S235)->count_1 = count_2;
    (&_S235)->parity_0 = parity_1;
    (&_S235)->overflow_0 = overflow_1;

#line 47
    return _S235;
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
    float _S236 = gooEndpointDirection_1(curve_11, root_7, vertical_22);
    *direction_2 = _S236;
    float _S237 = abs(_S236);

#line 244
    float _S238 = gooDirTolerance_1(curve_11, vertical_22);

#line 244
    if(_S237 <= _S238)
    {

#line 244
        return false;
    }

#line 244
    float _S239 = gooRayDistance_1(curve_11, point_8, root_7, forward_3, vertical_22);
    float _S240 = _S239 * gooRayCoord_0(pixelsPerPath_3, vertical_22);

#line 245
    *distancePixels_1 = _S240;

#line 245
    bool _S241;
    if(_S240 < -0.5f)
    {

#line 246
        _S241 = true;

#line 246
    }
    else
    {

#line 246
        _S241 = isnan(*distancePixels_1);

#line 246
    }

#line 246
    if(_S241)
    {

#line 246
        _S241 = true;

#line 246
    }
    else
    {

#line 246
        _S241 = isinf(*distancePixels_1);

#line 246
    }

#line 246
    if(_S241)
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
    bool _S242;

    if(!hasLast_0)
    {

#line 285
        _S242 = true;

#line 285
    }
    else
    {

#line 285
        _S242 = distance_1 > lastDistance_0;

#line 285
    }

#line 285
    if(_S242)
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
    bool _S243;

    if(!found_0)
    {

#line 275
        _S243 = true;

#line 275
    }
    else
    {

#line 275
        _S243 = distance_2 < bestDistance_0;

#line 275
    }

#line 275
    if(_S243)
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
    uint _S244 = count_3 * 2U;

#line 346
    uint _S245 = ctx_7->baseWord_9;
    uint _S246 = gooPathCurveCount_0(pathBuffer_21, ctx_7->baseWord_9);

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
        if(iteration_0 < _S244)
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
            uint curveIndex_3 = gooPathWord_0(pathBuffer_21, _S245, indices_1 + start_1 + index_3);

#line 357
            bool found_2;

#line 357
            bool bestTangent_1;

#line 357
            uint bestCurve_2;

#line 357
            uint bestSlot_2;
            if(curveIndex_3 >= _S246)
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
            GooQuadraticCurve_0 _S247 = gooCurveAt_0(pathBuffer_21, ctx_7, curveIndex_3);

#line 355
            float _S248 = gooEndpointTolerance_0(ctx_7, point_9, pixelsPerPath_4, vertical_23);

#line 355
            thread GooQuadraticCurve_0 _S249 = _S247;

#line 360
            thread bool tangent_2;

#line 360
            bool _S250 = gooNearContourEndpoint_0(&_S249, point_9, pixelsPerPath_4, vertical_23, _S248, &tangent_2);

#line 360
            thread GooQuadraticCurve_0 _S251 = _S247;

#line 360
            GooAxisRoots_0 _S252 = gooSolveRoots_0(&_S251, point_9, vertical_23, solveOffset_1);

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
                thread GooAxisRoots_0 _S253 = _S252;

                thread float root_8;

#line 367
                bool _S254 = gooRootAt_0(&_S253, slot_4, &root_8);
                if(!_S254)
                {

#line 368
                    slot_4 = slot_4 + 1U;

#line 365
                    continue;
                }

#line 365
                thread GooQuadraticCurve_0 _S255 = _S247;



                thread float distancePixels_2;
                thread float direction_3;

#line 370
                bool _S256 = gooRootHit_0(point_9, &_S255, root_8, forward_4, pixelsPerPath_4, vertical_23, &distancePixels_2, &direction_3);

#line 370
                bool _S257;


                if(!_S256)
                {

#line 373
                    _S257 = true;

#line 373
                }
                else
                {

#line 373
                    _S257 = distancePixels_2 >= 0.5f;

#line 373
                }

#line 373
                bool _S258;
                if(_S257)
                {

#line 374
                    _S258 = true;

#line 374
                }
                else
                {

#line 374
                    _S258 = !gooRootFollows_0(distancePixels_2, curveIndex_3, slot_4, hasLast_1, lastDistance_1, lastCurve_1, lastSlot_1);

#line 374
                }

#line 371
                if(_S258)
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
        float _S259 = *weight_4;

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
        *weight_4 = max(_S259, bestDistance_2);
        uint _S260 = fractionalCount_0 + 1U;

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
        fractionalCount_0 = _S260;

#line 348
    }

#line 401
    uint _S261 = fractionalCount_0 & 1U;
    if((totalParity_0 ^ _S261) != 0U)
    {

#line 402
        if(_S261 == 0U)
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
    bool _S262;

#line 457
    float _S263;

#line 457
    uint insert_0;

    *nearEndpoint_1 = false;

#line 459
    float _S264 = gooEndpointTolerance_0(ctx_8, point_10, pixelsPerPath_5, vertical_24);

    if((ctx_8->fillRule_1) != 1U)
    {

#line 461
        float2 _S265 = gooNonZeroAxisCoverage_0(pathBuffer_22, ctx_8, point_10, pixelsPerPath_5, band_2, vertical_24, solveOffset_2, _S264, nearEndpoint_1);

        return _S265;
    }

    bool forward_5 = (gooRayCoord_0(point_10, vertical_24)) < (band_2->split_0);

#line 466
    uint _S266 = ctx_8->baseWord_9;
    uint _S267 = gooPathIndexBase_0(pathBuffer_22, ctx_8->baseWord_9, vertical_24);
    uint _S268 = gooPathCurveCount_0(pathBuffer_22, _S266);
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
    GooRayAccumulator_0 _S269 = GooRayAccumulator_x24init_0(0.0f, 0.0f, 0U, 0U, false);

#line 470
    uint _S270 = band_2->forwardStart_0;

#line 470
    uint _S271 = band_2->forwardCount_0;

#line 470
    GooRayAccumulator_0 forwardRay_1 = _S269;

#line 470
    GooRayAccumulator_0 reverseRay_0 = _S269;

#line 470
    uint index_5 = 0U;



    for(;;)
    {

#line 474
        if(index_5 < _S271)
        {
        }
        else
        {

#line 474
            break;
        }
        uint curveIndex_4 = gooPathWord_0(pathBuffer_22, _S266, _S267 + _S270 + index_5);
        if(curveIndex_4 >= _S268)
        {

#line 477
            index_5 = index_5 + 1U;

#line 474
            continue;
        }

#line 474
        GooQuadraticCurve_0 _S272 = gooCurveAt_0(pathBuffer_22, ctx_8, curveIndex_4);

#line 474
        thread GooQuadraticCurve_0 _S273 = _S272;

#line 479
        thread bool tangent_3;

#line 479
        bool _S274 = gooNearContourEndpoint_0(&_S273, point_10, pixelsPerPath_5, vertical_24, _S264, &tangent_3);

        if(*nearEndpoint_1)
        {

#line 481
            _S262 = true;

#line 481
        }
        else
        {

#line 481
            if(solveOffset_2 == 0.0f)
            {

#line 481
                _S262 = _S274;

#line 481
            }
            else
            {

#line 481
                _S262 = false;

#line 481
            }

#line 481
        }

#line 481
        *nearEndpoint_1 = _S262;

#line 481
        thread GooQuadraticCurve_0 _S275 = _S272;

#line 481
        GooAxisRoots_0 _S276 = gooSolveRoots_0(&_S275, point_10, vertical_24, solveOffset_2);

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
            thread GooAxisRoots_0 _S277 = _S276;

            thread float root_9;

#line 486
            bool _S278 = gooRootAt_0(&_S277, slot_5, &root_9);

#line 486
            GooRayAccumulator_0 forwardRay_2;

#line 486
            GooRayAccumulator_0 reverseRay_2;
            if(!_S278)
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
                thread GooQuadraticCurve_0 _S279 = _S272;
                thread float distancePixels_3;
                thread float direction_4;

#line 493
                bool _S280 = gooRootHit_0(point_10, &_S279, root_9, forwardSide_0, pixelsPerPath_5, vertical_24, &distancePixels_3, &direction_4);
                if(!_S280)
                {

                    side_0 = side_0 + 1U;

#line 489
                    continue;
                }

#line 499
                thread GooRayAccumulator_0 ray_0;

#line 499
                GooRayAccumulator_0 _S281;

#line 499
                if(forwardSide_0)
                {

#line 499
                    _S281 = forwardRay_2;

#line 499
                }
                else
                {

#line 499
                    _S281 = reverseRay_2;

#line 499
                }

#line 499
                ray_0 = _S281;
                float _S282 = (&ray_0)->weight_2;

#line 500
                if(tangent_3)
                {

#line 500
                    _S263 = 0.0f;

#line 500
                }
                else
                {

#line 500
                    _S263 = clamp(1.0f - abs(distancePixels_3) * 2.0f, 0.0f, 1.0f);

#line 500
                }

#line 500
                (&ray_0)->weight_2 = max(_S282, _S263);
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
                        uint base_4;

#line 510
                        if(forwardSide_0)
                        {

#line 510
                            base_4 = 0U;

#line 510
                        }
                        else
                        {

#line 510
                            base_4 = 32U;

#line 510
                        }
                        uint _S283 = (&ray_0)->count_1;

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
                                insert_0 = _S283;

#line 512
                                break;
                            }
                            if(distancePixels_3 < distances_0[base_4 + existing_0])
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
                            uint _S284 = base_4 + move_0;

#line 522
                            distances_0[_S284] = distances_0[_S284 - 1U];

#line 520
                            move_0 = move_0 - 1U;

#line 520
                        }



                        distances_0[base_4 + insert_0] = distancePixels_3;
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
                index_5 = _S270;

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
                side_0 = _S271;

#line 544
            }
            else
            {

#line 544
                side_0 = band_2->reverseCount_0;

#line 544
            }

#line 544
            gooAccumulateEvenOddOrdered_0(pathBuffer_22, ctx_8, point_10, _S267, index_5, side_0, forwardSide_1, pixelsPerPath_5, vertical_24, solveOffset_2, (&ray_1)->parity_0, &(&ray_1)->value_4, &(&ray_1)->weight_2);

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
                    _S263 = amount_1;

#line 554
                }
                else
                {

#line 554
                    _S263 = - amount_1;

#line 554
                }

#line 554
                (&ray_1)->value_4 = (&ray_1)->value_4 + _S263;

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
                    _S263 = 1.0f;

#line 557
                }
                else
                {

#line 557
                    _S263 = -1.0f;

#line 557
                }

#line 557
                (&ray_1)->value_4 = (&ray_1)->value_4 + _S263;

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
    float _S285 = opposite_0.y;

#line 567
    float _S286 = primary_0.y;

#line 567
    if(_S285 > _S286)
    {

#line 567
        _S262 = true;

#line 567
    }
    else
    {

#line 567
        if(_S285 == _S286)
        {

#line 567
            _S262 = (abs(opposite_0.x)) > (abs(primary_0.x));

#line 567
        }
        else
        {

#line 567
            _S262 = false;

#line 567
        }

#line 567
    }

#line 567
    if(_S262)
    {
        return float2(opposite_0.x, max(_S286, _S285));
    }
    return float2(primary_0.x, max(_S286, _S285));
}

float2 gooAxisCoverage_0(uint device* pathBuffer_23, const GooPathContext_0 thread* ctx_9, float2 point_11, float2 pixelsPerPath_6, const GooAnalyticBand_0 thread* band_3, bool vertical_25)
{

#line 574
    float _S287 = gooEndpointTolerance_0(ctx_9, point_11, pixelsPerPath_6, vertical_25);

    float _S288 = _S287 * 2.0f;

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
        bool _S289 = sample_0 == 0U;

#line 581
        float offset_9;

#line 581
        if(_S289)
        {

#line 581
            offset_9 = 0.0f;

#line 581
        }
        else
        {

#line 581
            if(sample_0 == 1U)
            {

#line 581
                offset_9 = - _S288;

#line 581
            }
            else
            {

#line 581
                offset_9 = _S288;

#line 581
            }

#line 581
        }

#line 581
        GooAnalyticBand_0 sampleBand_0;
        if(_S289)
        {

#line 582
            sampleBand_0 = *band_3;

#line 582
        }
        else
        {

#line 582
            GooAnalyticBand_0 _S290 = gooBandAt_0(pathBuffer_23, ctx_9, gooSolveCoord_0(point_11, vertical_25), vertical_25, offset_9);

#line 582
            sampleBand_0 = _S290;

#line 582
        }

#line 582
        thread GooAnalyticBand_0 _S291 = sampleBand_0;

        thread bool nearEndpoint_2;

#line 584
        float2 _S292 = gooAxisCoverageAt_0(pathBuffer_23, ctx_9, point_11, pixelsPerPath_6, &_S291, vertical_25, offset_9, &nearEndpoint_2);

        if(_S289)
        {
            if(!nearEndpoint_2)
            {

#line 588
                return _S292;
            }

#line 586
        }
        else
        {



            float value_8 = value_7 + _S292.x * 0.5f;

#line 592
            weight_5 = max(weight_5, _S292.y);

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
    float2 margin_2 = float2(1.0f)  / pixels_1;
    float _S293 = point_12.x;

#line 635
    float _S294 = margin_2.x;

#line 635
    bool _S295;

#line 635
    if(_S293 < (- _S294))
    {

#line 635
        _S295 = true;

#line 635
    }
    else
    {

#line 635
        _S295 = (point_12.y) < (- margin_2.y);

#line 635
    }
    if(_S295)
    {

#line 636
        _S295 = true;

#line 636
    }
    else
    {

#line 636
        _S295 = _S293 > ((&ctx_10)->extent_2.x + _S294);

#line 636
    }

#line 636
    if(_S295)
    {

#line 636
        _S295 = true;

#line 636
    }
    else
    {

#line 636
        _S295 = (point_12.y) > ((&ctx_10)->extent_2.y + margin_2.y);

#line 636
    }

#line 635
    if(_S295)
    {

        return 0.0f;
    }
    float _S296 = point_12.y;

#line 640
    thread GooPathContext_0 _S297 = ctx_10;

#line 640
    GooAnalyticBand_0 _S298 = gooBandAt_0(pathBuffer_24, &_S297, _S296, false, 0.0f);

#line 640
    thread GooPathContext_0 _S299 = ctx_10;

#line 640
    GooAnalyticBand_0 _S300 = gooBandAt_0(pathBuffer_24, &_S299, _S293, true, 0.0f);

    float _S301 = 1.0f / pixels_1.x;

#line 642
    thread GooPathContext_0 _S302 = ctx_10;

#line 642
    thread GooAnalyticBand_0 _S303 = _S298;

#line 642
    bool _S304 = gooOutsideBand_0(pathBuffer_24, &_S302, _S293, _S301, &_S303, false);
    if(_S304)
    {

#line 643
        float _S305 = 1.0f / pixels_1.y;

#line 643
        thread GooPathContext_0 _S306 = ctx_10;

#line 643
        thread GooAnalyticBand_0 _S307 = _S300;

#line 643
        bool _S308 = gooOutsideBand_0(pathBuffer_24, &_S306, _S296, _S305, &_S307, true);

#line 643
        _S295 = _S308;

#line 643
    }
    else
    {

#line 643
        _S295 = false;

#line 643
    }

#line 642
    if(_S295)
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
            band_4 = _S300;

#line 652
        }
        else
        {

#line 652
            band_4 = _S298;

#line 652
        }

#line 652
        thread GooPathContext_0 _S309 = ctx_10;

#line 652
        thread GooAnalyticBand_0 _S310 = band_4;

#line 652
        float2 _S311 = gooAxisCoverage_0(pathBuffer_24, &_S309, point_12, pixels_1, &_S310, vertical_26);
        axes_0[axis_0] = _S311;

#line 649
        axis_0 = axis_0 + 1U;

#line 649
    }

#line 657
    float _S312 = axes_0[int(0)].x;

#line 657
    float _S313 = axes_0[int(0)].y;

#line 657
    float _S314 = axes_0[int(1)].x;

#line 657
    float _S315 = axes_0[int(1)].y;

    return clamp(max(abs(_S312 * _S313 + _S314 * _S315) / max(_S313 + _S315, 0.0000152587890625f), min(abs(_S312), abs(_S314))), 0.0f, 1.0f);
}


#line 73 "/work/Goo/Shaders/Vulkan/Source/batched_scissor.slang"
float gooEvaluateScissorPathRecord_0(uint recordBase_0, float2 screen_0, KernelContext_0 thread* kernelContext_13)
{

    float _S316 = (as_type<float>((kernelContext_13->gooScissorBuffer_0[recordBase_0 + 4U])));
    float _S317 = (as_type<float>((kernelContext_13->gooScissorBuffer_0[recordBase_0 + 5U])));
    float _S318 = (as_type<float>((kernelContext_13->gooScissorBuffer_0[recordBase_0 + 6U])));
    float _S319 = (as_type<float>((kernelContext_13->gooScissorBuffer_0[recordBase_0 + 7U])));

    float _S320 = (as_type<float>((kernelContext_13->gooScissorBuffer_0[recordBase_0 + 8U])));
    float _S321 = (as_type<float>((kernelContext_13->gooScissorBuffer_0[recordBase_0 + 9U])));
    float _S322 = (as_type<float>((kernelContext_13->gooScissorBuffer_0[recordBase_0 + 10U])));
    float _S323 = (as_type<float>((kernelContext_13->gooScissorBuffer_0[recordBase_0 + 11U])));

    float _S324 = (as_type<float>((kernelContext_13->gooScissorBuffer_0[recordBase_0 + 12U])));
    float _S325 = (as_type<float>((kernelContext_13->gooScissorBuffer_0[recordBase_0 + 13U])));
    float _S326 = (as_type<float>((kernelContext_13->gooScissorBuffer_0[recordBase_0 + 14U])));
    float _S327 = (as_type<float>((kernelContext_13->gooScissorBuffer_0[recordBase_0 + 15U])));

    float _S328 = (as_type<float>((kernelContext_13->gooScissorBuffer_0[recordBase_0 + 16U])));
    float _S329 = (as_type<float>((kernelContext_13->gooScissorBuffer_0[recordBase_0 + 17U])));
    float _S330 = (as_type<float>((kernelContext_13->gooScissorBuffer_0[recordBase_0 + 18U])));
    float _S331 = (as_type<float>((kernelContext_13->gooScissorBuffer_0[recordBase_0 + 19U])));
    uint pathWordOffset_0 = kernelContext_13->gooScissorBuffer_0[recordBase_0 + 21U];
    uint fillRule_3 = kernelContext_13->gooScissorBuffer_0[recordBase_0 + 22U];

#line 96
    bool _S332;


    if(_S327 > 0.0f)
    {

#line 99
        _S332 = _S331 > 0.0f;

#line 99
    }
    else
    {

#line 99
        _S332 = false;

#line 99
    }

#line 99
    float borderCoverage_0;

#line 99
    if(_S332)
    {
        float3 borderH_0 = float3(screen_0, 1.0f);

#line 106
        float borderCoverage_1 = gooRoundedRectCoverage_0(float2(dot(float3(_S324, _S325, _S326), borderH_0), dot(float3(_S328, _S329, _S330), borderH_0)), float2(_S327, _S331), float4(0.0f) , float2(_S324, _S328), float2(_S325, _S329));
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



    return gooEvaluatePathCoverage_0(kernelContext_13->gooClipPathBuffer_0, pathWordOffset_0, fillRule_3, float2(dot(float3(_S316, _S317, _S318), screenH_0), dot(float3(_S320, _S321, _S322), screenH_0)), float2(_S319, _S323), true) * borderCoverage_0;
}


float gooScissorRecordCoverage_0(uint recordIndex_0, float2 screen_1, KernelContext_0 thread* kernelContext_14)
{

    uint recordTableBase_0 = kernelContext_14->gooScissorBuffer_0[3U];
    if(recordIndex_0 >= (kernelContext_14->gooScissorBuffer_0)[2U])
    {
        return 0.0f;
    }
    uint entryBase_0 = recordTableBase_0 + recordIndex_0 * 24U;
    uint kind_0 = kernelContext_14->gooScissorBuffer_0[entryBase_0 + 20U];
    if(kind_0 == 0U)
    {
        return 0.0f;
    }


    float _S333 = (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 1U])));
    float _S334 = (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 2U])));
    float _S335 = (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 3U])));
    float _S336 = screen_1.x;

#line 140
    bool _S337;

#line 140
    if(_S336 < (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0]))))
    {

#line 140
        _S337 = true;

#line 140
    }
    else
    {

#line 140
        _S337 = (screen_1.y) < _S333;

#line 140
    }
    if(_S337)
    {

#line 141
        _S337 = true;

#line 141
    }
    else
    {

#line 141
        _S337 = _S336 >= _S334;

#line 141
    }

#line 141
    if(_S337)
    {

#line 141
        _S337 = true;

#line 141
    }
    else
    {

#line 141
        _S337 = (screen_1.y) >= _S335;

#line 141
    }

#line 140
    if(_S337)
    {

        return 0.0f;
    }
    if(kind_0 == 1U)
    {


        float _S338 = (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 17U])));
        float _S339 = (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 18U])));
        float _S340 = (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 19U])));
        if(_S336 >= (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 16U]))))
        {

#line 152
            _S337 = (screen_1.y) >= _S338;

#line 152
        }
        else
        {

#line 152
            _S337 = false;

#line 152
        }
        if(_S337)
        {

#line 153
            _S337 = _S336 <= _S339;

#line 153
        }
        else
        {

#line 153
            _S337 = false;

#line 153
        }

#line 153
        if(_S337)
        {

#line 153
            _S337 = (screen_1.y) <= _S340;

#line 153
        }
        else
        {

#line 153
            _S337 = false;

#line 153
        }

#line 152
        if(_S337)
        {

            return 1.0f;
        }

        float _S341 = (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 4U])));
        float _S342 = (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 5U])));



        float _S343 = (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 8U])));
        float _S344 = (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 9U])));

#line 172
        float3 screenH_1 = float3(screen_1, 1.0f);

        float2 size_3 = float2((as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 7U]))), (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 11U]))));


        return gooRoundedRectCoverage_0(float2(dot(float3(_S341, _S342, (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 6U])))), screenH_1), dot(float3(_S343, _S344, (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 10U])))), screenH_1)), size_3, gooNormalizeRadii_0(size_3, float4((as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 12U]))), (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 13U]))), (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 14U]))), (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 15U]))))), float2(_S341, _S343), float2(_S342, _S344));
    }
    if(kind_0 == 3U)
    {


        float _S345 = (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 17U])));
        float _S346 = (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 18U])));
        float _S347 = (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 19U])));
        if(_S336 >= (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 16U]))))
        {

#line 186
            _S337 = (screen_1.y) >= _S345;

#line 186
        }
        else
        {

#line 186
            _S337 = false;

#line 186
        }
        if(_S337)
        {

#line 187
            _S337 = _S336 <= _S346;

#line 187
        }
        else
        {

#line 187
            _S337 = false;

#line 187
        }

#line 187
        if(_S337)
        {

#line 187
            _S337 = (screen_1.y) <= _S347;

#line 187
        }
        else
        {

#line 187
            _S337 = false;

#line 187
        }

#line 186
        if(_S337)
        {

            return 1.0f;
        }

#line 195
        float _S348 = (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 7U])));

#line 200
        float _S349 = (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 11U])));

        float _S350 = (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 12U])));
        float _S351 = (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 13U])));
        float _S352 = (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 14U])));
        float _S353 = (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 15U])));
        float3 screenH_2 = float3(screen_1, 1.0f);
        float _S354 = dot(float3((as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 4U]))), (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 5U]))), (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 6U])))), screenH_2);

#line 207
        float _S355 = dot(float3((as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 8U]))), (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 9U]))), (as_type<float>((kernelContext_14->gooScissorBuffer_0[entryBase_0 + 10U])))), screenH_2);

#line 207
        float cov_3;


        if(_S353 > 0.0f)
        {

#line 210
            cov_3 = saturate(_S354 / _S353);

#line 210
        }
        else
        {

#line 210
            cov_3 = 1.0f;

#line 210
        }
        if(_S350 > 0.0f)
        {

#line 211
            cov_3 = cov_3 * saturate(_S355 / _S350);

#line 211
        }
        if(_S351 > 0.0f)
        {

#line 212
            cov_3 = cov_3 * saturate((_S348 - _S354) / _S351);

#line 212
        }
        if(_S352 > 0.0f)
        {

#line 213
            cov_3 = cov_3 * saturate((_S349 - _S355) / _S352);

#line 213
        }
        return cov_3;
    }

#line 214
    float _S356 = gooEvaluateScissorPathRecord_0(entryBase_0, screen_1, kernelContext_14);

#line 219
    return _S356;
}


float gooScissorChainCoverage_0(uint chainId_0, float2 fragPos_0, KernelContext_0 thread* kernelContext_15)
{
    if(chainId_0 == 0U)
    {
        return 1.0f;
    }

    if(kernelContext_15->gooScissorBuffer_0[2U] == 0U)
    {
        return 1.0f;
    }

    uint chainTableBase_0 = kernelContext_15->gooScissorBuffer_0[1U];
    if(chainId_0 >= (kernelContext_15->gooScissorBuffer_0)[0U])
    {
        return 0.0f;
    }
    uint chainBase_0 = chainTableBase_0 + chainId_0 * 16U;

    if(kernelContext_15->gooScissorBuffer_0[chainBase_0 + 11U] == 2U)
    {

#line 248
        return 0.0f;
    }
    uint _S357 = min(kernelContext_15->gooScissorBuffer_0[chainBase_0], 10U);
    if(_S357 == 0U)
    {
        return 1.0f;
    }

#line 262
    float2 _S358 = fragPos_0 * float2((as_type<float>((kernelContext_15->gooScissorBuffer_0[chainBase_0 + 12U]))), (as_type<float>((kernelContext_15->gooScissorBuffer_0[chainBase_0 + 13U])))) + float2((as_type<float>((kernelContext_15->gooScissorBuffer_0[chainBase_0 + 14U]))), (as_type<float>((kernelContext_15->gooScissorBuffer_0[chainBase_0 + 15U]))));

#line 262
    uint index_6 = 0U;

#line 262
    float coverage_1 = 1.0f;

#line 268
    for(;;)
    {

#line 268
        if(index_6 < _S357)
        {
        }
        else
        {

#line 268
            break;
        }

#line 268
        float _S359 = gooScissorRecordCoverage_0(kernelContext_15->gooScissorBuffer_0[chainBase_0 + 1U + index_6], _S358, kernelContext_15);


        float coverage_2 = coverage_1 * _S359;
        if(coverage_2 <= 0.0f)
        {
            return 0.0f;
        }

#line 268
        index_6 = index_6 + 1U;

#line 268
        coverage_1 = coverage_2;

#line 268
    }

#line 277
    return coverage_1;
}


#line 277
struct pixelOutput_0
{
    float4 output_0 [[color(0)]];
};


#line 2818 "core.meta.slang"
struct pixelInput_0
{
    float2 texcoord_0 [[user(_SLANG_ATTR)]];
    [[flat]] uint glyphLoc_6 [[user(_SLANG_ATTR_1)]];
    [[flat]] uint2 clipChains_0 [[user(_SLANG_ATTR_2)]];
    [[flat]] float4 effectAndOrigin_0 [[user(_SLANG_ATTR_3)]];
    [[flat]] float4 foreground_6 [[user(_SLANG_ATTR_4)]];
};


#line 25 "/work/Goo.Wasm/Shaders/Source/browser_text_paint.frag.slang"
[[fragment]] pixelOutput_0 main_0(pixelInput_0 _S360 [[stage_in]], float4 fragPos_1 [[position]], texture2d<int, access::sample> hb_gpu_atlas_1 [[texture(0)]], uint device* gooScissorBuffer_1 [[buffer(0)]], uint device* gooClipPathBuffer_1 [[buffer(1)]])
{

#line 31
    thread KernelContext_0 kernelContext_16;

#line 31
    (&kernelContext_16)->hb_gpu_atlas_0 = hb_gpu_atlas_1;

#line 31
    (&kernelContext_16)->gooScissorBuffer_0 = gooScissorBuffer_1;

#line 31
    (&kernelContext_16)->gooClipPathBuffer_0 = gooClipPathBuffer_1;

    thread float coverage_3;

#line 33
    float4 _S361 = hb_gpu_paint_0(_S360.texcoord_0, _S360.glyphLoc_6, _S360.foreground_6, &coverage_3, &kernelContext_16);


    uint _S362 = _S360.clipChains_0.x;

#line 36
    float clipCoverage_0;

#line 36
    if(_S362 != 0U)
    {

#line 36
        float _S363 = gooScissorChainCoverage_0(_S362, fragPos_1.xy, &kernelContext_16);

#line 36
        clipCoverage_0 = _S363;

#line 36
    }
    else
    {

#line 36
        clipCoverage_0 = 1.0f;

#line 36
    }

#line 36
    bool _S364;



    if(clipCoverage_0 > 0.0f)
    {

#line 40
        _S364 = (_S360.clipChains_0.y) != 0U;

#line 40
    }
    else
    {

#line 40
        _S364 = false;

#line 40
    }

#line 40
    if(_S364)
    {

#line 40
        float _S365 = gooScissorChainCoverage_0(_S360.clipChains_0.y, fragPos_1.xy, &kernelContext_16);

#line 40
        clipCoverage_0 = clipCoverage_0 * _S365;

#line 40
    }

#line 40
    pixelOutput_0 _S366 = { _S361 * float4(clipCoverage_0)  };



    return _S366;
}

