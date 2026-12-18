@binding(0) @group(1) var<storage, read> gooScissorBuffer_0 : array<u32>;

struct GooPrimitiveRecord_std430_0
{
    @align(16) rect_0 : vec4<f32>,
    @align(16) transform0_0 : vec4<f32>,
    @align(16) transform1_0 : vec4<f32>,
    @align(16) radii_0 : vec4<f32>,
    @align(16) params_0 : vec4<f32>,
    @align(16) stopPositions_0 : vec4<f32>,
    @align(16) packedColors_0 : vec4<u32>,
    @align(16) packedColorsExtra_0 : vec4<u32>,
};

@binding(0) @group(2) var<storage, read> gooPrimitiveBuffer_0 : array<GooPrimitiveRecord_std430_0>;

@binding(0) @group(0) var imageTexture_texture_0 : texture_2d<f32>;

@binding(1) @group(0) var imageTexture_sampler_0 : sampler;

var<private> uv_0 : vec2<f32>;

var<private> gooScrollDither_0 : vec2<f32>;

var<private> gooClipDrawOrdinal_0 : u32;

var<private> gooPrimitiveRecordOrdinal_0 : u32;

var<private> gooFragmentPosition_0 : vec4<f32>;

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

fn gooClipCoverage_0() -> f32
{
    return gooScissorChainCoverage_0(gooClipDrawOrdinal_0, gooFragmentPosition_0.xy);
}

var<private> outColor_0 : vec4<f32>;

fn shadeSampledImage_0( uvDx_0 : vec2<f32>,  uvDy_0 : vec2<f32>)
{
    var sourceUv_0 : vec2<f32> = gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.xy + uv_0 * gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.zw;
    var uvScale_0 : vec2<f32> = gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.zw;
    var _S70 : bool;
    if((gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.y) > 0.5f)
    {
        _S70 = (any(((gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].stopPositions_0.xy) != vec2<f32>(1.0f))));
    }
    else
    {
        _S70 = false;
    }
    var sourceUv_1 : vec2<f32>;
    var uvScale_1 : vec2<f32>;
    if(_S70)
    {
        var edge_0 : vec2<f32> = (bitcast<vec2<f32>>((gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColors_0.xy)));
        var uvScale_2 : vec2<f32> = uvScale_0 * gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].stopPositions_0.xy;
        sourceUv_1 = clamp(sourceUv_0 * gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].stopPositions_0.xy, edge_0, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].stopPositions_0.xy - edge_0);
        uvScale_1 = uvScale_2;
    }
    else
    {
        sourceUv_1 = sourceUv_0;
        uvScale_1 = uvScale_0;
    }
    var _S71 : vec4<f32> = (textureSampleGrad((imageTexture_texture_0), (imageTexture_sampler_0), (sourceUv_1), (uvDx_0 * uvScale_1), (uvDy_0 * uvScale_1)));
    var opacity_0 : f32 = clamp(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.x, 0.0f, 1.0f);
    var alpha_0 : f32 = _S71.w * opacity_0;
    var colorScale_0 : f32;
    if((gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.y) > 0.5f)
    {
        colorScale_0 = opacity_0;
    }
    else
    {
        colorScale_0 = alpha_0;
    }
    outColor_0 = vec4<f32>(_S71.xyz * vec3<f32>(colorScale_0), alpha_0);
    return;
}

fn unpackColor_0( packedRgb_0 : u32,  packedAlpha_0 : u32,  alphaIndex_0 : u32) -> vec4<f32>
{
    return vec4<f32>(f32((packedRgb_0 & (u32(2047)))) / 2047.0f, f32((((packedRgb_0 >> (u32(11)))) & (u32(2047)))) / 2047.0f, f32((((packedRgb_0 >> (u32(22)))) & (u32(1023)))) / 1023.0f, f32((((packedAlpha_0 >> ((alphaIndex_0 * u32(10))))) & (u32(1023)))) / 1023.0f);
}

fn gooRoundedRectDistance_0( point_2 : vec2<f32>,  size_4 : vec2<f32>,  cornerRadii_2 : vec4<f32>) -> f32
{
    var _S72 : bool;
    if((size_4.x) <= 0.0f)
    {
        _S72 = true;
    }
    else
    {
        _S72 = (size_4.y) <= 0.0f;
    }
    if(_S72)
    {
        return 1.0e+06f;
    }
    var _S73 : vec2<f32> = size_4 * vec2<f32>(0.5f);
    var centered_2 : vec2<f32> = point_2 - _S73;
    var radius_2 : f32;
    if((centered_2.x) < 0.0f)
    {
        if((centered_2.y) < 0.0f)
        {
            radius_2 = cornerRadii_2.x;
        }
        else
        {
            radius_2 = cornerRadii_2.w;
        }
    }
    else
    {
        if((centered_2.y) < 0.0f)
        {
            radius_2 = cornerRadii_2.y;
        }
        else
        {
            radius_2 = cornerRadii_2.z;
        }
    }
    var q_1 : vec2<f32> = abs(centered_2) - _S73 + vec2<f32>(radius_2);
    return length(max(q_1, vec2<f32>(0.0f))) + min(max(q_1.x, q_1.y), 0.0f) - radius_2;
}

fn borderRoundedEdge_0( point_3 : vec2<f32>,  size_5 : vec2<f32>) -> u32
{
    var _S74 : f32 = size_5.y;
    var _S75 : f32 = min(max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.x, 0.0f), _S74);
    var _S76 : f32 = size_5.x;
    var _S77 : f32 = min(max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.y, 0.0f), _S76);
    var _S78 : f32 = min(max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.z, 0.0f), max(_S74 - _S75, 0.0f));
    var _S79 : f32 = min(max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.w, 0.0f), max(_S76 - _S77, 0.0f));
    var distance_1 : f32 = point_3.y;
    var _S80 : bool;
    if(_S75 > 0.0f)
    {
        _S80 = distance_1 < 1.0e+06f;
    }
    else
    {
        _S80 = false;
    }
    var best_0 : f32;
    var edge_1 : u32;
    if(_S80)
    {
        best_0 = distance_1;
        edge_1 = u32(0);
    }
    else
    {
        best_0 = 1.0e+06f;
        edge_1 = u32(4);
    }
    var _S81 : f32 = point_3.x;
    var distance_2 : f32 = _S76 - _S81;
    if(_S77 > 0.0f)
    {
        _S80 = distance_2 < best_0;
    }
    else
    {
        _S80 = false;
    }
    if(_S80)
    {
        best_0 = distance_2;
        edge_1 = u32(1);
    }
    var distance_3 : f32 = _S74 - distance_1;
    if(_S78 > 0.0f)
    {
        _S80 = distance_3 < best_0;
    }
    else
    {
        _S80 = false;
    }
    if(_S80)
    {
        best_0 = distance_3;
        edge_1 = u32(2);
    }
    if(_S79 > 0.0f)
    {
        _S80 = _S81 < best_0;
    }
    else
    {
        _S80 = false;
    }
    if(_S80)
    {
        edge_1 = u32(3);
    }
    return edge_1;
}

fn borderEdgeColor_0( edge_2 : u32) -> vec4<f32>
{
    if(edge_2 == u32(0))
    {
        return unpackColor_0(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColors_0.x, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColors_0.w, u32(0));
    }
    if(edge_2 == u32(1))
    {
        return unpackColor_0(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColors_0.y, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColors_0.w, u32(1));
    }
    if(edge_2 == u32(2))
    {
        return unpackColor_0(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColors_0.z, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColors_0.w, u32(2));
    }
    return unpackColor_0(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColorsExtra_0.x, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColorsExtra_0.y, u32(0));
}

struct GooPrimitiveRecord_0
{
     rect_0 : vec4<f32>,
     transform0_0 : vec4<f32>,
     transform1_0 : vec4<f32>,
     radii_0 : vec4<f32>,
     params_0 : vec4<f32>,
     stopPositions_0 : vec4<f32>,
     packedColors_0 : vec4<u32>,
     packedColorsExtra_0 : vec4<u32>,
};

fn gradientStopPosition_0( index_1 : u32) -> f32
{
    var _S82 : GooPrimitiveRecord_std430_0 = gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0];
    var stops_0 : GooPrimitiveRecord_0;
    var _S83 : u32;
    if((gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColorsExtra_0.z) > u32(4))
    {
        var _S84 : GooPrimitiveRecord_std430_0 = gooPrimitiveBuffer_0[gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColorsExtra_0.w + index_1 / u32(4)];
        var _S85 : u32 = index_1 % u32(4);
        stops_0.rect_0 = _S84.rect_0;
        stops_0.transform0_0 = _S84.transform0_0;
        stops_0.transform1_0 = _S84.transform1_0;
        stops_0.radii_0 = _S84.radii_0;
        stops_0.params_0 = _S84.params_0;
        stops_0.stopPositions_0 = _S84.stopPositions_0;
        stops_0.packedColors_0 = _S84.packedColors_0;
        stops_0.packedColorsExtra_0 = _S84.packedColorsExtra_0;
        _S83 = _S85;
    }
    else
    {
        stops_0.rect_0 = _S82.rect_0;
        stops_0.transform0_0 = _S82.transform0_0;
        stops_0.transform1_0 = _S82.transform1_0;
        stops_0.radii_0 = _S82.radii_0;
        stops_0.params_0 = _S82.params_0;
        stops_0.stopPositions_0 = _S82.stopPositions_0;
        stops_0.packedColors_0 = _S82.packedColors_0;
        stops_0.packedColorsExtra_0 = _S82.packedColorsExtra_0;
        _S83 = index_1;
    }
    if(_S83 == u32(0))
    {
        return stops_0.stopPositions_0.x;
    }
    if(_S83 == u32(1))
    {
        return stops_0.stopPositions_0.y;
    }
    if(_S83 == u32(2))
    {
        return stops_0.stopPositions_0.z;
    }
    return stops_0.stopPositions_0.w;
}

fn gradientStopColor_0( index_2 : u32) -> vec4<f32>
{
    var _S86 : GooPrimitiveRecord_std430_0 = gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0];
    var stops_1 : GooPrimitiveRecord_0;
    var _S87 : u32;
    if((gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColorsExtra_0.z) > u32(4))
    {
        var _S88 : GooPrimitiveRecord_std430_0 = gooPrimitiveBuffer_0[gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColorsExtra_0.w + index_2 / u32(4)];
        var _S89 : u32 = index_2 % u32(4);
        stops_1.rect_0 = _S88.rect_0;
        stops_1.transform0_0 = _S88.transform0_0;
        stops_1.transform1_0 = _S88.transform1_0;
        stops_1.radii_0 = _S88.radii_0;
        stops_1.params_0 = _S88.params_0;
        stops_1.stopPositions_0 = _S88.stopPositions_0;
        stops_1.packedColors_0 = _S88.packedColors_0;
        stops_1.packedColorsExtra_0 = _S88.packedColorsExtra_0;
        _S87 = _S89;
    }
    else
    {
        stops_1.rect_0 = _S86.rect_0;
        stops_1.transform0_0 = _S86.transform0_0;
        stops_1.transform1_0 = _S86.transform1_0;
        stops_1.radii_0 = _S86.radii_0;
        stops_1.params_0 = _S86.params_0;
        stops_1.stopPositions_0 = _S86.stopPositions_0;
        stops_1.packedColors_0 = _S86.packedColors_0;
        stops_1.packedColorsExtra_0 = _S86.packedColorsExtra_0;
        _S87 = index_2;
    }
    if(_S87 == u32(0))
    {
        return unpackColor_0(stops_1.packedColors_0.x, stops_1.packedColors_0.w, u32(0));
    }
    if(_S87 == u32(1))
    {
        return unpackColor_0(stops_1.packedColors_0.y, stops_1.packedColors_0.w, u32(1));
    }
    if(_S87 == u32(2))
    {
        return unpackColor_0(stops_1.packedColors_0.z, stops_1.packedColors_0.w, u32(2));
    }
    return unpackColor_0(stops_1.packedColorsExtra_0.x, stops_1.packedColorsExtra_0.y, u32(0));
}

fn gradientInterpolateStops_0( value_0 : f32) -> vec4<f32>
{
    var count_0 : u32 = gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColorsExtra_0.z;
    if(value_0 < (gradientStopPosition_0(u32(0))))
    {
        return gradientStopColor_0(u32(0));
    }
    var low_1 : u32 = u32(1);
    var high_1 : u32 = count_0;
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
        if((gradientStopPosition_0(middle_0)) <= value_0)
        {
            low_1 = middle_0 + u32(1);
        }
        else
        {
            high_1 = middle_0;
        }
    }
    if(low_1 == count_0)
    {
        return gradientStopColor_0(count_0 - u32(1));
    }
    var _S90 : u32 = low_1 - u32(1);
    var left_0 : f32 = gradientStopPosition_0(_S90);
    return mix(gradientStopColor_0(_S90), gradientStopColor_0(low_1), vec4<f32>(clamp((value_0 - left_0) / (gradientStopPosition_0(low_1) - left_0), 0.0f, 1.0f)));
}

fn ditherBatchedGradient_0( color_0 : vec4<f32>) -> vec4<f32>
{
    var _S91 : f32 = color_0.w;
    if(_S91 <= 0.0f)
    {
        return color_0;
    }
    var _S92 : vec3<f32> = vec3<f32>(_S91);
    return vec4<f32>(saturate(saturate(color_0.xyz / _S92) + vec3<f32>(((fract(52.98291778564453125f * fract(dot(floor(gooFragmentPosition_0.xy + gooScrollDither_0), vec2<f32>(0.06711056083440781f, 0.00583714991807938f)))) - 0.5f) / 255.0f))) * _S92, _S91);
}

struct BatchedUiFragmentOutput_0
{
    @location(0) color_1 : vec4<f32>,
};

struct pixelInput_0
{
    @location(0) uv_1 : vec2<f32>,
    @interpolate(flat) @location(1) scrollDither_0 : vec2<f32>,
    @interpolate(flat) @location(2) scissorChainId_0 : u32,
    @interpolate(flat) @location(3) primitiveRecordOrdinal_0 : u32,
};

@fragment
fn main( _S93 : pixelInput_0, @builtin(position) position_0 : vec4<f32>) -> BatchedUiFragmentOutput_0
{
    uv_0 = _S93.uv_1;
    gooScrollDither_0 = _S93.scrollDither_0;
    gooClipDrawOrdinal_0 = _S93.scissorChainId_0;
    gooPrimitiveRecordOrdinal_0 = _S93.primitiveRecordOrdinal_0;
    gooFragmentPosition_0 = position_0;
    var uvDx_1 : vec2<f32> = dpdx(_S93.uv_1);
    var uvDy_1 : vec2<f32> = dpdy(_S93.uv_1);
    var clipCoverage_0 : f32 = gooClipCoverage_0();
    if(clipCoverage_0 <= 0.0f)
    {
        discard;
    }
    var kind_1 : u32 = ((((bitcast<u32>((gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].transform1_0.w))) >> (u32(1)))) & (u32(7)));
    var needInner_0 : bool;
    if(kind_1 > u32(4))
    {
        shadeSampledImage_0(uvDx_1, uvDy_1);
    }
    else
    {
        var size_6 : vec2<f32> = gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].rect_0.zw;
        var point_4 : vec2<f32> = _S93.uv_1 * size_6;
        var pointDx_2 : vec2<f32> = uvDx_1 * size_6;
        var pointDy_2 : vec2<f32> = uvDy_1 * size_6;
        var _S94 : bool = kind_1 == u32(2);
        var outerRadii_0 : vec4<f32>;
        if(_S94)
        {
            outerRadii_0 = gooNormalizeRadii_0(size_6, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].stopPositions_0);
        }
        else
        {
            if(kind_1 == u32(0))
            {
                outerRadii_0 = gooNormalizeRadii_0(size_6, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0);
            }
            else
            {
                outerRadii_0 = gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0;
            }
        }
        var _S95 : vec2<f32> = vec2<f32>(0.0f);
        var _S96 : vec4<f32> = vec4<f32>(0.0f);
        var innerRadii_0 : vec4<f32>;
        var innerInset_0 : vec2<f32>;
        var innerSize_0 : vec2<f32>;
        if(_S94)
        {
            var _S97 : f32 = size_6.y;
            var _S98 : f32 = min(max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.x, 0.0f), _S97);
            var _S99 : f32 = size_6.x;
            var _S100 : f32 = min(max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.y, 0.0f), _S99);
            var _S101 : f32 = min(max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.z, 0.0f), max(_S97 - _S98, 0.0f));
            var _S102 : f32 = min(max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.w, 0.0f), max(_S99 - _S100, 0.0f));
            var _S103 : f32 = max(_S98, _S100);
            var _S104 : f32 = max(_S101, _S102);
            var _S105 : vec2<f32> = vec2<f32>((max(max(max(outerRadii_0.x, outerRadii_0.y), max(outerRadii_0.z, outerRadii_0.w)), max(_S103, _S104)) + length(abs(pointDx_2) + abs(pointDy_2))));
            if((all((point_4 > _S105))))
            {
                needInner_0 = (all((point_4 < (size_6 - _S105))));
            }
            else
            {
                needInner_0 = false;
            }
            if(needInner_0)
            {
                discard;
            }
            var _S106 : vec2<f32> = vec2<f32>(_S102, _S98);
            var innerSize_1 : vec2<f32> = max(size_6 - vec2<f32>(_S102 + _S100, _S98 + _S101), _S95);
            if((innerSize_1.x) > 0.0f)
            {
                needInner_0 = (innerSize_1.y) > 0.0f;
            }
            else
            {
                needInner_0 = false;
            }
            if(needInner_0)
            {
                innerRadii_0 = gooNormalizeRadii_0(innerSize_1, max(outerRadii_0 - vec4<f32>(max(_S98, _S102), _S103, max(_S101, _S100), _S104), _S96));
            }
            else
            {
                innerRadii_0 = _S96;
            }
            innerInset_0 = _S106;
            innerSize_0 = innerSize_1;
        }
        else
        {
            if(kind_1 == u32(0))
            {
                needInner_0 = (gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.x) > 0.0f;
            }
            else
            {
                needInner_0 = false;
            }
            if(needInner_0)
            {
                needInner_0 = (gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.y) > 0.0f;
            }
            else
            {
                needInner_0 = false;
            }
            if(needInner_0)
            {
                var innerInset_1 : vec2<f32> = gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.xy;
                var innerSize_2 : vec2<f32> = max(size_6 - innerInset_1 * vec2<f32>(2.0f), _S95);
                if((innerSize_2.x) > 0.0f)
                {
                    needInner_0 = (innerSize_2.y) > 0.0f;
                }
                else
                {
                    needInner_0 = false;
                }
                if(needInner_0)
                {
                    innerRadii_0 = gooNormalizeRadii_0(innerSize_2, max(outerRadii_0 - vec4<f32>(max(innerInset_1.x, innerInset_1.y)), _S96));
                }
                else
                {
                    innerRadii_0 = _S96;
                }
                innerInset_0 = innerInset_1;
                innerSize_0 = innerSize_2;
            }
            else
            {
                needInner_0 = false;
                innerInset_0 = _S95;
                innerSize_0 = _S95;
                innerRadii_0 = _S96;
            }
        }
        var outerCoverage_0 : f32 = gooRoundedRectCoverage_0(point_4, size_6, outerRadii_0, pointDx_2, pointDy_2);
        var innerMask_0 : f32;
        if(needInner_0)
        {
            innerMask_0 = 1.0f - gooRoundedRectCoverage_0(point_4 - innerInset_0, innerSize_0, innerRadii_0, pointDx_2, pointDy_2);
        }
        else
        {
            innerMask_0 = 1.0f;
        }
        var backgroundCoverage_0 : f32;
        if(kind_1 == u32(0))
        {
            if((gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.x) > 0.0f)
            {
                needInner_0 = (gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.y) > 0.0f;
            }
            else
            {
                needInner_0 = false;
            }
            if(needInner_0)
            {
                var _S107 : f32 = min(1.0f - innerMask_0, outerCoverage_0);
                var remaining_0 : f32 = 1.0f - max(outerCoverage_0 - _S107, 0.0f);
                if(remaining_0 > 0.00000999999974738f)
                {
                    innerMask_0 = _S107 / remaining_0;
                }
                else
                {
                    innerMask_0 = 1.0f;
                }
                backgroundCoverage_0 = innerMask_0;
            }
            else
            {
                backgroundCoverage_0 = outerCoverage_0;
            }
            outColor_0 = unpackColor_0(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColors_0.x, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColors_0.w, u32(0)) * vec4<f32>(backgroundCoverage_0);
        }
        else
        {
            if(_S94)
            {
                var _S108 : f32 = max(outerCoverage_0 - (1.0f - innerMask_0), 0.0f);
                if((gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColorsExtra_0.z) != u32(0))
                {
                    if(needInner_0)
                    {
                        if((gooRoundedRectDistance_0(point_4 - innerInset_0, innerSize_0, innerRadii_0)) > (gooRoundedRectDistance_0(point_4, size_6, outerRadii_0)))
                        {
                        }
                        else
                        {
                            innerMask_0 = 0.0f;
                        }
                        backgroundCoverage_0 = innerMask_0;
                    }
                    else
                    {
                        backgroundCoverage_0 = 1.0f;
                    }
                    if(outerCoverage_0 > 0.0f)
                    {
                        innerMask_0 = _S108 / outerCoverage_0;
                    }
                    else
                    {
                        innerMask_0 = backgroundCoverage_0;
                    }
                    backgroundCoverage_0 = innerMask_0;
                }
                else
                {
                    backgroundCoverage_0 = _S108;
                }
                var edge_3 : u32 = borderRoundedEdge_0(point_4, size_6);
                if(edge_3 == u32(4))
                {
                    discard;
                }
                outColor_0 = borderEdgeColor_0(edge_3) * vec4<f32>(backgroundCoverage_0);
            }
            else
            {
                if(kind_1 == u32(3))
                {
                    var direction_0 : vec2<f32> = gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.zw - gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.xy;
                    backgroundCoverage_0 = dot(uv_0 - gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.xy, direction_0) / max(dot(direction_0, direction_0), 0.00009999999747379f);
                }
                else
                {
                    backgroundCoverage_0 = length((uv_0 - gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.xy) / max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.zw, vec2<f32>(0.00009999999747379f)));
                }
                outColor_0 = ditherBatchedGradient_0(gradientInterpolateStops_0(clamp(backgroundCoverage_0, 0.0f, 1.0f))) * vec4<f32>(outerCoverage_0);
            }
        }
    }
    if((outColor_0.w) <= 0.0f)
    {
        needInner_0 = (all(((outColor_0.xyz) <= vec3<f32>(0.0f))));
    }
    else
    {
        needInner_0 = false;
    }
    if(needInner_0)
    {
        discard;
    }
    var output_0 : BatchedUiFragmentOutput_0;
    output_0.color_1 = outColor_0 * vec4<f32>(clipCoverage_0);
    return output_0;
}

