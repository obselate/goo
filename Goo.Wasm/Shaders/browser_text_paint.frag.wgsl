@binding(0) @group(0) var hb_gpu_atlas_0 : texture_2d<i32>;

@binding(0) @group(1) var<storage, read> gooScissorBuffer_0 : array<u32>;

@binding(1) @group(1) var<storage, read> gooClipPathBuffer_0 : array<u32>;

fn isinf_0( x_0 : f32) -> bool
{
    var _S1 : u32 = (bitcast<u32>((x_0)));
    var _S2 : u32 = (_S1 & (u32(8388607)));
    var _S3 : bool;
    if(((((_S1 >> (u32(23)))) & (u32(255)))) == u32(255))
    {
        _S3 = _S2 == u32(0);
    }
    else
    {
        _S3 = false;
    }
    return _S3;
}

fn isnan_0( x_1 : f32) -> bool
{
    var _S4 : u32 = (bitcast<u32>((x_1)));
    var _S5 : u32 = (_S4 & (u32(8388607)));
    var _S6 : bool;
    if(((((_S4 >> (u32(23)))) & (u32(255)))) == u32(255))
    {
        _S6 = _S5 != u32(0);
    }
    else
    {
        _S6 = false;
    }
    return _S6;
}

fn isfinite_0( x_2 : f32) -> bool
{
    var _S7 : bool;
    if(isinf_0(x_2))
    {
        _S7 = true;
    }
    else
    {
        _S7 = isnan_0(x_2);
    }
    return !_S7;
}

fn texelFetch_0( atlas_0 : texture_2d<i32>,  offset_0 : i32) -> vec4<i32>
{
    var _S8 : vec3<i32> = vec3<i32>(offset_0 % i32(1024), offset_0 / i32(1024), i32(0));
    return (textureLoad((atlas_0), ((_S8)).xy, ((_S8)).z));
}

fn hb_gpu_fetch_0( offset_1 : i32) -> vec4<i32>
{
    return texelFetch_0(hb_gpu_atlas_0, offset_1);
}

fn lessThan_0( a_0 : vec2<f32>,  b_0 : vec2<f32>) -> vec2<bool>
{
    return a_0 < b_0;
}

fn greaterThan_0( a_1 : vec2<f32>,  b_1 : vec2<f32>) -> vec2<bool>
{
    return a_1 > b_1;
}

struct _hb_gpu_glyph_info_0
{
     glyphLoc_0 : i32,
     bandBase_0 : i32,
     bandIndex_0 : vec2<i32>,
     numHBands_0 : i32,
     numVBands_0 : i32,
     scale_0 : vec2<f32>,
};

fn _hb_gpu_decode_glyph_0( renderCoord_0 : vec2<f32>,  glyphLoc_1 : u32) -> _hb_gpu_glyph_info_0
{
    var gi_0 : _hb_gpu_glyph_info_0;
    var _S9 : i32 = i32(glyphLoc_1);
    gi_0.glyphLoc_0 = _S9;
    var header1_0 : vec4<i32> = hb_gpu_fetch_0(_S9 + i32(1));
    var ext_0 : vec4<f32> = vec4<f32>(hb_gpu_fetch_0(_S9)) * vec4<f32>(0.25f);
    var _S10 : i32 = header1_0.x;
    gi_0.numHBands_0 = _S10;
    var _S11 : i32 = header1_0.y;
    gi_0.numVBands_0 = _S11;
    gi_0.scale_0 = vec2<f32>(f32(header1_0.z), f32(header1_0.w));
    var _S12 : vec2<f32> = ext_0.xy;
    var bandScale_0 : vec2<f32> = vec2<f32>(f32(_S11), f32(_S10)) / max(ext_0.zw - _S12, vec2<f32>(0.0000152587890625f));
    gi_0.bandIndex_0 = clamp(vec2<i32>(renderCoord_0 * bandScale_0 + (vec2<f32>(0) - _S12) * bandScale_0), vec2<i32>(i32(0), i32(0)), vec2<i32>(_S11 - i32(1), _S10 - i32(1)));
    gi_0.bandBase_0 = _S9 + i32(2);
    return gi_0;
}

fn _hb_gpu_calc_root_code_0( y1_0 : f32,  y2_0 : f32,  y3_0 : f32) -> u32
{
    return (((u32(11892) >> ((((((((bitcast<u32>((y3_0))) >> (u32(29)))) & (u32(4)))) | ((((((((((bitcast<u32>((y2_0))) >> (u32(30)))) & (u32(2)))) | ((((((bitcast<u32>((y1_0))) >> (u32(31)))) & (u32(4294967293))))))) & (u32(4294967291)))))))))) & (u32(257)));
}

fn _hb_gpu_solve_horiz_poly_0( a_2 : vec2<f32>,  b_2 : vec2<f32>,  p1_0 : vec2<f32>) -> vec2<f32>
{
    var _S13 : f32 = a_2.y;
    var ra_0 : f32 = 1.0f / _S13;
    var _S14 : f32 = b_2.y;
    var rb_0 : f32 = 0.5f / _S14;
    var _S15 : f32 = p1_0.y;
    var d_0 : f32 = sqrt(max(_S14 * _S14 - _S13 * _S15, 0.0f));
    var _S16 : f32 = (_S14 - d_0) * ra_0;
    var _S17 : f32 = (_S14 + d_0) * ra_0;
    var t1_0 : f32;
    var t2_0 : f32;
    if(_S13 == 0.0f)
    {
        var t2_1 : f32 = _S15 * rb_0;
        t1_0 = t2_1;
        t2_0 = t2_1;
    }
    else
    {
        t1_0 = _S16;
        t2_0 = _S17;
    }
    var _S18 : f32 = a_2.x;
    var _S19 : f32 = b_2.x * 2.0f;
    var _S20 : f32 = p1_0.x;
    return vec2<f32>((_S18 * t1_0 - _S19) * t1_0 + _S20, (_S18 * t2_0 - _S19) * t2_0 + _S20);
}

fn _hb_gpu_solve_vert_poly_0( a_3 : vec2<f32>,  b_3 : vec2<f32>,  p1_1 : vec2<f32>) -> vec2<f32>
{
    var _S21 : f32 = a_3.x;
    var ra_1 : f32 = 1.0f / _S21;
    var _S22 : f32 = b_3.x;
    var rb_1 : f32 = 0.5f / _S22;
    var _S23 : f32 = p1_1.x;
    var d_1 : f32 = sqrt(max(_S22 * _S22 - _S21 * _S23, 0.0f));
    var _S24 : f32 = (_S22 - d_1) * ra_1;
    var _S25 : f32 = (_S22 + d_1) * ra_1;
    var t1_1 : f32;
    var t2_2 : f32;
    if(_S21 == 0.0f)
    {
        var t2_3 : f32 = _S23 * rb_1;
        t1_1 = t2_3;
        t2_2 = t2_3;
    }
    else
    {
        t1_1 = _S24;
        t2_2 = _S25;
    }
    var _S26 : f32 = a_3.y;
    var _S27 : f32 = b_3.y * 2.0f;
    var _S28 : f32 = p1_1.y;
    return vec2<f32>((_S26 * t1_1 - _S27) * t1_1 + _S28, (_S26 * t2_2 - _S27) * t2_2 + _S28);
}

fn _hb_gpu_calc_coverage_0( xcov_0 : f32,  ycov_0 : f32,  xwgt_0 : f32,  ywgt_0 : f32) -> f32
{
    return clamp(max(abs(xcov_0 * xwgt_0 + ycov_0 * ywgt_0) / max(xwgt_0 + ywgt_0, 0.0000152587890625f), min(abs(xcov_0), abs(ycov_0))), 0.0f, 1.0f);
}

fn _hb_gpu_slug_single_0( renderCoord_1 : vec2<f32>,  pixelsPerEm_0 : vec2<f32>,  glyphLoc_2 : u32) -> f32
{
    var ywgt_1 : f32;
    var ycov_1 : f32;
    var ywgt_2 : f32;
    var ycov_2 : f32;
    var cov_0 : vec2<f32>;
    var gi_1 : _hb_gpu_glyph_info_0 = _hb_gpu_decode_glyph_0(renderCoord_1, glyphLoc_2);
    var hbandData_0 : vec4<i32> = hb_gpu_fetch_0(gi_1.bandBase_0 + gi_1.bandIndex_0.y);
    var _S29 : i32 = hbandData_0.x;
    var hLeftRay_0 : bool = (renderCoord_1.x) < (f32(hbandData_0.w) * 0.25f);
    var ci_0 : i32;
    if(hLeftRay_0)
    {
        ci_0 = hbandData_0.z;
    }
    else
    {
        ci_0 = hbandData_0.y;
    }
    var _S30 : i32 = ci_0 + i32(32768);
    var xwgt_1 : f32 = 0.0f;
    ci_0 = i32(0);
    var xcov_1 : f32 = 0.0f;
    for(;;)
    {
        if(ci_0 < _S29)
        {
        }
        else
        {
            break;
        }
        var _S31 : i32 = gi_1.glyphLoc_0 + (hb_gpu_fetch_0(gi_1.glyphLoc_0 + _S30 + ci_0).x + i32(32768));
        var q12_0 : vec4<f32> = vec4<f32>(hb_gpu_fetch_0(_S31)) * vec4<f32>(0.25f);
        var q3_0 : vec2<f32> = vec2<f32>(hb_gpu_fetch_0(_S31 + i32(1)).xy) * vec2<f32>(0.25f);
        var p12_0 : vec4<f32> = q12_0 - vec4<f32>(renderCoord_1, renderCoord_1);
        var p3_0 : vec2<f32> = q3_0 - renderCoord_1;
        if(hLeftRay_0)
        {
            if((min(min(p12_0.x, p12_0.z), p3_0.x) * pixelsPerEm_0.x) > 0.5f)
            {
                break;
            }
        }
        else
        {
            if((max(max(p12_0.x, p12_0.z), p3_0.x) * pixelsPerEm_0.x) < -0.5f)
            {
                break;
            }
        }
        var code_0 : u32 = _hb_gpu_calc_root_code_0(p12_0.y, p12_0.w, p3_0.y);
        if(code_0 != u32(0))
        {
            var _S32 : vec2<f32> = q12_0.xy;
            var _S33 : vec2<f32> = q12_0.zw;
            var r_0 : vec2<f32> = _hb_gpu_solve_horiz_poly_0(_S32 - _S33 * vec2<f32>(2.0f) + q3_0, _S32 - _S33, p12_0.xy) * vec2<f32>(pixelsPerEm_0.x);
            if(hLeftRay_0)
            {
                cov_0 = clamp(vec2<f32>(0.5f) - r_0, vec2<f32>(0.0f), vec2<f32>(1.0f));
            }
            else
            {
                cov_0 = clamp(r_0 + vec2<f32>(0.5f), vec2<f32>(0.0f), vec2<f32>(1.0f));
            }
            if(((code_0 & (u32(1)))) != u32(0))
            {
                var xcov_2 : f32 = xcov_1 + cov_0.x;
                ywgt_1 = max(xwgt_1, clamp(1.0f - abs(r_0.x) * 2.0f, 0.0f, 1.0f));
                ycov_1 = xcov_2;
            }
            else
            {
                ywgt_1 = xwgt_1;
                ycov_1 = xcov_1;
            }
            if(code_0 > u32(1))
            {
                var xcov_3 : f32 = ycov_1 - cov_0.y;
                ywgt_2 = max(ywgt_1, clamp(1.0f - abs(r_0.y) * 2.0f, 0.0f, 1.0f));
                ycov_2 = xcov_3;
            }
            else
            {
                ywgt_2 = ywgt_1;
                ycov_2 = ycov_1;
            }
            xwgt_1 = ywgt_2;
            xcov_1 = ycov_2;
        }
        ci_0 = ci_0 + i32(1);
    }
    if(hLeftRay_0)
    {
        xcov_1 = - xcov_1;
    }
    var vbandData_0 : vec4<i32> = hb_gpu_fetch_0(gi_1.bandBase_0 + gi_1.numHBands_0 + gi_1.bandIndex_0.x);
    var _S34 : i32 = vbandData_0.x;
    var vLeftRay_0 : bool = (renderCoord_1.y) < (f32(vbandData_0.w) * 0.25f);
    if(vLeftRay_0)
    {
        ci_0 = vbandData_0.z;
    }
    else
    {
        ci_0 = vbandData_0.y;
    }
    var _S35 : i32 = ci_0 + i32(32768);
    ywgt_1 = 0.0f;
    ci_0 = i32(0);
    ycov_1 = 0.0f;
    for(;;)
    {
        if(ci_0 < _S34)
        {
        }
        else
        {
            break;
        }
        var _S36 : i32 = gi_1.glyphLoc_0 + (hb_gpu_fetch_0(gi_1.glyphLoc_0 + _S35 + ci_0).x + i32(32768));
        var q12_1 : vec4<f32> = vec4<f32>(hb_gpu_fetch_0(_S36)) * vec4<f32>(0.25f);
        var q3_1 : vec2<f32> = vec2<f32>(hb_gpu_fetch_0(_S36 + i32(1)).xy) * vec2<f32>(0.25f);
        var p12_1 : vec4<f32> = q12_1 - vec4<f32>(renderCoord_1, renderCoord_1);
        var p3_1 : vec2<f32> = q3_1 - renderCoord_1;
        if(vLeftRay_0)
        {
            if((min(min(p12_1.y, p12_1.w), p3_1.y) * pixelsPerEm_0.y) > 0.5f)
            {
                break;
            }
        }
        else
        {
            if((max(max(p12_1.y, p12_1.w), p3_1.y) * pixelsPerEm_0.y) < -0.5f)
            {
                break;
            }
        }
        var code_1 : u32 = _hb_gpu_calc_root_code_0(p12_1.x, p12_1.z, p3_1.x);
        if(code_1 != u32(0))
        {
            var _S37 : vec2<f32> = q12_1.xy;
            var _S38 : vec2<f32> = q12_1.zw;
            var r_1 : vec2<f32> = _hb_gpu_solve_vert_poly_0(_S37 - _S38 * vec2<f32>(2.0f) + q3_1, _S37 - _S38, p12_1.xy) * vec2<f32>(pixelsPerEm_0.y);
            if(vLeftRay_0)
            {
                cov_0 = clamp(vec2<f32>(0.5f) - r_1, vec2<f32>(0.0f), vec2<f32>(1.0f));
            }
            else
            {
                cov_0 = clamp(r_1 + vec2<f32>(0.5f), vec2<f32>(0.0f), vec2<f32>(1.0f));
            }
            if(((code_1 & (u32(1)))) != u32(0))
            {
                var ycov_3 : f32 = ycov_1 - cov_0.x;
                ywgt_2 = max(ywgt_1, clamp(1.0f - abs(r_1.x) * 2.0f, 0.0f, 1.0f));
                ycov_2 = ycov_3;
            }
            else
            {
                ywgt_2 = ywgt_1;
                ycov_2 = ycov_1;
            }
            var ywgt_3 : f32;
            var ycov_4 : f32;
            if(code_1 > u32(1))
            {
                var ycov_5 : f32 = ycov_2 + cov_0.y;
                ywgt_3 = max(ywgt_2, clamp(1.0f - abs(r_1.y) * 2.0f, 0.0f, 1.0f));
                ycov_4 = ycov_5;
            }
            else
            {
                ywgt_3 = ywgt_2;
                ycov_4 = ycov_2;
            }
            ywgt_1 = ywgt_3;
            ycov_1 = ycov_4;
        }
        ci_0 = ci_0 + i32(1);
    }
    if(vLeftRay_0)
    {
        ycov_1 = - ycov_1;
    }
    return _hb_gpu_calc_coverage_0(xcov_1, ycov_1, xwgt_1, ywgt_1);
}

fn _hb_gpu_slug_0( renderCoord_2 : vec2<f32>,  pixelsPerEm_1 : vec2<f32>,  glyphLoc_3 : u32) -> f32
{
    return _hb_gpu_slug_single_0(renderCoord_2, pixelsPerEm_1, glyphLoc_3);
}

fn _hb_gpu_slug_clipped_0( renderCoord_3 : vec2<f32>,  pixelsPerEm_2 : vec2<f32>,  glyphLoc_4 : u32) -> f32
{
    var ext_1 : vec4<f32> = vec4<f32>(hb_gpu_fetch_0(i32(glyphLoc_4))) * vec4<f32>(0.25f);
    var margin_0 : vec2<f32> = vec2<f32>(2.0f) / pixelsPerEm_2;
    var _S39 : bool;
    if((any((lessThan_0(renderCoord_3, ext_1.xy - margin_0)))))
    {
        _S39 = true;
    }
    else
    {
        _S39 = (any((greaterThan_0(renderCoord_3, ext_1.zw + margin_0))));
    }
    if(_S39)
    {
        return 0.0f;
    }
    return _hb_gpu_slug_0(renderCoord_3, pixelsPerEm_2, glyphLoc_4);
}

fn _hb_gpu_layer_coverage_0( renderCoord_4 : vec2<f32>,  pixelsPerEm_3 : vec2<f32>,  base_0 : i32,  flags_0 : i32,  clip1_payload_0 : i32,  clip2_payload_0 : i32,  clip3_payload_0 : i32) -> f32
{
    var cov_1 : f32 = _hb_gpu_slug_clipped_0(renderCoord_4, pixelsPerEm_3, u32(base_0 + clip1_payload_0));
    var cov_2 : f32;
    if(((flags_0 & (i32(256)))) != i32(0))
    {
        var cov_3 : f32 = cov_1 * _hb_gpu_slug_clipped_0(renderCoord_4, pixelsPerEm_3, u32(base_0 + clip2_payload_0));
        if(((flags_0 & (i32(512)))) != i32(0))
        {
            cov_2 = cov_3 * _hb_gpu_slug_clipped_0(renderCoord_4, pixelsPerEm_3, u32(base_0 + clip3_payload_0));
        }
        else
        {
            cov_2 = cov_3;
        }
    }
    else
    {
        cov_2 = cov_1;
    }
    return cov_2;
}

fn _hb_gpu_apply_minv_0( m_0 : vec4<i32>,  v_0 : vec2<f32>) -> vec2<f32>
{
    var mf_0 : vec4<f32> = vec4<f32>(m_0) * vec4<f32>(0.0009765625f);
    var _S40 : f32 = v_0.x;
    var _S41 : f32 = v_0.y;
    return vec2<f32>(mf_0.x * _S40 + mf_0.y * _S41, mf_0.z * _S40 + mf_0.w * _S41);
}

fn _hb_gpu_extend_t_0( t_0 : f32,  extend_0 : i32) -> f32
{
    if(extend_0 == i32(1))
    {
        return t_0 - floor(t_0);
    }
    else
    {
        if(extend_0 == i32(2))
        {
            var u_0 : f32 = t_0 - 2.0f * floor(t_0 * 0.5f);
            var _S42 : f32;
            if(u_0 > 1.0f)
            {
                _S42 = 2.0f - u_0;
            }
            else
            {
                _S42 = u_0;
            }
            return _S42;
        }
    }
    return clamp(t_0, 0.0f, 1.0f);
}

fn _hb_gpu_stop_color_0( stops_base_0 : i32,  i_0 : i32,  foreground_0 : vec4<f32>,  offset_2 : ptr<function, f32>) -> vec4<f32>
{
    var _S43 : i32 = stops_base_0 + i_0 * i32(2);
    var a_4 : vec4<i32> = hb_gpu_fetch_0(_S43);
    (*offset_2) = f32(a_4.x) / 32767.0f;
    var b_4 : vec4<i32> = hb_gpu_fetch_0(_S43 + i32(1));
    if((((a_4.y) & (i32(1)))) != i32(0))
    {
        return vec4<f32>(foreground_0.xyz, foreground_0.w * (f32(b_4.w) / 32767.0f));
    }
    return vec4<f32>(b_4) / vec4<f32>(32767.0f);
}

fn _hb_gpu_eval_stops_0( stops_base_1 : i32,  stop_count_0 : i32,  t_1 : f32,  foreground_1 : vec4<f32>) -> vec4<f32>
{
    var off_prev_0 : f32;
    var col_prev_0 : vec4<f32> = _hb_gpu_stop_color_0(stops_base_1, i32(0), foreground_1, &(off_prev_0));
    if(t_1 <= off_prev_0)
    {
        return col_prev_0;
    }
    var col_prev_1 : vec4<f32> = col_prev_0;
    var i_1 : i32 = i32(1);
    for(;;)
    {
        if(i_1 < stop_count_0)
        {
        }
        else
        {
            break;
        }
        var off_0 : f32;
        var col_0 : vec4<f32> = _hb_gpu_stop_color_0(stops_base_1, i_1, foreground_1, &(off_0));
        if(t_1 <= off_0)
        {
            var span_0 : f32 = off_0 - off_prev_0;
            var f_0 : f32;
            if(span_0 > 9.99999997475242708e-07f)
            {
                f_0 = (t_1 - off_prev_0) / span_0;
            }
            else
            {
                f_0 = 0.0f;
            }
            var _S44 : f32 = col_prev_1.w;
            var _S45 : f32 = col_0.w;
            var pm_0 : vec4<f32> = mix(vec4<f32>(col_prev_1.xyz * vec3<f32>(_S44), _S44), vec4<f32>(col_0.xyz * vec3<f32>(_S45), _S45), vec4<f32>(f_0));
            var _S46 : f32 = pm_0.w;
            if(_S46 > 9.99999997475242708e-07f)
            {
                col_prev_1 = vec4<f32>(pm_0.xyz / vec3<f32>(_S46), _S46);
            }
            else
            {
                col_prev_1 = vec4<f32>(0.0f);
            }
            return col_prev_1;
        }
        off_prev_0 = off_0;
        var _S47 : i32 = i_1 + i32(1);
        col_prev_1 = col_0;
        i_1 = _S47;
    }
    return col_prev_1;
}

fn _hb_gpu_sample_linear_0( renderCoord_5 : vec2<f32>,  grad_base_0 : i32,  stop_count_1 : i32,  extend_1 : i32,  foreground_2 : vec4<f32>) -> vec4<f32>
{
    var t0_0 : vec4<i32> = hb_gpu_fetch_0(grad_base_0);
    var m_1 : vec4<i32> = hb_gpu_fetch_0(grad_base_0 + i32(1));
    var p0_r_0 : vec2<f32> = vec2<f32>(f32(t0_0.x), f32(t0_0.y));
    var d_2 : vec2<f32> = vec2<f32>(f32(t0_0.z), f32(t0_0.w));
    var denom_0 : f32 = dot(d_2, d_2);
    if(denom_0 < 9.99999997475242708e-07f)
    {
        return vec4<f32>(0.0f);
    }
    return _hb_gpu_eval_stops_0(grad_base_0 + i32(2), stop_count_1, _hb_gpu_extend_t_0(dot(_hb_gpu_apply_minv_0(m_1, renderCoord_5 - p0_r_0), d_2) / denom_0, extend_1), foreground_2);
}

fn _hb_gpu_sample_radial_0( renderCoord_6 : vec2<f32>,  grad_base_1 : i32,  stop_count_2 : i32,  extend_2 : i32,  foreground_3 : vec4<f32>) -> vec4<f32>
{
    var t0_1 : vec4<i32> = hb_gpu_fetch_0(grad_base_1);
    var t1_2 : vec4<i32> = hb_gpu_fetch_0(grad_base_1 + i32(1));
    var cd_0 : vec2<f32> = vec2<f32>(f32(t0_1.z), f32(t0_1.w));
    var r0_0 : f32 = f32(t1_2.x);
    var dr_0 : f32 = f32(t1_2.y) - r0_0;
    var p_0 : vec2<f32> = _hb_gpu_apply_minv_0(hb_gpu_fetch_0(grad_base_1 + i32(2)), renderCoord_6 - vec2<f32>(f32(t0_1.x), f32(t0_1.y)));
    var A_0 : f32 = dot(cd_0, cd_0) - dr_0 * dr_0;
    var B_0 : f32 = -2.0f * (dot(p_0, cd_0) + r0_0 * dr_0);
    var C_0 : f32 = dot(p_0, p_0) - r0_0 * r0_0;
    var t_2 : f32;
    if((abs(A_0)) > 9.99999997475242708e-07f)
    {
        var disc_0 : f32 = B_0 * B_0 - 4.0f * A_0 * C_0;
        if(disc_0 < 0.0f)
        {
            return vec4<f32>(0.0f);
        }
        var sq_0 : f32 = sqrt(disc_0);
        var _S48 : f32 = - B_0;
        var _S49 : f32 = 2.0f * A_0;
        var t1_3 : f32 = (_S48 + sq_0) / _S49;
        var t2_4 : f32 = (_S48 - sq_0) / _S49;
        if((r0_0 + t1_3 * dr_0) >= 0.0f)
        {
            t_2 = t1_3;
        }
        else
        {
            t_2 = t2_4;
        }
    }
    else
    {
        if((abs(B_0)) < 9.99999997475242708e-07f)
        {
            return vec4<f32>(0.0f);
        }
        t_2 = - C_0 / B_0;
    }
    return _hb_gpu_eval_stops_0(grad_base_1 + i32(3), stop_count_2, _hb_gpu_extend_t_0(t_2, extend_2), foreground_3);
}

fn atan_0( y_0 : f32,  x_3 : f32) -> f32
{
    return atan2(y_0, x_3);
}

fn _hb_gpu_sample_sweep_0( renderCoord_7 : vec2<f32>,  grad_base_2 : i32,  stop_count_3 : i32,  extend_3 : i32,  foreground_4 : vec4<f32>) -> vec4<f32>
{
    var t0_2 : vec4<i32> = hb_gpu_fetch_0(grad_base_2);
    var m_2 : vec4<i32> = hb_gpu_fetch_0(grad_base_2 + i32(1));
    var c_r_0 : vec2<f32> = vec2<f32>(f32(t0_2.x), f32(t0_2.y));
    var a0_0 : f32 = f32(t0_2.z) / 16384.0f;
    var span_1 : f32 = f32(t0_2.w) / 16384.0f - a0_0;
    if((abs(span_1)) < 9.99999997475242708e-07f)
    {
        return vec4<f32>(0.0f);
    }
    var p_1 : vec2<f32> = _hb_gpu_apply_minv_0(m_2, renderCoord_7 - c_r_0);
    var ang_0 : f32 = atan_0(p_1.y, p_1.x) / 3.14159274101257324f;
    var ang_1 : f32;
    if(ang_0 < 0.0f)
    {
        ang_1 = ang_0 + 2.0f;
    }
    else
    {
        ang_1 = ang_0;
    }
    return _hb_gpu_eval_stops_0(grad_base_2 + i32(2), stop_count_3, _hb_gpu_extend_t_0((ang_1 - a0_0) / span_1, extend_3), foreground_4);
}

fn _hb_gpu_composite_0( src_0 : vec4<f32>,  dst_0 : vec4<f32>,  mode_0 : i32) -> vec4<f32>
{
    var _S50 : f32 = src_0.w;
    var _S51 : f32 = 1.0f - _S50;
    var _S52 : vec4<f32> = dst_0 * vec4<f32>(_S51);
    var r_2 : vec4<f32> = src_0 + _S52;
    var _S53 : bool;
    if(mode_0 == i32(14))
    {
        _S53 = true;
    }
    else
    {
        _S53 = mode_0 == i32(18);
    }
    if(_S53)
    {
        _S53 = true;
    }
    else
    {
        _S53 = mode_0 == i32(19);
    }
    var _S54 : i32;
    if(_S53)
    {
        _S54 = i32(23);
    }
    else
    {
        if(mode_0 == i32(17))
        {
            _S53 = true;
        }
        else
        {
            _S53 = mode_0 == i32(20);
        }
        if(_S53)
        {
            _S54 = i32(13);
        }
        else
        {
            _S54 = mode_0;
        }
    }
    if(_S54 == i32(0))
    {
        r_2 = vec4<f32>(0.0f);
    }
    else
    {
        if(_S54 == i32(1))
        {
            r_2 = src_0;
        }
        else
        {
            if(_S54 == i32(2))
            {
                r_2 = dst_0;
            }
            else
            {
                if(_S54 == i32(4))
                {
                    r_2 = dst_0 + src_0 * vec4<f32>((1.0f - dst_0.w));
                }
                else
                {
                    if(_S54 == i32(5))
                    {
                        r_2 = src_0 * vec4<f32>(dst_0.w);
                    }
                    else
                    {
                        if(_S54 == i32(6))
                        {
                            r_2 = dst_0 * vec4<f32>(_S50);
                        }
                        else
                        {
                            if(_S54 == i32(7))
                            {
                                r_2 = src_0 * vec4<f32>((1.0f - dst_0.w));
                            }
                            else
                            {
                                if(_S54 == i32(8))
                                {
                                    r_2 = _S52;
                                }
                                else
                                {
                                    if(_S54 == i32(9))
                                    {
                                        r_2 = src_0 * vec4<f32>(dst_0.w) + _S52;
                                    }
                                    else
                                    {
                                        if(_S54 == i32(10))
                                        {
                                            r_2 = dst_0 * vec4<f32>(_S50) + src_0 * vec4<f32>((1.0f - dst_0.w));
                                        }
                                        else
                                        {
                                            if(_S54 == i32(11))
                                            {
                                                r_2 = src_0 * vec4<f32>((1.0f - dst_0.w)) + _S52;
                                            }
                                            else
                                            {
                                                if(_S54 == i32(12))
                                                {
                                                    r_2 = min(src_0 + dst_0, vec4<f32>(1.0f));
                                                }
                                                else
                                                {
                                                    if(_S54 == i32(13))
                                                    {
                                                        var _S55 : vec3<f32> = src_0.xyz;
                                                        var _S56 : vec3<f32> = dst_0.xyz;
                                                        var _S57 : vec3<f32> = _S55 + _S56 - _S55 * _S56;
                                                        r_2.x = _S57.x;
                                                        r_2.y = _S57.y;
                                                        r_2.z = _S57.z;
                                                        var _S58 : f32 = dst_0.w;
                                                        r_2[i32(3)] = _S50 + _S58 - _S50 * _S58;
                                                    }
                                                    else
                                                    {
                                                        if(_S54 == i32(15))
                                                        {
                                                            var _S59 : vec3<f32> = src_0.xyz;
                                                            var _S60 : f32 = dst_0.w;
                                                            var _S61 : vec3<f32> = dst_0.xyz;
                                                            var _S62 : vec3<f32> = min(_S59 * vec3<f32>(_S60), _S61 * vec3<f32>(_S50)) + _S59 * vec3<f32>((1.0f - _S60)) + _S61 * vec3<f32>(_S51);
                                                            r_2.x = _S62.x;
                                                            r_2.y = _S62.y;
                                                            r_2.z = _S62.z;
                                                            r_2[i32(3)] = _S50 + _S60 - _S50 * _S60;
                                                        }
                                                        else
                                                        {
                                                            if(_S54 == i32(16))
                                                            {
                                                                var _S63 : vec3<f32> = src_0.xyz;
                                                                var _S64 : f32 = dst_0.w;
                                                                var _S65 : vec3<f32> = dst_0.xyz;
                                                                var _S66 : vec3<f32> = max(_S63 * vec3<f32>(_S64), _S65 * vec3<f32>(_S50)) + _S63 * vec3<f32>((1.0f - _S64)) + _S65 * vec3<f32>(_S51);
                                                                r_2.x = _S66.x;
                                                                r_2.y = _S66.y;
                                                                r_2.z = _S66.z;
                                                                r_2[i32(3)] = _S50 + _S64 - _S50 * _S64;
                                                            }
                                                            else
                                                            {
                                                                if(_S54 == i32(23))
                                                                {
                                                                    var _S67 : vec3<f32> = src_0.xyz;
                                                                    var _S68 : f32 = dst_0.w;
                                                                    var _S69 : vec3<f32> = dst_0.xyz;
                                                                    var _S70 : vec3<f32> = _S67 * vec3<f32>((1.0f - _S68)) + _S69 * vec3<f32>(_S51) + _S67 * _S69;
                                                                    r_2.x = _S70.x;
                                                                    r_2.y = _S70.y;
                                                                    r_2.z = _S70.z;
                                                                    r_2[i32(3)] = _S50 + _S68 - _S50 * _S68;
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
                    }
                }
            }
        }
    }
    return r_2;
}

fn hb_gpu_paint_0( renderCoord_8 : vec2<f32>,  glyphLoc_5 : u32,  foreground_5 : vec4<f32>,  coverage_0 : ptr<function, f32>) -> vec4<f32>
{
    var _S71 : vec2<f32> = vec2<f32>(1.0f) / (abs(dpdx(renderCoord_8)) + abs(dpdy(renderCoord_8)));
    var base_1 : i32 = i32(glyphLoc_5);
    var _S72 : i32 = hb_gpu_fetch_0(base_1).x;
    var _S73 : i32 = base_1 + hb_gpu_fetch_0(base_1 + i32(2)).x;
    var _S74 : vec4<f32> = vec4<f32>(0.0f);
    var group_stack_0 : array<vec4<f32>, i32(4)>;
    (*coverage_0) = 0.0f;
    var acc_0 : vec4<f32> = _S74;
    var i_2 : i32 = i32(0);
    var cursor_0 : i32 = _S73;
    var sp_0 : i32 = i32(0);
    for(;;)
    {
        if(i_2 < _S72)
        {
        }
        else
        {
            break;
        }
        var op_0 : vec4<i32> = hb_gpu_fetch_0(cursor_0);
        var op_type_0 : i32 = op_0.x;
        var aux_0 : i32 = op_0.y;
        var payload_0 : i32 = ((((op_0.z) << (u32(16)))) | ((((op_0.w) & (i32(65535))))));
        var acc_1 : vec4<f32>;
        var cursor_1 : i32;
        var sp_1 : i32;
        if(op_type_0 == i32(0))
        {
            var op2_0 : vec4<i32> = hb_gpu_fetch_0(cursor_0 + i32(1));
            var clip2_payload_1 : i32 = ((((op2_0.x) << (u32(16)))) | ((((op2_0.y) & (i32(65535))))));
            var clip3_payload_1 : i32 = ((((op2_0.z) << (u32(16)))) | ((((op2_0.w) & (i32(65535))))));
            var ct_0 : vec4<i32> = hb_gpu_fetch_0(cursor_0 + i32(2));
            if(((aux_0 & (i32(1)))) != i32(0))
            {
                acc_1 = vec4<f32>(foreground_5.xyz, foreground_5.w * (f32(ct_0.w) / 32767.0f));
            }
            else
            {
                acc_1 = vec4<f32>(ct_0) / vec4<f32>(32767.0f);
            }
            var cov_4 : f32 = _hb_gpu_layer_coverage_0(renderCoord_8, _S71, base_1, aux_0, payload_0, clip2_payload_1, clip3_payload_1);
            (*coverage_0) = max((*coverage_0), cov_4);
            var _S75 : f32 = acc_1.w;
            var src_1 : vec4<f32> = vec4<f32>(acc_1.xyz * vec3<f32>(_S75), _S75) * vec4<f32>(cov_4);
            var cursor_2 : i32 = cursor_0 + i32(3);
            acc_1 = src_1 + acc_0 * vec4<f32>((1.0f - src_1.w));
            cursor_1 = cursor_2;
            sp_1 = sp_0;
        }
        else
        {
            if(op_type_0 == i32(1))
            {
                var op2_1 : vec4<i32> = hb_gpu_fetch_0(cursor_0 + i32(1));
                var clip2_payload_2 : i32 = ((((op2_1.x) << (u32(16)))) | ((((op2_1.y) & (i32(65535))))));
                var clip3_payload_2 : i32 = ((((op2_1.z) << (u32(16)))) | ((((op2_1.w) & (i32(65535))))));
                var op3_0 : vec4<i32> = hb_gpu_fetch_0(cursor_0 + i32(2));
                var grad_payload_0 : i32 = ((((op3_0.x) << (u32(16)))) | ((((op3_0.y) & (i32(65535))))));
                var extend_4 : i32 = op3_0.z;
                var stop_count_4 : i32 = op3_0.w;
                var subtype_0 : i32 = (aux_0 & (i32(255)));
                if(subtype_0 == i32(0))
                {
                    acc_1 = _hb_gpu_sample_linear_0(renderCoord_8, base_1 + grad_payload_0, stop_count_4, extend_4, foreground_5);
                }
                else
                {
                    if(subtype_0 == i32(1))
                    {
                        acc_1 = _hb_gpu_sample_radial_0(renderCoord_8, base_1 + grad_payload_0, stop_count_4, extend_4, foreground_5);
                    }
                    else
                    {
                        if(subtype_0 == i32(2))
                        {
                            acc_1 = _hb_gpu_sample_sweep_0(renderCoord_8, base_1 + grad_payload_0, stop_count_4, extend_4, foreground_5);
                        }
                        else
                        {
                            acc_1 = _S74;
                        }
                    }
                }
                var cov_5 : f32 = _hb_gpu_layer_coverage_0(renderCoord_8, _S71, base_1, aux_0, payload_0, clip2_payload_2, clip3_payload_2);
                (*coverage_0) = max((*coverage_0), cov_5);
                var _S76 : f32 = acc_1.w;
                var src_2 : vec4<f32> = vec4<f32>(acc_1.xyz * vec3<f32>(_S76), _S76) * vec4<f32>(cov_5);
                var cursor_3 : i32 = cursor_0 + i32(3);
                acc_1 = src_2 + acc_0 * vec4<f32>((1.0f - src_2.w));
                cursor_1 = cursor_3;
                sp_1 = sp_0;
            }
            else
            {
                if(op_type_0 == i32(2))
                {
                    if(sp_0 < i32(4))
                    {
                        group_stack_0[sp_0] = acc_0;
                        cursor_1 = sp_0 + i32(1);
                    }
                    else
                    {
                        cursor_1 = sp_0;
                    }
                    var cursor_4 : i32 = cursor_0 + i32(1);
                    var _S77 : i32 = cursor_1;
                    acc_1 = _S74;
                    cursor_1 = cursor_4;
                    sp_1 = _S77;
                }
                else
                {
                    var _S78 : i32 = i32(0);
                    if(op_type_0 == i32(3))
                    {
                        if(sp_0 > i32(0))
                        {
                            var sp_2 : i32 = sp_0 - i32(1);
                            acc_1 = _hb_gpu_composite_0(acc_0, group_stack_0[sp_2], aux_0);
                            cursor_1 = sp_2;
                        }
                        else
                        {
                            acc_1 = acc_0;
                            cursor_1 = sp_0;
                        }
                        _S78 = cursor_0 + i32(1);
                    }
                    else
                    {
                        break;
                    }
                    var _S79 : i32 = cursor_1;
                    cursor_1 = _S78;
                    sp_1 = _S79;
                }
            }
        }
        var _S80 : i32 = i_2 + i32(1);
        acc_0 = acc_1;
        i_2 = _S80;
        cursor_0 = cursor_1;
        sp_0 = sp_1;
    }
    return acc_0;
}

fn gooNormalizeRadii_0( size_0 : vec2<f32>,  source_0 : vec4<f32>) -> vec4<f32>
{
    if((all((source_0 <= vec4<f32>(0.0f)))))
    {
        return vec4<f32>(0.0f);
    }
    var result_0 : vec4<f32> = max(source_0, vec4<f32>(0.0f));
    var _S81 : f32 = result_0.x;
    var _S82 : f32 = result_0.y;
    var sum_0 : f32 = _S81 + _S82;
    var _S83 : f32 = size_0.x;
    var _S84 : bool;
    if(sum_0 > _S83)
    {
        _S84 = sum_0 > 0.0f;
    }
    else
    {
        _S84 = false;
    }
    var scale_1 : f32;
    if(_S84)
    {
        scale_1 = min(1.0f, _S83 / sum_0);
    }
    else
    {
        scale_1 = 1.0f;
    }
    var _S85 : f32 = result_0.w;
    var _S86 : f32 = result_0.z;
    var sum_1 : f32 = _S85 + _S86;
    if(sum_1 > _S83)
    {
        _S84 = sum_1 > 0.0f;
    }
    else
    {
        _S84 = false;
    }
    if(_S84)
    {
        scale_1 = min(scale_1, _S83 / sum_1);
    }
    var sum_2 : f32 = _S81 + _S85;
    var _S87 : f32 = size_0.y;
    if(sum_2 > _S87)
    {
        _S84 = sum_2 > 0.0f;
    }
    else
    {
        _S84 = false;
    }
    if(_S84)
    {
        scale_1 = min(scale_1, _S87 / sum_2);
    }
    var sum_3 : f32 = _S82 + _S86;
    if(sum_3 > _S87)
    {
        _S84 = sum_3 > 0.0f;
    }
    else
    {
        _S84 = false;
    }
    if(_S84)
    {
        scale_1 = min(scale_1, _S87 / sum_3);
    }
    return result_0 * vec4<f32>(scale_1);
}

fn gooTransformedEdgeCoverage_0( point_0 : vec2<f32>,  size_1 : vec2<f32>,  cornerRadii_0 : vec4<f32>,  pointDx_0 : vec2<f32>,  pointDy_0 : vec2<f32>) -> f32
{
    var _S88 : vec2<f32> = size_1 * vec2<f32>(0.5f);
    var centered_0 : vec2<f32> = point_0 - _S88;
    var _S89 : bool = (centered_0.x) < 0.0f;
    var radius_0 : f32;
    if(_S89)
    {
        if((centered_0.y) < 0.0f)
        {
            radius_0 = cornerRadii_0.x;
        }
        else
        {
            radius_0 = cornerRadii_0.w;
        }
    }
    else
    {
        if((centered_0.y) < 0.0f)
        {
            radius_0 = cornerRadii_0.y;
        }
        else
        {
            radius_0 = cornerRadii_0.z;
        }
    }
    var q_0 : vec2<f32> = abs(centered_0) - _S88 + vec2<f32>(radius_0);
    var normal_0 : vec2<f32> = max(q_0, vec2<f32>(0.0f));
    var normal_1 : vec2<f32>;
    if((dot(normal_0, normal_0)) > 0.0f)
    {
        normal_1 = normalize(normal_0);
    }
    else
    {
        if((q_0.x) > (q_0.y))
        {
            normal_1 = vec2<f32>(1.0f, 0.0f);
        }
        else
        {
            normal_1 = vec2<f32>(0.0f, 1.0f);
        }
    }
    var _S90 : f32;
    if(_S89)
    {
        _S90 = -1.0f;
    }
    else
    {
        _S90 = 1.0f;
    }
    var _S91 : f32;
    if((centered_0.y) < 0.0f)
    {
        _S91 = -1.0f;
    }
    else
    {
        _S91 = 1.0f;
    }
    var normal_2 : vec2<f32> = normal_1 * vec2<f32>(_S90, _S91);
    var gradient_0 : vec2<f32> = abs(vec2<f32>(dot(normal_2, pointDx_0), dot(normal_2, pointDy_0)));
    var width_0 : f32 = length(gradient_0);
    var distance_0 : f32 = radius_0 - length(normal_0) - min(max(q_0.x, q_0.y), 0.0f);
    if(width_0 < 0.00009999999747379f)
    {
        if(distance_0 >= 0.0f)
        {
            radius_0 = 1.0f;
        }
        else
        {
            radius_0 = 0.0f;
        }
        return radius_0;
    }
    var _S92 : f32 = gradient_0.x;
    var _S93 : f32 = gradient_0.y;
    var span_2 : vec2<f32> = vec2<f32>(max(_S92, _S93), max(min(_S92, _S93), 9.99999997475242708e-07f * width_0)) / vec2<f32>(width_0);
    var offset_3 : f32 = distance_0 / width_0;
    var _S94 : f32 = span_2.x;
    var _S95 : f32 = span_2.y;
    var _S96 : f32 = abs(offset_3);
    var _S97 : f32 = max((_S94 + _S95) * 0.5f - _S96, 0.0f);
    var tail_0 : f32 = _S97 * _S97 / (2.0f * _S94 * _S95);
    if(_S96 <= ((_S94 - _S95) * 0.5f))
    {
        radius_0 = 0.5f + offset_3 / _S94;
    }
    else
    {
        if(offset_3 > 0.0f)
        {
            radius_0 = 1.0f - tail_0;
        }
        else
        {
            radius_0 = tail_0;
        }
    }
    return radius_0;
}

fn gooCornerCut_0( offset_4 : vec2<f32>,  radius_1 : f32,  extent_0 : vec2<f32>) -> f32
{
    var _S98 : vec2<f32> = vec2<f32>(radius_1);
    var _S99 : vec2<f32> = offset_4 + _S98;
    var _S100 : vec2<f32> = vec2<f32>(0.0f);
    var low_0 : vec2<f32> = clamp(_S99 - extent_0, _S100, _S98);
    var high_0 : vec2<f32> = clamp(_S99 + extent_0, _S100, _S98);
    if((any((high_0 <= low_0))))
    {
        return 0.0f;
    }
    var _S101 : f32 = high_0.y;
    var _S102 : f32 = low_0.x;
    var _S103 : f32 = high_0.x;
    var first_0 : f32 = clamp(sqrt((radius_1 - _S101) * (radius_1 + _S101)), _S102, _S103);
    var _S104 : f32 = low_0.y;
    var second_0 : f32 = clamp(sqrt((radius_1 - _S104) * (radius_1 + _S104)), _S102, _S103);
    var firstHeight_0 : f32 = sqrt((radius_1 - first_0) * (radius_1 + first_0));
    var secondHeight_0 : f32 = sqrt((radius_1 - second_0) * (radius_1 + second_0));
    var _S105 : f32 = second_0 - first_0;
    var angle_0 : f32 = 2.0f * asin(min(length(vec2<f32>(_S105, firstHeight_0 - secondHeight_0)) / max(2.0f * radius_1, 9.99999997475242708e-07f), 1.0f));
    var angleSquared_0 : f32 = angle_0 * angle_0;
    var _S106 : f32 = _S101 - _S104;
    return (_S103 - _S102) * _S106 - (_S106 * (first_0 - _S102) + _S105 * ((firstHeight_0 + secondHeight_0) * 0.5f - _S104) + radius_1 * radius_1 * angle_0 * angleSquared_0 / 12.0f * (1.0f - angleSquared_0 / 20.0f + angleSquared_0 * angleSquared_0 / 840.0f));
}

fn gooRoundedRectCoverage_0( point_1 : vec2<f32>,  size_2 : vec2<f32>,  cornerRadii_1 : vec4<f32>,  pointDx_1 : vec2<f32>,  pointDy_1 : vec2<f32>) -> f32
{
    var _S107 : f32 = pointDx_1.y;
    var _S108 : f32 = pointDy_1.x;
    var _S109 : f32 = pointDx_1.x;
    var _S110 : f32 = pointDy_1.y;
    if((abs(_S107) + abs(_S108)) > (0.00009999999747379f * (abs(_S109) + abs(_S110))))
    {
        return gooTransformedEdgeCoverage_0(point_1, size_2, cornerRadii_1, pointDx_1, pointDy_1);
    }
    var _S111 : vec2<f32> = vec2<f32>(0.5f);
    var extent_1 : vec2<f32> = max(_S111 * vec2<f32>(length(vec2<f32>(_S109, _S108)), length(vec2<f32>(_S107, _S110))), vec2<f32>(0.00009999999747379f));
    var _S112 : f32 = cornerRadii_1.x;
    var _S113 : f32 = cornerRadii_1.y;
    var _S114 : f32 = cornerRadii_1.z;
    var _S115 : f32 = cornerRadii_1.w;
    var _S116 : f32 = max(max(_S112, _S113), max(_S114, _S115));
    var interiorMargin_0 : vec2<f32> = vec2<f32>(_S116) + extent_1;
    var _S117 : bool;
    if((all((point_1 >= interiorMargin_0))))
    {
        _S117 = (all((point_1 <= (size_2 - interiorMargin_0))));
    }
    else
    {
        _S117 = false;
    }
    if(_S117)
    {
        return 1.0f;
    }
    var _S118 : vec2<f32> = size_2 * _S111;
    var centered_1 : vec2<f32> = point_1 - _S118;
    var _S119 : vec2<f32> = vec2<f32>(2.0f) * extent_1;
    var overlap_0 : vec2<f32> = min(saturate(_S111 + (_S118 - abs(centered_1)) / _S119), size_2 / _S119);
    if(_S116 <= 0.0f)
    {
        return saturate(overlap_0.x * overlap_0.y);
    }
    var _S120 : f32 = centered_1.x;
    var _S121 : f32 = centered_1.y;
    var _S122 : array<vec2<f32>, i32(4)> = array<vec2<f32>, i32(4)>( (vec2<f32>(0) - centered_1) - _S118, vec2<f32>(_S120, - _S121) - _S118, centered_1 - _S118, vec2<f32>(- _S120, _S121) - _S118 );
    var _S123 : array<f32, i32(4)> = array<f32, i32(4)>( _S112, _S113, _S114, _S115 );
    var corner_0 : i32 = i32(0);
    var cut_0 : f32 = 0.0f;
    for(;;)
    {
        if(corner_0 < i32(4))
        {
        }
        else
        {
            break;
        }
        var _S124 : i32 = corner_0;
        if((_S123[corner_0]) > 0.0f)
        {
            cut_0 = cut_0 + gooCornerCut_0(_S122[corner_0], _S123[_S124], extent_1);
        }
        corner_0 = corner_0 + i32(1);
    }
    return saturate(overlap_0.x * overlap_0.y - cut_0 / (4.0f * extent_1.x * extent_1.y));
}

fn gooPathHBandBase_0() -> u32
{
    return u32(12);
}

fn gooSolveCoord_0( value_0 : vec2<f32>,  vertical_0 : bool) -> f32
{
    var _S125 : f32;
    if(vertical_0)
    {
        _S125 = value_0.x;
    }
    else
    {
        _S125 = value_0.y;
    }
    return _S125;
}

fn gooRayCoord_0( value_1 : vec2<f32>,  vertical_1 : bool) -> f32
{
    var _S126 : f32;
    if(vertical_1)
    {
        _S126 = value_1.y;
    }
    else
    {
        _S126 = value_1.x;
    }
    return _S126;
}

struct GooPathContext_0
{
     baseWord_0 : u32,
     fillRule_0 : u32,
     origin_0 : vec2<f32>,
     extent_2 : vec2<f32>,
};

fn gooEndpointTolerance_0( ctx_0 : GooPathContext_0,  point_2 : vec2<f32>,  pixelsPerPath_0 : vec2<f32>,  vertical_2 : bool) -> f32
{
    return min(max(1.00000001168609742e-07f, max(abs(gooSolveCoord_0(point_2, vertical_2)), gooSolveCoord_0(ctx_0.extent_2, vertical_2)) * 9.99999997475242708e-07f), 1.0f / (2048.0f * gooSolveCoord_0(pixelsPerPath_0, vertical_2)));
}

struct GooQuadraticCurve_0
{
     start_0 : vec2<f32>,
     control_0 : vec2<f32>,
     finish_0 : vec2<f32>,
};

fn gooDirTolerance_0( curve_0 : GooQuadraticCurve_0,  vertical_3 : bool) -> f32
{
    var first_1 : f32;
    if(vertical_3)
    {
        first_1 = abs(curve_0.control_0.x - curve_0.start_0.x);
    }
    else
    {
        first_1 = abs(curve_0.control_0.y - curve_0.start_0.y);
    }
    var second_1 : f32;
    if(vertical_3)
    {
        second_1 = abs(curve_0.finish_0.x - curve_0.control_0.x);
    }
    else
    {
        second_1 = abs(curve_0.finish_0.y - curve_0.control_0.y);
    }
    return max(1.00000001168609742e-07f, max(first_1, second_1) * 9.99999997475242708e-07f);
}

fn gooCurveDeriv_0( curve_1 : GooQuadraticCurve_0,  t_3 : f32,  vertical_4 : bool) -> f32
{
    var _S127 : f32 = gooSolveCoord_0(curve_1.control_0, vertical_4);
    return 2.0f * ((1.0f - t_3) * (_S127 - gooSolveCoord_0(curve_1.start_0, vertical_4)) + t_3 * (gooSolveCoord_0(curve_1.finish_0, vertical_4) - _S127));
}

fn gooNearContourEndpoint_0( curve_2 : GooQuadraticCurve_0,  point_3 : vec2<f32>,  pixelsPerPath_1 : vec2<f32>,  vertical_5 : bool,  tolerance_0 : f32,  tangent_0 : ptr<function, bool>) -> bool
{
    var first_2 : vec2<f32> = curve_2.start_0 - point_3;
    var last_0 : vec2<f32> = curve_2.finish_0 - point_3;
    var pixels_0 : f32 = gooRayCoord_0(pixelsPerPath_1, vertical_5);
    var firstNear_0 : bool;
    if((abs(gooSolveCoord_0(first_2, vertical_5))) <= tolerance_0)
    {
        firstNear_0 = (abs(gooRayCoord_0(first_2, vertical_5)) * pixels_0) <= 0.5f;
    }
    else
    {
        firstNear_0 = false;
    }
    var lastNear_0 : bool;
    if((abs(gooSolveCoord_0(last_0, vertical_5))) <= tolerance_0)
    {
        lastNear_0 = (abs(gooRayCoord_0(last_0, vertical_5)) * pixels_0) <= 0.5f;
    }
    else
    {
        lastNear_0 = false;
    }
    var direction_0 : f32 = gooDirTolerance_0(curve_2, vertical_5);
    var firstTangent_0 : bool = (abs(gooCurveDeriv_0(curve_2, 0.0f, vertical_5))) <= direction_0;
    var lastTangent_0 : bool = (abs(gooCurveDeriv_0(curve_2, 1.0f, vertical_5))) <= direction_0;
    var _S128 : bool;
    if(firstNear_0)
    {
        _S128 = firstTangent_0;
    }
    else
    {
        _S128 = false;
    }
    if(_S128)
    {
        _S128 = true;
    }
    else
    {
        if(lastNear_0)
        {
            _S128 = lastTangent_0;
        }
        else
        {
            _S128 = false;
        }
    }
    (*tangent_0) = _S128;
    if(firstNear_0)
    {
        firstNear_0 = !firstTangent_0;
    }
    else
    {
        firstNear_0 = false;
    }
    if(firstNear_0)
    {
        firstNear_0 = true;
    }
    else
    {
        if(lastNear_0)
        {
            firstNear_0 = !lastTangent_0;
        }
        else
        {
            firstNear_0 = false;
        }
    }
    return firstNear_0;
}

fn gooRootCode_0( first_3 : f32,  second_2 : f32,  third_0 : f32) -> u32
{
    return (((u32(11892) >> ((((((((bitcast<u32>((third_0))) >> (u32(29)))) & (u32(4)))) | ((((((((((bitcast<u32>((second_2))) >> (u32(30)))) & (u32(2)))) | ((((((bitcast<u32>((first_3))) >> (u32(31)))) & (u32(4294967293))))))) & (u32(4294967291)))))))))) & (u32(257)));
}

fn gooCoeffTolerance_0( first_4 : f32,  second_3 : f32,  quadratic_0 : f32) -> f32
{
    return max(1.00000001168609742e-07f, max(max(abs(first_4), abs(2.0f * second_3)), abs(quadratic_0)) * 9.99999997475242708e-07f);
}

struct GooAxisRoots_0
{
     first_5 : f32,
     second_4 : f32,
     code_2 : u32,
};

fn gooSolveRoots_0( curve_3 : GooQuadraticCurve_0,  point_4 : vec2<f32>,  vertical_6 : bool,  offset_5 : f32) -> GooAxisRoots_0
{
    var first_6 : f32 = gooSolveCoord_0(curve_3.start_0 - point_4, vertical_6) - offset_5;
    var second_5 : f32 = gooSolveCoord_0(curve_3.control_0 - point_4, vertical_6) - offset_5;
    var third_1 : f32 = gooSolveCoord_0(curve_3.finish_0 - point_4, vertical_6) - offset_5;
    var result_1 : GooAxisRoots_0;
    var _S129 : u32 = gooRootCode_0(first_6, second_5, third_1);
    result_1.code_2 = _S129;
    result_1.second_4 = -1.0f;
    result_1.first_5 = -1.0f;
    if(_S129 == u32(0))
    {
        return result_1;
    }
    var a_5 : f32 = first_6 - second_5 * 2.0f + third_1;
    var b_5 : f32 = first_6 - second_5;
    var tolerance_1 : f32 = gooCoeffTolerance_0(first_6, b_5, a_5);
    if((abs(a_5)) > tolerance_1)
    {
        var discriminant_0 : f32 = b_5 * b_5 - a_5 * first_6;
        if(discriminant_0 < 0.0f)
        {
            result_1.code_2 = u32(0);
            return result_1;
        }
        var root_0 : f32 = sqrt(discriminant_0);
        var _S130 : bool = b_5 < 0.0f;
        var nearRoot_0 : f32;
        if(_S130)
        {
            nearRoot_0 = - root_0;
        }
        else
        {
            nearRoot_0 = root_0;
        }
        var q_1 : f32 = b_5 + nearRoot_0;
        if(q_1 == 0.0f)
        {
            nearRoot_0 = 0.0f;
        }
        else
        {
            nearRoot_0 = first_6 / q_1;
        }
        var farRoot_0 : f32 = q_1 / a_5;
        var _S131 : f32;
        if(_S130)
        {
            _S131 = farRoot_0;
        }
        else
        {
            _S131 = nearRoot_0;
        }
        result_1.first_5 = _S131;
        if(_S130)
        {
        }
        else
        {
            nearRoot_0 = farRoot_0;
        }
        result_1.second_4 = nearRoot_0;
    }
    else
    {
        if((abs(b_5)) > tolerance_1)
        {
            var _S132 : f32 = 0.5f * first_6 / b_5;
            result_1.second_4 = _S132;
            result_1.first_5 = _S132;
        }
        else
        {
            result_1.code_2 = u32(0);
        }
    }
    return result_1;
}

fn gooRootAt_0( roots_0 : GooAxisRoots_0,  slot_0 : u32,  root_1 : ptr<function, f32>) -> bool
{
    (*root_1) = 0.0f;
    if((roots_0.code_2) == u32(0))
    {
        return false;
    }
    if(slot_0 == u32(0))
    {
        if((((roots_0.code_2) & (u32(1)))) == u32(0))
        {
            return false;
        }
        (*root_1) = roots_0.first_5;
        return true;
    }
    if((roots_0.code_2) <= u32(1))
    {
        return false;
    }
    (*root_1) = roots_0.second_4;
    return true;
}

fn gooEndpointDirection_0( curve_4 : GooQuadraticCurve_0,  root_2 : f32,  vertical_7 : bool) -> f32
{
    var parameter_0 : f32 = clamp(root_2, 0.0f, 1.0f);
    var direction_1 : f32 = gooCurveDeriv_0(curve_4, parameter_0, vertical_7);
    var _S133 : bool;
    if((abs(direction_1)) <= (gooDirTolerance_0(curve_4, vertical_7)))
    {
        if(parameter_0 <= 0.0f)
        {
            _S133 = true;
        }
        else
        {
            _S133 = parameter_0 >= 1.0f;
        }
    }
    else
    {
        _S133 = false;
    }
    var direction_2 : f32;
    if(_S133)
    {
        direction_2 = gooCurveDeriv_0(curve_4, abs(parameter_0 - 0.00009999999747379f), vertical_7);
    }
    else
    {
        direction_2 = direction_1;
    }
    return direction_2;
}

fn gooCurveCoord_0( curve_5 : GooQuadraticCurve_0,  t_4 : f32,  vertical_8 : bool) -> f32
{
    var inverseT_0 : f32 = 1.0f - t_4;
    return inverseT_0 * inverseT_0 * gooRayCoord_0(curve_5.start_0, vertical_8) + 2.0f * inverseT_0 * t_4 * gooRayCoord_0(curve_5.control_0, vertical_8) + t_4 * t_4 * gooRayCoord_0(curve_5.finish_0, vertical_8);
}

fn gooRayDistance_0( curve_6 : GooQuadraticCurve_0,  point_5 : vec2<f32>,  root_3 : f32,  forward_0 : bool,  vertical_9 : bool) -> f32
{
    var _S134 : GooQuadraticCurve_0 = curve_6;
    _S134.start_0 = _S134.start_0 - point_5;
    _S134.control_0 = _S134.control_0 - point_5;
    _S134.finish_0 = _S134.finish_0 - point_5;
    var distance_1 : f32 = gooCurveCoord_0(_S134, clamp(root_3, 0.0f, 1.0f), vertical_9);
    var _S135 : f32;
    if(forward_0)
    {
        _S135 = distance_1;
    }
    else
    {
        _S135 = - distance_1;
    }
    return _S135;
}

fn gooAccumulateRootDirections_0( distancePixels_0 : f32,  rootSign_0 : f32,  includeWeight_0 : bool,  value_2 : ptr<function, f32>,  weight_0 : ptr<function, f32>,  oppositeValue_0 : ptr<function, f32>,  oppositeWeight_0 : ptr<function, f32>)
{
    var _S136 : bool;
    if(isnan_0(distancePixels_0))
    {
        _S136 = true;
    }
    else
    {
        _S136 = isinf_0(distancePixels_0);
    }
    if(_S136)
    {
        return;
    }
    var rootWeight_0 : f32;
    if(includeWeight_0)
    {
        rootWeight_0 = clamp(1.0f - abs(distancePixels_0) * 2.0f, 0.0f, 1.0f);
    }
    else
    {
        rootWeight_0 = 0.0f;
    }
    if(distancePixels_0 >= -0.5f)
    {
        (*value_2) = (*value_2) + rootSign_0 * clamp(distancePixels_0 + 0.5f, 0.0f, 1.0f);
        (*weight_0) = max((*weight_0), rootWeight_0);
    }
    var oppositeDistance_0 : f32 = - distancePixels_0;
    if(oppositeDistance_0 >= -0.5f)
    {
        (*oppositeValue_0) = (*oppositeValue_0) + rootSign_0 * clamp(oppositeDistance_0 + 0.5f, 0.0f, 1.0f);
        (*oppositeWeight_0) = max((*oppositeWeight_0), rootWeight_0);
    }
    return;
}

struct GooRayAccumulator_0
{
     value_3 : f32,
     weight_1 : f32,
     count_0 : u32,
     parity_0 : u32,
     overflow_0 : bool,
};

fn GooRayAccumulator_x24init_0( value_4 : f32,  weight_2 : f32,  count_1 : u32,  parity_1 : u32,  overflow_1 : bool) -> GooRayAccumulator_0
{
    var _S137 : GooRayAccumulator_0;
    _S137.value_3 = value_4;
    _S137.weight_1 = weight_2;
    _S137.count_0 = count_1;
    _S137.parity_0 = parity_1;
    _S137.overflow_0 = overflow_1;
    return _S137;
}

fn gooRootHit_0( point_6 : vec2<f32>,  curve_7 : GooQuadraticCurve_0,  root_4 : f32,  forward_1 : bool,  pixelsPerPath_2 : vec2<f32>,  vertical_10 : bool,  distancePixels_1 : ptr<function, f32>,  direction_3 : ptr<function, f32>) -> bool
{
    (*distancePixels_1) = 0.0f;
    (*direction_3) = 0.0f;
    if(!isfinite_0(root_4))
    {
        return false;
    }
    var _S138 : f32 = gooEndpointDirection_0(curve_7, root_4, vertical_10);
    (*direction_3) = _S138;
    if((abs(_S138)) <= (gooDirTolerance_0(curve_7, vertical_10)))
    {
        return false;
    }
    var _S139 : f32 = gooRayDistance_0(curve_7, point_6, root_4, forward_1, vertical_10) * gooRayCoord_0(pixelsPerPath_2, vertical_10);
    (*distancePixels_1) = _S139;
    var _S140 : bool;
    if(_S139 < -0.5f)
    {
        _S140 = true;
    }
    else
    {
        _S140 = isnan_0((*distancePixels_1));
    }
    if(_S140)
    {
        _S140 = true;
    }
    else
    {
        _S140 = isinf_0((*distancePixels_1));
    }
    if(_S140)
    {
        return false;
    }
    return true;
}

fn gooRootFollows_0( distance_2 : f32,  curveIndex_0 : u32,  slot_1 : u32,  hasLast_0 : bool,  lastDistance_0 : f32,  lastCurve_0 : u32,  lastSlot_0 : u32) -> bool
{
    var _S141 : bool;
    if(!hasLast_0)
    {
        _S141 = true;
    }
    else
    {
        _S141 = distance_2 > lastDistance_0;
    }
    if(_S141)
    {
        return true;
    }
    if(distance_2 < lastDistance_0)
    {
        return false;
    }
    if(curveIndex_0 > lastCurve_0)
    {
        return true;
    }
    if(curveIndex_0 < lastCurve_0)
    {
        return false;
    }
    return slot_1 > lastSlot_0;
}

fn gooRootPrecedes_0( distance_3 : f32,  curveIndex_1 : u32,  slot_2 : u32,  found_0 : bool,  bestDistance_0 : f32,  bestCurve_0 : u32,  bestSlot_0 : u32) -> bool
{
    var _S142 : bool;
    if(!found_0)
    {
        _S142 = true;
    }
    else
    {
        _S142 = distance_3 < bestDistance_0;
    }
    if(_S142)
    {
        return true;
    }
    if(distance_3 > bestDistance_0)
    {
        return false;
    }
    if(curveIndex_1 < bestCurve_0)
    {
        return true;
    }
    if(curveIndex_1 > bestCurve_0)
    {
        return false;
    }
    return slot_2 < bestSlot_0;
}

fn gooPathWord_0( _S143 : u32,  _S144 : u32) -> u32
{
    return gooClipPathBuffer_0[_S143 + _S144];
}

fn gooPathHBandCount_0( _S145 : u32) -> u32
{
    return gooPathWord_0(_S145, u32(2));
}

fn gooPathVBandCount_0( _S146 : u32) -> u32
{
    return gooPathWord_0(_S146, u32(3));
}

fn gooPathCurveCount_0( _S147 : u32) -> u32
{
    return gooPathWord_0(_S147, u32(6));
}

fn gooValidPathHeader_0( _S148 : u32,  _S149 : u32) -> bool
{
    var requiredRule_0 : u32;
    if(_S149 == u32(1))
    {
        requiredRule_0 = u32(2);
    }
    else
    {
        requiredRule_0 = u32(1);
    }
    var _S150 : bool;
    if((((gooPathWord_0(_S148, u32(1))) & (requiredRule_0))) != u32(0))
    {
        _S150 = (gooPathHBandCount_0(_S148)) != u32(0);
    }
    else
    {
        _S150 = false;
    }
    if(_S150)
    {
        _S150 = (gooPathVBandCount_0(_S148)) != u32(0);
    }
    else
    {
        _S150 = false;
    }
    if(_S150)
    {
        _S150 = (gooPathCurveCount_0(_S148)) != u32(0);
    }
    else
    {
        _S150 = false;
    }
    return _S150;
}

fn gooPathFloat_0( _S151 : u32,  _S152 : u32) -> f32
{
    return (bitcast<f32>((gooPathWord_0(_S151, _S152))));
}

struct GooAnalyticBand_0
{
     minimum_0 : f32,
     maximum_0 : f32,
     split_0 : f32,
     forwardStart_0 : u32,
     forwardCount_0 : u32,
     reverseStart_0 : u32,
     reverseCount_0 : u32,
     flags_1 : u32,
};

fn gooPathVBandBase_0( _S153 : u32) -> u32
{
    return gooPathHBandBase_0() + gooPathHBandCount_0(_S153) * u32(8);
}

fn gooPathBandBase_0( _S154 : u32,  _S155 : bool) -> u32
{
    var _S156 : u32;
    if(_S155)
    {
        _S156 = gooPathVBandBase_0(_S154);
    }
    else
    {
        _S156 = gooPathHBandBase_0();
    }
    return _S156;
}

fn gooPathBandCount_0( _S157 : u32,  _S158 : bool) -> u32
{
    var _S159 : u32;
    if(_S158)
    {
        _S159 = gooPathVBandCount_0(_S157);
    }
    else
    {
        _S159 = gooPathHBandCount_0(_S157);
    }
    return _S159;
}

fn gooReadBand_0( _S160 : GooPathContext_0,  _S161 : u32) -> GooAnalyticBand_0
{
    var vertical_11 : bool = _S161 >= (gooPathVBandBase_0(_S160.baseWord_0));
    var origin_1 : f32 = gooSolveCoord_0(_S160.origin_0, vertical_11);
    var result_2 : GooAnalyticBand_0;
    result_2.minimum_0 = gooPathFloat_0(_S160.baseWord_0, _S161) - origin_1;
    result_2.maximum_0 = gooPathFloat_0(_S160.baseWord_0, _S161 + u32(1)) - origin_1;
    result_2.split_0 = gooPathFloat_0(_S160.baseWord_0, _S161 + u32(2)) - gooRayCoord_0(_S160.origin_0, vertical_11);
    result_2.forwardStart_0 = gooPathWord_0(_S160.baseWord_0, _S161 + u32(3));
    result_2.forwardCount_0 = gooPathWord_0(_S160.baseWord_0, _S161 + u32(4));
    result_2.reverseStart_0 = gooPathWord_0(_S160.baseWord_0, _S161 + u32(5));
    result_2.reverseCount_0 = gooPathWord_0(_S160.baseWord_0, _S161 + u32(6));
    result_2.flags_1 = gooPathWord_0(_S160.baseWord_0, _S161 + u32(7));
    return result_2;
}

fn gooBandIndexAt_0( _S162 : GooPathContext_0,  _S163 : f32,  _S164 : bool,  _S165 : f32) -> u32
{
    var _S166 : u32 = gooPathBandCount_0(_S162.baseWord_0, _S164);
    var _S167 : u32 = gooPathBandBase_0(_S162.baseWord_0, _S164);
    var low_1 : u32 = u32(0);
    var high_1 : u32 = _S166;
    for(;;)
    {
        if(low_1 < high_1)
        {
        }
        else
        {
            break;
        }
        var middle_0 : u32 = low_1 + (high_1 - low_1) / u32(2);
        if((gooReadBand_0(_S162, _S167 + middle_0 * u32(8)).maximum_0 - _S163) >= _S165)
        {
            high_1 = middle_0;
        }
        else
        {
            low_1 = middle_0 + u32(1);
        }
    }
    if(_S166 == u32(0))
    {
        low_1 = u32(0);
    }
    else
    {
        if(low_1 < _S166)
        {
        }
        else
        {
            low_1 = _S166 - u32(1);
        }
    }
    return low_1;
}

fn gooBandAt_0( _S168 : GooPathContext_0,  _S169 : f32,  _S170 : bool,  _S171 : f32) -> GooAnalyticBand_0
{
    return gooReadBand_0(_S168, gooPathBandBase_0(_S168.baseWord_0, _S170) + gooBandIndexAt_0(_S168, _S169, _S170, _S171) * u32(8));
}

fn gooPathHIndexBase_0( _S172 : u32) -> u32
{
    return gooPathVBandBase_0(_S172) + gooPathVBandCount_0(_S172) * u32(8);
}

fn gooPathHIndexCount_0( _S173 : u32) -> u32
{
    return gooPathWord_0(_S173, u32(4));
}

fn gooPathVIndexBase_0( _S174 : u32) -> u32
{
    return gooPathHIndexBase_0(_S174) + gooPathHIndexCount_0(_S174);
}

fn gooPathVIndexCount_0( _S175 : u32) -> u32
{
    return gooPathWord_0(_S175, u32(5));
}

fn gooPathCurveBase_0( _S176 : u32) -> u32
{
    return gooPathVIndexBase_0(_S176) + gooPathVIndexCount_0(_S176);
}

fn gooCurveAt_0( _S177 : GooPathContext_0,  _S178 : u32) -> GooQuadraticCurve_0
{
    var base_2 : u32 = gooPathCurveBase_0(_S177.baseWord_0) + _S178 * u32(8);
    var result_3 : GooQuadraticCurve_0;
    result_3.start_0 = vec2<f32>(gooPathFloat_0(_S177.baseWord_0, base_2), gooPathFloat_0(_S177.baseWord_0, base_2 + u32(1))) - _S177.origin_0;
    result_3.control_0 = vec2<f32>(gooPathFloat_0(_S177.baseWord_0, base_2 + u32(2)), gooPathFloat_0(_S177.baseWord_0, base_2 + u32(3))) - _S177.origin_0;
    result_3.finish_0 = vec2<f32>(gooPathFloat_0(_S177.baseWord_0, base_2 + u32(4)), gooPathFloat_0(_S177.baseWord_0, base_2 + u32(5))) - _S177.origin_0;
    return result_3;
}

fn gooOutsideBand_0( _S179 : GooPathContext_0,  _S180 : f32,  _S181 : f32,  _S182 : GooAnalyticBand_0,  _S183 : bool) -> bool
{
    if((_S182.forwardCount_0) == u32(0))
    {
        return true;
    }
    var indices_0 : u32;
    if(_S183)
    {
        indices_0 = gooPathVIndexBase_0(_S179.baseWord_0);
    }
    else
    {
        indices_0 = gooPathHIndexBase_0(_S179.baseWord_0);
    }
    var _S184 : GooQuadraticCurve_0 = gooCurveAt_0(_S179, gooPathWord_0(_S179.baseWord_0, indices_0 + _S182.forwardStart_0));
    var _S185 : GooQuadraticCurve_0 = gooCurveAt_0(_S179, gooPathWord_0(_S179.baseWord_0, indices_0 + _S182.reverseStart_0));
    var near_0 : vec3<f32>;
    if(_S183)
    {
        near_0 = vec3<f32>(_S184.start_0.y, _S184.control_0.y, _S184.finish_0.y);
    }
    else
    {
        near_0 = vec3<f32>(_S184.start_0.x, _S184.control_0.x, _S184.finish_0.x);
    }
    var far_0 : vec3<f32>;
    if(_S183)
    {
        far_0 = vec3<f32>(_S185.start_0.y, _S185.control_0.y, _S185.finish_0.y);
    }
    else
    {
        far_0 = vec3<f32>(_S185.start_0.x, _S185.control_0.x, _S185.finish_0.x);
    }
    var _S186 : bool;
    if(_S180 < (min(min(near_0.x, near_0.y), near_0.z) - _S181))
    {
        _S186 = true;
    }
    else
    {
        _S186 = _S180 > (max(max(far_0.x, far_0.y), far_0.z) + _S181);
    }
    return _S186;
}

fn gooPathIndexBase_0( _S187 : u32,  _S188 : bool) -> u32
{
    var _S189 : u32;
    if(_S188)
    {
        _S189 = gooPathVIndexBase_0(_S187);
    }
    else
    {
        _S189 = gooPathHIndexBase_0(_S187);
    }
    return _S189;
}

fn gooNonZeroAxisCoverage_0( _S190 : GooPathContext_0,  _S191 : vec2<f32>,  _S192 : vec2<f32>,  _S193 : GooAnalyticBand_0,  _S194 : bool,  _S195 : f32,  _S196 : f32,  _S197 : ptr<function, bool>) -> vec2<f32>
{
    var _S198 : f32;
    var _S199 : bool;
    (*_S197) = false;
    var forward_2 : bool = (gooRayCoord_0(_S191, _S194)) < (_S193.split_0);
    var _S200 : u32 = gooPathIndexBase_0(_S190.baseWord_0, _S194);
    var _S201 : u32;
    if(forward_2)
    {
        _S201 = _S193.forwardStart_0;
    }
    else
    {
        _S201 = _S193.reverseStart_0;
    }
    var _S202 : u32;
    if(forward_2)
    {
        _S202 = _S193.forwardCount_0;
    }
    else
    {
        _S202 = _S193.reverseCount_0;
    }
    var _S203 : u32 = gooPathCurveCount_0(_S190.baseWord_0);
    var value_5 : f32 = 0.0f;
    var weight_3 : f32 = 0.0f;
    var oppositeValue_1 : f32 = 0.0f;
    var oppositeWeight_1 : f32 = 0.0f;
    var index_0 : u32 = u32(0);
    for(;;)
    {
        if(index_0 < _S202)
        {
        }
        else
        {
            break;
        }
        var _S204 : u32 = gooPathWord_0(_S190.baseWord_0, _S200 + _S201 + index_0);
        if(_S204 >= _S203)
        {
            index_0 = index_0 + u32(1);
            continue;
        }
        var _S205 : GooQuadraticCurve_0 = gooCurveAt_0(_S190, _S204);
        var tangent_1 : bool;
        var endpoint_0 : bool = gooNearContourEndpoint_0(_S205, _S191, _S192, _S194, _S196, &(tangent_1));
        if((*_S197))
        {
            _S199 = true;
        }
        else
        {
            if(_S195 == 0.0f)
            {
                _S199 = endpoint_0;
            }
            else
            {
                _S199 = false;
            }
        }
        (*_S197) = _S199;
        var _S206 : GooAxisRoots_0 = gooSolveRoots_0(_S205, _S191, _S194, _S195);
        var slot_3 : u32 = u32(0);
        for(;;)
        {
            if(slot_3 < u32(2))
            {
            }
            else
            {
                break;
            }
            var root_5 : f32;
            var _S207 : bool = gooRootAt_0(_S206, slot_3, &(root_5));
            var _S208 : bool;
            if(_S207)
            {
                _S208 = isfinite_0(root_5);
            }
            else
            {
                _S208 = false;
            }
            if(_S208)
            {
                var direction_4 : f32 = gooEndpointDirection_0(_S205, root_5, _S194);
                if(!((abs(direction_4)) <= (gooDirTolerance_0(_S205, _S194))))
                {
                    var _S209 : f32 = gooRayDistance_0(_S205, _S191, root_5, forward_2, _S194) * gooRayCoord_0(_S192, _S194);
                    var _S210 : bool;
                    if(_S194)
                    {
                        _S210 = direction_4 < 0.0f;
                    }
                    else
                    {
                        _S210 = direction_4 > 0.0f;
                    }
                    if(_S210)
                    {
                        _S198 = 1.0f;
                    }
                    else
                    {
                        _S198 = -1.0f;
                    }
                    gooAccumulateRootDirections_0(_S209, _S198, !tangent_1, &(value_5), &(weight_3), &(oppositeValue_1), &(oppositeWeight_1));
                }
            }
            slot_3 = slot_3 + u32(1);
        }
        index_0 = index_0 + u32(1);
    }
    if(forward_2)
    {
        _S198 = value_5;
    }
    else
    {
        _S198 = - value_5;
    }
    var _S211 : f32 = weight_3;
    var _S212 : f32;
    if(forward_2)
    {
        _S212 = - oppositeValue_1;
    }
    else
    {
        _S212 = oppositeValue_1;
    }
    var _S213 : f32 = oppositeWeight_1;
    if(oppositeWeight_1 > _S211)
    {
        _S199 = true;
    }
    else
    {
        if(_S213 == _S211)
        {
            _S199 = (abs(_S212)) > (abs(_S198));
        }
        else
        {
            _S199 = false;
        }
    }
    if(_S199)
    {
        return vec2<f32>(_S212, max(_S211, _S213));
    }
    return vec2<f32>(_S198, max(_S211, _S213));
}

fn gooAccumulateEvenOddOrdered_0( _S214 : GooPathContext_0,  _S215 : vec2<f32>,  _S216 : u32,  _S217 : u32,  _S218 : u32,  _S219 : bool,  _S220 : vec2<f32>,  _S221 : bool,  _S222 : f32,  _S223 : u32,  _S224 : ptr<function, f32>,  _S225 : ptr<function, f32>)
{
    var bestDistance_1 : f32;
    var bestDistance_2 : f32;
    var _S226 : u32 = _S218 * u32(2);
    var _S227 : u32 = gooPathCurveCount_0(_S214.baseWord_0);
    var hasLast_1 : bool = false;
    var lastDistance_1 : f32 = 0.0f;
    var lastCurve_1 : u32 = u32(0);
    var lastSlot_1 : u32 = u32(0);
    var iteration_0 : u32 = u32(0);
    var fractionalCount_0 : u32 = u32(0);
    for(;;)
    {
        if(iteration_0 < _S226)
        {
        }
        else
        {
            break;
        }
        var found_1 : bool = false;
        var bestDistance_3 : f32 = 0.0f;
        var bestCurve_1 : u32 = u32(0);
        var bestSlot_1 : u32 = u32(0);
        var bestTangent_0 : bool = false;
        var index_1 : u32 = u32(0);
        for(;;)
        {
            if(index_1 < _S218)
            {
            }
            else
            {
                break;
            }
            var _S228 : u32 = gooPathWord_0(_S214.baseWord_0, _S216 + _S217 + index_1);
            var found_2 : bool;
            var bestTangent_1 : bool;
            var bestCurve_2 : u32;
            var bestSlot_2 : u32;
            if(_S228 >= _S227)
            {
                found_2 = found_1;
                bestDistance_1 = bestDistance_3;
                bestCurve_2 = bestCurve_1;
                bestSlot_2 = bestSlot_1;
                bestTangent_1 = bestTangent_0;
                var index_2 : u32 = index_1 + u32(1);
                found_1 = found_2;
                bestDistance_3 = bestDistance_1;
                bestCurve_1 = bestCurve_2;
                bestSlot_1 = bestSlot_2;
                bestTangent_0 = bestTangent_1;
                index_1 = index_2;
                continue;
            }
            var _S229 : GooQuadraticCurve_0 = gooCurveAt_0(_S214, _S228);
            var tangent_2 : bool;
            var _S230 : bool = gooNearContourEndpoint_0(_S229, _S215, _S220, _S221, gooEndpointTolerance_0(_S214, _S215, _S220, _S221), &(tangent_2));
            var _S231 : GooAxisRoots_0 = gooSolveRoots_0(_S229, _S215, _S221, _S222);
            found_2 = found_1;
            bestDistance_1 = bestDistance_3;
            bestCurve_2 = bestCurve_1;
            bestSlot_2 = bestSlot_1;
            bestTangent_1 = bestTangent_0;
            var slot_4 : u32 = u32(0);
            for(;;)
            {
                if(slot_4 < u32(2))
                {
                }
                else
                {
                    break;
                }
                var root_6 : f32;
                var _S232 : bool = gooRootAt_0(_S231, slot_4, &(root_6));
                if(!_S232)
                {
                    slot_4 = slot_4 + u32(1);
                    continue;
                }
                var distancePixels_2 : f32;
                var direction_5 : f32;
                var _S233 : bool = gooRootHit_0(_S215, _S229, root_6, _S219, _S220, _S221, &(distancePixels_2), &(direction_5));
                var _S234 : bool;
                if(!_S233)
                {
                    _S234 = true;
                }
                else
                {
                    _S234 = distancePixels_2 >= 0.5f;
                }
                var _S235 : bool;
                if(_S234)
                {
                    _S235 = true;
                }
                else
                {
                    _S235 = !gooRootFollows_0(distancePixels_2, _S228, slot_4, hasLast_1, lastDistance_1, lastCurve_1, lastSlot_1);
                }
                if(_S235)
                {
                    slot_4 = slot_4 + u32(1);
                    continue;
                }
                var found_3 : bool;
                var bestTangent_2 : bool;
                var bestCurve_3 : u32;
                var bestSlot_3 : u32;
                if(gooRootPrecedes_0(distancePixels_2, _S228, slot_4, found_2, bestDistance_1, bestCurve_2, bestSlot_2))
                {
                    found_3 = true;
                    bestDistance_2 = distancePixels_2;
                    bestCurve_3 = _S228;
                    bestSlot_3 = slot_4;
                    bestTangent_2 = tangent_2;
                }
                else
                {
                    found_3 = found_2;
                    bestDistance_2 = bestDistance_1;
                    bestCurve_3 = bestCurve_2;
                    bestSlot_3 = bestSlot_2;
                    bestTangent_2 = bestTangent_1;
                }
                found_2 = found_3;
                bestDistance_1 = bestDistance_2;
                bestCurve_2 = bestCurve_3;
                bestSlot_2 = bestSlot_3;
                bestTangent_1 = bestTangent_2;
                slot_4 = slot_4 + u32(1);
            }
            var index_2 : u32 = index_1 + u32(1);
            found_1 = found_2;
            bestDistance_3 = bestDistance_1;
            bestCurve_1 = bestCurve_2;
            bestSlot_1 = bestSlot_2;
            bestTangent_0 = bestTangent_1;
            index_1 = index_2;
        }
        if(!found_1)
        {
            break;
        }
        var amount_0 : f32 = clamp(bestDistance_3 + 0.5f, 0.0f, 1.0f);
        if(((fractionalCount_0 & (u32(1)))) == u32(0))
        {
            bestDistance_1 = 1.0f;
        }
        else
        {
            bestDistance_1 = -1.0f;
        }
        (*_S224) = (*_S224) + bestDistance_1 * amount_0;
        var _S236 : f32 = (*_S225);
        if(bestTangent_0)
        {
            bestDistance_2 = 0.0f;
        }
        else
        {
            bestDistance_2 = clamp(1.0f - abs(bestDistance_3) * 2.0f, 0.0f, 1.0f);
        }
        (*_S225) = max(_S236, bestDistance_2);
        var _S237 : u32 = fractionalCount_0 + u32(1);
        var iteration_1 : u32 = iteration_0 + u32(1);
        hasLast_1 = true;
        lastDistance_1 = bestDistance_3;
        lastCurve_1 = bestCurve_1;
        lastSlot_1 = bestSlot_1;
        iteration_0 = iteration_1;
        fractionalCount_0 = _S237;
    }
    var _S238 : u32 = (fractionalCount_0 & (u32(1)));
    if(((_S223 ^ (_S238))) != u32(0))
    {
        if(_S238 == u32(0))
        {
            lastDistance_1 = 1.0f;
        }
        else
        {
            lastDistance_1 = -1.0f;
        }
        (*_S224) = (*_S224) + lastDistance_1;
    }
    return;
}

fn gooAxisCoverageAt_0( _S239 : GooPathContext_0,  _S240 : vec2<f32>,  _S241 : vec2<f32>,  _S242 : GooAnalyticBand_0,  _S243 : bool,  _S244 : f32,  _S245 : ptr<function, bool>) -> vec2<f32>
{
    var forwardRay_0 : GooRayAccumulator_0;
    var slot_5 : u32;
    var side_0 : u32;
    var _S246 : bool;
    var _S247 : f32;
    var insert_0 : u32;
    (*_S245) = false;
    var tolerance_2 : f32 = gooEndpointTolerance_0(_S239, _S240, _S241, _S243);
    if((_S239.fillRule_0) != u32(1))
    {
        var _S248 : vec2<f32> = gooNonZeroAxisCoverage_0(_S239, _S240, _S241, _S242, _S243, _S244, tolerance_2, &((*_S245)));
        return _S248;
    }
    var forward_3 : bool = (gooRayCoord_0(_S240, _S243)) < (_S242.split_0);
    var _S249 : u32 = gooPathIndexBase_0(_S239.baseWord_0, _S243);
    var _S250 : u32 = gooPathCurveCount_0(_S239.baseWord_0);
    var distances_0 : array<f32, i32(64)>;
    distances_0[i32(0)] = 0.0f;
    distances_0[i32(1)] = 0.0f;
    distances_0[i32(2)] = 0.0f;
    distances_0[i32(3)] = 0.0f;
    distances_0[i32(4)] = 0.0f;
    distances_0[i32(5)] = 0.0f;
    distances_0[i32(6)] = 0.0f;
    distances_0[i32(7)] = 0.0f;
    distances_0[i32(8)] = 0.0f;
    distances_0[i32(9)] = 0.0f;
    distances_0[i32(10)] = 0.0f;
    distances_0[i32(11)] = 0.0f;
    distances_0[i32(12)] = 0.0f;
    distances_0[i32(13)] = 0.0f;
    distances_0[i32(14)] = 0.0f;
    distances_0[i32(15)] = 0.0f;
    distances_0[i32(16)] = 0.0f;
    distances_0[i32(17)] = 0.0f;
    distances_0[i32(18)] = 0.0f;
    distances_0[i32(19)] = 0.0f;
    distances_0[i32(20)] = 0.0f;
    distances_0[i32(21)] = 0.0f;
    distances_0[i32(22)] = 0.0f;
    distances_0[i32(23)] = 0.0f;
    distances_0[i32(24)] = 0.0f;
    distances_0[i32(25)] = 0.0f;
    distances_0[i32(26)] = 0.0f;
    distances_0[i32(27)] = 0.0f;
    distances_0[i32(28)] = 0.0f;
    distances_0[i32(29)] = 0.0f;
    distances_0[i32(30)] = 0.0f;
    distances_0[i32(31)] = 0.0f;
    distances_0[i32(32)] = 0.0f;
    distances_0[i32(33)] = 0.0f;
    distances_0[i32(34)] = 0.0f;
    distances_0[i32(35)] = 0.0f;
    distances_0[i32(36)] = 0.0f;
    distances_0[i32(37)] = 0.0f;
    distances_0[i32(38)] = 0.0f;
    distances_0[i32(39)] = 0.0f;
    distances_0[i32(40)] = 0.0f;
    distances_0[i32(41)] = 0.0f;
    distances_0[i32(42)] = 0.0f;
    distances_0[i32(43)] = 0.0f;
    distances_0[i32(44)] = 0.0f;
    distances_0[i32(45)] = 0.0f;
    distances_0[i32(46)] = 0.0f;
    distances_0[i32(47)] = 0.0f;
    distances_0[i32(48)] = 0.0f;
    distances_0[i32(49)] = 0.0f;
    distances_0[i32(50)] = 0.0f;
    distances_0[i32(51)] = 0.0f;
    distances_0[i32(52)] = 0.0f;
    distances_0[i32(53)] = 0.0f;
    distances_0[i32(54)] = 0.0f;
    distances_0[i32(55)] = 0.0f;
    distances_0[i32(56)] = 0.0f;
    distances_0[i32(57)] = 0.0f;
    distances_0[i32(58)] = 0.0f;
    distances_0[i32(59)] = 0.0f;
    distances_0[i32(60)] = 0.0f;
    distances_0[i32(61)] = 0.0f;
    distances_0[i32(62)] = 0.0f;
    distances_0[i32(63)] = 0.0f;
    var _S251 : GooRayAccumulator_0 = GooRayAccumulator_x24init_0(0.0f, 0.0f, u32(0), u32(0), false);
    var forwardRay_1 : GooRayAccumulator_0 = _S251;
    var reverseRay_0 : GooRayAccumulator_0 = _S251;
    var index_3 : u32 = u32(0);
    for(;;)
    {
        if(index_3 < (_S242.forwardCount_0))
        {
        }
        else
        {
            break;
        }
        var _S252 : u32 = gooPathWord_0(_S239.baseWord_0, _S249 + _S242.forwardStart_0 + index_3);
        if(_S252 >= _S250)
        {
            index_3 = index_3 + u32(1);
            continue;
        }
        var _S253 : GooQuadraticCurve_0 = gooCurveAt_0(_S239, _S252);
        var tangent_3 : bool;
        var endpoint_1 : bool = gooNearContourEndpoint_0(_S253, _S240, _S241, _S243, tolerance_2, &(tangent_3));
        if((*_S245))
        {
            _S246 = true;
        }
        else
        {
            if(_S244 == 0.0f)
            {
                _S246 = endpoint_1;
            }
            else
            {
                _S246 = false;
            }
        }
        (*_S245) = _S246;
        var _S254 : GooAxisRoots_0 = gooSolveRoots_0(_S253, _S240, _S243, _S244);
        forwardRay_0 = forwardRay_1;
        var reverseRay_1 : GooRayAccumulator_0 = reverseRay_0;
        slot_5 = u32(0);
        for(;;)
        {
            if(slot_5 < u32(2))
            {
            }
            else
            {
                break;
            }
            var root_7 : f32;
            var _S255 : bool = gooRootAt_0(_S254, slot_5, &(root_7));
            var forwardRay_2 : GooRayAccumulator_0;
            var reverseRay_2 : GooRayAccumulator_0;
            if(!_S255)
            {
                forwardRay_2 = forwardRay_0;
                reverseRay_2 = reverseRay_1;
                var slot_6 : u32 = slot_5 + u32(1);
                forwardRay_0 = forwardRay_2;
                reverseRay_1 = reverseRay_2;
                slot_5 = slot_6;
                continue;
            }
            forwardRay_2 = forwardRay_0;
            reverseRay_2 = reverseRay_1;
            side_0 = u32(0);
            for(;;)
            {
                if(side_0 < u32(2))
                {
                }
                else
                {
                    break;
                }
                var forwardSide_0 : bool = side_0 == u32(0);
                var distancePixels_3 : f32;
                var direction_6 : f32;
                var _S256 : bool = gooRootHit_0(_S240, _S253, root_7, forwardSide_0, _S241, _S243, &(distancePixels_3), &(direction_6));
                if(!_S256)
                {
                    side_0 = side_0 + u32(1);
                    continue;
                }
                var ray_0 : GooRayAccumulator_0;
                var _S257 : GooRayAccumulator_0;
                if(forwardSide_0)
                {
                    _S257 = forwardRay_2;
                }
                else
                {
                    _S257 = reverseRay_2;
                }
                ray_0 = _S257;
                var _S258 : f32 = ray_0.weight_1;
                if(tangent_3)
                {
                    _S247 = 0.0f;
                }
                else
                {
                    _S247 = clamp(1.0f - abs(distancePixels_3) * 2.0f, 0.0f, 1.0f);
                }
                ray_0.weight_1 = max(_S258, _S247);
                ray_0.parity_0 = ((ray_0.parity_0) ^ (u32(1)));
                if(distancePixels_3 < 0.5f)
                {
                    if((ray_0.count_0) == u32(32))
                    {
                        ray_0.overflow_0 = true;
                    }
                    else
                    {
                        var base_3 : u32;
                        if(forwardSide_0)
                        {
                            base_3 = u32(0);
                        }
                        else
                        {
                            base_3 = u32(32);
                        }
                        var _S259 : u32 = ray_0.count_0;
                        var existing_0 : u32 = u32(0);
                        for(;;)
                        {
                            if(existing_0 < (ray_0.count_0))
                            {
                            }
                            else
                            {
                                insert_0 = _S259;
                                break;
                            }
                            if(distancePixels_3 < (distances_0[base_3 + existing_0]))
                            {
                                insert_0 = existing_0;
                                break;
                            }
                            existing_0 = existing_0 + u32(1);
                        }
                        var move_0 : u32 = ray_0.count_0;
                        for(;;)
                        {
                            if(move_0 > insert_0)
                            {
                            }
                            else
                            {
                                break;
                            }
                            var _S260 : u32 = base_3 + move_0;
                            distances_0[_S260] = distances_0[_S260 - u32(1)];
                            move_0 = move_0 - u32(1);
                        }
                        distances_0[base_3 + insert_0] = distancePixels_3;
                        ray_0.count_0 = ray_0.count_0 + u32(1);
                    }
                }
                var forwardRay_3 : GooRayAccumulator_0;
                var reverseRay_3 : GooRayAccumulator_0;
                if(forwardSide_0)
                {
                    forwardRay_3 = ray_0;
                    reverseRay_3 = reverseRay_2;
                }
                else
                {
                    forwardRay_3 = forwardRay_2;
                    reverseRay_3 = ray_0;
                }
                forwardRay_2 = forwardRay_3;
                reverseRay_2 = reverseRay_3;
                side_0 = side_0 + u32(1);
            }
            var slot_6 : u32 = slot_5 + u32(1);
            forwardRay_0 = forwardRay_2;
            reverseRay_1 = reverseRay_2;
            slot_5 = slot_6;
        }
        forwardRay_1 = forwardRay_0;
        reverseRay_0 = reverseRay_1;
        index_3 = index_3 + u32(1);
    }
    slot_5 = u32(0);
    for(;;)
    {
        if(slot_5 < u32(2))
        {
        }
        else
        {
            break;
        }
        var forwardSide_1 : bool = slot_5 == u32(0);
        var ray_1 : GooRayAccumulator_0;
        if(forwardSide_1)
        {
            forwardRay_0 = forwardRay_1;
        }
        else
        {
            forwardRay_0 = reverseRay_0;
        }
        ray_1 = forwardRay_0;
        if(ray_1.overflow_0)
        {
            ray_1.weight_1 = 0.0f;
            if(forwardSide_1)
            {
                index_3 = _S242.forwardStart_0;
            }
            else
            {
                index_3 = _S242.reverseStart_0;
            }
            if(forwardSide_1)
            {
                side_0 = _S242.forwardCount_0;
            }
            else
            {
                side_0 = _S242.reverseCount_0;
            }
            var _S261 : f32 = ray_1.value_3;
            var _S262 : f32 = ray_1.weight_1;
            gooAccumulateEvenOddOrdered_0(_S239, _S240, _S249, index_3, side_0, forwardSide_1, _S241, _S243, _S244, ray_1.parity_0, &(_S261), &(_S262));
            ray_1.value_3 = _S261;
            ray_1.weight_1 = _S262;
        }
        else
        {
            if(forwardSide_1)
            {
                index_3 = u32(0);
            }
            else
            {
                index_3 = u32(32);
            }
            side_0 = u32(0);
            for(;;)
            {
                if(side_0 < (ray_1.count_0))
                {
                }
                else
                {
                    break;
                }
                var amount_1 : f32 = clamp(distances_0[index_3 + side_0] + 0.5f, 0.0f, 1.0f);
                if(((side_0 & (u32(1)))) == u32(0))
                {
                    _S247 = amount_1;
                }
                else
                {
                    _S247 = - amount_1;
                }
                ray_1.value_3 = ray_1.value_3 + _S247;
                side_0 = side_0 + u32(1);
            }
            if((((ray_1.parity_0) ^ ((((ray_1.count_0) & (u32(1))))))) != u32(0))
            {
                if((((ray_1.count_0) & (u32(1)))) == u32(0))
                {
                    _S247 = 1.0f;
                }
                else
                {
                    _S247 = -1.0f;
                }
                ray_1.value_3 = ray_1.value_3 + _S247;
            }
        }
        if(forwardSide_1)
        {
            forwardRay_1 = ray_1;
        }
        else
        {
            reverseRay_0 = ray_1;
        }
        slot_5 = slot_5 + u32(1);
    }
    var forwardCoverage_0 : vec2<f32> = vec2<f32>(forwardRay_1.value_3, forwardRay_1.weight_1);
    var reverseCoverage_0 : vec2<f32> = vec2<f32>(- reverseRay_0.value_3, reverseRay_0.weight_1);
    var primary_0 : vec2<f32>;
    if(forward_3)
    {
        primary_0 = forwardCoverage_0;
    }
    else
    {
        primary_0 = reverseCoverage_0;
    }
    var opposite_0 : vec2<f32>;
    if(forward_3)
    {
        opposite_0 = reverseCoverage_0;
    }
    else
    {
        opposite_0 = forwardCoverage_0;
    }
    var _S263 : f32 = opposite_0.y;
    var _S264 : f32 = primary_0.y;
    if(_S263 > _S264)
    {
        _S246 = true;
    }
    else
    {
        if(_S263 == _S264)
        {
            _S246 = (abs(opposite_0.x)) > (abs(primary_0.x));
        }
        else
        {
            _S246 = false;
        }
    }
    if(_S246)
    {
        return vec2<f32>(opposite_0.x, max(_S264, _S263));
    }
    return vec2<f32>(primary_0.x, max(_S264, _S263));
}

fn gooAxisCoverage_0( _S265 : GooPathContext_0,  _S266 : vec2<f32>,  _S267 : vec2<f32>,  _S268 : GooAnalyticBand_0,  _S269 : bool) -> vec2<f32>
{
    var _S270 : f32 = gooEndpointTolerance_0(_S265, _S266, _S267, _S269) * 2.0f;
    var weight_4 : f32 = 0.0f;
    var sample_0 : u32 = u32(0);
    var value_6 : f32 = 0.0f;
    for(;;)
    {
        if(sample_0 < u32(3))
        {
        }
        else
        {
            break;
        }
        var _S271 : bool = sample_0 == u32(0);
        var offset_6 : f32;
        if(_S271)
        {
            offset_6 = 0.0f;
        }
        else
        {
            if(sample_0 == u32(1))
            {
                offset_6 = - _S270;
            }
            else
            {
                offset_6 = _S270;
            }
        }
        var sampleBand_0 : GooAnalyticBand_0;
        if(_S271)
        {
            sampleBand_0 = _S268;
        }
        else
        {
            sampleBand_0 = gooBandAt_0(_S265, gooSolveCoord_0(_S266, _S269), _S269, offset_6);
        }
        var nearEndpoint_0 : bool;
        var _S272 : vec2<f32> = gooAxisCoverageAt_0(_S265, _S266, _S267, sampleBand_0, _S269, offset_6, &(nearEndpoint_0));
        if(_S271)
        {
            if(!nearEndpoint_0)
            {
                return _S272;
            }
        }
        else
        {
            var value_7 : f32 = value_6 + _S272.x * 0.5f;
            weight_4 = max(weight_4, _S272.y);
            value_6 = value_7;
        }
        sample_0 = sample_0 + u32(1);
    }
    return vec2<f32>(value_6, weight_4);
}

fn gooEvaluatePathCoverage_0( _S273 : u32,  _S274 : u32,  _S275 : vec2<f32>,  _S276 : vec2<f32>,  _S277 : bool) -> f32
{
    if(!gooValidPathHeader_0(_S273, _S274))
    {
        return 0.0f;
    }
    var headerOrigin_0 : vec2<f32> = vec2<f32>(gooPathFloat_0(_S273, u32(8)), gooPathFloat_0(_S273, u32(9)));
    var ctx_1 : GooPathContext_0;
    ctx_1.baseWord_0 = _S273;
    ctx_1.fillRule_0 = _S274;
    ctx_1.origin_0 = headerOrigin_0;
    ctx_1.extent_2 = vec2<f32>(gooPathFloat_0(_S273, u32(10)), gooPathFloat_0(_S273, u32(11))) - headerOrigin_0;
    var point_7 : vec2<f32>;
    if(_S277)
    {
        point_7 = _S275 - headerOrigin_0;
    }
    else
    {
        point_7 = _S275;
    }
    var pixels_1 : vec2<f32> = max(_S276, vec2<f32>(0.0000152587890625f));
    var margin_1 : vec2<f32> = vec2<f32>(1.0f) / pixels_1;
    var _S278 : f32 = point_7.x;
    var _S279 : f32 = margin_1.x;
    var _S280 : bool;
    if(_S278 < (- _S279))
    {
        _S280 = true;
    }
    else
    {
        _S280 = (point_7.y) < (- margin_1.y);
    }
    if(_S280)
    {
        _S280 = true;
    }
    else
    {
        _S280 = _S278 > (ctx_1.extent_2.x + _S279);
    }
    if(_S280)
    {
        _S280 = true;
    }
    else
    {
        _S280 = (point_7.y) > (ctx_1.extent_2.y + margin_1.y);
    }
    if(_S280)
    {
        return 0.0f;
    }
    var _S281 : f32 = point_7.y;
    var _S282 : GooAnalyticBand_0 = gooBandAt_0(ctx_1, _S281, false, 0.0f);
    var _S283 : GooAnalyticBand_0 = gooBandAt_0(ctx_1, _S278, true, 0.0f);
    if(gooOutsideBand_0(ctx_1, _S278, 1.0f / pixels_1.x, _S282, false))
    {
        _S280 = gooOutsideBand_0(ctx_1, _S281, 1.0f / pixels_1.y, _S283, true);
    }
    else
    {
        _S280 = false;
    }
    if(_S280)
    {
        return 0.0f;
    }
    var axes_0 : array<vec2<f32>, i32(2)>;
    var axis_0 : u32 = u32(0);
    for(;;)
    {
        if(axis_0 < u32(2))
        {
        }
        else
        {
            break;
        }
        var vertical_12 : bool = axis_0 == u32(1);
        var band_0 : GooAnalyticBand_0;
        if(vertical_12)
        {
            band_0 = _S283;
        }
        else
        {
            band_0 = _S282;
        }
        axes_0[axis_0] = gooAxisCoverage_0(ctx_1, point_7, pixels_1, band_0, vertical_12);
        axis_0 = axis_0 + u32(1);
    }
    var _S284 : f32 = axes_0[i32(0)].x;
    var _S285 : f32 = axes_0[i32(0)].y;
    var _S286 : f32 = axes_0[i32(1)].x;
    var _S287 : f32 = axes_0[i32(1)].y;
    return clamp(max(abs(_S284 * _S285 + _S286 * _S287) / max(_S285 + _S287, 0.0000152587890625f), min(abs(_S284), abs(_S286))), 0.0f, 1.0f);
}

fn gooEvaluateScissorPathRecord_0( recordBase_0 : u32,  screen_0 : vec2<f32>) -> f32
{
    var _S288 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(4)])));
    var _S289 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(5)])));
    var _S290 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(6)])));
    var _S291 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(7)])));
    var _S292 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(8)])));
    var _S293 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(9)])));
    var _S294 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(10)])));
    var _S295 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(11)])));
    var _S296 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(12)])));
    var _S297 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(13)])));
    var _S298 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(14)])));
    var _S299 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(15)])));
    var _S300 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(16)])));
    var _S301 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(17)])));
    var _S302 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(18)])));
    var _S303 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(19)])));
    var pathWordOffset_0 : u32 = gooScissorBuffer_0[recordBase_0 + u32(21)];
    var fillRule_1 : u32 = gooScissorBuffer_0[recordBase_0 + u32(22)];
    var _S304 : bool;
    if(_S299 > 0.0f)
    {
        _S304 = _S303 > 0.0f;
    }
    else
    {
        _S304 = false;
    }
    var borderCoverage_0 : f32;
    if(_S304)
    {
        var borderH_0 : vec3<f32> = vec3<f32>(screen_0, 1.0f);
        var borderCoverage_1 : f32 = gooRoundedRectCoverage_0(vec2<f32>(dot(vec3<f32>(_S296, _S297, _S298), borderH_0), dot(vec3<f32>(_S300, _S301, _S302), borderH_0)), vec2<f32>(_S299, _S303), vec4<f32>(0.0f), vec2<f32>(_S296, _S300), vec2<f32>(_S297, _S301));
        if(borderCoverage_1 <= 0.0f)
        {
            return 0.0f;
        }
        borderCoverage_0 = borderCoverage_1;
    }
    else
    {
        borderCoverage_0 = 1.0f;
    }
    var screenH_0 : vec3<f32> = vec3<f32>(screen_0, 1.0f);
    return gooEvaluatePathCoverage_0(pathWordOffset_0, fillRule_1, vec2<f32>(dot(vec3<f32>(_S288, _S289, _S290), screenH_0), dot(vec3<f32>(_S292, _S293, _S294), screenH_0)), vec2<f32>(_S291, _S295), true) * borderCoverage_0;
}

fn gooScissorRecordCoverage_0( recordIndex_0 : u32,  screen_1 : vec2<f32>) -> f32
{
    var recordTableBase_0 : u32 = gooScissorBuffer_0[u32(3)];
    if(recordIndex_0 >= gooScissorBuffer_0[u32(2)])
    {
        return 0.0f;
    }
    var entryBase_0 : u32 = recordTableBase_0 + recordIndex_0 * u32(24);
    var kind_0 : u32 = gooScissorBuffer_0[entryBase_0 + u32(20)];
    if(kind_0 == u32(0))
    {
        return 0.0f;
    }
    var _S305 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(1)])));
    var _S306 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(2)])));
    var _S307 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(3)])));
    var _S308 : f32 = screen_1.x;
    var _S309 : bool;
    if(_S308 < (bitcast<f32>((gooScissorBuffer_0[entryBase_0]))))
    {
        _S309 = true;
    }
    else
    {
        _S309 = (screen_1.y) < _S305;
    }
    if(_S309)
    {
        _S309 = true;
    }
    else
    {
        _S309 = _S308 >= _S306;
    }
    if(_S309)
    {
        _S309 = true;
    }
    else
    {
        _S309 = (screen_1.y) >= _S307;
    }
    if(_S309)
    {
        return 0.0f;
    }
    if(kind_0 == u32(1))
    {
        var _S310 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(17)])));
        var _S311 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(18)])));
        var _S312 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(19)])));
        if(_S308 >= (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(16)]))))
        {
            _S309 = (screen_1.y) >= _S310;
        }
        else
        {
            _S309 = false;
        }
        if(_S309)
        {
            _S309 = _S308 <= _S311;
        }
        else
        {
            _S309 = false;
        }
        if(_S309)
        {
            _S309 = (screen_1.y) <= _S312;
        }
        else
        {
            _S309 = false;
        }
        if(_S309)
        {
            return 1.0f;
        }
        var _S313 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(4)])));
        var _S314 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(5)])));
        var _S315 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(8)])));
        var _S316 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(9)])));
        var screenH_1 : vec3<f32> = vec3<f32>(screen_1, 1.0f);
        var size_3 : vec2<f32> = vec2<f32>((bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(7)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(11)]))));
        return gooRoundedRectCoverage_0(vec2<f32>(dot(vec3<f32>(_S313, _S314, (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(6)])))), screenH_1), dot(vec3<f32>(_S315, _S316, (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(10)])))), screenH_1)), size_3, gooNormalizeRadii_0(size_3, vec4<f32>((bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(12)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(13)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(14)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(15)]))))), vec2<f32>(_S313, _S315), vec2<f32>(_S314, _S316));
    }
    if(kind_0 == u32(3))
    {
        var _S317 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(17)])));
        var _S318 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(18)])));
        var _S319 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(19)])));
        if(_S308 >= (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(16)]))))
        {
            _S309 = (screen_1.y) >= _S317;
        }
        else
        {
            _S309 = false;
        }
        if(_S309)
        {
            _S309 = _S308 <= _S318;
        }
        else
        {
            _S309 = false;
        }
        if(_S309)
        {
            _S309 = (screen_1.y) <= _S319;
        }
        else
        {
            _S309 = false;
        }
        if(_S309)
        {
            return 1.0f;
        }
        var _S320 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(7)])));
        var _S321 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(11)])));
        var _S322 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(12)])));
        var _S323 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(13)])));
        var _S324 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(14)])));
        var _S325 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(15)])));
        var screenH_2 : vec3<f32> = vec3<f32>(screen_1, 1.0f);
        var _S326 : f32 = dot(vec3<f32>((bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(4)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(5)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(6)])))), screenH_2);
        var _S327 : f32 = dot(vec3<f32>((bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(8)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(9)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(10)])))), screenH_2);
        var cov_6 : f32;
        if(_S325 > 0.0f)
        {
            cov_6 = saturate(_S326 / _S325);
        }
        else
        {
            cov_6 = 1.0f;
        }
        if(_S322 > 0.0f)
        {
            cov_6 = cov_6 * saturate(_S327 / _S322);
        }
        if(_S323 > 0.0f)
        {
            cov_6 = cov_6 * saturate((_S320 - _S326) / _S323);
        }
        if(_S324 > 0.0f)
        {
            cov_6 = cov_6 * saturate((_S321 - _S327) / _S324);
        }
        return cov_6;
    }
    return gooEvaluateScissorPathRecord_0(entryBase_0, screen_1);
}

fn gooScissorChainCoverage_0( chainId_0 : u32,  fragPos_0 : vec2<f32>) -> f32
{
    if(chainId_0 == u32(0))
    {
        return 1.0f;
    }
    if(gooScissorBuffer_0[u32(2)] == u32(0))
    {
        return 1.0f;
    }
    var chainTableBase_0 : u32 = gooScissorBuffer_0[u32(1)];
    if(chainId_0 >= gooScissorBuffer_0[u32(0)])
    {
        return 0.0f;
    }
    var chainBase_0 : u32 = chainTableBase_0 + chainId_0 * u32(16);
    if(gooScissorBuffer_0[chainBase_0 + u32(11)] == u32(2))
    {
        return 0.0f;
    }
    var _S328 : u32 = min(gooScissorBuffer_0[chainBase_0], u32(10));
    if(_S328 == u32(0))
    {
        return 1.0f;
    }
    var _S329 : vec2<f32> = fragPos_0 * vec2<f32>((bitcast<f32>((gooScissorBuffer_0[chainBase_0 + u32(12)]))), (bitcast<f32>((gooScissorBuffer_0[chainBase_0 + u32(13)])))) + vec2<f32>((bitcast<f32>((gooScissorBuffer_0[chainBase_0 + u32(14)]))), (bitcast<f32>((gooScissorBuffer_0[chainBase_0 + u32(15)]))));
    var index_4 : u32 = u32(0);
    var coverage_1 : f32 = 1.0f;
    for(;;)
    {
        if(index_4 < _S328)
        {
        }
        else
        {
            break;
        }
        var coverage_2 : f32 = coverage_1 * gooScissorRecordCoverage_0(gooScissorBuffer_0[chainBase_0 + u32(1) + index_4], _S329);
        if(coverage_2 <= 0.0f)
        {
            return 0.0f;
        }
        index_4 = index_4 + u32(1);
        coverage_1 = coverage_2;
    }
    return coverage_1;
}

struct pixelOutput_0
{
    @location(0) output_0 : vec4<f32>,
};

struct pixelInput_0
{
    @location(0) texcoord_0 : vec2<f32>,
    @interpolate(flat) @location(1) glyphLoc_6 : u32,
    @interpolate(flat) @location(2) clipChains_0 : vec2<u32>,
    @interpolate(flat) @location(3) effectAndOrigin_0 : vec4<f32>,
    @interpolate(flat) @location(4) foreground_6 : vec4<f32>,
};

@fragment
fn main( _S330 : pixelInput_0, @builtin(position) fragPos_1 : vec4<f32>) -> pixelOutput_0
{
    var coverage_3 : f32;
    var color_0 : vec4<f32> = hb_gpu_paint_0(_S330.texcoord_0, _S330.glyphLoc_6, _S330.foreground_6, &(coverage_3));
    var _S331 : u32 = _S330.clipChains_0.x;
    var clipCoverage_0 : f32;
    if(_S331 != u32(0))
    {
        clipCoverage_0 = gooScissorChainCoverage_0(_S331, fragPos_1.xy);
    }
    else
    {
        clipCoverage_0 = 1.0f;
    }
    var _S332 : bool;
    if(clipCoverage_0 > 0.0f)
    {
        _S332 = (_S330.clipChains_0.y) != u32(0);
    }
    else
    {
        _S332 = false;
    }
    if(_S332)
    {
        clipCoverage_0 = clipCoverage_0 * gooScissorChainCoverage_0(_S330.clipChains_0.y, fragPos_1.xy);
    }
    var _S333 : pixelOutput_0 = pixelOutput_0( color_0 * vec4<f32>(clipCoverage_0) );
    return _S333;
}

