@binding(0) @group(1) var<storage, read> gooScissorBuffer_0 : array<u32>;

@binding(0) @group(0) var hb_gpu_atlas_0 : texture_2d<i32>;

var<private> offsets_0 : array<vec2<f32>, i32(4)> = array<vec2<f32>, i32(4)>( vec2<f32>(-1.0f, -1.0f), vec2<f32>(1.0f, -1.0f), vec2<f32>(1.0f, 1.0f), vec2<f32>(-1.0f, 1.0f) );
fn gooNormalizeRadii_0( size_0 : vec2<f32>,  source_0 : vec4<f32>) -> vec4<f32>
{
    if((all((source_0 <= vec4<f32>(0.0f)))))
    {
        return vec4<f32>(0.0f);
    }
    var result_0 : vec4<f32> = max(source_0, vec4<f32>(0.0f));
    var _S1 : f32 = result_0.x;
    var _S2 : f32 = result_0.y;
    var sum_0 : f32 = _S1 + _S2;
    var _S3 : f32 = size_0.x;
    var _S4 : bool;
    if(sum_0 > _S3)
    {
        _S4 = sum_0 > 0.0f;
    }
    else
    {
        _S4 = false;
    }
    var scale_0 : f32;
    if(_S4)
    {
        scale_0 = min(1.0f, _S3 / sum_0);
    }
    else
    {
        scale_0 = 1.0f;
    }
    var _S5 : f32 = result_0.w;
    var _S6 : f32 = result_0.z;
    var sum_1 : f32 = _S5 + _S6;
    if(sum_1 > _S3)
    {
        _S4 = sum_1 > 0.0f;
    }
    else
    {
        _S4 = false;
    }
    if(_S4)
    {
        scale_0 = min(scale_0, _S3 / sum_1);
    }
    var sum_2 : f32 = _S1 + _S5;
    var _S7 : f32 = size_0.y;
    if(sum_2 > _S7)
    {
        _S4 = sum_2 > 0.0f;
    }
    else
    {
        _S4 = false;
    }
    if(_S4)
    {
        scale_0 = min(scale_0, _S7 / sum_2);
    }
    var sum_3 : f32 = _S2 + _S6;
    if(sum_3 > _S7)
    {
        _S4 = sum_3 > 0.0f;
    }
    else
    {
        _S4 = false;
    }
    if(_S4)
    {
        scale_0 = min(scale_0, _S7 / sum_3);
    }
    return result_0 * vec4<f32>(scale_0);
}

fn gooTransformedEdgeCoverage_0( point_0 : vec2<f32>,  size_1 : vec2<f32>,  cornerRadii_0 : vec4<f32>,  pointDx_0 : vec2<f32>,  pointDy_0 : vec2<f32>) -> f32
{
    var _S8 : vec2<f32> = size_1 * vec2<f32>(0.5f);
    var centered_0 : vec2<f32> = point_0 - _S8;
    var _S9 : bool = (centered_0.x) < 0.0f;
    var radius_0 : f32;
    if(_S9)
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
    var q_0 : vec2<f32> = abs(centered_0) - _S8 + vec2<f32>(radius_0);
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
    var _S10 : f32;
    if(_S9)
    {
        _S10 = -1.0f;
    }
    else
    {
        _S10 = 1.0f;
    }
    var _S11 : f32;
    if((centered_0.y) < 0.0f)
    {
        _S11 = -1.0f;
    }
    else
    {
        _S11 = 1.0f;
    }
    var normal_2 : vec2<f32> = normal_1 * vec2<f32>(_S10, _S11);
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
    var _S12 : f32 = gradient_0.x;
    var _S13 : f32 = gradient_0.y;
    var span_0 : vec2<f32> = vec2<f32>(max(_S12, _S13), max(min(_S12, _S13), 9.99999997475242708e-07f * width_0)) / vec2<f32>(width_0);
    var offset_0 : f32 = distance_0 / width_0;
    var _S14 : f32 = span_0.x;
    var _S15 : f32 = span_0.y;
    var _S16 : f32 = abs(offset_0);
    var _S17 : f32 = max((_S14 + _S15) * 0.5f - _S16, 0.0f);
    var tail_0 : f32 = _S17 * _S17 / (2.0f * _S14 * _S15);
    if(_S16 <= ((_S14 - _S15) * 0.5f))
    {
        radius_0 = 0.5f + offset_0 / _S14;
    }
    else
    {
        if(offset_0 > 0.0f)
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

fn gooCornerCut_0( offset_1 : vec2<f32>,  radius_1 : f32,  extent_0 : vec2<f32>) -> f32
{
    var _S18 : vec2<f32> = vec2<f32>(radius_1);
    var _S19 : vec2<f32> = offset_1 + _S18;
    var _S20 : vec2<f32> = vec2<f32>(0.0f);
    var low_0 : vec2<f32> = clamp(_S19 - extent_0, _S20, _S18);
    var high_0 : vec2<f32> = clamp(_S19 + extent_0, _S20, _S18);
    if((any((high_0 <= low_0))))
    {
        return 0.0f;
    }
    var _S21 : f32 = high_0.y;
    var _S22 : f32 = low_0.x;
    var _S23 : f32 = high_0.x;
    var first_0 : f32 = clamp(sqrt((radius_1 - _S21) * (radius_1 + _S21)), _S22, _S23);
    var _S24 : f32 = low_0.y;
    var second_0 : f32 = clamp(sqrt((radius_1 - _S24) * (radius_1 + _S24)), _S22, _S23);
    var firstHeight_0 : f32 = sqrt((radius_1 - first_0) * (radius_1 + first_0));
    var secondHeight_0 : f32 = sqrt((radius_1 - second_0) * (radius_1 + second_0));
    var _S25 : f32 = second_0 - first_0;
    var angle_0 : f32 = 2.0f * asin(min(length(vec2<f32>(_S25, firstHeight_0 - secondHeight_0)) / max(2.0f * radius_1, 9.99999997475242708e-07f), 1.0f));
    var angleSquared_0 : f32 = angle_0 * angle_0;
    var _S26 : f32 = _S21 - _S24;
    return (_S23 - _S22) * _S26 - (_S26 * (first_0 - _S22) + _S25 * ((firstHeight_0 + secondHeight_0) * 0.5f - _S24) + radius_1 * radius_1 * angle_0 * angleSquared_0 / 12.0f * (1.0f - angleSquared_0 / 20.0f + angleSquared_0 * angleSquared_0 / 840.0f));
}

fn gooRoundedRectCoverage_0( point_1 : vec2<f32>,  size_2 : vec2<f32>,  cornerRadii_1 : vec4<f32>,  pointDx_1 : vec2<f32>,  pointDy_1 : vec2<f32>) -> f32
{
    var _S27 : f32 = pointDx_1.y;
    var _S28 : f32 = pointDy_1.x;
    var _S29 : f32 = pointDx_1.x;
    var _S30 : f32 = pointDy_1.y;
    if((abs(_S27) + abs(_S28)) > (0.00009999999747379f * (abs(_S29) + abs(_S30))))
    {
        return gooTransformedEdgeCoverage_0(point_1, size_2, cornerRadii_1, pointDx_1, pointDy_1);
    }
    var _S31 : vec2<f32> = vec2<f32>(0.5f);
    var extent_1 : vec2<f32> = max(_S31 * vec2<f32>(length(vec2<f32>(_S29, _S28)), length(vec2<f32>(_S27, _S30))), vec2<f32>(0.00009999999747379f));
    var _S32 : f32 = cornerRadii_1.x;
    var _S33 : f32 = cornerRadii_1.y;
    var _S34 : f32 = cornerRadii_1.z;
    var _S35 : f32 = cornerRadii_1.w;
    var _S36 : f32 = max(max(_S32, _S33), max(_S34, _S35));
    var interiorMargin_0 : vec2<f32> = vec2<f32>(_S36) + extent_1;
    var _S37 : bool;
    if((all((point_1 >= interiorMargin_0))))
    {
        _S37 = (all((point_1 <= (size_2 - interiorMargin_0))));
    }
    else
    {
        _S37 = false;
    }
    if(_S37)
    {
        return 1.0f;
    }
    var _S38 : vec2<f32> = size_2 * _S31;
    var centered_1 : vec2<f32> = point_1 - _S38;
    var _S39 : vec2<f32> = vec2<f32>(2.0f) * extent_1;
    var overlap_0 : vec2<f32> = min(saturate(_S31 + (_S38 - abs(centered_1)) / _S39), size_2 / _S39);
    if(_S36 <= 0.0f)
    {
        return saturate(overlap_0.x * overlap_0.y);
    }
    var _S40 : f32 = centered_1.x;
    var _S41 : f32 = centered_1.y;
    var _S42 : array<vec2<f32>, i32(4)> = array<vec2<f32>, i32(4)>( (vec2<f32>(0) - centered_1) - _S38, vec2<f32>(_S40, - _S41) - _S38, centered_1 - _S38, vec2<f32>(- _S40, _S41) - _S38 );
    var _S43 : array<f32, i32(4)> = array<f32, i32(4)>( _S32, _S33, _S34, _S35 );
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
        var _S44 : i32 = corner_0;
        if((_S43[corner_0]) > 0.0f)
        {
            cut_0 = cut_0 + gooCornerCut_0(_S42[corner_0], _S43[_S44], extent_1);
        }
        corner_0 = corner_0 + i32(1);
    }
    return saturate(overlap_0.x * overlap_0.y - cut_0 / (4.0f * extent_1.x * extent_1.y));
}

fn gooScissorRecordCoverage_0( recordIndex_0 : u32,  screen_0 : vec2<f32>) -> f32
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
    var _S45 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(1)])));
    var _S46 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(2)])));
    var _S47 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(3)])));
    var _S48 : f32 = screen_0.x;
    var _S49 : bool;
    if(_S48 < (bitcast<f32>((gooScissorBuffer_0[entryBase_0]))))
    {
        _S49 = true;
    }
    else
    {
        _S49 = (screen_0.y) < _S45;
    }
    if(_S49)
    {
        _S49 = true;
    }
    else
    {
        _S49 = _S48 >= _S46;
    }
    if(_S49)
    {
        _S49 = true;
    }
    else
    {
        _S49 = (screen_0.y) >= _S47;
    }
    if(_S49)
    {
        return 0.0f;
    }
    if(kind_0 == u32(1))
    {
        var _S50 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(17)])));
        var _S51 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(18)])));
        var _S52 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(19)])));
        if(_S48 >= (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(16)]))))
        {
            _S49 = (screen_0.y) >= _S50;
        }
        else
        {
            _S49 = false;
        }
        if(_S49)
        {
            _S49 = _S48 <= _S51;
        }
        else
        {
            _S49 = false;
        }
        if(_S49)
        {
            _S49 = (screen_0.y) <= _S52;
        }
        else
        {
            _S49 = false;
        }
        if(_S49)
        {
            return 1.0f;
        }
        var _S53 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(4)])));
        var _S54 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(5)])));
        var _S55 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(8)])));
        var _S56 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(9)])));
        var screenH_0 : vec3<f32> = vec3<f32>(screen_0, 1.0f);
        var size_3 : vec2<f32> = vec2<f32>((bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(7)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(11)]))));
        return gooRoundedRectCoverage_0(vec2<f32>(dot(vec3<f32>(_S53, _S54, (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(6)])))), screenH_0), dot(vec3<f32>(_S55, _S56, (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(10)])))), screenH_0)), size_3, gooNormalizeRadii_0(size_3, vec4<f32>((bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(12)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(13)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(14)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(15)]))))), vec2<f32>(_S53, _S55), vec2<f32>(_S54, _S56));
    }
    if(kind_0 == u32(3))
    {
        var _S57 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(17)])));
        var _S58 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(18)])));
        var _S59 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(19)])));
        if(_S48 >= (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(16)]))))
        {
            _S49 = (screen_0.y) >= _S57;
        }
        else
        {
            _S49 = false;
        }
        if(_S49)
        {
            _S49 = _S48 <= _S58;
        }
        else
        {
            _S49 = false;
        }
        if(_S49)
        {
            _S49 = (screen_0.y) <= _S59;
        }
        else
        {
            _S49 = false;
        }
        if(_S49)
        {
            return 1.0f;
        }
        var _S60 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(7)])));
        var _S61 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(11)])));
        var _S62 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(12)])));
        var _S63 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(13)])));
        var _S64 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(14)])));
        var _S65 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(15)])));
        var screenH_1 : vec3<f32> = vec3<f32>(screen_0, 1.0f);
        var _S66 : f32 = dot(vec3<f32>((bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(4)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(5)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(6)])))), screenH_1);
        var _S67 : f32 = dot(vec3<f32>((bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(8)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(9)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(10)])))), screenH_1);
        var cov_0 : f32;
        if(_S65 > 0.0f)
        {
            cov_0 = saturate(_S66 / _S65);
        }
        else
        {
            cov_0 = 1.0f;
        }
        if(_S62 > 0.0f)
        {
            cov_0 = cov_0 * saturate(_S67 / _S62);
        }
        if(_S63 > 0.0f)
        {
            cov_0 = cov_0 * saturate((_S60 - _S66) / _S63);
        }
        if(_S64 > 0.0f)
        {
            cov_0 = cov_0 * saturate((_S61 - _S67) / _S64);
        }
        return cov_0;
    }
    return 1.0f;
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
    var _S68 : u32 = min(gooScissorBuffer_0[chainBase_0], u32(10));
    if(_S68 == u32(0))
    {
        return 1.0f;
    }
    var _S69 : vec2<f32> = fragPos_0 * vec2<f32>((bitcast<f32>((gooScissorBuffer_0[chainBase_0 + u32(12)]))), (bitcast<f32>((gooScissorBuffer_0[chainBase_0 + u32(13)])))) + vec2<f32>((bitcast<f32>((gooScissorBuffer_0[chainBase_0 + u32(14)]))), (bitcast<f32>((gooScissorBuffer_0[chainBase_0 + u32(15)]))));
    var index_0 : u32 = u32(0);
    var coverage_0 : f32 = 1.0f;
    for(;;)
    {
        if(index_0 < _S68)
        {
        }
        else
        {
            break;
        }
        var coverage_1 : f32 = coverage_0 * gooScissorRecordCoverage_0(gooScissorBuffer_0[chainBase_0 + u32(1) + index_0], _S69);
        if(coverage_1 <= 0.0f)
        {
            return 0.0f;
        }
        index_0 = index_0 + u32(1);
        coverage_0 = coverage_1;
    }
    return coverage_0;
}

fn texelFetch_0( atlas_0 : texture_2d<i32>,  offset_2 : i32) -> vec4<i32>
{
    var _S70 : vec3<i32> = vec3<i32>(offset_2 % i32(1024), offset_2 / i32(1024), i32(0));
    return (textureLoad((atlas_0), ((_S70)).xy, ((_S70)).z));
}

fn hb_gpu_fetch_0( offset_3 : i32) -> vec4<i32>
{
    return texelFetch_0(hb_gpu_atlas_0, offset_3);
}

fn _hb_gpu_calc_root_code_0( y1_0 : f32,  y2_0 : f32,  y3_0 : f32) -> u32
{
    return (((u32(11892) >> ((((((((bitcast<u32>((y3_0))) >> (u32(29)))) & (u32(4)))) | ((((((((((bitcast<u32>((y2_0))) >> (u32(30)))) & (u32(2)))) | ((((((bitcast<u32>((y1_0))) >> (u32(31)))) & (u32(4294967293))))))) & (u32(4294967291)))))))))) & (u32(257)));
}

fn _hb_gpu_solve_horiz_poly_0( a_0 : vec2<f32>,  b_0 : vec2<f32>,  p1_0 : vec2<f32>) -> vec2<f32>
{
    var _S71 : f32 = a_0.y;
    var ra_0 : f32 = 1.0f / _S71;
    var _S72 : f32 = b_0.y;
    var rb_0 : f32 = 0.5f / _S72;
    var _S73 : f32 = p1_0.y;
    var d_0 : f32 = sqrt(max(_S72 * _S72 - _S71 * _S73, 0.0f));
    var _S74 : f32 = (_S72 - d_0) * ra_0;
    var _S75 : f32 = (_S72 + d_0) * ra_0;
    var t1_0 : f32;
    var t2_0 : f32;
    if(_S71 == 0.0f)
    {
        var t2_1 : f32 = _S73 * rb_0;
        t1_0 = t2_1;
        t2_0 = t2_1;
    }
    else
    {
        t1_0 = _S74;
        t2_0 = _S75;
    }
    var _S76 : f32 = a_0.x;
    var _S77 : f32 = b_0.x * 2.0f;
    var _S78 : f32 = p1_0.x;
    return vec2<f32>((_S76 * t1_0 - _S77) * t1_0 + _S78, (_S76 * t2_0 - _S77) * t2_0 + _S78);
}

fn _hb_gpu_solve_vert_poly_0( a_1 : vec2<f32>,  b_1 : vec2<f32>,  p1_1 : vec2<f32>) -> vec2<f32>
{
    var _S79 : f32 = a_1.x;
    var ra_1 : f32 = 1.0f / _S79;
    var _S80 : f32 = b_1.x;
    var rb_1 : f32 = 0.5f / _S80;
    var _S81 : f32 = p1_1.x;
    var d_1 : f32 = sqrt(max(_S80 * _S80 - _S79 * _S81, 0.0f));
    var _S82 : f32 = (_S80 - d_1) * ra_1;
    var _S83 : f32 = (_S80 + d_1) * ra_1;
    var t1_1 : f32;
    var t2_2 : f32;
    if(_S79 == 0.0f)
    {
        var t2_3 : f32 = _S81 * rb_1;
        t1_1 = t2_3;
        t2_2 = t2_3;
    }
    else
    {
        t1_1 = _S82;
        t2_2 = _S83;
    }
    var _S84 : f32 = a_1.y;
    var _S85 : f32 = b_1.y * 2.0f;
    var _S86 : f32 = p1_1.y;
    return vec2<f32>((_S84 * t1_1 - _S85) * t1_1 + _S86, (_S84 * t2_2 - _S85) * t2_2 + _S86);
}

fn _hb_gpu_calc_coverage_0( xcov_0 : f32,  ycov_0 : f32,  xwgt_0 : f32,  ywgt_0 : f32) -> f32
{
    return clamp(max(abs(xcov_0 * xwgt_0 + ycov_0 * ywgt_0) / max(xwgt_0 + ywgt_0, 0.0000152587890625f), min(abs(xcov_0), abs(ycov_0))), 0.0f, 1.0f);
}

fn gooSlugSampleHoisted_0( renderCoord_0 : vec2<f32>,  pixelsPerEm_0 : vec2<f32>,  glyphLoc_0 : i32,  bandBase_0 : i32,  numHBands_0 : i32,  numVBands_0 : i32,  bandScale_0 : vec2<f32>,  bandOffset_0 : vec2<f32>,  cachedHBand_0 : ptr<function, i32>,  hbandData_0 : ptr<function, vec4<i32>>,  cachedVBand_0 : ptr<function, i32>,  vbandData_0 : ptr<function, vec4<i32>>) -> f32
{
    var ywgt_1 : f32;
    var ycov_1 : f32;
    var ywgt_2 : f32;
    var ycov_2 : f32;
    var cov_1 : vec2<f32>;
    var bandIndex_0 : vec2<i32> = clamp(vec2<i32>(renderCoord_0 * bandScale_0 + bandOffset_0), vec2<i32>(i32(0), i32(0)), vec2<i32>(numVBands_0 - i32(1), numHBands_0 - i32(1)));
    var _S87 : i32 = bandIndex_0.y;
    if(_S87 != (*cachedHBand_0))
    {
        (*hbandData_0) = hb_gpu_fetch_0(bandBase_0 + _S87);
        (*cachedHBand_0) = _S87;
    }
    var _S88 : i32 = (*hbandData_0).x;
    var hLeftRay_0 : bool = (renderCoord_0.x) < (f32((*hbandData_0).w) * 0.25f);
    var ci_0 : i32;
    if(hLeftRay_0)
    {
        ci_0 = (*hbandData_0).z;
    }
    else
    {
        ci_0 = (*hbandData_0).y;
    }
    var _S89 : i32 = ci_0 + i32(32768);
    var xwgt_1 : f32 = 0.0f;
    ci_0 = i32(0);
    var xcov_1 : f32 = 0.0f;
    for(;;)
    {
        if(ci_0 < _S88)
        {
        }
        else
        {
            break;
        }
        var _S90 : i32 = glyphLoc_0 + (hb_gpu_fetch_0(glyphLoc_0 + _S89 + ci_0).x + i32(32768));
        var q12_0 : vec4<f32> = vec4<f32>(hb_gpu_fetch_0(_S90)) * vec4<f32>(0.25f);
        var q3_0 : vec2<f32> = vec2<f32>(hb_gpu_fetch_0(_S90 + i32(1)).xy) * vec2<f32>(0.25f);
        var p12_0 : vec4<f32> = q12_0 - vec4<f32>(renderCoord_0, renderCoord_0);
        var p3_0 : vec2<f32> = q3_0 - renderCoord_0;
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
            var _S91 : vec2<f32> = q12_0.xy;
            var _S92 : vec2<f32> = q12_0.zw;
            var r_0 : vec2<f32> = _hb_gpu_solve_horiz_poly_0(_S91 - _S92 * vec2<f32>(2.0f) + q3_0, _S91 - _S92, p12_0.xy) * vec2<f32>(pixelsPerEm_0.x);
            if(hLeftRay_0)
            {
                cov_1 = clamp(vec2<f32>(0.5f) - r_0, vec2<f32>(0.0f), vec2<f32>(1.0f));
            }
            else
            {
                cov_1 = clamp(r_0 + vec2<f32>(0.5f), vec2<f32>(0.0f), vec2<f32>(1.0f));
            }
            if(((code_0 & (u32(1)))) != u32(0))
            {
                var xcov_2 : f32 = xcov_1 + cov_1.x;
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
                var xcov_3 : f32 = ycov_1 - cov_1.y;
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
    var _S93 : i32 = bandIndex_0.x;
    if(_S93 != (*cachedVBand_0))
    {
        (*vbandData_0) = hb_gpu_fetch_0(bandBase_0 + numHBands_0 + _S93);
        (*cachedVBand_0) = _S93;
    }
    var _S94 : i32 = (*vbandData_0).x;
    var vLeftRay_0 : bool = (renderCoord_0.y) < (f32((*vbandData_0).w) * 0.25f);
    if(vLeftRay_0)
    {
        ci_0 = (*vbandData_0).z;
    }
    else
    {
        ci_0 = (*vbandData_0).y;
    }
    var _S95 : i32 = ci_0 + i32(32768);
    ywgt_1 = 0.0f;
    ci_0 = i32(0);
    ycov_1 = 0.0f;
    for(;;)
    {
        if(ci_0 < _S94)
        {
        }
        else
        {
            break;
        }
        var _S96 : i32 = glyphLoc_0 + (hb_gpu_fetch_0(glyphLoc_0 + _S95 + ci_0).x + i32(32768));
        var q12_1 : vec4<f32> = vec4<f32>(hb_gpu_fetch_0(_S96)) * vec4<f32>(0.25f);
        var q3_1 : vec2<f32> = vec2<f32>(hb_gpu_fetch_0(_S96 + i32(1)).xy) * vec2<f32>(0.25f);
        var p12_1 : vec4<f32> = q12_1 - vec4<f32>(renderCoord_0, renderCoord_0);
        var p3_1 : vec2<f32> = q3_1 - renderCoord_0;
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
            var _S97 : vec2<f32> = q12_1.xy;
            var _S98 : vec2<f32> = q12_1.zw;
            var r_1 : vec2<f32> = _hb_gpu_solve_vert_poly_0(_S97 - _S98 * vec2<f32>(2.0f) + q3_1, _S97 - _S98, p12_1.xy) * vec2<f32>(pixelsPerEm_0.y);
            if(vLeftRay_0)
            {
                cov_1 = clamp(vec2<f32>(0.5f) - r_1, vec2<f32>(0.0f), vec2<f32>(1.0f));
            }
            else
            {
                cov_1 = clamp(r_1 + vec2<f32>(0.5f), vec2<f32>(0.0f), vec2<f32>(1.0f));
            }
            if(((code_1 & (u32(1)))) != u32(0))
            {
                var ycov_3 : f32 = ycov_1 - cov_1.x;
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
                var ycov_5 : f32 = ycov_2 + cov_1.y;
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

fn gooEvaluateSlugGlyph_0( texcoord_0 : vec2<f32>,  emsPerPixel_0 : vec2<f32>,  pixelsPerEm_1 : vec2<f32>,  dx_0 : vec2<f32>,  dy_0 : vec2<f32>,  glyphLocU_0 : u32,  discarded_0 : ptr<function, bool>) -> f32
{
    (*discarded_0) = false;
    var glyphLoc_1 : i32 = i32(glyphLocU_0);
    var header1_0 : vec4<i32> = hb_gpu_fetch_0(glyphLoc_1 + i32(1));
    var ext_0 : vec4<f32> = vec4<f32>(hb_gpu_fetch_0(glyphLoc_1)) * vec4<f32>(0.25f);
    var pad_0 : vec2<f32> = abs(dx_0) + abs(dy_0) + vec2<f32>(0.5f) / max(pixelsPerEm_1, vec2<f32>(0.00009999999747379f));
    var numHBands_1 : i32 = header1_0.x;
    var numVBands_1 : i32 = header1_0.y;
    var _S99 : bool;
    if(numHBands_1 <= i32(0))
    {
        _S99 = true;
    }
    else
    {
        _S99 = numVBands_1 <= i32(0);
    }
    if(_S99)
    {
        _S99 = true;
    }
    else
    {
        _S99 = (texcoord_0.x + pad_0.x) < (ext_0.x);
    }
    if(_S99)
    {
        _S99 = true;
    }
    else
    {
        _S99 = (texcoord_0.x - pad_0.x) > (ext_0.z);
    }
    if(_S99)
    {
        _S99 = true;
    }
    else
    {
        _S99 = (texcoord_0.y + pad_0.y) < (ext_0.y);
    }
    if(_S99)
    {
        _S99 = true;
    }
    else
    {
        _S99 = (texcoord_0.y - pad_0.y) > (ext_0.w);
    }
    if(_S99)
    {
        (*discarded_0) = true;
        return 0.0f;
    }
    var _S100 : vec2<f32> = ext_0.xy;
    var bandScale_1 : vec2<f32> = vec2<f32>(f32(numVBands_1), f32(numHBands_1)) / max(ext_0.zw - _S100, vec2<f32>(0.0000152587890625f));
    var bandOffset_1 : vec2<f32> = (vec2<f32>(0) - _S100) * bandScale_1;
    var bandBase_1 : i32 = glyphLoc_1 + i32(2);
    var cachedHBand_1 : i32 = i32(-1);
    var cachedVBand_1 : i32 = i32(-1);
    var _S101 : vec4<i32> = vec4<i32>(i32(0));
    var hbandData_1 : vec4<i32> = _S101;
    var vbandData_1 : vec4<i32> = _S101;
    var ppem_0 : f32 = min(f32(header1_0.z), f32(header1_0.w)) / max(max(emsPerPixel_0.x, emsPerPixel_0.y), 9.99999997475242708e-07f);
    if(ppem_0 >= 16.0f)
    {
        var _S102 : f32 = gooSlugSampleHoisted_0(texcoord_0, pixelsPerEm_1, glyphLoc_1, bandBase_1, numHBands_1, numVBands_1, bandScale_1, bandOffset_1, &(cachedHBand_1), &(hbandData_1), &(cachedVBand_1), &(vbandData_1));
        return _S102;
    }
    var _S103 : vec2<f32> = pixelsPerEm_1 * vec2<f32>(2.0f);
    var sampleIndex_0 : i32 = i32(0);
    var msaa_0 : f32 = 0.0f;
    for(;;)
    {
        if(sampleIndex_0 < i32(4))
        {
        }
        else
        {
            break;
        }
        var _S104 : f32 = gooSlugSampleHoisted_0(texcoord_0 + vec2<f32>(offsets_0[sampleIndex_0].x) * dx_0 + vec2<f32>(offsets_0[sampleIndex_0].y) * dy_0, _S103, glyphLoc_1, bandBase_1, numHBands_1, numVBands_1, bandScale_1, bandOffset_1, &(cachedHBand_1), &(hbandData_1), &(cachedVBand_1), &(vbandData_1));
        var msaa_1 : f32 = msaa_0 + _S104;
        sampleIndex_0 = sampleIndex_0 + i32(1);
        msaa_0 = msaa_1;
    }
    var msaa_2 : f32 = msaa_0 * 0.25f;
    if(ppem_0 <= 8.0f)
    {
        return msaa_2;
    }
    var single_0 : f32 = gooSlugSampleHoisted_0(texcoord_0, pixelsPerEm_1, glyphLoc_1, bandBase_1, numHBands_1, numVBands_1, bandScale_1, bandOffset_1, &(cachedHBand_1), &(hbandData_1), &(cachedVBand_1), &(vbandData_1));
    return mix(single_0, msaa_2, smoothstep(16.0f, 8.0f, ppem_0));
}

fn gooTextContrast_0( coverage_2 : f32,  foreground_0 : vec3<f32>) -> f32
{
    var brightness_0 : f32 = dot(foreground_0, vec3<f32>(0.30000001192092896f, 0.5899999737739563f, 0.10999999940395355f));
    var contrast_0 : f32 = clamp(4.0f * (0.75f - brightness_0), 0.0f, 1.0f);
    var alpha_0 : f32 = coverage_2 * (contrast_0 + 1.0f) / (coverage_2 * contrast_0 + 1.0f);
    return alpha_0 + alpha_0 * (1.0f - alpha_0) * ((0.14805442094802856f * brightness_0 + -0.89459449052810669f) * alpha_0 + 1.47590804100036621f * brightness_0 + -0.32466822862625122f);
}

struct pixelOutput_0
{
    @location(0) output_0 : vec4<f32>,
};

struct pixelInput_0
{
    @location(0) texcoord_1 : vec2<f32>,
    @interpolate(flat) @location(1) glyphLoc_2 : u32,
    @interpolate(flat) @location(2) clipChains_0 : vec2<u32>,
    @interpolate(flat) @location(3) effectAndOrigin_0 : vec4<f32>,
    @interpolate(flat) @location(4) foreground_1 : vec4<f32>,
};

@fragment
fn main( _S105 : pixelInput_0, @builtin(position) fragPos_1 : vec4<f32>) -> pixelOutput_0
{
    var _S106 : vec2<f32> = dpdx(_S105.texcoord_1);
    var _S107 : vec2<f32> = dpdy(_S105.texcoord_1);
    var emsPerPixel_1 : vec2<f32> = abs(_S106) + abs(_S107);
    var pixelsPerEm_2 : vec2<f32> = vec2<f32>(1.0f) / emsPerPixel_1;
    var _S108 : vec2<f32> = vec2<f32>(0.25f);
    var dx_1 : vec2<f32> = _S106 * _S108;
    var dy_1 : vec2<f32> = _S107 * _S108;
    var _S109 : u32 = _S105.clipChains_0.x;
    var clipCoverage_0 : f32;
    if(_S109 != u32(0))
    {
        clipCoverage_0 = gooScissorChainCoverage_0(_S109, fragPos_1.xy);
    }
    else
    {
        clipCoverage_0 = 1.0f;
    }
    var _S110 : bool;
    if(clipCoverage_0 > 0.0f)
    {
        _S110 = (_S105.clipChains_0.y) != u32(0);
    }
    else
    {
        _S110 = false;
    }
    if(_S110)
    {
        clipCoverage_0 = clipCoverage_0 * gooScissorChainCoverage_0(_S105.clipChains_0.y, fragPos_1.xy);
    }
    if(clipCoverage_0 <= 0.0f)
    {
        discard;
    }
    var discarded_1 : bool = false;
    var coverage_3 : f32 = gooEvaluateSlugGlyph_0(_S105.texcoord_1, emsPerPixel_1, pixelsPerEm_2, dx_1, dy_1, _S105.glyphLoc_2, &(discarded_1));
    if(discarded_1)
    {
        _S110 = true;
    }
    else
    {
        _S110 = coverage_3 <= 0.0f;
    }
    if(_S110)
    {
        discard;
    }
    var alpha_1 : f32 = clamp(_S105.foreground_1.w, 0.0f, 1.0f);
    var rgb_0 : vec3<f32>;
    if(alpha_1 > 0.0f)
    {
        rgb_0 = clamp(_S105.foreground_1.xyz / vec3<f32>(alpha_1), vec3<f32>(0.0f), vec3<f32>(1.0f));
    }
    else
    {
        rgb_0 = vec3<f32>(0.0f);
    }
    var _S111 : pixelOutput_0 = pixelOutput_0( _S105.foreground_1 * vec4<f32>((gooTextContrast_0(clamp(coverage_3, 0.0f, 1.0f), rgb_0) * clipCoverage_0)) );
    return _S111;
}

