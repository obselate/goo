@binding(0) @group(1) var<storage, read> gooScissorBuffer_0 : array<u32>;

@binding(1) @group(1) var<storage, read> gooClipPathBuffer_0 : array<u32>;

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

@binding(0) @group(3) var<storage, read> gooStrokeBuffer_0 : array<u32>;

@binding(0) @group(0) var imageTexture_texture_0 : texture_2d<f32>;

@binding(1) @group(0) var imageTexture_sampler_0 : sampler;

var<private> gooStrokeSampleOffsets_0 : array<vec2<f32>, i32(8)> = array<vec2<f32>, i32(8)>( vec2<f32>(-0.375f, -0.25f), vec2<f32>(-0.125f, -0.25f), vec2<f32>(0.125f, -0.25f), vec2<f32>(0.375f, -0.25f), vec2<f32>(-0.375f, 0.25f), vec2<f32>(-0.125f, 0.25f), vec2<f32>(0.125f, 0.25f), vec2<f32>(0.375f, 0.25f) );
var<private> shadowOffsets_0 : array<vec2<f32>, i32(8)> = array<vec2<f32>, i32(8)>( vec2<f32>(1.0f, 0.0f), vec2<f32>(-1.0f, 0.0f), vec2<f32>(0.0f, 1.0f), vec2<f32>(0.0f, -1.0f), vec2<f32>(1.0f, 1.0f), vec2<f32>(-1.0f, 1.0f), vec2<f32>(1.0f, -1.0f), vec2<f32>(-1.0f, -1.0f) );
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
    var _S8 : f32 = result_0.x;
    var _S9 : f32 = result_0.y;
    var sum_0 : f32 = _S8 + _S9;
    var _S10 : f32 = size_0.x;
    var _S11 : bool;
    if(sum_0 > _S10)
    {
        _S11 = sum_0 > 0.0f;
    }
    else
    {
        _S11 = false;
    }
    var scale_0 : f32;
    if(_S11)
    {
        scale_0 = min(1.0f, _S10 / sum_0);
    }
    else
    {
        scale_0 = 1.0f;
    }
    var _S12 : f32 = result_0.w;
    var _S13 : f32 = result_0.z;
    var sum_1 : f32 = _S12 + _S13;
    if(sum_1 > _S10)
    {
        _S11 = sum_1 > 0.0f;
    }
    else
    {
        _S11 = false;
    }
    if(_S11)
    {
        scale_0 = min(scale_0, _S10 / sum_1);
    }
    var sum_2 : f32 = _S8 + _S12;
    var _S14 : f32 = size_0.y;
    if(sum_2 > _S14)
    {
        _S11 = sum_2 > 0.0f;
    }
    else
    {
        _S11 = false;
    }
    if(_S11)
    {
        scale_0 = min(scale_0, _S14 / sum_2);
    }
    var sum_3 : f32 = _S9 + _S13;
    if(sum_3 > _S14)
    {
        _S11 = sum_3 > 0.0f;
    }
    else
    {
        _S11 = false;
    }
    if(_S11)
    {
        scale_0 = min(scale_0, _S14 / sum_3);
    }
    return result_0 * vec4<f32>(scale_0);
}

fn gooTransformedEdgeCoverage_0( point_0 : vec2<f32>,  size_1 : vec2<f32>,  cornerRadii_0 : vec4<f32>,  pointDx_0 : vec2<f32>,  pointDy_0 : vec2<f32>) -> f32
{
    var _S15 : vec2<f32> = size_1 * vec2<f32>(0.5f);
    var centered_0 : vec2<f32> = point_0 - _S15;
    var _S16 : bool = (centered_0.x) < 0.0f;
    var radius_0 : f32;
    if(_S16)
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
    var q_0 : vec2<f32> = abs(centered_0) - _S15 + vec2<f32>(radius_0);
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
    var _S17 : f32;
    if(_S16)
    {
        _S17 = -1.0f;
    }
    else
    {
        _S17 = 1.0f;
    }
    var _S18 : f32;
    if((centered_0.y) < 0.0f)
    {
        _S18 = -1.0f;
    }
    else
    {
        _S18 = 1.0f;
    }
    var normal_2 : vec2<f32> = normal_1 * vec2<f32>(_S17, _S18);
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
    var _S19 : f32 = gradient_0.x;
    var _S20 : f32 = gradient_0.y;
    var span_0 : vec2<f32> = vec2<f32>(max(_S19, _S20), max(min(_S19, _S20), 9.99999997475242708e-07f * width_0)) / vec2<f32>(width_0);
    var offset_0 : f32 = distance_0 / width_0;
    var _S21 : f32 = span_0.x;
    var _S22 : f32 = span_0.y;
    var _S23 : f32 = abs(offset_0);
    var _S24 : f32 = max((_S21 + _S22) * 0.5f - _S23, 0.0f);
    var tail_0 : f32 = _S24 * _S24 / (2.0f * _S21 * _S22);
    if(_S23 <= ((_S21 - _S22) * 0.5f))
    {
        radius_0 = 0.5f + offset_0 / _S21;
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
    var _S25 : vec2<f32> = vec2<f32>(radius_1);
    var _S26 : vec2<f32> = offset_1 + _S25;
    var _S27 : vec2<f32> = vec2<f32>(0.0f);
    var low_0 : vec2<f32> = clamp(_S26 - extent_0, _S27, _S25);
    var high_0 : vec2<f32> = clamp(_S26 + extent_0, _S27, _S25);
    if((any((high_0 <= low_0))))
    {
        return 0.0f;
    }
    var _S28 : f32 = high_0.y;
    var _S29 : f32 = low_0.x;
    var _S30 : f32 = high_0.x;
    var first_0 : f32 = clamp(sqrt((radius_1 - _S28) * (radius_1 + _S28)), _S29, _S30);
    var _S31 : f32 = low_0.y;
    var second_0 : f32 = clamp(sqrt((radius_1 - _S31) * (radius_1 + _S31)), _S29, _S30);
    var firstHeight_0 : f32 = sqrt((radius_1 - first_0) * (radius_1 + first_0));
    var secondHeight_0 : f32 = sqrt((radius_1 - second_0) * (radius_1 + second_0));
    var _S32 : f32 = second_0 - first_0;
    var angle_0 : f32 = 2.0f * asin(min(length(vec2<f32>(_S32, firstHeight_0 - secondHeight_0)) / max(2.0f * radius_1, 9.99999997475242708e-07f), 1.0f));
    var angleSquared_0 : f32 = angle_0 * angle_0;
    var _S33 : f32 = _S28 - _S31;
    return (_S30 - _S29) * _S33 - (_S33 * (first_0 - _S29) + _S32 * ((firstHeight_0 + secondHeight_0) * 0.5f - _S31) + radius_1 * radius_1 * angle_0 * angleSquared_0 / 12.0f * (1.0f - angleSquared_0 / 20.0f + angleSquared_0 * angleSquared_0 / 840.0f));
}

fn gooRoundedRectCoverage_0( point_1 : vec2<f32>,  size_2 : vec2<f32>,  cornerRadii_1 : vec4<f32>,  pointDx_1 : vec2<f32>,  pointDy_1 : vec2<f32>) -> f32
{
    var _S34 : f32 = pointDx_1.y;
    var _S35 : f32 = pointDy_1.x;
    var _S36 : f32 = pointDx_1.x;
    var _S37 : f32 = pointDy_1.y;
    if((abs(_S34) + abs(_S35)) > (0.00009999999747379f * (abs(_S36) + abs(_S37))))
    {
        return gooTransformedEdgeCoverage_0(point_1, size_2, cornerRadii_1, pointDx_1, pointDy_1);
    }
    var _S38 : vec2<f32> = vec2<f32>(0.5f);
    var extent_1 : vec2<f32> = max(_S38 * vec2<f32>(length(vec2<f32>(_S36, _S35)), length(vec2<f32>(_S34, _S37))), vec2<f32>(0.00009999999747379f));
    var _S39 : f32 = cornerRadii_1.x;
    var _S40 : f32 = cornerRadii_1.y;
    var _S41 : f32 = cornerRadii_1.z;
    var _S42 : f32 = cornerRadii_1.w;
    var _S43 : f32 = max(max(_S39, _S40), max(_S41, _S42));
    var interiorMargin_0 : vec2<f32> = vec2<f32>(_S43) + extent_1;
    var _S44 : bool;
    if((all((point_1 >= interiorMargin_0))))
    {
        _S44 = (all((point_1 <= (size_2 - interiorMargin_0))));
    }
    else
    {
        _S44 = false;
    }
    if(_S44)
    {
        return 1.0f;
    }
    var _S45 : vec2<f32> = size_2 * _S38;
    var centered_1 : vec2<f32> = point_1 - _S45;
    var _S46 : vec2<f32> = vec2<f32>(2.0f) * extent_1;
    var overlap_0 : vec2<f32> = min(saturate(_S38 + (_S45 - abs(centered_1)) / _S46), size_2 / _S46);
    if(_S43 <= 0.0f)
    {
        return saturate(overlap_0.x * overlap_0.y);
    }
    var _S47 : f32 = centered_1.x;
    var _S48 : f32 = centered_1.y;
    var _S49 : array<vec2<f32>, i32(4)> = array<vec2<f32>, i32(4)>( (vec2<f32>(0) - centered_1) - _S45, vec2<f32>(_S47, - _S48) - _S45, centered_1 - _S45, vec2<f32>(- _S47, _S48) - _S45 );
    var _S50 : array<f32, i32(4)> = array<f32, i32(4)>( _S39, _S40, _S41, _S42 );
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
        var _S51 : i32 = corner_0;
        if((_S50[corner_0]) > 0.0f)
        {
            cut_0 = cut_0 + gooCornerCut_0(_S49[corner_0], _S50[_S51], extent_1);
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
    var _S52 : f32;
    if(vertical_0)
    {
        _S52 = value_0.x;
    }
    else
    {
        _S52 = value_0.y;
    }
    return _S52;
}

fn gooRayCoord_0( value_1 : vec2<f32>,  vertical_1 : bool) -> f32
{
    var _S53 : f32;
    if(vertical_1)
    {
        _S53 = value_1.y;
    }
    else
    {
        _S53 = value_1.x;
    }
    return _S53;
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

fn gooCurveDeriv_0( curve_1 : GooQuadraticCurve_0,  t_0 : f32,  vertical_4 : bool) -> f32
{
    var _S54 : f32 = gooSolveCoord_0(curve_1.control_0, vertical_4);
    return 2.0f * ((1.0f - t_0) * (_S54 - gooSolveCoord_0(curve_1.start_0, vertical_4)) + t_0 * (gooSolveCoord_0(curve_1.finish_0, vertical_4) - _S54));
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
    var _S55 : bool;
    if(firstNear_0)
    {
        _S55 = firstTangent_0;
    }
    else
    {
        _S55 = false;
    }
    if(_S55)
    {
        _S55 = true;
    }
    else
    {
        if(lastNear_0)
        {
            _S55 = lastTangent_0;
        }
        else
        {
            _S55 = false;
        }
    }
    (*tangent_0) = _S55;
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
     code_0 : u32,
};

fn gooSolveRoots_0( curve_3 : GooQuadraticCurve_0,  point_4 : vec2<f32>,  vertical_6 : bool,  offset_2 : f32) -> GooAxisRoots_0
{
    var first_6 : f32 = gooSolveCoord_0(curve_3.start_0 - point_4, vertical_6) - offset_2;
    var second_5 : f32 = gooSolveCoord_0(curve_3.control_0 - point_4, vertical_6) - offset_2;
    var third_1 : f32 = gooSolveCoord_0(curve_3.finish_0 - point_4, vertical_6) - offset_2;
    var result_1 : GooAxisRoots_0;
    var _S56 : u32 = gooRootCode_0(first_6, second_5, third_1);
    result_1.code_0 = _S56;
    result_1.second_4 = -1.0f;
    result_1.first_5 = -1.0f;
    if(_S56 == u32(0))
    {
        return result_1;
    }
    var a_0 : f32 = first_6 - second_5 * 2.0f + third_1;
    var b_0 : f32 = first_6 - second_5;
    var tolerance_1 : f32 = gooCoeffTolerance_0(first_6, b_0, a_0);
    if((abs(a_0)) > tolerance_1)
    {
        var discriminant_0 : f32 = b_0 * b_0 - a_0 * first_6;
        if(discriminant_0 < 0.0f)
        {
            result_1.code_0 = u32(0);
            return result_1;
        }
        var root_0 : f32 = sqrt(discriminant_0);
        var _S57 : bool = b_0 < 0.0f;
        var nearRoot_0 : f32;
        if(_S57)
        {
            nearRoot_0 = - root_0;
        }
        else
        {
            nearRoot_0 = root_0;
        }
        var q_1 : f32 = b_0 + nearRoot_0;
        if(q_1 == 0.0f)
        {
            nearRoot_0 = 0.0f;
        }
        else
        {
            nearRoot_0 = first_6 / q_1;
        }
        var farRoot_0 : f32 = q_1 / a_0;
        var _S58 : f32;
        if(_S57)
        {
            _S58 = farRoot_0;
        }
        else
        {
            _S58 = nearRoot_0;
        }
        result_1.first_5 = _S58;
        if(_S57)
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
        if((abs(b_0)) > tolerance_1)
        {
            var _S59 : f32 = 0.5f * first_6 / b_0;
            result_1.second_4 = _S59;
            result_1.first_5 = _S59;
        }
        else
        {
            result_1.code_0 = u32(0);
        }
    }
    return result_1;
}

fn gooRootAt_0( roots_0 : GooAxisRoots_0,  slot_0 : u32,  root_1 : ptr<function, f32>) -> bool
{
    (*root_1) = 0.0f;
    if((roots_0.code_0) == u32(0))
    {
        return false;
    }
    if(slot_0 == u32(0))
    {
        if((((roots_0.code_0) & (u32(1)))) == u32(0))
        {
            return false;
        }
        (*root_1) = roots_0.first_5;
        return true;
    }
    if((roots_0.code_0) <= u32(1))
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
    var _S60 : bool;
    if((abs(direction_1)) <= (gooDirTolerance_0(curve_4, vertical_7)))
    {
        if(parameter_0 <= 0.0f)
        {
            _S60 = true;
        }
        else
        {
            _S60 = parameter_0 >= 1.0f;
        }
    }
    else
    {
        _S60 = false;
    }
    var direction_2 : f32;
    if(_S60)
    {
        direction_2 = gooCurveDeriv_0(curve_4, abs(parameter_0 - 0.00009999999747379f), vertical_7);
    }
    else
    {
        direction_2 = direction_1;
    }
    return direction_2;
}

fn gooCurveCoord_0( curve_5 : GooQuadraticCurve_0,  t_1 : f32,  vertical_8 : bool) -> f32
{
    var inverseT_0 : f32 = 1.0f - t_1;
    return inverseT_0 * inverseT_0 * gooRayCoord_0(curve_5.start_0, vertical_8) + 2.0f * inverseT_0 * t_1 * gooRayCoord_0(curve_5.control_0, vertical_8) + t_1 * t_1 * gooRayCoord_0(curve_5.finish_0, vertical_8);
}

fn gooRayDistance_0( curve_6 : GooQuadraticCurve_0,  point_5 : vec2<f32>,  root_3 : f32,  forward_0 : bool,  vertical_9 : bool) -> f32
{
    var _S61 : GooQuadraticCurve_0 = curve_6;
    _S61.start_0 = _S61.start_0 - point_5;
    _S61.control_0 = _S61.control_0 - point_5;
    _S61.finish_0 = _S61.finish_0 - point_5;
    var distance_1 : f32 = gooCurveCoord_0(_S61, clamp(root_3, 0.0f, 1.0f), vertical_9);
    var _S62 : f32;
    if(forward_0)
    {
        _S62 = distance_1;
    }
    else
    {
        _S62 = - distance_1;
    }
    return _S62;
}

fn gooAccumulateRootDirections_0( distancePixels_0 : f32,  rootSign_0 : f32,  includeWeight_0 : bool,  value_2 : ptr<function, f32>,  weight_0 : ptr<function, f32>,  oppositeValue_0 : ptr<function, f32>,  oppositeWeight_0 : ptr<function, f32>)
{
    var _S63 : bool;
    if(isnan_0(distancePixels_0))
    {
        _S63 = true;
    }
    else
    {
        _S63 = isinf_0(distancePixels_0);
    }
    if(_S63)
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
    var _S64 : GooRayAccumulator_0;
    _S64.value_3 = value_4;
    _S64.weight_1 = weight_2;
    _S64.count_0 = count_1;
    _S64.parity_0 = parity_1;
    _S64.overflow_0 = overflow_1;
    return _S64;
}

fn gooRootHit_0( point_6 : vec2<f32>,  curve_7 : GooQuadraticCurve_0,  root_4 : f32,  forward_1 : bool,  pixelsPerPath_2 : vec2<f32>,  vertical_10 : bool,  distancePixels_1 : ptr<function, f32>,  direction_3 : ptr<function, f32>) -> bool
{
    (*distancePixels_1) = 0.0f;
    (*direction_3) = 0.0f;
    if(!isfinite_0(root_4))
    {
        return false;
    }
    var _S65 : f32 = gooEndpointDirection_0(curve_7, root_4, vertical_10);
    (*direction_3) = _S65;
    if((abs(_S65)) <= (gooDirTolerance_0(curve_7, vertical_10)))
    {
        return false;
    }
    var _S66 : f32 = gooRayDistance_0(curve_7, point_6, root_4, forward_1, vertical_10) * gooRayCoord_0(pixelsPerPath_2, vertical_10);
    (*distancePixels_1) = _S66;
    var _S67 : bool;
    if(_S66 < -0.5f)
    {
        _S67 = true;
    }
    else
    {
        _S67 = isnan_0((*distancePixels_1));
    }
    if(_S67)
    {
        _S67 = true;
    }
    else
    {
        _S67 = isinf_0((*distancePixels_1));
    }
    if(_S67)
    {
        return false;
    }
    return true;
}

fn gooRootFollows_0( distance_2 : f32,  curveIndex_0 : u32,  slot_1 : u32,  hasLast_0 : bool,  lastDistance_0 : f32,  lastCurve_0 : u32,  lastSlot_0 : u32) -> bool
{
    var _S68 : bool;
    if(!hasLast_0)
    {
        _S68 = true;
    }
    else
    {
        _S68 = distance_2 > lastDistance_0;
    }
    if(_S68)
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
    var _S69 : bool;
    if(!found_0)
    {
        _S69 = true;
    }
    else
    {
        _S69 = distance_3 < bestDistance_0;
    }
    if(_S69)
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

fn gooPathWord_0( _S70 : u32,  _S71 : u32) -> u32
{
    return gooClipPathBuffer_0[_S70 + _S71];
}

fn gooPathHBandCount_0( _S72 : u32) -> u32
{
    return gooPathWord_0(_S72, u32(2));
}

fn gooPathVBandCount_0( _S73 : u32) -> u32
{
    return gooPathWord_0(_S73, u32(3));
}

fn gooPathCurveCount_0( _S74 : u32) -> u32
{
    return gooPathWord_0(_S74, u32(6));
}

fn gooValidPathHeader_0( _S75 : u32,  _S76 : u32) -> bool
{
    var requiredRule_0 : u32;
    if(_S76 == u32(1))
    {
        requiredRule_0 = u32(2);
    }
    else
    {
        requiredRule_0 = u32(1);
    }
    var _S77 : bool;
    if((((gooPathWord_0(_S75, u32(1))) & (requiredRule_0))) != u32(0))
    {
        _S77 = (gooPathHBandCount_0(_S75)) != u32(0);
    }
    else
    {
        _S77 = false;
    }
    if(_S77)
    {
        _S77 = (gooPathVBandCount_0(_S75)) != u32(0);
    }
    else
    {
        _S77 = false;
    }
    if(_S77)
    {
        _S77 = (gooPathCurveCount_0(_S75)) != u32(0);
    }
    else
    {
        _S77 = false;
    }
    return _S77;
}

fn gooPathFloat_0( _S78 : u32,  _S79 : u32) -> f32
{
    return (bitcast<f32>((gooPathWord_0(_S78, _S79))));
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
     flags_0 : u32,
};

fn gooPathVBandBase_0( _S80 : u32) -> u32
{
    return gooPathHBandBase_0() + gooPathHBandCount_0(_S80) * u32(8);
}

fn gooPathBandBase_0( _S81 : u32,  _S82 : bool) -> u32
{
    var _S83 : u32;
    if(_S82)
    {
        _S83 = gooPathVBandBase_0(_S81);
    }
    else
    {
        _S83 = gooPathHBandBase_0();
    }
    return _S83;
}

fn gooPathBandCount_0( _S84 : u32,  _S85 : bool) -> u32
{
    var _S86 : u32;
    if(_S85)
    {
        _S86 = gooPathVBandCount_0(_S84);
    }
    else
    {
        _S86 = gooPathHBandCount_0(_S84);
    }
    return _S86;
}

fn gooReadBand_0( _S87 : GooPathContext_0,  _S88 : u32) -> GooAnalyticBand_0
{
    var vertical_11 : bool = _S88 >= (gooPathVBandBase_0(_S87.baseWord_0));
    var origin_1 : f32 = gooSolveCoord_0(_S87.origin_0, vertical_11);
    var result_2 : GooAnalyticBand_0;
    result_2.minimum_0 = gooPathFloat_0(_S87.baseWord_0, _S88) - origin_1;
    result_2.maximum_0 = gooPathFloat_0(_S87.baseWord_0, _S88 + u32(1)) - origin_1;
    result_2.split_0 = gooPathFloat_0(_S87.baseWord_0, _S88 + u32(2)) - gooRayCoord_0(_S87.origin_0, vertical_11);
    result_2.forwardStart_0 = gooPathWord_0(_S87.baseWord_0, _S88 + u32(3));
    result_2.forwardCount_0 = gooPathWord_0(_S87.baseWord_0, _S88 + u32(4));
    result_2.reverseStart_0 = gooPathWord_0(_S87.baseWord_0, _S88 + u32(5));
    result_2.reverseCount_0 = gooPathWord_0(_S87.baseWord_0, _S88 + u32(6));
    result_2.flags_0 = gooPathWord_0(_S87.baseWord_0, _S88 + u32(7));
    return result_2;
}

fn gooBandIndexAt_0( _S89 : GooPathContext_0,  _S90 : f32,  _S91 : bool,  _S92 : f32) -> u32
{
    var _S93 : u32 = gooPathBandCount_0(_S89.baseWord_0, _S91);
    var _S94 : u32 = gooPathBandBase_0(_S89.baseWord_0, _S91);
    var low_1 : u32 = u32(0);
    var high_1 : u32 = _S93;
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
        if((gooReadBand_0(_S89, _S94 + middle_0 * u32(8)).maximum_0 - _S90) >= _S92)
        {
            high_1 = middle_0;
        }
        else
        {
            low_1 = middle_0 + u32(1);
        }
    }
    if(_S93 == u32(0))
    {
        low_1 = u32(0);
    }
    else
    {
        if(low_1 < _S93)
        {
        }
        else
        {
            low_1 = _S93 - u32(1);
        }
    }
    return low_1;
}

fn gooBandAt_0( _S95 : GooPathContext_0,  _S96 : f32,  _S97 : bool,  _S98 : f32) -> GooAnalyticBand_0
{
    return gooReadBand_0(_S95, gooPathBandBase_0(_S95.baseWord_0, _S97) + gooBandIndexAt_0(_S95, _S96, _S97, _S98) * u32(8));
}

fn gooPathHIndexBase_0( _S99 : u32) -> u32
{
    return gooPathVBandBase_0(_S99) + gooPathVBandCount_0(_S99) * u32(8);
}

fn gooPathHIndexCount_0( _S100 : u32) -> u32
{
    return gooPathWord_0(_S100, u32(4));
}

fn gooPathVIndexBase_0( _S101 : u32) -> u32
{
    return gooPathHIndexBase_0(_S101) + gooPathHIndexCount_0(_S101);
}

fn gooPathVIndexCount_0( _S102 : u32) -> u32
{
    return gooPathWord_0(_S102, u32(5));
}

fn gooPathCurveBase_0( _S103 : u32) -> u32
{
    return gooPathVIndexBase_0(_S103) + gooPathVIndexCount_0(_S103);
}

fn gooCurveAt_0( _S104 : GooPathContext_0,  _S105 : u32) -> GooQuadraticCurve_0
{
    var base_0 : u32 = gooPathCurveBase_0(_S104.baseWord_0) + _S105 * u32(8);
    var result_3 : GooQuadraticCurve_0;
    result_3.start_0 = vec2<f32>(gooPathFloat_0(_S104.baseWord_0, base_0), gooPathFloat_0(_S104.baseWord_0, base_0 + u32(1))) - _S104.origin_0;
    result_3.control_0 = vec2<f32>(gooPathFloat_0(_S104.baseWord_0, base_0 + u32(2)), gooPathFloat_0(_S104.baseWord_0, base_0 + u32(3))) - _S104.origin_0;
    result_3.finish_0 = vec2<f32>(gooPathFloat_0(_S104.baseWord_0, base_0 + u32(4)), gooPathFloat_0(_S104.baseWord_0, base_0 + u32(5))) - _S104.origin_0;
    return result_3;
}

fn gooOutsideBand_0( _S106 : GooPathContext_0,  _S107 : f32,  _S108 : f32,  _S109 : GooAnalyticBand_0,  _S110 : bool) -> bool
{
    if((_S109.forwardCount_0) == u32(0))
    {
        return true;
    }
    var indices_0 : u32;
    if(_S110)
    {
        indices_0 = gooPathVIndexBase_0(_S106.baseWord_0);
    }
    else
    {
        indices_0 = gooPathHIndexBase_0(_S106.baseWord_0);
    }
    var _S111 : GooQuadraticCurve_0 = gooCurveAt_0(_S106, gooPathWord_0(_S106.baseWord_0, indices_0 + _S109.forwardStart_0));
    var _S112 : GooQuadraticCurve_0 = gooCurveAt_0(_S106, gooPathWord_0(_S106.baseWord_0, indices_0 + _S109.reverseStart_0));
    var near_0 : vec3<f32>;
    if(_S110)
    {
        near_0 = vec3<f32>(_S111.start_0.y, _S111.control_0.y, _S111.finish_0.y);
    }
    else
    {
        near_0 = vec3<f32>(_S111.start_0.x, _S111.control_0.x, _S111.finish_0.x);
    }
    var far_0 : vec3<f32>;
    if(_S110)
    {
        far_0 = vec3<f32>(_S112.start_0.y, _S112.control_0.y, _S112.finish_0.y);
    }
    else
    {
        far_0 = vec3<f32>(_S112.start_0.x, _S112.control_0.x, _S112.finish_0.x);
    }
    var _S113 : bool;
    if(_S107 < (min(min(near_0.x, near_0.y), near_0.z) - _S108))
    {
        _S113 = true;
    }
    else
    {
        _S113 = _S107 > (max(max(far_0.x, far_0.y), far_0.z) + _S108);
    }
    return _S113;
}

fn gooPathIndexBase_0( _S114 : u32,  _S115 : bool) -> u32
{
    var _S116 : u32;
    if(_S115)
    {
        _S116 = gooPathVIndexBase_0(_S114);
    }
    else
    {
        _S116 = gooPathHIndexBase_0(_S114);
    }
    return _S116;
}

fn gooNonZeroAxisCoverage_0( _S117 : GooPathContext_0,  _S118 : vec2<f32>,  _S119 : vec2<f32>,  _S120 : GooAnalyticBand_0,  _S121 : bool,  _S122 : f32,  _S123 : f32,  _S124 : ptr<function, bool>) -> vec2<f32>
{
    var _S125 : f32;
    var _S126 : bool;
    (*_S124) = false;
    var forward_2 : bool = (gooRayCoord_0(_S118, _S121)) < (_S120.split_0);
    var _S127 : u32 = gooPathIndexBase_0(_S117.baseWord_0, _S121);
    var _S128 : u32;
    if(forward_2)
    {
        _S128 = _S120.forwardStart_0;
    }
    else
    {
        _S128 = _S120.reverseStart_0;
    }
    var _S129 : u32;
    if(forward_2)
    {
        _S129 = _S120.forwardCount_0;
    }
    else
    {
        _S129 = _S120.reverseCount_0;
    }
    var _S130 : u32 = gooPathCurveCount_0(_S117.baseWord_0);
    var value_5 : f32 = 0.0f;
    var weight_3 : f32 = 0.0f;
    var oppositeValue_1 : f32 = 0.0f;
    var oppositeWeight_1 : f32 = 0.0f;
    var index_0 : u32 = u32(0);
    for(;;)
    {
        if(index_0 < _S129)
        {
        }
        else
        {
            break;
        }
        var _S131 : u32 = gooPathWord_0(_S117.baseWord_0, _S127 + _S128 + index_0);
        if(_S131 >= _S130)
        {
            index_0 = index_0 + u32(1);
            continue;
        }
        var _S132 : GooQuadraticCurve_0 = gooCurveAt_0(_S117, _S131);
        var tangent_1 : bool;
        var endpoint_0 : bool = gooNearContourEndpoint_0(_S132, _S118, _S119, _S121, _S123, &(tangent_1));
        if((*_S124))
        {
            _S126 = true;
        }
        else
        {
            if(_S122 == 0.0f)
            {
                _S126 = endpoint_0;
            }
            else
            {
                _S126 = false;
            }
        }
        (*_S124) = _S126;
        var _S133 : GooAxisRoots_0 = gooSolveRoots_0(_S132, _S118, _S121, _S122);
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
            var _S134 : bool = gooRootAt_0(_S133, slot_3, &(root_5));
            var _S135 : bool;
            if(_S134)
            {
                _S135 = isfinite_0(root_5);
            }
            else
            {
                _S135 = false;
            }
            if(_S135)
            {
                var direction_4 : f32 = gooEndpointDirection_0(_S132, root_5, _S121);
                if(!((abs(direction_4)) <= (gooDirTolerance_0(_S132, _S121))))
                {
                    var _S136 : f32 = gooRayDistance_0(_S132, _S118, root_5, forward_2, _S121) * gooRayCoord_0(_S119, _S121);
                    var _S137 : bool;
                    if(_S121)
                    {
                        _S137 = direction_4 < 0.0f;
                    }
                    else
                    {
                        _S137 = direction_4 > 0.0f;
                    }
                    if(_S137)
                    {
                        _S125 = 1.0f;
                    }
                    else
                    {
                        _S125 = -1.0f;
                    }
                    gooAccumulateRootDirections_0(_S136, _S125, !tangent_1, &(value_5), &(weight_3), &(oppositeValue_1), &(oppositeWeight_1));
                }
            }
            slot_3 = slot_3 + u32(1);
        }
        index_0 = index_0 + u32(1);
    }
    if(forward_2)
    {
        _S125 = value_5;
    }
    else
    {
        _S125 = - value_5;
    }
    var _S138 : f32 = weight_3;
    var _S139 : f32;
    if(forward_2)
    {
        _S139 = - oppositeValue_1;
    }
    else
    {
        _S139 = oppositeValue_1;
    }
    var _S140 : f32 = oppositeWeight_1;
    if(oppositeWeight_1 > _S138)
    {
        _S126 = true;
    }
    else
    {
        if(_S140 == _S138)
        {
            _S126 = (abs(_S139)) > (abs(_S125));
        }
        else
        {
            _S126 = false;
        }
    }
    if(_S126)
    {
        return vec2<f32>(_S139, max(_S138, _S140));
    }
    return vec2<f32>(_S125, max(_S138, _S140));
}

fn gooAccumulateEvenOddOrdered_0( _S141 : GooPathContext_0,  _S142 : vec2<f32>,  _S143 : u32,  _S144 : u32,  _S145 : u32,  _S146 : bool,  _S147 : vec2<f32>,  _S148 : bool,  _S149 : f32,  _S150 : u32,  _S151 : ptr<function, f32>,  _S152 : ptr<function, f32>)
{
    var bestDistance_1 : f32;
    var bestDistance_2 : f32;
    var _S153 : u32 = _S145 * u32(2);
    var _S154 : u32 = gooPathCurveCount_0(_S141.baseWord_0);
    var hasLast_1 : bool = false;
    var lastDistance_1 : f32 = 0.0f;
    var lastCurve_1 : u32 = u32(0);
    var lastSlot_1 : u32 = u32(0);
    var iteration_0 : u32 = u32(0);
    var fractionalCount_0 : u32 = u32(0);
    for(;;)
    {
        if(iteration_0 < _S153)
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
            if(index_1 < _S145)
            {
            }
            else
            {
                break;
            }
            var _S155 : u32 = gooPathWord_0(_S141.baseWord_0, _S143 + _S144 + index_1);
            var found_2 : bool;
            var bestTangent_1 : bool;
            var bestCurve_2 : u32;
            var bestSlot_2 : u32;
            if(_S155 >= _S154)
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
            var _S156 : GooQuadraticCurve_0 = gooCurveAt_0(_S141, _S155);
            var tangent_2 : bool;
            var _S157 : bool = gooNearContourEndpoint_0(_S156, _S142, _S147, _S148, gooEndpointTolerance_0(_S141, _S142, _S147, _S148), &(tangent_2));
            var _S158 : GooAxisRoots_0 = gooSolveRoots_0(_S156, _S142, _S148, _S149);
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
                var _S159 : bool = gooRootAt_0(_S158, slot_4, &(root_6));
                if(!_S159)
                {
                    slot_4 = slot_4 + u32(1);
                    continue;
                }
                var distancePixels_2 : f32;
                var direction_5 : f32;
                var _S160 : bool = gooRootHit_0(_S142, _S156, root_6, _S146, _S147, _S148, &(distancePixels_2), &(direction_5));
                var _S161 : bool;
                if(!_S160)
                {
                    _S161 = true;
                }
                else
                {
                    _S161 = distancePixels_2 >= 0.5f;
                }
                var _S162 : bool;
                if(_S161)
                {
                    _S162 = true;
                }
                else
                {
                    _S162 = !gooRootFollows_0(distancePixels_2, _S155, slot_4, hasLast_1, lastDistance_1, lastCurve_1, lastSlot_1);
                }
                if(_S162)
                {
                    slot_4 = slot_4 + u32(1);
                    continue;
                }
                var found_3 : bool;
                var bestTangent_2 : bool;
                var bestCurve_3 : u32;
                var bestSlot_3 : u32;
                if(gooRootPrecedes_0(distancePixels_2, _S155, slot_4, found_2, bestDistance_1, bestCurve_2, bestSlot_2))
                {
                    found_3 = true;
                    bestDistance_2 = distancePixels_2;
                    bestCurve_3 = _S155;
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
        (*_S151) = (*_S151) + bestDistance_1 * amount_0;
        var _S163 : f32 = (*_S152);
        if(bestTangent_0)
        {
            bestDistance_2 = 0.0f;
        }
        else
        {
            bestDistance_2 = clamp(1.0f - abs(bestDistance_3) * 2.0f, 0.0f, 1.0f);
        }
        (*_S152) = max(_S163, bestDistance_2);
        var _S164 : u32 = fractionalCount_0 + u32(1);
        var iteration_1 : u32 = iteration_0 + u32(1);
        hasLast_1 = true;
        lastDistance_1 = bestDistance_3;
        lastCurve_1 = bestCurve_1;
        lastSlot_1 = bestSlot_1;
        iteration_0 = iteration_1;
        fractionalCount_0 = _S164;
    }
    var _S165 : u32 = (fractionalCount_0 & (u32(1)));
    if(((_S150 ^ (_S165))) != u32(0))
    {
        if(_S165 == u32(0))
        {
            lastDistance_1 = 1.0f;
        }
        else
        {
            lastDistance_1 = -1.0f;
        }
        (*_S151) = (*_S151) + lastDistance_1;
    }
    return;
}

fn gooAxisCoverageAt_0( _S166 : GooPathContext_0,  _S167 : vec2<f32>,  _S168 : vec2<f32>,  _S169 : GooAnalyticBand_0,  _S170 : bool,  _S171 : f32,  _S172 : ptr<function, bool>) -> vec2<f32>
{
    var forwardRay_0 : GooRayAccumulator_0;
    var slot_5 : u32;
    var side_0 : u32;
    var _S173 : bool;
    var _S174 : f32;
    var insert_0 : u32;
    (*_S172) = false;
    var tolerance_2 : f32 = gooEndpointTolerance_0(_S166, _S167, _S168, _S170);
    if((_S166.fillRule_0) != u32(1))
    {
        var _S175 : vec2<f32> = gooNonZeroAxisCoverage_0(_S166, _S167, _S168, _S169, _S170, _S171, tolerance_2, &((*_S172)));
        return _S175;
    }
    var forward_3 : bool = (gooRayCoord_0(_S167, _S170)) < (_S169.split_0);
    var _S176 : u32 = gooPathIndexBase_0(_S166.baseWord_0, _S170);
    var _S177 : u32 = gooPathCurveCount_0(_S166.baseWord_0);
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
    var _S178 : GooRayAccumulator_0 = GooRayAccumulator_x24init_0(0.0f, 0.0f, u32(0), u32(0), false);
    var forwardRay_1 : GooRayAccumulator_0 = _S178;
    var reverseRay_0 : GooRayAccumulator_0 = _S178;
    var index_3 : u32 = u32(0);
    for(;;)
    {
        if(index_3 < (_S169.forwardCount_0))
        {
        }
        else
        {
            break;
        }
        var _S179 : u32 = gooPathWord_0(_S166.baseWord_0, _S176 + _S169.forwardStart_0 + index_3);
        if(_S179 >= _S177)
        {
            index_3 = index_3 + u32(1);
            continue;
        }
        var _S180 : GooQuadraticCurve_0 = gooCurveAt_0(_S166, _S179);
        var tangent_3 : bool;
        var endpoint_1 : bool = gooNearContourEndpoint_0(_S180, _S167, _S168, _S170, tolerance_2, &(tangent_3));
        if((*_S172))
        {
            _S173 = true;
        }
        else
        {
            if(_S171 == 0.0f)
            {
                _S173 = endpoint_1;
            }
            else
            {
                _S173 = false;
            }
        }
        (*_S172) = _S173;
        var _S181 : GooAxisRoots_0 = gooSolveRoots_0(_S180, _S167, _S170, _S171);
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
            var _S182 : bool = gooRootAt_0(_S181, slot_5, &(root_7));
            var forwardRay_2 : GooRayAccumulator_0;
            var reverseRay_2 : GooRayAccumulator_0;
            if(!_S182)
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
                var _S183 : bool = gooRootHit_0(_S167, _S180, root_7, forwardSide_0, _S168, _S170, &(distancePixels_3), &(direction_6));
                if(!_S183)
                {
                    side_0 = side_0 + u32(1);
                    continue;
                }
                var ray_0 : GooRayAccumulator_0;
                var _S184 : GooRayAccumulator_0;
                if(forwardSide_0)
                {
                    _S184 = forwardRay_2;
                }
                else
                {
                    _S184 = reverseRay_2;
                }
                ray_0 = _S184;
                var _S185 : f32 = ray_0.weight_1;
                if(tangent_3)
                {
                    _S174 = 0.0f;
                }
                else
                {
                    _S174 = clamp(1.0f - abs(distancePixels_3) * 2.0f, 0.0f, 1.0f);
                }
                ray_0.weight_1 = max(_S185, _S174);
                ray_0.parity_0 = ((ray_0.parity_0) ^ (u32(1)));
                if(distancePixels_3 < 0.5f)
                {
                    if((ray_0.count_0) == u32(32))
                    {
                        ray_0.overflow_0 = true;
                    }
                    else
                    {
                        var base_1 : u32;
                        if(forwardSide_0)
                        {
                            base_1 = u32(0);
                        }
                        else
                        {
                            base_1 = u32(32);
                        }
                        var _S186 : u32 = ray_0.count_0;
                        var existing_0 : u32 = u32(0);
                        for(;;)
                        {
                            if(existing_0 < (ray_0.count_0))
                            {
                            }
                            else
                            {
                                insert_0 = _S186;
                                break;
                            }
                            if(distancePixels_3 < (distances_0[base_1 + existing_0]))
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
                            var _S187 : u32 = base_1 + move_0;
                            distances_0[_S187] = distances_0[_S187 - u32(1)];
                            move_0 = move_0 - u32(1);
                        }
                        distances_0[base_1 + insert_0] = distancePixels_3;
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
                index_3 = _S169.forwardStart_0;
            }
            else
            {
                index_3 = _S169.reverseStart_0;
            }
            if(forwardSide_1)
            {
                side_0 = _S169.forwardCount_0;
            }
            else
            {
                side_0 = _S169.reverseCount_0;
            }
            var _S188 : f32 = ray_1.value_3;
            var _S189 : f32 = ray_1.weight_1;
            gooAccumulateEvenOddOrdered_0(_S166, _S167, _S176, index_3, side_0, forwardSide_1, _S168, _S170, _S171, ray_1.parity_0, &(_S188), &(_S189));
            ray_1.value_3 = _S188;
            ray_1.weight_1 = _S189;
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
                    _S174 = amount_1;
                }
                else
                {
                    _S174 = - amount_1;
                }
                ray_1.value_3 = ray_1.value_3 + _S174;
                side_0 = side_0 + u32(1);
            }
            if((((ray_1.parity_0) ^ ((((ray_1.count_0) & (u32(1))))))) != u32(0))
            {
                if((((ray_1.count_0) & (u32(1)))) == u32(0))
                {
                    _S174 = 1.0f;
                }
                else
                {
                    _S174 = -1.0f;
                }
                ray_1.value_3 = ray_1.value_3 + _S174;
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
    var _S190 : f32 = opposite_0.y;
    var _S191 : f32 = primary_0.y;
    if(_S190 > _S191)
    {
        _S173 = true;
    }
    else
    {
        if(_S190 == _S191)
        {
            _S173 = (abs(opposite_0.x)) > (abs(primary_0.x));
        }
        else
        {
            _S173 = false;
        }
    }
    if(_S173)
    {
        return vec2<f32>(opposite_0.x, max(_S191, _S190));
    }
    return vec2<f32>(primary_0.x, max(_S191, _S190));
}

fn gooAxisCoverage_0( _S192 : GooPathContext_0,  _S193 : vec2<f32>,  _S194 : vec2<f32>,  _S195 : GooAnalyticBand_0,  _S196 : bool) -> vec2<f32>
{
    var _S197 : f32 = gooEndpointTolerance_0(_S192, _S193, _S194, _S196) * 2.0f;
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
        var _S198 : bool = sample_0 == u32(0);
        var offset_3 : f32;
        if(_S198)
        {
            offset_3 = 0.0f;
        }
        else
        {
            if(sample_0 == u32(1))
            {
                offset_3 = - _S197;
            }
            else
            {
                offset_3 = _S197;
            }
        }
        var sampleBand_0 : GooAnalyticBand_0;
        if(_S198)
        {
            sampleBand_0 = _S195;
        }
        else
        {
            sampleBand_0 = gooBandAt_0(_S192, gooSolveCoord_0(_S193, _S196), _S196, offset_3);
        }
        var nearEndpoint_0 : bool;
        var _S199 : vec2<f32> = gooAxisCoverageAt_0(_S192, _S193, _S194, sampleBand_0, _S196, offset_3, &(nearEndpoint_0));
        if(_S198)
        {
            if(!nearEndpoint_0)
            {
                return _S199;
            }
        }
        else
        {
            var value_7 : f32 = value_6 + _S199.x * 0.5f;
            weight_4 = max(weight_4, _S199.y);
            value_6 = value_7;
        }
        sample_0 = sample_0 + u32(1);
    }
    return vec2<f32>(value_6, weight_4);
}

fn gooEvaluatePathCoverage_0( _S200 : u32,  _S201 : u32,  _S202 : vec2<f32>,  _S203 : vec2<f32>,  _S204 : bool) -> f32
{
    if(!gooValidPathHeader_0(_S200, _S201))
    {
        return 0.0f;
    }
    var headerOrigin_0 : vec2<f32> = vec2<f32>(gooPathFloat_0(_S200, u32(8)), gooPathFloat_0(_S200, u32(9)));
    var ctx_1 : GooPathContext_0;
    ctx_1.baseWord_0 = _S200;
    ctx_1.fillRule_0 = _S201;
    ctx_1.origin_0 = headerOrigin_0;
    ctx_1.extent_2 = vec2<f32>(gooPathFloat_0(_S200, u32(10)), gooPathFloat_0(_S200, u32(11))) - headerOrigin_0;
    var point_7 : vec2<f32>;
    if(_S204)
    {
        point_7 = _S202 - headerOrigin_0;
    }
    else
    {
        point_7 = _S202;
    }
    var pixels_1 : vec2<f32> = max(_S203, vec2<f32>(0.0000152587890625f));
    var margin_0 : vec2<f32> = vec2<f32>(1.0f) / pixels_1;
    var _S205 : f32 = point_7.x;
    var _S206 : f32 = margin_0.x;
    var _S207 : bool;
    if(_S205 < (- _S206))
    {
        _S207 = true;
    }
    else
    {
        _S207 = (point_7.y) < (- margin_0.y);
    }
    if(_S207)
    {
        _S207 = true;
    }
    else
    {
        _S207 = _S205 > (ctx_1.extent_2.x + _S206);
    }
    if(_S207)
    {
        _S207 = true;
    }
    else
    {
        _S207 = (point_7.y) > (ctx_1.extent_2.y + margin_0.y);
    }
    if(_S207)
    {
        return 0.0f;
    }
    var _S208 : f32 = point_7.y;
    var _S209 : GooAnalyticBand_0 = gooBandAt_0(ctx_1, _S208, false, 0.0f);
    var _S210 : GooAnalyticBand_0 = gooBandAt_0(ctx_1, _S205, true, 0.0f);
    if(gooOutsideBand_0(ctx_1, _S205, 1.0f / pixels_1.x, _S209, false))
    {
        _S207 = gooOutsideBand_0(ctx_1, _S208, 1.0f / pixels_1.y, _S210, true);
    }
    else
    {
        _S207 = false;
    }
    if(_S207)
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
            band_0 = _S210;
        }
        else
        {
            band_0 = _S209;
        }
        axes_0[axis_0] = gooAxisCoverage_0(ctx_1, point_7, pixels_1, band_0, vertical_12);
        axis_0 = axis_0 + u32(1);
    }
    var _S211 : f32 = axes_0[i32(0)].x;
    var _S212 : f32 = axes_0[i32(0)].y;
    var _S213 : f32 = axes_0[i32(1)].x;
    var _S214 : f32 = axes_0[i32(1)].y;
    return clamp(max(abs(_S211 * _S212 + _S213 * _S214) / max(_S212 + _S214, 0.0000152587890625f), min(abs(_S211), abs(_S213))), 0.0f, 1.0f);
}

fn gooEvaluateScissorPathRecord_0( recordBase_0 : u32,  screen_0 : vec2<f32>) -> f32
{
    var _S215 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(4)])));
    var _S216 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(5)])));
    var _S217 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(6)])));
    var _S218 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(7)])));
    var _S219 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(8)])));
    var _S220 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(9)])));
    var _S221 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(10)])));
    var _S222 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(11)])));
    var _S223 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(12)])));
    var _S224 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(13)])));
    var _S225 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(14)])));
    var _S226 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(15)])));
    var _S227 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(16)])));
    var _S228 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(17)])));
    var _S229 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(18)])));
    var _S230 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(19)])));
    var pathWordOffset_0 : u32 = gooScissorBuffer_0[recordBase_0 + u32(21)];
    var fillRule_1 : u32 = gooScissorBuffer_0[recordBase_0 + u32(22)];
    var _S231 : bool;
    if(_S226 > 0.0f)
    {
        _S231 = _S230 > 0.0f;
    }
    else
    {
        _S231 = false;
    }
    var borderCoverage_0 : f32;
    if(_S231)
    {
        var borderH_0 : vec3<f32> = vec3<f32>(screen_0, 1.0f);
        var borderCoverage_1 : f32 = gooRoundedRectCoverage_0(vec2<f32>(dot(vec3<f32>(_S223, _S224, _S225), borderH_0), dot(vec3<f32>(_S227, _S228, _S229), borderH_0)), vec2<f32>(_S226, _S230), vec4<f32>(0.0f), vec2<f32>(_S223, _S227), vec2<f32>(_S224, _S228));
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
    return gooEvaluatePathCoverage_0(pathWordOffset_0, fillRule_1, vec2<f32>(dot(vec3<f32>(_S215, _S216, _S217), screenH_0), dot(vec3<f32>(_S219, _S220, _S221), screenH_0)), vec2<f32>(_S218, _S222), true) * borderCoverage_0;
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
    var _S232 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(1)])));
    var _S233 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(2)])));
    var _S234 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(3)])));
    var _S235 : f32 = screen_1.x;
    var _S236 : bool;
    if(_S235 < (bitcast<f32>((gooScissorBuffer_0[entryBase_0]))))
    {
        _S236 = true;
    }
    else
    {
        _S236 = (screen_1.y) < _S232;
    }
    if(_S236)
    {
        _S236 = true;
    }
    else
    {
        _S236 = _S235 >= _S233;
    }
    if(_S236)
    {
        _S236 = true;
    }
    else
    {
        _S236 = (screen_1.y) >= _S234;
    }
    if(_S236)
    {
        return 0.0f;
    }
    if(kind_0 == u32(1))
    {
        var _S237 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(17)])));
        var _S238 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(18)])));
        var _S239 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(19)])));
        if(_S235 >= (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(16)]))))
        {
            _S236 = (screen_1.y) >= _S237;
        }
        else
        {
            _S236 = false;
        }
        if(_S236)
        {
            _S236 = _S235 <= _S238;
        }
        else
        {
            _S236 = false;
        }
        if(_S236)
        {
            _S236 = (screen_1.y) <= _S239;
        }
        else
        {
            _S236 = false;
        }
        if(_S236)
        {
            return 1.0f;
        }
        var _S240 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(4)])));
        var _S241 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(5)])));
        var _S242 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(8)])));
        var _S243 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(9)])));
        var screenH_1 : vec3<f32> = vec3<f32>(screen_1, 1.0f);
        var size_3 : vec2<f32> = vec2<f32>((bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(7)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(11)]))));
        return gooRoundedRectCoverage_0(vec2<f32>(dot(vec3<f32>(_S240, _S241, (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(6)])))), screenH_1), dot(vec3<f32>(_S242, _S243, (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(10)])))), screenH_1)), size_3, gooNormalizeRadii_0(size_3, vec4<f32>((bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(12)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(13)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(14)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(15)]))))), vec2<f32>(_S240, _S242), vec2<f32>(_S241, _S243));
    }
    if(kind_0 == u32(3))
    {
        var _S244 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(17)])));
        var _S245 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(18)])));
        var _S246 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(19)])));
        if(_S235 >= (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(16)]))))
        {
            _S236 = (screen_1.y) >= _S244;
        }
        else
        {
            _S236 = false;
        }
        if(_S236)
        {
            _S236 = _S235 <= _S245;
        }
        else
        {
            _S236 = false;
        }
        if(_S236)
        {
            _S236 = (screen_1.y) <= _S246;
        }
        else
        {
            _S236 = false;
        }
        if(_S236)
        {
            return 1.0f;
        }
        var _S247 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(7)])));
        var _S248 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(11)])));
        var _S249 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(12)])));
        var _S250 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(13)])));
        var _S251 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(14)])));
        var _S252 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(15)])));
        var screenH_2 : vec3<f32> = vec3<f32>(screen_1, 1.0f);
        var _S253 : f32 = dot(vec3<f32>((bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(4)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(5)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(6)])))), screenH_2);
        var _S254 : f32 = dot(vec3<f32>((bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(8)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(9)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(10)])))), screenH_2);
        var cov_0 : f32;
        if(_S252 > 0.0f)
        {
            cov_0 = saturate(_S253 / _S252);
        }
        else
        {
            cov_0 = 1.0f;
        }
        if(_S249 > 0.0f)
        {
            cov_0 = cov_0 * saturate(_S254 / _S249);
        }
        if(_S250 > 0.0f)
        {
            cov_0 = cov_0 * saturate((_S247 - _S253) / _S250);
        }
        if(_S251 > 0.0f)
        {
            cov_0 = cov_0 * saturate((_S248 - _S254) / _S251);
        }
        return cov_0;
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
    var _S255 : u32 = min(gooScissorBuffer_0[chainBase_0], u32(10));
    if(_S255 == u32(0))
    {
        return 1.0f;
    }
    var _S256 : vec2<f32> = fragPos_0 * vec2<f32>((bitcast<f32>((gooScissorBuffer_0[chainBase_0 + u32(12)]))), (bitcast<f32>((gooScissorBuffer_0[chainBase_0 + u32(13)])))) + vec2<f32>((bitcast<f32>((gooScissorBuffer_0[chainBase_0 + u32(14)]))), (bitcast<f32>((gooScissorBuffer_0[chainBase_0 + u32(15)]))));
    var index_4 : u32 = u32(0);
    var coverage_0 : f32 = 1.0f;
    for(;;)
    {
        if(index_4 < _S255)
        {
        }
        else
        {
            break;
        }
        var coverage_1 : f32 = coverage_0 * gooScissorRecordCoverage_0(gooScissorBuffer_0[chainBase_0 + u32(1) + index_4], _S256);
        if(coverage_1 <= 0.0f)
        {
            return 0.0f;
        }
        index_4 = index_4 + u32(1);
        coverage_0 = coverage_1;
    }
    return coverage_0;
}

fn gooClipCoverage_0() -> f32
{
    return gooScissorChainCoverage_0(gooClipDrawOrdinal_0, gooFragmentPosition_0.xy);
}

fn unpackColor_0( packedRgb_0 : u32,  packedAlpha_0 : u32,  alphaIndex_0 : u32) -> vec4<f32>
{
    return vec4<f32>(f32((packedRgb_0 & (u32(2047)))) / 2047.0f, f32((((packedRgb_0 >> (u32(11)))) & (u32(2047)))) / 2047.0f, f32((((packedRgb_0 >> (u32(22)))) & (u32(1023)))) / 1023.0f, f32((((packedAlpha_0 >> ((alphaIndex_0 * u32(10))))) & (u32(1023)))) / 1023.0f);
}

var<private> outColor_0 : vec4<f32>;

fn shadeSolid_0( point_8 : vec2<f32>,  pointDx_2 : vec2<f32>,  pointDy_2 : vec2<f32>)
{
    var radii_1 : vec4<f32> = gooNormalizeRadii_0(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].rect_0.zw, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0);
    var coverage_2 : f32 = gooRoundedRectCoverage_0(point_8, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].rect_0.zw, radii_1, pointDx_2, pointDy_2);
    var _S257 : bool;
    if((gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.x) > 0.0f)
    {
        _S257 = (gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.y) > 0.0f;
    }
    else
    {
        _S257 = false;
    }
    var backgroundCoverage_0 : f32;
    if(_S257)
    {
        var inset_0 : vec2<f32> = gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.xy;
        var innerSize_0 : vec2<f32> = max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].rect_0.zw - inset_0 * vec2<f32>(2.0f), vec2<f32>(0.0f));
        if((innerSize_0.x) > 0.0f)
        {
            _S257 = (innerSize_0.y) > 0.0f;
        }
        else
        {
            _S257 = false;
        }
        if(_S257)
        {
            backgroundCoverage_0 = 1.0f - gooRoundedRectCoverage_0(point_8 - inset_0, innerSize_0, gooNormalizeRadii_0(innerSize_0, max(radii_1 - vec4<f32>(max(inset_0.x, inset_0.y)), vec4<f32>(0.0f))), pointDx_2, pointDy_2);
        }
        else
        {
            backgroundCoverage_0 = 1.0f;
        }
        var _S258 : f32 = min(1.0f - backgroundCoverage_0, coverage_2);
        var remaining_0 : f32 = 1.0f - max(coverage_2 - _S258, 0.0f);
        if(remaining_0 > 0.00000999999974738f)
        {
            backgroundCoverage_0 = _S258 / remaining_0;
        }
        else
        {
            backgroundCoverage_0 = 1.0f;
        }
    }
    else
    {
        backgroundCoverage_0 = coverage_2;
    }
    outColor_0 = unpackColor_0(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColors_0.x, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColors_0.w, u32(0)) * vec4<f32>(backgroundCoverage_0);
    return;
}

fn gooScissorScreenPosition_0( chainId_1 : u32,  fragPos_1 : vec2<f32>) -> vec2<f32>
{
    if(chainId_1 == u32(0))
    {
        return fragPos_1;
    }
    var chainCount_0 : u32 = gooScissorBuffer_0[u32(0)];
    var chainBase_1 : u32 = gooScissorBuffer_0[u32(1)];
    var _S259 : bool;
    if(chainCount_0 == u32(0))
    {
        _S259 = true;
    }
    else
    {
        _S259 = chainId_1 >= chainCount_0;
    }
    if(_S259)
    {
        return fragPos_1;
    }
    var entry_0 : u32 = chainBase_1 + chainId_1 * u32(16);
    return fragPos_1 * vec2<f32>((bitcast<f32>((gooScissorBuffer_0[entry_0 + u32(12)]))), (bitcast<f32>((gooScissorBuffer_0[entry_0 + u32(13)])))) + vec2<f32>((bitcast<f32>((gooScissorBuffer_0[entry_0 + u32(14)]))), (bitcast<f32>((gooScissorBuffer_0[entry_0 + u32(15)]))));
}

fn gooClipScreenPosition_0() -> vec2<f32>
{
    return gooScissorScreenPosition_0(gooClipDrawOrdinal_0, gooFragmentPosition_0.xy);
}

fn strokePoint_0( a_1 : vec2<f32>,  b_1 : vec2<f32>,  c_0 : vec2<f32>,  t_2 : f32) -> vec2<f32>
{
    var _S260 : vec2<f32> = vec2<f32>(t_2);
    return mix(mix(a_1, b_1, _S260), mix(b_1, c_0, _S260), _S260);
}

fn gooStrokeMinimumY_0( curve_8 : GooQuadraticCurve_0) -> f32
{
    var _S261 : f32 = curve_8.start_0.y;
    var _S262 : f32 = curve_8.finish_0.y;
    var _S263 : f32 = min(_S261, _S262);
    var _S264 : f32 = curve_8.control_0.y;
    var denominator_0 : f32 = _S261 - 2.0f * _S264 + _S262;
    var result_4 : f32;
    if((abs(denominator_0)) > 9.99999968265522539e-21f)
    {
        var t_3 : f32 = (_S261 - _S264) / denominator_0;
        var _S265 : bool;
        if(t_3 > 0.0f)
        {
            _S265 = t_3 < 1.0f;
        }
        else
        {
            _S265 = false;
        }
        if(_S265)
        {
            result_4 = min(_S263, strokePoint_0(curve_8.start_0, curve_8.control_0, curve_8.finish_0, t_3).y);
        }
        else
        {
            result_4 = _S263;
        }
    }
    else
    {
        result_4 = _S263;
    }
    return result_4;
}

struct GooStrokeState_0
{
     matrix_0 : vec4<f32>,
     metrics_0 : u32,
     localMetrics_0 : u32,
     metricScale_0 : f32,
     dashes_0 : u32,
     dashCount_0 : u32,
     cap_0 : u32,
     join_0 : u32,
     halfWidth_0 : f32,
     miterLimit_0 : f32,
     trimStart_0 : f32,
     trimEnd_0 : f32,
     dashOffset_0 : f32,
     dashTotal_0 : f32,
     measured_0 : bool,
};

fn gooStrokeHost_0( point_9 : vec2<f32>,  state_0 : GooStrokeState_0) -> vec2<f32>
{
    return vec2<f32>(dot(state_0.matrix_0.xy, point_9), dot(state_0.matrix_0.zw, point_9));
}

fn strokeLengthPrimitive_0( a_2 : f32,  b_2 : f32,  c_1 : f32,  t_4 : f32) -> f32
{
    var _S266 : f32 = a_2 * t_4;
    var x_3 : f32 = _S266 + b_2;
    var _S267 : f32 = max(a_2 * c_1 - b_2 * b_2, 0.0f);
    var _S268 : f32 = 2.0f * a_2;
    var value_8 : f32 = x_3 * sqrt(max(_S266 * t_4 + 2.0f * b_2 * t_4 + c_1, 0.0f)) / _S268;
    var value_9 : f32;
    if(_S267 > 1.00000001335143196e-10f)
    {
        var ratio_0 : f32 = x_3 / sqrt(_S267);
        if(ratio_0 < 0.0f)
        {
            value_9 = -1.0f;
        }
        else
        {
            value_9 = 1.0f;
        }
        value_9 = value_8 + _S267 * (value_9 * log(abs(ratio_0) + sqrt(ratio_0 * ratio_0 + 1.0f))) / (_S268 * sqrt(a_2));
    }
    else
    {
        value_9 = value_8;
    }
    return value_9;
}

fn strokeLength_0( p0_0 : vec2<f32>,  p1_0 : vec2<f32>,  p2_0 : vec2<f32>,  t_5 : f32) -> f32
{
    var _S269 : vec2<f32> = vec2<f32>(2.0f);
    var linear_0 : vec2<f32> = _S269 * (p1_0 - p0_0);
    var quadratic_1 : vec2<f32> = _S269 * (p0_0 - _S269 * p1_0 + p2_0);
    var _S270 : f32 = max(max(abs(linear_0.x), abs(linear_0.y)), max(abs(quadratic_1.x), abs(quadratic_1.y)));
    var result_5 : f32;
    if(_S270 >= 9.99999968265522539e-21f)
    {
        var _S271 : vec2<f32> = vec2<f32>(_S270);
        var linear_1 : vec2<f32> = linear_0 / _S271;
        var quadratic_2 : vec2<f32> = quadratic_1 / _S271;
        var a_3 : f32 = dot(quadratic_2, quadratic_2);
        var b_3 : f32 = dot(quadratic_2, linear_1);
        var c_2 : f32 = dot(linear_1, linear_1);
        if(a_3 < 1.00000001335143196e-10f)
        {
            result_5 = sqrt(c_2) * _S270 * t_5;
        }
        else
        {
            result_5 = max(strokeLengthPrimitive_0(a_3, b_3, c_2, t_5) - strokeLengthPrimitive_0(a_3, b_3, c_2, 0.0f), 0.0f) * _S270;
        }
    }
    else
    {
        result_5 = 0.0f;
    }
    return result_5;
}

fn strokeParameter_0( a_4 : vec2<f32>,  b_4 : vec2<f32>,  c_3 : vec2<f32>,  distance_4 : f32,  total_0 : f32) -> f32
{
    var result_6 : f32;
    if(distance_4 > 0.0f)
    {
        if(distance_4 >= total_0)
        {
            result_6 = 1.0f;
        }
        else
        {
            var bend_0 : vec2<f32> = a_4 - vec2<f32>(2.0f) * b_4 + c_3;
            var _S272 : vec2<f32> = c_3 - a_4;
            if((dot(bend_0, bend_0)) < (1.00000001335143196e-10f * max(dot(_S272, _S272), 9.99999968265522539e-21f)))
            {
                result_6 = distance_4 / total_0;
            }
            else
            {
                result_6 = 0.0f;
                var high_2 : f32 = 1.0f;
                var index_5 : u32 = u32(0);
                for(;;)
                {
                    if(index_5 < u32(24))
                    {
                    }
                    else
                    {
                        break;
                    }
                    var middle_1 : f32 = (result_6 + high_2) * 0.5f;
                    if((strokeLength_0(a_4, b_4, c_3, middle_1)) < distance_4)
                    {
                        result_6 = middle_1;
                    }
                    else
                    {
                        high_2 = middle_1;
                    }
                    index_5 = index_5 + u32(1);
                }
                result_6 = (result_6 + high_2) * 0.5f;
            }
        }
    }
    else
    {
        result_6 = 0.0f;
    }
    return result_6;
}

fn strokeTangent_0( a_5 : vec2<f32>,  b_5 : vec2<f32>,  c_4 : vec2<f32>,  t_6 : f32) -> vec2<f32>
{
    var tangent_4 : vec2<f32> = mix(b_5 - a_5, c_4 - b_5, vec2<f32>(t_6));
    var tangent_5 : vec2<f32>;
    if((dot(tangent_4, tangent_4)) < 9.99999968265522539e-21f)
    {
        tangent_5 = c_4 - a_5;
    }
    else
    {
        tangent_5 = tangent_4;
    }
    const _S273 : vec2<f32> = vec2<f32>(1.0f, 0.0f);
    var result_7 : vec2<f32>;
    if((dot(tangent_5, tangent_5)) >= 9.99999968265522539e-21f)
    {
        result_7 = tangent_5 / vec2<f32>(max(length(tangent_5), 9.99999968265522539e-21f));
    }
    else
    {
        result_7 = _S273;
    }
    return result_7;
}

struct GooStrokeCandidates_0
{
     first_7 : vec4<f32>,
     second_6 : vec4<f32>,
     count_2 : u32,
     normalMask_0 : u32,
};

fn gooStrokeCandidatePush_0( set_0 : ptr<function, GooStrokeCandidates_0>,  value_10 : f32,  markNormal_0 : bool)
{
    var slot_7 : u32 = (*set_0).count_2;
    var _S274 : f32 = (*set_0).first_7.x;
    var _S275 : f32 = (*set_0).first_7.y;
    var _S276 : f32;
    if(((*set_0).count_2) == u32(2))
    {
        _S276 = value_10;
    }
    else
    {
        _S276 = (*set_0).first_7.z;
    }
    var _S277 : f32;
    if(slot_7 == u32(3))
    {
        _S277 = value_10;
    }
    else
    {
        _S277 = (*set_0).first_7.w;
    }
    (*set_0).first_7 = vec4<f32>(_S274, _S275, _S276, _S277);
    if(slot_7 == u32(4))
    {
        _S276 = value_10;
    }
    else
    {
        _S276 = (*set_0).second_6.x;
    }
    if(slot_7 == u32(5))
    {
        _S277 = value_10;
    }
    else
    {
        _S277 = (*set_0).second_6.y;
    }
    var _S278 : f32;
    if(slot_7 == u32(6))
    {
        _S278 = value_10;
    }
    else
    {
        _S278 = (*set_0).second_6.z;
    }
    (*set_0).second_6 = vec4<f32>(_S276, _S277, _S278, (*set_0).second_6.w);
    var _S279 : bool;
    if(markNormal_0)
    {
        _S279 = slot_7 < u32(7);
    }
    else
    {
        _S279 = false;
    }
    if(_S279)
    {
        (*set_0).normalMask_0 = (((*set_0).normalMask_0) | (((u32(1) << (slot_7)))));
    }
    if(slot_7 < u32(7))
    {
        (*set_0).count_2 = slot_7 + u32(1);
    }
    return;
}

fn gooStrokePartitionSet_0( partitions_0 : ptr<function, vec4<f32>>,  index_6 : u32,  value_11 : f32)
{
    var _S280 : f32;
    if(index_6 == u32(0))
    {
        _S280 = value_11;
    }
    else
    {
        _S280 = (*partitions_0).x;
    }
    var _S281 : f32;
    if(index_6 == u32(1))
    {
        _S281 = value_11;
    }
    else
    {
        _S281 = (*partitions_0).y;
    }
    var _S282 : f32;
    if(index_6 == u32(2))
    {
        _S282 = value_11;
    }
    else
    {
        _S282 = (*partitions_0).z;
    }
    var _S283 : f32;
    if(index_6 >= u32(3))
    {
        _S283 = value_11;
    }
    else
    {
        _S283 = (*partitions_0).w;
    }
    (*partitions_0) = vec4<f32>(_S280, _S281, _S282, _S283);
    return;
}

fn gooStrokePartitionGet_0( partitions_1 : vec4<f32>,  index_7 : u32) -> f32
{
    var _S284 : f32;
    if(index_7 < u32(2))
    {
        if(index_7 == u32(0))
        {
            _S284 = partitions_1.x;
        }
        else
        {
            _S284 = partitions_1.y;
        }
    }
    else
    {
        if(index_7 == u32(2))
        {
            _S284 = partitions_1.z;
        }
        else
        {
            _S284 = partitions_1.w;
        }
    }
    return _S284;
}

fn strokePolynomial_0( coefficients_0 : vec4<f32>,  t_7 : f32) -> f32
{
    return ((coefficients_0.x * t_7 + coefficients_0.y) * t_7 + coefficients_0.z) * t_7 + coefficients_0.w;
}

fn strokeParameters_0( a_6 : vec2<f32>,  h1_0 : vec2<f32>,  h2_0 : vec2<f32>,  low_2 : f32,  high_3 : f32) -> GooStrokeCandidates_0
{
    var set_1 : GooStrokeCandidates_0;
    set_1.first_7 = vec4<f32>(low_2, high_3, 0.0f, 0.0f);
    set_1.second_6 = vec4<f32>(0.0f, 0.0f, 0.0f, 0.0f);
    set_1.count_2 = u32(2);
    set_1.normalMask_0 = u32(0);
    var _S285 : f32 = max(max(abs(h1_0.x), abs(h1_0.y)), max(abs(h2_0.x), abs(h2_0.y)));
    if(_S285 >= 9.99999968265522539e-21f)
    {
        var _S286 : vec2<f32> = vec2<f32>(max(max(abs(a_6.x), abs(a_6.y)), _S285));
        var _S287 : vec2<f32> = a_6 / _S286;
        var _S288 : vec2<f32> = vec2<f32>(2.0f) * h1_0;
        var linear_2 : vec2<f32> = _S288 / _S286;
        var quadratic_3 : vec2<f32> = (h2_0 - _S288) / _S286;
        var _S289 : f32 = 2.0f * dot(quadratic_3, quadratic_3);
        var _S290 : f32 = 3.0f * dot(linear_2, quadratic_3);
        var _S291 : f32 = dot(linear_2, linear_2) + 2.0f * dot(_S287, quadratic_3);
        var _S292 : f32 = dot(_S287, linear_2);
        var coefficients_1 : vec4<f32> = vec4<f32>(_S289, _S290, _S291, _S292) / vec4<f32>(max(max(max(abs(_S289), abs(_S290)), max(abs(_S291), abs(_S292))), 1.00000000317107685e-30f));
        var _S293 : f32 = coefficients_1.x;
        var second_7 : f32;
        var _S294 : bool;
        if((abs(_S293)) < 1.00000001168609742e-07f)
        {
            var _S295 : f32 = coefficients_1.y;
            if((abs(_S295)) < 1.00000001168609742e-07f)
            {
                var _S296 : f32 = coefficients_1.z;
                if((abs(_S296)) > 9.99999968265522539e-21f)
                {
                    var root_8 : f32 = - coefficients_1.w / _S296;
                    if(root_8 >= low_2)
                    {
                        _S294 = root_8 <= high_3;
                    }
                    else
                    {
                        _S294 = false;
                    }
                    if(_S294)
                    {
                        gooStrokeCandidatePush_0(&(set_1), root_8, true);
                    }
                }
            }
            else
            {
                var _S297 : f32 = coefficients_1.z;
                var _S298 : f32 = coefficients_1.w;
                var discriminant_1 : f32 = _S297 * _S297 - 4.0f * _S295 * _S298;
                if(discriminant_1 >= 0.0f)
                {
                    var root_9 : f32 = sqrt(discriminant_1);
                    if(_S297 < 0.0f)
                    {
                        second_7 = - root_9;
                    }
                    else
                    {
                        second_7 = root_9;
                    }
                    var q_2 : f32 = -0.5f * (_S297 + second_7);
                    var first_8 : f32 = q_2 / _S295;
                    if(q_2 == 0.0f)
                    {
                        second_7 = 0.0f;
                    }
                    else
                    {
                        second_7 = _S298 / q_2;
                    }
                    if(first_8 >= low_2)
                    {
                        _S294 = first_8 <= high_3;
                    }
                    else
                    {
                        _S294 = false;
                    }
                    if(_S294)
                    {
                        gooStrokeCandidatePush_0(&(set_1), first_8, true);
                    }
                    if(second_7 >= low_2)
                    {
                        _S294 = second_7 <= high_3;
                    }
                    else
                    {
                        _S294 = false;
                    }
                    if(_S294)
                    {
                        gooStrokeCandidatePush_0(&(set_1), second_7, true);
                    }
                }
            }
        }
        else
        {
            var partitions_2 : vec4<f32> = vec4<f32>(low_2, 0.0f, 0.0f, 0.0f);
            var _S299 : f32 = coefficients_1.y;
            var _S300 : f32 = 3.0f * _S293;
            var _S301 : f32 = coefficients_1.z;
            var discriminant_2 : f32 = _S299 * _S299 - _S300 * _S301;
            var count_3 : u32;
            if(discriminant_2 >= 0.0f)
            {
                var root_10 : f32 = sqrt(discriminant_2);
                var _S302 : f32 = - _S299;
                if(_S299 < 0.0f)
                {
                    second_7 = - root_10;
                }
                else
                {
                    second_7 = root_10;
                }
                var q_3 : f32 = _S302 - second_7;
                var farRoot_1 : f32 = q_3 / _S300;
                if(q_3 == 0.0f)
                {
                    second_7 = 0.0f;
                }
                else
                {
                    second_7 = _S301 / q_3;
                }
                var _S303 : f32 = min(farRoot_1, second_7);
                var _S304 : f32 = max(farRoot_1, second_7);
                if(_S303 > low_2)
                {
                    _S294 = _S303 < high_3;
                }
                else
                {
                    _S294 = false;
                }
                if(_S294)
                {
                    gooStrokePartitionSet_0(&(partitions_2), u32(1), _S303);
                    gooStrokeCandidatePush_0(&(set_1), _S303, false);
                    count_3 = u32(2);
                }
                else
                {
                    count_3 = u32(1);
                }
                if(_S304 > low_2)
                {
                    _S294 = _S304 < high_3;
                }
                else
                {
                    _S294 = false;
                }
                if(_S294)
                {
                    gooStrokePartitionSet_0(&(partitions_2), count_3, _S304);
                    var count_4 : u32 = count_3 + u32(1);
                    gooStrokeCandidatePush_0(&(set_1), _S304, false);
                    count_3 = count_4;
                }
            }
            else
            {
                count_3 = u32(1);
            }
            gooStrokePartitionSet_0(&(partitions_2), count_3, high_3);
            var count_5 : u32 = count_3 + u32(1);
            var index_8 : u32 = u32(1);
            for(;;)
            {
                if(index_8 < count_5)
                {
                }
                else
                {
                    break;
                }
                var left_0 : f32 = gooStrokePartitionGet_0(partitions_2, index_8 - u32(1));
                var right_0 : f32 = gooStrokePartitionGet_0(partitions_2, index_8);
                var _S305 : f32 = strokePolynomial_0(coefficients_1, left_0);
                if(!((_S305 * strokePolynomial_0(coefficients_1, right_0)) > 0.0f))
                {
                    second_7 = left_0;
                    var right_1 : f32 = right_0;
                    var leftValue_0 : f32 = _S305;
                    var step_0 : u32 = u32(0);
                    for(;;)
                    {
                        if(step_0 < u32(24))
                        {
                        }
                        else
                        {
                            break;
                        }
                        var middle_2 : f32 = (second_7 + right_1) * 0.5f;
                        var _S306 : f32 = strokePolynomial_0(coefficients_1, middle_2);
                        if((leftValue_0 * _S306) <= 0.0f)
                        {
                            right_1 = middle_2;
                        }
                        else
                        {
                            second_7 = middle_2;
                            leftValue_0 = _S306;
                        }
                        step_0 = step_0 + u32(1);
                    }
                    gooStrokeCandidatePush_0(&(set_1), (second_7 + right_1) * 0.5f, true);
                }
                index_8 = index_8 + u32(1);
            }
        }
    }
    return set_1;
}

fn gooStrokeCandidateGet_0( set_2 : GooStrokeCandidates_0,  index_9 : u32) -> f32
{
    var lowHalf_0 : f32;
    if(index_9 < u32(2))
    {
        if(index_9 == u32(0))
        {
            lowHalf_0 = set_2.first_7.x;
        }
        else
        {
            lowHalf_0 = set_2.first_7.y;
        }
    }
    else
    {
        if(index_9 == u32(2))
        {
            lowHalf_0 = set_2.first_7.z;
        }
        else
        {
            lowHalf_0 = set_2.first_7.w;
        }
    }
    var highHalf_0 : f32;
    if(index_9 < u32(6))
    {
        if(index_9 == u32(4))
        {
            highHalf_0 = set_2.second_6.x;
        }
        else
        {
            highHalf_0 = set_2.second_6.y;
        }
    }
    else
    {
        highHalf_0 = set_2.second_6.z;
    }
    if(index_9 < u32(4))
    {
    }
    else
    {
        lowHalf_0 = highHalf_0;
    }
    return lowHalf_0;
}

fn gooStrokeCross_0( a_7 : vec2<f32>,  b_6 : vec2<f32>) -> f32
{
    return a_7.x * b_6.y - a_7.y * b_6.x;
}

fn gooStrokeCap_0( center_0 : vec2<f32>,  outward_0 : vec2<f32>,  state_1 : GooStrokeState_0) -> bool
{
    var along_0 : f32 = dot((vec2<f32>(0) - center_0), outward_0);
    var hit_0 : bool;
    if(along_0 >= 0.0f)
    {
        if((state_1.cap_0) == u32(1))
        {
            var _S307 : f32 = state_1.halfWidth_0;
            hit_0 = (dot(center_0, center_0)) <= (_S307 * _S307);
        }
        else
        {
            if((state_1.cap_0) == u32(2))
            {
                hit_0 = along_0 <= (state_1.halfWidth_0);
            }
            else
            {
                hit_0 = false;
            }
            if(hit_0)
            {
                hit_0 = (abs(gooStrokeCross_0(outward_0, center_0))) <= (state_1.halfWidth_0);
            }
            else
            {
                hit_0 = false;
            }
        }
    }
    else
    {
        hit_0 = false;
    }
    return hit_0;
}

fn gooStrokeDashCap_0( a_8 : vec2<f32>,  h1_1 : vec2<f32>,  h2_1 : vec2<f32>,  distance_5 : f32,  total_1 : f32,  start_1 : bool,  dotCap_0 : bool,  lowDistance_0 : f32,  highDistance_0 : f32,  state_2 : GooStrokeState_0) -> bool
{
    var hit_1 : bool;
    if(distance_5 >= lowDistance_0)
    {
        hit_1 = distance_5 <= highDistance_0;
    }
    else
    {
        hit_1 = false;
    }
    if(hit_1)
    {
        var _S308 : vec2<f32> = vec2<f32>(0.0f);
        var t_8 : f32 = strokeParameter_0(_S308, h1_1, h2_1, distance_5, total_1);
        var point_10 : vec2<f32> = a_8 + strokePoint_0(_S308, h1_1, h2_1, t_8);
        var tangent_6 : vec2<f32> = strokeTangent_0(_S308, h1_1, h2_1, t_8);
        var _S309 : vec2<f32>;
        if(start_1)
        {
            _S309 = (vec2<f32>(0) - tangent_6);
        }
        else
        {
            _S309 = tangent_6;
        }
        var hit_2 : bool = gooStrokeCap_0(point_10, _S309, state_2);
        if(!hit_2)
        {
            hit_1 = dotCap_0;
        }
        else
        {
            hit_1 = false;
        }
        if(hit_1)
        {
            if(start_1)
            {
                _S309 = tangent_6;
            }
            else
            {
                _S309 = (vec2<f32>(0) - tangent_6);
            }
            hit_1 = gooStrokeCap_0(point_10, _S309, state_2);
        }
        else
        {
            hit_1 = hit_2;
        }
    }
    else
    {
        hit_1 = false;
    }
    return hit_1;
}

fn gooStrokeTriangle_0( a_9 : vec2<f32>,  b_7 : vec2<f32>,  c_5 : vec2<f32>) -> bool
{
    var _S310 : vec2<f32> = b_7 - a_9;
    var hit_3 : bool;
    if((abs(gooStrokeCross_0(_S310, c_5 - a_9))) >= 9.99999968265522539e-21f)
    {
        var ab_0 : f32 = gooStrokeCross_0(_S310, (vec2<f32>(0) - a_9));
        var bc_0 : f32 = gooStrokeCross_0(c_5 - b_7, (vec2<f32>(0) - b_7));
        var ca_0 : f32 = gooStrokeCross_0(a_9 - c_5, (vec2<f32>(0) - c_5));
        if(ab_0 >= 0.0f)
        {
            hit_3 = bc_0 >= 0.0f;
        }
        else
        {
            hit_3 = false;
        }
        if(hit_3)
        {
            hit_3 = ca_0 >= 0.0f;
        }
        else
        {
            hit_3 = false;
        }
        if(hit_3)
        {
            hit_3 = true;
        }
        else
        {
            if(ab_0 <= 0.0f)
            {
                hit_3 = bc_0 <= 0.0f;
            }
            else
            {
                hit_3 = false;
            }
            if(hit_3)
            {
                hit_3 = ca_0 <= 0.0f;
            }
            else
            {
                hit_3 = false;
            }
        }
    }
    else
    {
        hit_3 = false;
    }
    return hit_3;
}

fn gooStrokeJoin_0( center_1 : vec2<f32>,  before_0 : vec2<f32>,  after_0 : vec2<f32>,  state_3 : GooStrokeState_0) -> bool
{
    var turn_0 : f32 = gooStrokeCross_0(before_0, after_0);
    var mitered_0 : bool;
    var hit_4 : bool;
    if((abs(turn_0)) < 1.00000001168609742e-07f)
    {
        if((dot(before_0, after_0)) < 0.0f)
        {
            mitered_0 = (state_3.join_0) == u32(1);
        }
        else
        {
            mitered_0 = false;
        }
        if(mitered_0)
        {
            mitered_0 = (dot((vec2<f32>(0) - center_1), before_0)) >= 0.0f;
        }
        else
        {
            mitered_0 = false;
        }
        if(mitered_0)
        {
            var _S311 : f32 = state_3.halfWidth_0;
            mitered_0 = (dot(center_1, center_1)) <= (_S311 * _S311);
        }
        else
        {
            mitered_0 = false;
        }
        hit_4 = mitered_0;
    }
    else
    {
        var turnSign_0 : f32;
        if(turn_0 < 0.0f)
        {
            turnSign_0 = -1.0f;
        }
        else
        {
            turnSign_0 = 1.0f;
        }
        var n0_0 : vec2<f32> = vec2<f32>(before_0.y, - before_0.x) * vec2<f32>(turnSign_0);
        var n1_0 : vec2<f32> = vec2<f32>(after_0.y, - after_0.x) * vec2<f32>(turnSign_0);
        if((state_3.join_0) == u32(1))
        {
            var _S312 : f32 = state_3.halfWidth_0;
            if((dot(center_1, center_1)) <= (_S312 * _S312))
            {
                mitered_0 = (gooStrokeCross_0(n0_0, (vec2<f32>(0) - center_1)) * turn_0) >= 0.0f;
            }
            else
            {
                mitered_0 = false;
            }
            if(mitered_0)
            {
                mitered_0 = (gooStrokeCross_0((vec2<f32>(0) - center_1), n1_0) * turn_0) >= 0.0f;
            }
            else
            {
                mitered_0 = false;
            }
            hit_4 = mitered_0;
        }
        else
        {
            var _S313 : vec2<f32> = vec2<f32>(state_3.halfWidth_0);
            var p0_1 : vec2<f32> = center_1 + n0_0 * _S313;
            var p1_1 : vec2<f32> = center_1 + n1_0 * _S313;
            var denominator_1 : f32 = 1.0f + dot(n0_0, n1_0);
            if((state_3.join_0) == u32(0))
            {
                mitered_0 = denominator_1 > 1.00000001335143196e-10f;
            }
            else
            {
                mitered_0 = false;
            }
            if(mitered_0)
            {
                var miter_0 : vec2<f32> = (n0_0 + n1_0) * _S313 / vec2<f32>(denominator_1);
                if((length(miter_0)) <= (state_3.halfWidth_0 * state_3.miterLimit_0))
                {
                    var _S314 : vec2<f32> = center_1 + miter_0;
                    if(gooStrokeTriangle_0(center_1, p0_1, _S314))
                    {
                        mitered_0 = true;
                    }
                    else
                    {
                        mitered_0 = gooStrokeTriangle_0(center_1, _S314, p1_1);
                    }
                    var _S315 : bool = mitered_0;
                    mitered_0 = true;
                    hit_4 = _S315;
                }
                else
                {
                    mitered_0 = false;
                    hit_4 = false;
                }
            }
            else
            {
                mitered_0 = false;
                hit_4 = false;
            }
            if(!mitered_0)
            {
                hit_4 = gooStrokeTriangle_0(center_1, p0_1, p1_1);
            }
        }
    }
    return hit_4;
}

fn gooStrokeFloat_0( _S316 : u32) -> f32
{
    return (bitcast<f32>((gooStrokeBuffer_0[_S316])));
}

fn gooStrokePrefix_0( _S317 : u32,  _S318 : GooStrokeState_0,  _S319 : u32) -> f32
{
    var _S320 : f32;
    if((_S318.localMetrics_0) != u32(0))
    {
        _S320 = gooPathFloat_0(_S317, _S318.localMetrics_0 + _S319 * u32(2)) * _S318.metricScale_0;
    }
    else
    {
        _S320 = gooStrokeFloat_0(_S318.metrics_0 + _S319 * u32(2));
    }
    return _S320;
}

struct GooStrokeCurveSetup_0
{
     index_10 : u32,
     first_9 : u32,
     last_1 : u32,
     prefix_0 : f32,
     total_2 : f32,
     dashStart_0 : f32,
     lowDistance_1 : f32,
     highDistance_1 : f32,
     h1_2 : vec2<f32>,
     h2_2 : vec2<f32>,
     low_3 : f32,
     high_4 : f32,
     hasStartCap_0 : bool,
     hasEndCap_0 : bool,
     hasJoin_0 : bool,
     startCapOffset_0 : vec2<f32>,
     startCapOutward_0 : vec2<f32>,
     endCapOffset_0 : vec2<f32>,
     endCapOutward_0 : vec2<f32>,
     joinBefore_0 : vec2<f32>,
     joinAfter_0 : vec2<f32>,
};

fn gooStrokeCurveLength_0( _S321 : u32,  _S322 : GooStrokeState_0,  _S323 : u32) -> f32
{
    var _S324 : f32;
    if((_S322.localMetrics_0) != u32(0))
    {
        _S324 = gooPathFloat_0(_S321, _S322.localMetrics_0 + _S323 * u32(2) + u32(1)) * _S322.metricScale_0;
    }
    else
    {
        _S324 = gooStrokeFloat_0(_S322.metrics_0 + _S323 * u32(2) + u32(1));
    }
    return _S324;
}

fn gooStrokeDash_0( _S325 : GooStrokeState_0,  _S326 : f32,  _S327 : bool,  _S328 : ptr<function, f32>,  _S329 : ptr<function, f32>,  _S330 : ptr<function, bool>,  _S331 : ptr<function, bool>) -> bool
{
    (*_S328) = 0.0f;
    (*_S329) = 0.0f;
    (*_S330) = false;
    (*_S331) = false;
    var matched_0 : bool;
    if((_S325.dashCount_0) != u32(0))
    {
        matched_0 = (_S325.dashTotal_0) > 0.0f;
    }
    else
    {
        matched_0 = false;
    }
    var on_0 : bool;
    if(matched_0)
    {
        var phase_0 : f32 = _S326 + _S325.dashOffset_0;
        var phase_1 : f32 = phase_0 - floor(phase_0 / _S325.dashTotal_0) * _S325.dashTotal_0;
        if(_S327)
        {
            matched_0 = phase_1 == 0.0f;
        }
        else
        {
            matched_0 = false;
        }
        var phase_2 : f32;
        if(matched_0)
        {
            phase_2 = _S325.dashTotal_0;
        }
        else
        {
            phase_2 = phase_1;
        }
        matched_0 = false;
        var cursor_0 : f32 = 0.0f;
        on_0 = false;
        var index_11 : u32 = u32(0);
        for(;;)
        {
            var _S332 : bool;
            if(index_11 < (_S325.dashCount_0))
            {
                _S332 = !matched_0;
            }
            else
            {
                _S332 = false;
            }
            if(_S332)
            {
            }
            else
            {
                break;
            }
            var end_0 : f32 = cursor_0 + gooStrokeFloat_0(_S325.dashes_0 + index_11);
            var _S333 : bool;
            if(_S327)
            {
                if(phase_2 > cursor_0)
                {
                    _S333 = phase_2 <= end_0;
                }
                else
                {
                    _S333 = false;
                }
            }
            else
            {
                if(phase_2 >= cursor_0)
                {
                    _S333 = phase_2 < end_0;
                }
                else
                {
                    _S333 = false;
                }
            }
            if(_S333)
            {
                (*_S328) = phase_2 - cursor_0;
                (*_S329) = end_0 - phase_2;
                var on_1 : bool = ((index_11 & (u32(1)))) == u32(0);
                if(!on_1)
                {
                    var _S334 : u32 = (index_11 + _S325.dashCount_0 - u32(1)) % _S325.dashCount_0;
                    (*_S330) = (gooStrokeFloat_0(_S325.dashes_0 + _S334)) == 0.0f;
                    var _S335 : u32 = (index_11 + u32(1)) % _S325.dashCount_0;
                    (*_S331) = (gooStrokeFloat_0(_S325.dashes_0 + _S335)) == 0.0f;
                }
                matched_0 = true;
                on_0 = on_1;
            }
            var index_12 : u32 = index_11 + u32(1);
            cursor_0 = end_0;
            index_11 = index_12;
        }
    }
    else
    {
        on_0 = true;
    }
    return on_0;
}

fn gooStrokeDashOn_0( _S336 : GooStrokeState_0,  _S337 : f32,  _S338 : bool) -> bool
{
    var previous_0 : f32 = 0.0f;
    var next_0 : f32 = 0.0f;
    var previousDot_0 : bool = false;
    var nextDot_0 : bool = false;
    var _S339 : bool = gooStrokeDash_0(_S336, _S337, _S338, &(previous_0), &(next_0), &(previousDot_0), &(nextDot_0));
    return _S339;
}

fn gooPrepareStrokeCurve_0( _S340 : GooPathContext_0,  _S341 : u32,  _S342 : u32,  _S343 : GooQuadraticCurve_0,  _S344 : GooStrokeState_0,  _S345 : ptr<function, GooStrokeCurveSetup_0>) -> bool
{
    (*_S345).index_10 = _S341;
    (*_S345).first_9 = u32(0);
    (*_S345).last_1 = u32(0);
    (*_S345).prefix_0 = 0.0f;
    (*_S345).total_2 = 0.0f;
    (*_S345).dashStart_0 = 0.0f;
    (*_S345).lowDistance_1 = 0.0f;
    (*_S345).highDistance_1 = 0.0f;
    var _S346 : vec2<f32> = vec2<f32>(0.0f);
    (*_S345).h1_2 = _S346;
    (*_S345).h2_2 = _S346;
    (*_S345).low_3 = 0.0f;
    (*_S345).high_4 = 1.0f;
    (*_S345).hasStartCap_0 = false;
    (*_S345).hasEndCap_0 = false;
    (*_S345).hasJoin_0 = false;
    (*_S345).startCapOffset_0 = _S346;
    const _S347 : vec2<f32> = vec2<f32>(1.0f, 0.0f);
    (*_S345).startCapOutward_0 = _S347;
    (*_S345).endCapOffset_0 = _S346;
    (*_S345).endCapOutward_0 = _S347;
    (*_S345).joinBefore_0 = _S347;
    (*_S345).joinAfter_0 = _S347;
    var curveWords_0 : u32 = gooPathCurveBase_0(_S340.baseWord_0) + _S341 * u32(8);
    var _S348 : u32 = gooPathWord_0(_S340.baseWord_0, curveWords_0 + u32(6));
    var active_0 : bool;
    if(((_S348 & (u32(8)))) == u32(0))
    {
        var _S349 : u32 = _S342 - u32(1);
        var _S350 : u32 = min(gooPathWord_0(_S340.baseWord_0, curveWords_0 + u32(7)), _S349);
        var _S351 : u32 = min((_S348 >> (u32(4))), _S349);
        var contourStart_0 : f32;
        var prefix_1 : f32;
        var total_3 : f32;
        var contourEnd_0 : f32;
        if(_S344.measured_0)
        {
            var _S352 : f32 = gooStrokePrefix_0(_S340.baseWord_0, _S344, _S341);
            var _S353 : f32 = gooStrokeCurveLength_0(_S340.baseWord_0, _S344, _S341);
            var _S354 : f32 = gooStrokePrefix_0(_S340.baseWord_0, _S344, _S351) + gooStrokeCurveLength_0(_S340.baseWord_0, _S344, _S351);
            contourStart_0 = gooStrokePrefix_0(_S340.baseWord_0, _S344, _S350);
            prefix_1 = _S352;
            total_3 = _S353;
            contourEnd_0 = _S354;
        }
        else
        {
            contourStart_0 = 0.0f;
            prefix_1 = 0.0f;
            total_3 = 0.0f;
            contourEnd_0 = 0.0f;
        }
        var _S355 : f32 = max(contourStart_0, _S344.trimStart_0);
        var _S356 : f32 = max(_S344.trimStart_0 - prefix_1, 0.0f);
        var _S357 : f32 = min(_S344.trimEnd_0 - prefix_1, total_3);
        if(_S357 < _S356)
        {
            active_0 = true;
        }
        else
        {
            if(_S357 == _S356)
            {
                active_0 = total_3 > 0.0f;
            }
            else
            {
                active_0 = false;
            }
        }
        if(!active_0)
        {
            if(((_S348 & (u32(4)))) != u32(0))
            {
                active_0 = (_S344.trimStart_0) <= contourStart_0;
            }
            else
            {
                active_0 = false;
            }
            if(active_0)
            {
                active_0 = (_S344.trimEnd_0) >= contourEnd_0;
            }
            else
            {
                active_0 = false;
            }
            var startCap_0 : bool;
            if(active_0)
            {
                startCap_0 = (all(((_S343.start_0) == (_S343.control_0))));
            }
            else
            {
                startCap_0 = false;
            }
            if(startCap_0)
            {
                startCap_0 = (all(((_S343.start_0) == (_S343.finish_0))));
            }
            else
            {
                startCap_0 = false;
            }
            if(startCap_0)
            {
                var local_0 : u32 = gooPathWord_0(_S340.baseWord_0, u32(7)) + u32(1);
                active_0 = (gooPathFloat_0(_S340.baseWord_0, local_0 + _S350 * u32(2))) != (gooPathFloat_0(_S340.baseWord_0, local_0 + (_S351 + u32(1)) * u32(2)));
            }
            var h1_3 : vec2<f32> = gooStrokeHost_0(_S343.control_0 - _S343.start_0, _S344);
            var h2_3 : vec2<f32> = gooStrokeHost_0(_S343.finish_0 - _S343.start_0, _S344);
            var low_4 : f32;
            if(_S344.measured_0)
            {
                low_4 = strokeParameter_0(_S346, h1_3, h2_3, _S356, total_3);
            }
            else
            {
                low_4 = 0.0f;
            }
            var high_5 : f32;
            if(_S344.measured_0)
            {
                high_5 = strokeParameter_0(_S346, h1_3, h2_3, _S357, total_3);
            }
            else
            {
                high_5 = 1.0f;
            }
            var lowAlong_0 : f32 = prefix_1 + _S356 - _S355;
            var highAlong_0 : f32 = prefix_1 + _S357 - _S355;
            var _S358 : bool = gooStrokeDashOn_0(_S344, lowAlong_0, false);
            var _S359 : bool = gooStrokeDashOn_0(_S344, highAlong_0, true);
            if(_S356 > 0.0f)
            {
                startCap_0 = true;
            }
            else
            {
                if(_S341 == _S350)
                {
                    startCap_0 = !active_0;
                }
                else
                {
                    startCap_0 = false;
                }
            }
            if(startCap_0)
            {
                startCap_0 = true;
            }
            else
            {
                if(_S344.measured_0)
                {
                    startCap_0 = (_S344.trimStart_0) == prefix_1;
                }
                else
                {
                    startCap_0 = false;
                }
                if(startCap_0)
                {
                    if(active_0)
                    {
                        startCap_0 = _S341 == _S350;
                    }
                    else
                    {
                        startCap_0 = false;
                    }
                    startCap_0 = !startCap_0;
                }
                else
                {
                    startCap_0 = false;
                }
            }
            if(startCap_0)
            {
                startCap_0 = true;
            }
            else
            {
                if(_S358)
                {
                    var _S360 : bool = gooStrokeDashOn_0(_S344, lowAlong_0, true);
                    startCap_0 = !_S360;
                }
                else
                {
                    startCap_0 = false;
                }
            }
            var endCap_0 : bool;
            if(_S357 < total_3)
            {
                endCap_0 = true;
            }
            else
            {
                if(_S341 == _S351)
                {
                    endCap_0 = !active_0;
                }
                else
                {
                    endCap_0 = false;
                }
            }
            if(endCap_0)
            {
                endCap_0 = true;
            }
            else
            {
                if(_S344.measured_0)
                {
                    endCap_0 = (_S344.trimEnd_0) == (prefix_1 + total_3);
                }
                else
                {
                    endCap_0 = false;
                }
                if(endCap_0)
                {
                    if(active_0)
                    {
                        endCap_0 = _S341 == _S351;
                    }
                    else
                    {
                        endCap_0 = false;
                    }
                    endCap_0 = !endCap_0;
                }
                else
                {
                    endCap_0 = false;
                }
            }
            if(endCap_0)
            {
                endCap_0 = true;
            }
            else
            {
                if(_S359)
                {
                    var _S361 : bool = gooStrokeDashOn_0(_S344, highAlong_0, false);
                    endCap_0 = !_S361;
                }
                else
                {
                    endCap_0 = false;
                }
            }
            var closing_0 : bool = _S341 == _S351;
            if(high_5 == 1.0f)
            {
                if(!closing_0)
                {
                    active_0 = true;
                }
            }
            else
            {
                active_0 = false;
            }
            if(active_0)
            {
                if(!_S344.measured_0)
                {
                    active_0 = true;
                }
                else
                {
                    active_0 = closing_0;
                }
                if(active_0)
                {
                    active_0 = true;
                }
                else
                {
                    active_0 = !((_S344.trimEnd_0) <= (prefix_1 + total_3));
                }
            }
            else
            {
                active_0 = false;
            }
            if(active_0)
            {
                active_0 = _S359;
            }
            else
            {
                active_0 = false;
            }
            var hasJoin_1 : bool;
            if(active_0)
            {
                if(closing_0)
                {
                    contourStart_0 = 0.0f;
                }
                else
                {
                    contourStart_0 = highAlong_0;
                }
                var _S362 : bool = gooStrokeDashOn_0(_S344, contourStart_0, false);
                hasJoin_1 = _S362;
            }
            else
            {
                hasJoin_1 = false;
            }
            (*_S345).first_9 = _S350;
            (*_S345).last_1 = _S351;
            (*_S345).prefix_0 = prefix_1;
            (*_S345).total_2 = total_3;
            (*_S345).dashStart_0 = _S355;
            (*_S345).lowDistance_1 = _S356;
            (*_S345).highDistance_1 = _S357;
            (*_S345).h1_2 = h1_3;
            (*_S345).h2_2 = h2_3;
            (*_S345).low_3 = low_4;
            (*_S345).high_4 = high_5;
            if(startCap_0)
            {
                active_0 = _S358;
            }
            else
            {
                active_0 = false;
            }
            (*_S345).hasStartCap_0 = active_0;
            if(endCap_0)
            {
                active_0 = _S359;
            }
            else
            {
                active_0 = false;
            }
            (*_S345).hasEndCap_0 = active_0;
            (*_S345).hasJoin_0 = hasJoin_1;
            if((*_S345).hasStartCap_0)
            {
                (*_S345).startCapOffset_0 = strokePoint_0(_S346, h1_3, h2_3, low_4);
                (*_S345).startCapOutward_0 = (vec2<f32>(0) - strokeTangent_0(_S346, h1_3, h2_3, low_4));
            }
            if((*_S345).hasEndCap_0)
            {
                (*_S345).endCapOffset_0 = strokePoint_0(_S346, h1_3, h2_3, high_5);
                (*_S345).endCapOutward_0 = strokeTangent_0(_S346, h1_3, h2_3, high_5);
            }
            if(hasJoin_1)
            {
                var nextIndex_0 : u32;
                if(closing_0)
                {
                    nextIndex_0 = _S350;
                }
                else
                {
                    nextIndex_0 = _S341 + u32(1);
                }
                var _S363 : GooQuadraticCurve_0 = gooCurveAt_0(_S340, nextIndex_0);
                (*_S345).joinBefore_0 = strokeTangent_0(_S346, h1_3, h2_3, 1.0f);
                (*_S345).joinAfter_0 = strokeTangent_0(_S346, gooStrokeHost_0(_S363.control_0 - _S363.start_0, _S344), gooStrokeHost_0(_S363.finish_0 - _S363.start_0, _S344), 0.0f);
            }
            active_0 = true;
        }
        else
        {
            active_0 = false;
        }
    }
    else
    {
        active_0 = false;
    }
    return active_0;
}

fn gooStrokeDash_1( _S364 : GooStrokeState_0,  _S365 : f32,  _S366 : bool,  _S367 : ptr<function, f32>,  _S368 : ptr<function, f32>,  _S369 : ptr<function, bool>,  _S370 : ptr<function, bool>) -> bool
{
    (*_S367) = 0.0f;
    (*_S368) = 0.0f;
    (*_S369) = false;
    (*_S370) = false;
    var matched_1 : bool;
    if((_S364.dashCount_0) != u32(0))
    {
        matched_1 = (_S364.dashTotal_0) > 0.0f;
    }
    else
    {
        matched_1 = false;
    }
    var on_2 : bool;
    if(matched_1)
    {
        var phase_3 : f32 = _S365 + _S364.dashOffset_0;
        var phase_4 : f32 = phase_3 - floor(phase_3 / _S364.dashTotal_0) * _S364.dashTotal_0;
        if(_S366)
        {
            matched_1 = phase_4 == 0.0f;
        }
        else
        {
            matched_1 = false;
        }
        var phase_5 : f32;
        if(matched_1)
        {
            phase_5 = _S364.dashTotal_0;
        }
        else
        {
            phase_5 = phase_4;
        }
        matched_1 = false;
        var cursor_1 : f32 = 0.0f;
        on_2 = false;
        var index_13 : u32 = u32(0);
        for(;;)
        {
            var _S371 : bool;
            if(index_13 < (_S364.dashCount_0))
            {
                _S371 = !matched_1;
            }
            else
            {
                _S371 = false;
            }
            if(_S371)
            {
            }
            else
            {
                break;
            }
            var end_1 : f32 = cursor_1 + gooStrokeFloat_0(_S364.dashes_0 + index_13);
            var _S372 : bool;
            if(_S366)
            {
                if(phase_5 > cursor_1)
                {
                    _S372 = phase_5 <= end_1;
                }
                else
                {
                    _S372 = false;
                }
            }
            else
            {
                if(phase_5 >= cursor_1)
                {
                    _S372 = phase_5 < end_1;
                }
                else
                {
                    _S372 = false;
                }
            }
            if(_S372)
            {
                (*_S367) = phase_5 - cursor_1;
                (*_S368) = end_1 - phase_5;
                var on_3 : bool = ((index_13 & (u32(1)))) == u32(0);
                if(!on_3)
                {
                    var _S373 : u32 = (index_13 + _S364.dashCount_0 - u32(1)) % _S364.dashCount_0;
                    (*_S369) = (gooStrokeFloat_0(_S364.dashes_0 + _S373)) == 0.0f;
                    var _S374 : u32 = (index_13 + u32(1)) % _S364.dashCount_0;
                    (*_S370) = (gooStrokeFloat_0(_S364.dashes_0 + _S374)) == 0.0f;
                }
                matched_1 = true;
                on_2 = on_3;
            }
            var index_14 : u32 = index_13 + u32(1);
            cursor_1 = end_1;
            index_13 = index_14;
        }
    }
    else
    {
        on_2 = true;
    }
    return on_2;
}

fn gooStrokeSampleHit_0( _S375 : GooStrokeCurveSetup_0,  _S376 : vec2<f32>,  _S377 : GooStrokeState_0) -> bool
{
    var _S378 : bool;
    var _S379 : GooStrokeCandidates_0 = strokeParameters_0(_S376, _S375.h1_2, _S375.h2_2, _S375.low_3, _S375.high_4);
    var hit_5 : bool = false;
    var slot_8 : u32 = u32(0);
    for(;;)
    {
        if(slot_8 < (_S379.count_2))
        {
            _S378 = !hit_5;
        }
        else
        {
            _S378 = false;
        }
        if(_S378)
        {
        }
        else
        {
            break;
        }
        var t_9 : f32 = gooStrokeCandidateGet_0(_S379, slot_8);
        var _S380 : vec2<f32> = vec2<f32>(0.0f);
        var position_0 : vec2<f32> = _S376 + strokePoint_0(_S380, _S375.h1_2, _S375.h2_2, t_9);
        var normalHit_0 : bool;
        if((((_S379.normalMask_0) & (((u32(1) << (slot_8)))))) != u32(0))
        {
            var _S381 : f32 = _S377.halfWidth_0;
            normalHit_0 = (dot(position_0, position_0)) <= (_S381 * _S381);
        }
        else
        {
            normalHit_0 = false;
        }
        if(!_S377.measured_0)
        {
            hit_5 = normalHit_0;
        }
        else
        {
            var distance_6 : f32 = strokeLength_0(_S380, _S375.h1_2, _S375.h2_2, t_9);
            var along_1 : f32 = _S375.prefix_0 + distance_6 - _S375.dashStart_0;
            var previous_1 : f32 = 0.0f;
            var next_1 : f32 = 0.0f;
            var previousDot_1 : bool = false;
            var nextDot_1 : bool = false;
            var _S382 : bool = gooStrokeDash_1(_S377, along_1, false, &(previous_1), &(next_1), &(previousDot_1), &(nextDot_1));
            var _S383 : bool;
            if(_S382)
            {
                _S383 = normalHit_0;
            }
            else
            {
                _S383 = false;
            }
            var hit_6 : bool;
            if(_S383)
            {
                hit_6 = true;
            }
            else
            {
                var _S384 : bool = !_S382;
                var _S385 : bool;
                if(_S384)
                {
                    _S385 = (_S377.cap_0) != u32(0);
                }
                else
                {
                    _S385 = false;
                }
                var _S386 : bool;
                if(_S385)
                {
                    _S386 = true;
                }
                else
                {
                    _S386 = (_S377.cap_0) == u32(2);
                }
                if(_S386)
                {
                    var endDistance_0 : f32 = distance_6 - previous_1;
                    var startDistance_0 : f32 = distance_6 + next_1;
                    var _S387 : bool;
                    if(endDistance_0 > 0.0f)
                    {
                        _S387 = true;
                    }
                    else
                    {
                        _S387 = (_S375.index_10) == (_S375.first_9);
                    }
                    var _S388 : bool;
                    if(_S387)
                    {
                        _S388 = gooStrokeDashCap_0(_S376, _S375.h1_2, _S375.h2_2, endDistance_0, _S375.total_2, _S382, previousDot_1, _S375.lowDistance_1, _S375.highDistance_1, _S377);
                    }
                    else
                    {
                        _S388 = false;
                    }
                    if(_S388)
                    {
                        hit_6 = true;
                    }
                    else
                    {
                        var _S389 : bool;
                        if(startDistance_0 < (_S375.total_2))
                        {
                            _S389 = true;
                        }
                        else
                        {
                            _S389 = (_S375.index_10) == (_S375.last_1);
                        }
                        var _S390 : bool;
                        if(_S389)
                        {
                            _S390 = gooStrokeDashCap_0(_S376, _S375.h1_2, _S375.h2_2, startDistance_0, _S375.total_2, _S384, nextDot_1, _S375.lowDistance_1, _S375.highDistance_1, _S377);
                        }
                        else
                        {
                            _S390 = false;
                        }
                        if(_S390)
                        {
                            hit_6 = true;
                        }
                        else
                        {
                            hit_6 = hit_5;
                        }
                    }
                }
                else
                {
                    hit_6 = hit_5;
                }
            }
            hit_5 = hit_6;
        }
        slot_8 = slot_8 + u32(1);
    }
    if(!hit_5)
    {
        if(_S375.hasStartCap_0)
        {
            _S378 = gooStrokeCap_0(_S376 + _S375.startCapOffset_0, _S375.startCapOutward_0, _S377);
        }
        else
        {
            _S378 = false;
        }
        if(_S378)
        {
            hit_5 = true;
        }
        else
        {
            if(_S375.hasEndCap_0)
            {
                _S378 = gooStrokeCap_0(_S376 + _S375.endCapOffset_0, _S375.endCapOutward_0, _S377);
            }
            else
            {
                _S378 = false;
            }
            if(_S378)
            {
                hit_5 = true;
            }
            else
            {
                if(_S375.hasJoin_0)
                {
                    hit_5 = gooStrokeJoin_0(_S376 + _S375.h2_2, _S375.joinBefore_0, _S375.joinAfter_0, _S377);
                }
            }
        }
    }
    return hit_5;
}

fn gooEvaluatePathStroke_0( _S391 : u32,  _S392 : u32,  _S393 : u32,  _S394 : vec2<f32>,  _S395 : vec2<f32>,  _S396 : vec2<f32>,  _S397 : vec2<f32>) -> f32
{
    var _S398 : bool;
    if(gooValidPathHeader_0(_S391, _S393))
    {
        _S398 = _S392 != u32(0);
    }
    else
    {
        _S398 = false;
    }
    var coverage_3 : u32;
    if(_S398)
    {
        var ctx_2 : GooPathContext_0;
        ctx_2.baseWord_0 = _S391;
        ctx_2.fillRule_0 = _S393;
        ctx_2.origin_0 = vec2<f32>(0.0f);
        ctx_2.extent_2 = vec2<f32>(gooPathFloat_0(_S391, u32(10)), gooPathFloat_0(_S391, u32(11))) - vec2<f32>(gooPathFloat_0(_S391, u32(8)), gooPathFloat_0(_S391, u32(9)));
        var style_0 : u32 = _S392 - u32(1);
        var request_0 : u32 = gooStrokeBuffer_0[style_0];
        var state_4 : GooStrokeState_0;
        state_4.matrix_0 = vec4<f32>(gooStrokeFloat_0(request_0 + u32(4)), gooStrokeFloat_0(request_0 + u32(5)), gooStrokeFloat_0(request_0 + u32(6)), gooStrokeFloat_0(request_0 + u32(7)));
        state_4.metrics_0 = gooStrokeBuffer_0[request_0 + u32(2)];
        state_4.localMetrics_0 = u32(0);
        state_4.metricScale_0 = gooStrokeFloat_0(request_0 + u32(3));
        state_4.dashes_0 = gooStrokeBuffer_0[style_0 + u32(1)];
        var _S399 : u32 = gooStrokeBuffer_0[style_0 + u32(2)];
        state_4.dashCount_0 = _S399;
        state_4.cap_0 = gooStrokeBuffer_0[style_0 + u32(3)];
        state_4.halfWidth_0 = gooStrokeFloat_0(style_0 + u32(4)) * 0.5f;
        state_4.miterLimit_0 = gooStrokeFloat_0(style_0 + u32(5));
        state_4.trimStart_0 = gooStrokeFloat_0(style_0 + u32(6));
        state_4.trimEnd_0 = gooStrokeFloat_0(style_0 + u32(7));
        if(_S399 != u32(0))
        {
            _S398 = true;
        }
        else
        {
            _S398 = (state_4.trimStart_0) != 0.0f;
        }
        if(_S398)
        {
            _S398 = true;
        }
        else
        {
            _S398 = (state_4.trimEnd_0) != 1.0f;
        }
        state_4.measured_0 = _S398;
        var _S400 : u32 = gooPathCurveCount_0(_S391);
        if(_S398)
        {
            if((state_4.metricScale_0) > 0.0f)
            {
                var _S401 : u32 = gooPathWord_0(_S391, u32(7));
                state_4.localMetrics_0 = _S401 + u32(1);
                state_4.metricScale_0 = state_4.metricScale_0 * gooPathFloat_0(_S391, _S401);
            }
            var _S402 : f32 = gooStrokePrefix_0(_S391, state_4, _S400);
            state_4.trimStart_0 = state_4.trimStart_0 * _S402;
            state_4.trimEnd_0 = state_4.trimEnd_0 * _S402;
        }
        else
        {
            state_4.trimEnd_0 = 0.0f;
            state_4.trimStart_0 = 0.0f;
        }
        state_4.dashOffset_0 = gooStrokeFloat_0(style_0 + u32(8));
        state_4.dashTotal_0 = gooStrokeFloat_0(style_0 + u32(9));
        state_4.join_0 = gooStrokeBuffer_0[style_0 + u32(10)];
        var _S403 : f32 = _S394.y;
        var _S404 : f32 = abs(_S397.y);
        var _S405 : f32 = _S403 - _S404;
        var _S406 : u32 = gooBandIndexAt_0(ctx_2, _S405, false, 0.0f);
        var _S407 : f32 = _S403 + _S404;
        var _S408 : u32 = gooBandIndexAt_0(ctx_2, _S407, false, 0.0f);
        var bandIndex_0 : u32 = _S406;
        var coverage_4 : u32 = u32(0);
        for(;;)
        {
            if(bandIndex_0 <= _S408)
            {
                _S398 = coverage_4 != u32(255);
            }
            else
            {
                _S398 = false;
            }
            if(_S398)
            {
            }
            else
            {
                break;
            }
            var _S409 : GooAnalyticBand_0 = gooReadBand_0(ctx_2, gooPathBandBase_0(_S391, false) + bandIndex_0 * u32(8));
            var _S410 : bool;
            if((_S409.maximum_0) < _S405)
            {
                _S410 = true;
            }
            else
            {
                _S410 = (_S409.minimum_0) > _S407;
            }
            if(!_S410)
            {
                var candidate_0 : u32 = u32(0);
                var coverage_5 : u32 = coverage_4;
                for(;;)
                {
                    var _S411 : bool;
                    if(candidate_0 < (_S409.forwardCount_0))
                    {
                        _S411 = coverage_5 != u32(255);
                    }
                    else
                    {
                        _S411 = false;
                    }
                    if(_S411)
                    {
                    }
                    else
                    {
                        break;
                    }
                    var _S412 : u32 = gooPathWord_0(_S391, gooPathIndexBase_0(_S391, false) + _S409.forwardStart_0 + candidate_0);
                    if(_S412 < _S400)
                    {
                        var _S413 : GooQuadraticCurve_0 = gooCurveAt_0(ctx_2, _S412);
                        var duplicateBand_0 : bool;
                        if(bandIndex_0 > _S406)
                        {
                            duplicateBand_0 = (gooStrokeMinimumY_0(_S413)) <= (gooReadBand_0(ctx_2, gooPathBandBase_0(_S391, false) + (bandIndex_0 - u32(1)) * u32(8)).maximum_0);
                        }
                        else
                        {
                            duplicateBand_0 = false;
                        }
                        if(!duplicateBand_0)
                        {
                            var _S414 : f32 = _S413.start_0.x;
                            var _S415 : f32 = _S413.control_0.x;
                            var _S416 : f32 = _S413.finish_0.x;
                            var _S417 : f32 = max(max(_S414, _S415), _S416);
                            var _S418 : f32 = _S394.x;
                            var _S419 : f32 = abs(_S397.x);
                            var _S420 : bool;
                            if(_S418 < (min(min(_S414, _S415), _S416) - _S419))
                            {
                                _S420 = true;
                            }
                            else
                            {
                                _S420 = _S418 > (_S417 + _S419);
                            }
                            if(!_S420)
                            {
                                var setup_0 : GooStrokeCurveSetup_0;
                                var _S421 : bool = gooPrepareStrokeCurve_0(ctx_2, _S412, _S400, _S413, state_4, &(setup_0));
                                if(_S421)
                                {
                                    var sample_1 : u32 = u32(0);
                                    coverage_3 = coverage_5;
                                    for(;;)
                                    {
                                        if(sample_1 < u32(8))
                                        {
                                        }
                                        else
                                        {
                                            break;
                                        }
                                        var bit_0 : u32 = (u32(1) << (sample_1));
                                        if(((coverage_3 & (bit_0))) == u32(0))
                                        {
                                            var _S422 : f32 = gooStrokeSampleOffsets_0[sample_1].x;
                                            var _S423 : f32 = gooStrokeSampleOffsets_0[sample_1].y;
                                            var _S424 : bool = gooStrokeSampleHit_0(setup_0, gooStrokeHost_0(vec2<f32>(_S414 - (_S418 + _S395.x * _S422 + _S396.x * _S423), _S413.start_0.y - (_S403 + _S395.y * _S422 + _S396.y * _S423)), state_4), state_4);
                                            var coverage_6 : u32;
                                            if(_S424)
                                            {
                                                coverage_6 = (coverage_3 | (bit_0));
                                            }
                                            else
                                            {
                                                coverage_6 = coverage_3;
                                            }
                                            coverage_3 = coverage_6;
                                        }
                                        sample_1 = sample_1 + u32(1);
                                    }
                                }
                                else
                                {
                                    coverage_3 = coverage_5;
                                }
                            }
                            else
                            {
                                coverage_3 = coverage_5;
                            }
                        }
                        else
                        {
                            coverage_3 = coverage_5;
                        }
                    }
                    else
                    {
                        coverage_3 = coverage_5;
                    }
                    candidate_0 = candidate_0 + u32(1);
                    coverage_5 = coverage_3;
                }
                coverage_3 = coverage_5;
            }
            else
            {
                coverage_3 = coverage_4;
            }
            bandIndex_0 = bandIndex_0 + u32(1);
            coverage_4 = coverage_3;
        }
        coverage_3 = coverage_4;
    }
    else
    {
        coverage_3 = u32(0);
    }
    var bits_0 : u32 = coverage_3 - ((((coverage_3 >> (u32(1)))) & (u32(85))));
    var bits_1 : u32 = ((bits_0 & (u32(51)))) + ((((bits_0 >> (u32(2)))) & (u32(51))));
    return f32(((bits_1 + ((bits_1 >> (u32(4))))) & (u32(15)))) * 0.125f;
}

fn shapeMaskSample_0( screenPoint_0 : vec2<f32>) -> f32
{
    var packedMask_0 : u32 = gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColorsExtra_0.y;
    var result_8 : f32;
    if(((packedMask_0 & (u32(1)))) != u32(0))
    {
        var recordIndex_1 : u32 = (packedMask_0 >> (u32(1)));
        var recordTableBase_1 : u32 = gooScissorBuffer_0[u32(3)];
        if(recordIndex_1 < gooScissorBuffer_0[u32(2)])
        {
            var entryBase_1 : u32 = recordTableBase_1 + recordIndex_1 * u32(24);
            if(gooScissorBuffer_0[entryBase_1 + u32(20)] != u32(0))
            {
                var _S425 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_1 + u32(1)])));
                var _S426 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_1 + u32(2)])));
                var _S427 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_1 + u32(3)])));
                var _S428 : f32 = screenPoint_0.x;
                var _S429 : bool;
                if(_S428 >= (bitcast<f32>((gooScissorBuffer_0[entryBase_1]))))
                {
                    _S429 = (screenPoint_0.y) >= _S425;
                }
                else
                {
                    _S429 = false;
                }
                if(_S429)
                {
                    _S429 = _S428 < _S426;
                }
                else
                {
                    _S429 = false;
                }
                if(_S429)
                {
                    _S429 = (screenPoint_0.y) < _S427;
                }
                else
                {
                    _S429 = false;
                }
                if(_S429)
                {
                    var strokeEntryPlusOne_0 : u32 = gooScissorBuffer_0[entryBase_1 + u32(23)];
                    if(strokeEntryPlusOne_0 == u32(0))
                    {
                        result_8 = gooScissorRecordCoverage_0(recordIndex_1, screenPoint_0);
                    }
                    else
                    {
                        var _S430 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_1 + u32(4)])));
                        var _S431 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_1 + u32(5)])));
                        var _S432 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_1 + u32(8)])));
                        var _S433 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_1 + u32(9)])));
                        var screenH_3 : vec3<f32> = vec3<f32>(screenPoint_0, 1.0f);
                        var _S434 : f32 = gooEvaluatePathStroke_0(gooScissorBuffer_0[entryBase_1 + u32(21)], strokeEntryPlusOne_0, gooScissorBuffer_0[entryBase_1 + u32(22)], vec2<f32>(dot(vec3<f32>(_S430, _S431, (bitcast<f32>((gooScissorBuffer_0[entryBase_1 + u32(6)])))), screenH_3), dot(vec3<f32>(_S432, _S433, (bitcast<f32>((gooScissorBuffer_0[entryBase_1 + u32(10)])))), screenH_3)), vec2<f32>(_S430, _S432), vec2<f32>(_S431, _S433), gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].stopPositions_0.zw);
                        result_8 = _S434;
                    }
                }
                else
                {
                    result_8 = 0.0f;
                }
            }
            else
            {
                result_8 = 0.0f;
            }
        }
        else
        {
            result_8 = 0.0f;
        }
    }
    else
    {
        result_8 = 0.0f;
    }
    return result_8;
}

fn evaluateShapeShadowCoverage_0( point_11 : vec2<f32>,  spread_0 : f32,  blur_0 : f32,  inset_1 : bool) -> f32
{
    var neighbor_0 : f32;
    var _S435 : bool = !inset_1;
    var hasBlur_0 : bool;
    if(_S435)
    {
        hasBlur_0 = blur_0 > 0.0f;
    }
    else
    {
        hasBlur_0 = false;
    }
    var _S436 : bool;
    if(inset_1)
    {
        _S436 = true;
    }
    else
    {
        _S436 = hasBlur_0;
    }
    var _S437 : i32;
    if(_S436)
    {
        _S437 = i32(9);
    }
    else
    {
        _S437 = i32(1);
    }
    var _S438 : i32;
    if(spread_0 != 0.0f)
    {
        _S438 = i32(9);
    }
    else
    {
        _S438 = i32(1);
    }
    var spreadDist_0 : f32 = abs(spread_0);
    var _S439 : f32;
    if(inset_1)
    {
        _S439 = max(max(spreadDist_0, blur_0), 1.0f);
    }
    else
    {
        _S439 = max(blur_0 * 0.75f, 0.5f);
    }
    var neighbor_1 : f32 = 1.0f;
    var centerSpread_0 : f32 = 0.0f;
    var outer_0 : i32 = i32(0);
    var accum_0 : f32 = 0.0f;
    for(;;)
    {
        if(outer_0 < _S437)
        {
        }
        else
        {
            break;
        }
        var _S440 : bool = outer_0 == i32(0);
        var _S441 : vec2<f32>;
        if(_S440)
        {
            _S441 = point_11;
        }
        else
        {
            _S441 = point_11 + shadowOffsets_0[outer_0 - i32(1)] * vec2<f32>(_S439);
        }
        var spreadVal_0 : f32 = 0.0f;
        var inner_0 : i32 = i32(0);
        for(;;)
        {
            if(inner_0 < _S438)
            {
            }
            else
            {
                break;
            }
            var _S442 : bool = inner_0 == i32(0);
            var samplePoint_0 : vec2<f32>;
            if(_S442)
            {
                samplePoint_0 = _S441;
            }
            else
            {
                var _S443 : i32 = inner_0 - i32(1);
                if(inner_0 <= i32(4))
                {
                    neighbor_0 = spreadDist_0;
                }
                else
                {
                    neighbor_0 = spreadDist_0 * 0.70710676908493042f;
                }
                samplePoint_0 = _S441 + shadowOffsets_0[_S443] * vec2<f32>(neighbor_0);
            }
            var s_0 : f32 = shapeMaskSample_0(samplePoint_0);
            if(_S442)
            {
                spreadVal_0 = s_0;
            }
            else
            {
                if(spread_0 > 0.0f)
                {
                    neighbor_0 = max(spreadVal_0, s_0);
                }
                else
                {
                    neighbor_0 = min(spreadVal_0, s_0);
                }
                spreadVal_0 = neighbor_0;
            }
            inner_0 = inner_0 + i32(1);
        }
        if(_S440)
        {
            if(inset_1)
            {
                _S436 = spreadVal_0 <= 0.0f;
            }
            else
            {
                _S436 = false;
            }
            if(_S436)
            {
                return 0.0f;
            }
            var _S444 : bool;
            if(_S435)
            {
                _S444 = !hasBlur_0;
            }
            else
            {
                _S444 = false;
            }
            if(_S444)
            {
                return spreadVal_0;
            }
            var _S445 : f32 = spreadVal_0 * 0.25f;
            centerSpread_0 = spreadVal_0;
            accum_0 = _S445;
        }
        else
        {
            var accum_1 : f32;
            if(inset_1)
            {
                neighbor_0 = min(neighbor_1, spreadVal_0);
                accum_1 = accum_0;
            }
            else
            {
                if(outer_0 <= i32(4))
                {
                    neighbor_0 = 0.125f;
                }
                else
                {
                    neighbor_0 = 0.0625f;
                }
                var accum_2 : f32 = accum_0 + spreadVal_0 * neighbor_0;
                neighbor_0 = neighbor_1;
                accum_1 = accum_2;
            }
            neighbor_1 = neighbor_0;
            accum_0 = accum_1;
        }
        outer_0 = outer_0 + i32(1);
    }
    if(inset_1)
    {
        _S439 = clamp(centerSpread_0 - neighbor_1, 0.0f, 1.0f);
    }
    else
    {
        _S439 = clamp(accum_0, 0.0f, 1.0f);
    }
    return _S439;
}

fn normalizedShadowRadiusScale_0( size_4 : vec2<f32>,  cornerRadii_2 : vec4<f32>) -> f32
{
    var _S446 : f32 = max(size_4.x, 0.0f);
    var _S447 : f32 = max(size_4.y, 0.0f);
    var _S448 : f32 = cornerRadii_2.x;
    var _S449 : f32 = cornerRadii_2.y;
    var _S450 : f32 = cornerRadii_2.w;
    var _S451 : f32 = cornerRadii_2.z;
    var _S452 : f32 = max(_S448 + _S449, _S450 + _S451);
    var _S453 : f32 = max(_S448 + _S450, _S449 + _S451);
    var _S454 : bool;
    if(_S452 > _S446)
    {
        _S454 = _S452 > 0.0f;
    }
    else
    {
        _S454 = false;
    }
    var _S455 : f32;
    if(_S454)
    {
        _S455 = _S446 / _S452;
    }
    else
    {
        _S455 = 1.0f;
    }
    if(_S453 > _S447)
    {
        _S454 = _S453 > 0.0f;
    }
    else
    {
        _S454 = false;
    }
    var _S456 : f32;
    if(_S454)
    {
        _S456 = _S447 / _S453;
    }
    else
    {
        _S456 = 1.0f;
    }
    return clamp(min(_S455, _S456), 0.0f, 1.0f);
}

fn shadowRoundedDistance_0( point_12 : vec2<f32>,  size_5 : vec2<f32>,  cornerRadii_3 : vec4<f32>) -> f32
{
    var _S457 : vec2<f32> = size_5 * vec2<f32>(0.5f);
    var centered_2 : vec2<f32> = point_12 - _S457;
    var left_1 : bool = (centered_2.x) < 0.0f;
    var normalizedRadii_0 : vec4<f32> = cornerRadii_3 * vec4<f32>(normalizedShadowRadiusScale_0(size_5, cornerRadii_3));
    var radius_2 : f32;
    if((centered_2.y) < 0.0f)
    {
        if(left_1)
        {
            radius_2 = normalizedRadii_0.x;
        }
        else
        {
            radius_2 = normalizedRadii_0.y;
        }
    }
    else
    {
        if(left_1)
        {
            radius_2 = normalizedRadii_0.w;
        }
        else
        {
            radius_2 = normalizedRadii_0.z;
        }
    }
    var radius_3 : f32 = clamp(radius_2, 0.0f, min(size_5.x, size_5.y) * 0.5f);
    var q_4 : vec2<f32> = abs(centered_2) - _S457 + vec2<f32>(radius_3);
    return length(max(q_4, vec2<f32>(0.0f))) + min(max(q_4.x, q_4.y), 0.0f) - radius_3;
}

fn shadowCanonicalEdge_0( point_13 : vec2<f32>,  size_6 : vec2<f32>,  radii_2 : vec4<f32>,  distance_7 : f32,  pointDx_3 : vec2<f32>,  pointDy_3 : vec2<f32>) -> f32
{
    var direction_7 : vec2<f32> = vec2<f32>(1.0f) - vec2<f32>(2.0f) * vec2<f32>((vec2<i32>(floor(gooFragmentPosition_0.xy + gooScrollDither_0)) & (vec2<i32>(i32(1)))));
    var _S458 : f32 = direction_7.x;
    var _S459 : f32 = direction_7.y;
    return max(abs((shadowRoundedDistance_0(point_13 + pointDx_3 * vec2<f32>(_S458), size_6, radii_2) - distance_7) * _S458) + abs((shadowRoundedDistance_0(point_13 + pointDy_3 * vec2<f32>(_S459), size_6, radii_2) - distance_7) * _S459), min(length(pointDx_3), length(pointDy_3)));
}

fn gooEdgeCoverage_0( distance_8 : f32,  width_1 : f32) -> f32
{
    return saturate(0.5f - distance_8 / width_1);
}

fn shadowGaussianCoverageInv_0( distance_9 : f32,  invBlurSqrt2_0 : f32) -> f32
{
    var x_4 : f32 = distance_9 * invBlurSqrt2_0;
    if(x_4 >= 3.20000004768371582f)
    {
        return 0.0f;
    }
    if(x_4 <= -3.20000004768371582f)
    {
        return 1.0f;
    }
    var absoluteX_0 : f32 = abs(x_4);
    var t_10 : f32 = 1.0f / (1.0f + 0.32759109139442444f * absoluteX_0);
    var erfAbsoluteX_0 : f32 = 1.0f - t_10 * (0.25482958555221558f + t_10 * (-0.2844967246055603f + t_10 * (1.42141377925872803f + t_10 * (-1.45315206050872803f + t_10 * 1.06140542030334473f)))) * exp(- absoluteX_0 * absoluteX_0);
    var erfX_0 : f32;
    if(x_4 < 0.0f)
    {
        erfX_0 = - erfAbsoluteX_0;
    }
    else
    {
        erfX_0 = erfAbsoluteX_0;
    }
    return 0.5f * (1.0f - erfX_0);
}

fn shadowBlurredRowCoverage_0( centered_3 : vec2<f32>,  halfSize_0 : vec2<f32>,  radii_3 : vec4<f32>,  invBlurSqrt2_1 : f32) -> f32
{
    var _S460 : f32 = centered_3.y;
    var corner_1 : vec2<f32>;
    if(_S460 < 0.0f)
    {
        corner_1 = radii_3.xy;
    }
    else
    {
        corner_1 = radii_3.wz;
    }
    var _S461 : vec2<f32> = vec2<f32>(0.0f);
    var delta_0 : vec2<f32> = min(vec2<f32>(halfSize_0.y) - corner_1 - vec2<f32>(abs(_S460)), _S461);
    var extent_3 : vec2<f32> = vec2<f32>(halfSize_0.x) - corner_1 + sqrt(max(corner_1 * corner_1 - delta_0 * delta_0, _S461));
    var _S462 : f32 = centered_3.x;
    return shadowGaussianCoverageInv_0(_S462 - extent_3.y, invBlurSqrt2_1) - shadowGaussianCoverageInv_0(_S462 + extent_3.x, invBlurSqrt2_1);
}

fn shadowBlurredRoundedCoverage_0( point_14 : vec2<f32>,  size_7 : vec2<f32>,  cornerRadii_4 : vec4<f32>,  distance_10 : f32,  blur_1 : f32) -> f32
{
    var sigma_0 : f32 = blur_1 * 0.5f;
    if(distance_10 >= (2.90000009536743164f * sigma_0))
    {
        return 0.0f;
    }
    if(distance_10 <= (-3.59999990463256836f * sigma_0))
    {
        return 1.0f;
    }
    var invBlurSqrt2_2 : f32 = 1.41421353816986084f / blur_1;
    var halfSize_1 : vec2<f32> = size_7 * vec2<f32>(0.5f);
    var _S463 : f32 = halfSize_1.x;
    var _S464 : f32 = halfSize_1.y;
    var radii_4 : vec4<f32> = min(cornerRadii_4 * vec4<f32>(normalizedShadowRadiusScale_0(size_7, cornerRadii_4)), vec4<f32>(min(_S463, _S464)));
    var centered_4 : vec2<f32> = point_14 - halfSize_1;
    var _S465 : f32 = centered_4.x;
    var rectangleRow_0 : f32 = shadowGaussianCoverageInv_0(_S465 - _S463, invBlurSqrt2_2) - shadowGaussianCoverageInv_0(_S465 + _S463, invBlurSqrt2_2);
    var _S466 : f32 = centered_4.y;
    var coverage_7 : f32 = rectangleRow_0 * (shadowGaussianCoverageInv_0(_S466 - _S464, invBlurSqrt2_2) - shadowGaussianCoverageInv_0(_S466 + _S464, invBlurSqrt2_2));
    var _S467 : f32 = max(radii_4.x, radii_4.y);
    var _S468 : f32 = max(radii_4.z, radii_4.w);
    var bands_0 : vec2<f32> = vec2<f32>(_S467, _S468);
    var _S469 : f32 = max(_S467, _S468);
    var _S470 : bool;
    if(_S469 <= 0.0f)
    {
        _S470 = true;
    }
    else
    {
        _S470 = (abs(_S465) + 3.0f * sigma_0) < (_S463 - _S469);
    }
    if(_S470)
    {
        _S470 = true;
    }
    else
    {
        _S470 = (abs(_S466) + 3.0f * sigma_0) < (_S464 - _S469);
    }
    if(_S470)
    {
        return coverage_7;
    }
    var band_1 : i32 = i32(0);
    var coverage_8 : f32 = coverage_7;
    for(;;)
    {
        if(band_1 < i32(2))
        {
        }
        else
        {
            break;
        }
        var side_1 : f32;
        if(band_1 == i32(0))
        {
            side_1 = -1.0f;
        }
        else
        {
            side_1 = 1.0f;
        }
        var pointDepth_0 : f32 = _S464 - side_1 * _S466;
        var _S471 : f32 = 3.0f * sigma_0;
        var _S472 : i32 = band_1;
        var lowRoot_0 : f32 = sqrt(clamp(pointDepth_0 - _S471, 0.0f, bands_0[band_1]));
        var highRoot_0 : f32 = sqrt(clamp(pointDepth_0 + _S471, 0.0f, bands_0[band_1]));
        if(highRoot_0 <= lowRoot_0)
        {
            band_1 = band_1 + i32(1);
            continue;
        }
        var _S473 : f32 = highRoot_0 - lowRoot_0;
        var count_6 : i32 = i32(clamp(ceil(_S473 * sqrt(2.0f * bands_0[_S472]) / sigma_0), 2.0f, 8.0f));
        var _S474 : f32 = _S473 / f32(count_6);
        var previous_2 : f32 = shadowGaussianCoverageInv_0(lowRoot_0 * lowRoot_0 - pointDepth_0, invBlurSqrt2_2);
        var index_15 : i32 = i32(0);
        var coverage_9 : f32 = coverage_8;
        for(;;)
        {
            if(index_15 < count_6)
            {
            }
            else
            {
                break;
            }
            var rowRoot_0 : f32 = lowRoot_0 + (f32(index_15) + 0.5f) * _S474;
            var _S475 : i32 = index_15 + i32(1);
            var boundaryRoot_0 : f32 = lowRoot_0 + f32(_S475) * _S474;
            var next_2 : f32 = shadowGaussianCoverageInv_0(boundaryRoot_0 * boundaryRoot_0 - pointDepth_0, invBlurSqrt2_2);
            var coverage_10 : f32 = coverage_9 + (shadowBlurredRowCoverage_0(vec2<f32>(_S465, side_1 * (_S464 - rowRoot_0 * rowRoot_0)), halfSize_1, radii_4, invBlurSqrt2_2) - rectangleRow_0) * (previous_2 - next_2);
            previous_2 = next_2;
            index_15 = _S475;
            coverage_9 = coverage_10;
        }
        coverage_8 = coverage_9;
        band_1 = band_1 + i32(1);
    }
    return coverage_8;
}

fn shadowRoundedCoverage_0( point_15 : vec2<f32>,  size_8 : vec2<f32>,  radii_5 : vec4<f32>,  distance_11 : f32,  blur_2 : f32,  pointDx_4 : vec2<f32>,  pointDy_4 : vec2<f32>) -> f32
{
    if(blur_2 <= 0.0f)
    {
        return gooEdgeCoverage_0(distance_11, shadowCanonicalEdge_0(point_15, size_8, radii_5, distance_11, pointDx_4, pointDy_4));
    }
    return shadowBlurredRoundedCoverage_0(point_15, size_8, radii_5, distance_11, blur_2);
}

fn shadeBoxShadow_0( point_16 : vec2<f32>,  pointDx_5 : vec2<f32>,  pointDy_5 : vec2<f32>)
{
    var spread_1 : f32 = gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.x;
    var blur_3 : f32 = gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.y;
    var offsetX_0 : f32 = gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.z;
    var offsetY_0 : f32 = gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.w;
    var blurExtent_0 : f32;
    if(blur_3 > 0.0f)
    {
        blurExtent_0 = blur_3 * 2.0f + 2.0f;
    }
    else
    {
        blurExtent_0 = 0.0f;
    }
    var inset_2 : bool = (gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColorsExtra_0.x) == u32(1);
    var expansion_0 : f32;
    if(inset_2)
    {
        expansion_0 = max(blurExtent_0, max(abs(offsetX_0), abs(offsetY_0)));
    }
    else
    {
        expansion_0 = blurExtent_0 + max(spread_1, 0.0f);
    }
    var baseOffset_0 : vec2<f32> = vec2<f32>(expansion_0 - offsetX_0, expansion_0 - offsetY_0);
    var baseCoverage_0 : f32;
    var exterior_0 : f32;
    if(inset_2)
    {
        var baseSize_0 : vec2<f32> = max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].rect_0.zw - vec2<f32>((expansion_0 * 2.0f)), vec2<f32>(0.00009999999747379f));
        var _S476 : vec2<f32> = point_16 - baseOffset_0;
        var baseDistance_0 : f32 = shadowRoundedDistance_0(_S476, baseSize_0, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0);
        baseCoverage_0 = gooEdgeCoverage_0(baseDistance_0, shadowCanonicalEdge_0(_S476, baseSize_0, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0, baseDistance_0, pointDx_5, pointDy_5));
        exterior_0 = 1.0f;
    }
    else
    {
        var boxSize_0 : vec2<f32> = gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].rect_0.zw - vec2<f32>((expansion_0 * 2.0f));
        var _S477 : vec2<f32> = point_16 - baseOffset_0;
        var boxDistance_0 : f32 = shadowRoundedDistance_0(_S477, boxSize_0, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0);
        var step_1 : f32 = length(pointDx_5) + length(pointDy_5);
        if(boxDistance_0 < (-1.54999995231628418f * step_1))
        {
            outColor_0 = vec4<f32>(0.0f);
            return;
        }
        if(boxDistance_0 < (1.54999995231628418f * step_1))
        {
            var exterior_1 : f32 = saturate(1.5f + boxDistance_0 / shadowCanonicalEdge_0(_S477, boxSize_0, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0, boxDistance_0, pointDx_5, pointDy_5));
            if(exterior_1 <= 0.0f)
            {
                outColor_0 = vec4<f32>(0.0f);
                return;
            }
            baseCoverage_0 = exterior_1;
        }
        else
        {
            baseCoverage_0 = 1.0f;
        }
        var _S478 : f32 = baseCoverage_0;
        baseCoverage_0 = 1.0f;
        exterior_0 = _S478;
    }
    var _S479 : bool = !inset_2;
    var _S480 : bool;
    if(_S479)
    {
        _S480 = true;
    }
    else
    {
        _S480 = baseCoverage_0 > 0.0f;
    }
    var coverage_11 : f32;
    if(_S480)
    {
        if(inset_2)
        {
            blurExtent_0 = expansion_0 + spread_1;
        }
        else
        {
            blurExtent_0 = expansion_0 - spread_1;
        }
        var shapeOffset_0 : vec2<f32> = vec2<f32>(blurExtent_0);
        var shapeSize_0 : vec2<f32> = gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].rect_0.zw - shapeOffset_0 * vec2<f32>(2.0f);
        var shapeRadii_0 : vec4<f32>;
        if(inset_2)
        {
            shapeRadii_0 = max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0 - vec4<f32>(spread_1), vec4<f32>(0.0f));
        }
        else
        {
            shapeRadii_0 = gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0;
        }
        if(_S479)
        {
            _S480 = true;
        }
        else
        {
            if((shapeSize_0.x) > 0.0f)
            {
                _S480 = (shapeSize_0.y) > 0.0f;
            }
            else
            {
                _S480 = false;
            }
        }
        if(_S480)
        {
            var _S481 : vec2<f32> = point_16 - shapeOffset_0;
            coverage_11 = shadowRoundedCoverage_0(_S481, shapeSize_0, shapeRadii_0, shadowRoundedDistance_0(_S481, shapeSize_0, shapeRadii_0), blur_3, pointDx_5, pointDy_5);
        }
        else
        {
            coverage_11 = 0.0f;
        }
        if(inset_2)
        {
            coverage_11 = baseCoverage_0 * (1.0f - coverage_11);
        }
    }
    else
    {
        coverage_11 = 0.0f;
    }
    if(coverage_11 <= 0.0f)
    {
        outColor_0 = vec4<f32>(0.0f);
        return;
    }
    var color_0 : vec4<f32> = unpackColor_0(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColors_0.x, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColors_0.w, u32(0));
    outColor_0 = color_0 * vec4<f32>(saturate(coverage_11 + (fract(52.98291778564453125f * fract(dot(floor(gooFragmentPosition_0.xy + gooScrollDither_0), vec2<f32>(0.06711056083440781f, 0.00583714991807938f)))) - 0.5f) / (255.0f * max(color_0.w, 0.00400000018998981f)))) * vec4<f32>(exterior_0);
    return;
}

fn shadeShadow_0( point_17 : vec2<f32>,  pointDx_6 : vec2<f32>,  pointDy_6 : vec2<f32>)
{
    if((((gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColorsExtra_0.y) & (u32(1)))) != u32(0))
    {
        var coverage_12 : f32 = evaluateShapeShadowCoverage_0(gooClipScreenPosition_0() - vec2<f32>(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.z, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.w), gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.x, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.y, (gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColorsExtra_0.x) == u32(1));
        outColor_0 = unpackColor_0(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColors_0.x, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColors_0.w, u32(0)) * vec4<f32>(coverage_12);
        return;
    }
    shadeBoxShadow_0(point_17, pointDx_6, pointDy_6);
    return;
}

fn borderSelectedEdge_0( point_18 : vec2<f32>,  size_9 : vec2<f32>) -> u32
{
    var _S482 : f32 = size_9.y;
    var _S483 : f32 = min(max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.x, 0.0f), _S482);
    var _S484 : f32 = size_9.x;
    var _S485 : f32 = min(max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.y, 0.0f), _S484);
    var _S486 : f32 = min(max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.z, 0.0f), max(_S482 - _S483, 0.0f));
    var _S487 : f32 = _S484 - _S485;
    var _S488 : f32 = min(max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.w, 0.0f), max(_S487, 0.0f));
    var _S489 : bool;
    if(_S483 > 0.0f)
    {
        _S489 = (point_18.y) < _S483;
    }
    else
    {
        _S489 = false;
    }
    if(_S489)
    {
        return u32(0);
    }
    if(_S486 > 0.0f)
    {
        _S489 = (point_18.y) >= (_S482 - _S486);
    }
    else
    {
        _S489 = false;
    }
    if(_S489)
    {
        return u32(2);
    }
    if(_S485 > 0.0f)
    {
        _S489 = (point_18.x) >= _S487;
    }
    else
    {
        _S489 = false;
    }
    if(_S489)
    {
        return u32(1);
    }
    if(_S488 > 0.0f)
    {
        _S489 = (point_18.x) < _S488;
    }
    else
    {
        _S489 = false;
    }
    if(_S489)
    {
        return u32(3);
    }
    return u32(4);
}

fn borderEdgeWidth_0( edge_0 : u32,  size_10 : vec2<f32>) -> f32
{
    var _S490 : f32 = size_10.y;
    var _S491 : f32 = min(max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.x, 0.0f), _S490);
    var _S492 : f32 = size_10.x;
    var _S493 : f32 = min(max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.y, 0.0f), _S492);
    var _S494 : f32 = min(max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.z, 0.0f), max(_S490 - _S491, 0.0f));
    var _S495 : f32 = min(max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.w, 0.0f), max(_S492 - _S493, 0.0f));
    if(edge_0 == u32(0))
    {
        return _S491;
    }
    if(edge_0 == u32(1))
    {
        return _S493;
    }
    if(edge_0 == u32(2))
    {
        return _S494;
    }
    return _S495;
}

fn borderEdgeAlong_0( edge_1 : u32,  point_19 : vec2<f32>,  size_11 : vec2<f32>) -> f32
{
    if(edge_1 == u32(0))
    {
        return point_19.x;
    }
    if(edge_1 == u32(1))
    {
        return point_19.y;
    }
    if(edge_1 == u32(2))
    {
        return size_11.x - point_19.x;
    }
    return size_11.y - point_19.y;
}

fn borderEdgeAcross_0( edge_2 : u32,  point_20 : vec2<f32>,  size_12 : vec2<f32>) -> f32
{
    if(edge_2 == u32(0))
    {
        return point_20.y;
    }
    if(edge_2 == u32(1))
    {
        return size_12.x - point_20.x;
    }
    if(edge_2 == u32(2))
    {
        return size_12.y - point_20.y;
    }
    return point_20.x;
}

fn borderEdgePhase_0( edge_3 : u32) -> f32
{
    if(edge_3 == u32(1))
    {
        return gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.y;
    }
    if(edge_3 == u32(2))
    {
        return gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.z;
    }
    if(edge_3 == u32(3))
    {
        return gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.w;
    }
    return 0.0f;
}

fn borderEdgeColor_0( edge_4 : u32) -> vec4<f32>
{
    if(edge_4 == u32(0))
    {
        return unpackColor_0(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColors_0.x, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColors_0.w, u32(0));
    }
    if(edge_4 == u32(1))
    {
        return unpackColor_0(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColors_0.y, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColors_0.w, u32(1));
    }
    if(edge_4 == u32(2))
    {
        return unpackColor_0(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColors_0.z, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColors_0.w, u32(2));
    }
    return unpackColor_0(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColorsExtra_0.x, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColorsExtra_0.y, u32(0));
}

fn borderRenderRectangular_0( point_21 : vec2<f32>,  size_13 : vec2<f32>,  footprint_0 : vec2<f32>)
{
    var edge_5 : u32 = borderSelectedEdge_0(point_21, size_13);
    if(edge_5 == u32(4))
    {
        outColor_0 = vec4<f32>(0.0f);
        return;
    }
    var width_2 : f32 = borderEdgeWidth_0(edge_5, size_13);
    var _S496 : f32 = max(width_2, 0.00009999999747379f);
    var period_0 : f32;
    if((gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColorsExtra_0.w) == u32(1))
    {
        period_0 = _S496 * 6.0f;
    }
    else
    {
        period_0 = _S496 * 3.0f;
    }
    var onLength_0 : f32;
    if((gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColorsExtra_0.w) == u32(1))
    {
        onLength_0 = _S496 * 3.0f;
    }
    else
    {
        onLength_0 = _S496;
    }
    var along_2 : f32 = borderEdgeAlong_0(edge_5, point_21, size_13);
    var across_0 : f32 = borderEdgeAcross_0(edge_5, point_21, size_13);
    var phase_6 : f32 = borderEdgePhase_0(edge_5);
    var _S497 : bool = ((edge_5 & (u32(1)))) == u32(0);
    var patternCoverage_0 : f32;
    if(_S497)
    {
        patternCoverage_0 = footprint_0.y;
    }
    else
    {
        patternCoverage_0 = footprint_0.x;
    }
    var edgeCoverage_0 : f32 = gooEdgeCoverage_0(across_0 - width_2, max(patternCoverage_0, 0.00009999999747379f));
    if((gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColorsExtra_0.w) == u32(1))
    {
        var patternCoordinate_0 : f32 = ((((along_2 + phase_6)) % ((period_0))));
        if(_S497)
        {
            patternCoverage_0 = footprint_0.x;
        }
        else
        {
            patternCoverage_0 = footprint_0.y;
        }
        var _S498 : f32 = max(patternCoverage_0, 0.00009999999747379f);
        patternCoverage_0 = max(1.0f - smoothstep(onLength_0 - _S498, onLength_0 + _S498, patternCoordinate_0), smoothstep(period_0 - _S498, period_0, patternCoordinate_0));
    }
    else
    {
        if((gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColorsExtra_0.w) == u32(2))
        {
            var _S499 : f32 = width_2 * 0.5f;
            var _S500 : f32 = max(_S499, 0.00009999999747379f);
            var axial_0 : f32 = abs(((((along_2 + phase_6)) % ((period_0)))) - _S500);
            var _S501 : f32 = max(max(footprint_0.x, footprint_0.y), 0.00009999999747379f);
            patternCoverage_0 = 1.0f - smoothstep(_S500 - _S501, _S500 + _S501, length(vec2<f32>(min(axial_0, period_0 - axial_0), abs(across_0 - _S499))));
        }
        else
        {
            patternCoverage_0 = 1.0f;
        }
    }
    outColor_0 = borderEdgeColor_0(edge_5) * vec4<f32>(edgeCoverage_0) * vec4<f32>(patternCoverage_0);
    return;
}

fn gooRoundedRectDistance_0( point_22 : vec2<f32>,  size_14 : vec2<f32>,  cornerRadii_5 : vec4<f32>) -> f32
{
    var _S502 : bool;
    if((size_14.x) <= 0.0f)
    {
        _S502 = true;
    }
    else
    {
        _S502 = (size_14.y) <= 0.0f;
    }
    if(_S502)
    {
        return 1.0e+06f;
    }
    var _S503 : vec2<f32> = size_14 * vec2<f32>(0.5f);
    var centered_5 : vec2<f32> = point_22 - _S503;
    var radius_4 : f32;
    if((centered_5.x) < 0.0f)
    {
        if((centered_5.y) < 0.0f)
        {
            radius_4 = cornerRadii_5.x;
        }
        else
        {
            radius_4 = cornerRadii_5.w;
        }
    }
    else
    {
        if((centered_5.y) < 0.0f)
        {
            radius_4 = cornerRadii_5.y;
        }
        else
        {
            radius_4 = cornerRadii_5.z;
        }
    }
    var q_5 : vec2<f32> = abs(centered_5) - _S503 + vec2<f32>(radius_4);
    return length(max(q_5, vec2<f32>(0.0f))) + min(max(q_5.x, q_5.y), 0.0f) - radius_4;
}

fn borderRoundedEdge_0( point_23 : vec2<f32>,  size_15 : vec2<f32>) -> u32
{
    var _S504 : f32 = size_15.y;
    var _S505 : f32 = min(max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.x, 0.0f), _S504);
    var _S506 : f32 = size_15.x;
    var _S507 : f32 = min(max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.y, 0.0f), _S506);
    var _S508 : f32 = min(max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.z, 0.0f), max(_S504 - _S505, 0.0f));
    var _S509 : f32 = min(max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.w, 0.0f), max(_S506 - _S507, 0.0f));
    var distance_12 : f32 = point_23.y;
    var _S510 : bool;
    if(_S505 > 0.0f)
    {
        _S510 = distance_12 < 1.0e+06f;
    }
    else
    {
        _S510 = false;
    }
    var best_0 : f32;
    var edge_6 : u32;
    if(_S510)
    {
        best_0 = distance_12;
        edge_6 = u32(0);
    }
    else
    {
        best_0 = 1.0e+06f;
        edge_6 = u32(4);
    }
    var _S511 : f32 = point_23.x;
    var distance_13 : f32 = _S506 - _S511;
    if(_S507 > 0.0f)
    {
        _S510 = distance_13 < best_0;
    }
    else
    {
        _S510 = false;
    }
    if(_S510)
    {
        best_0 = distance_13;
        edge_6 = u32(1);
    }
    var distance_14 : f32 = _S504 - distance_12;
    if(_S508 > 0.0f)
    {
        _S510 = distance_14 < best_0;
    }
    else
    {
        _S510 = false;
    }
    if(_S510)
    {
        best_0 = distance_14;
        edge_6 = u32(2);
    }
    if(_S509 > 0.0f)
    {
        _S510 = _S511 < best_0;
    }
    else
    {
        _S510 = false;
    }
    if(_S510)
    {
        edge_6 = u32(3);
    }
    return edge_6;
}

fn borderEllipseArc_0( radii_6 : vec2<f32>,  angle_1 : f32) -> f32
{
    var _S512 : f32 = radii_6.x;
    if(_S512 == (radii_6.y))
    {
        return _S512 * angle_1;
    }
    var sample_2 : i32 = i32(0);
    var sum_4 : f32 = 0.0f;
    for(;;)
    {
        if(sample_2 <= i32(8))
        {
        }
        else
        {
            break;
        }
        var t_11 : f32 = angle_1 * f32(sample_2) / 8.0f;
        var speed_0 : f32 = length(radii_6 * vec2<f32>(sin(t_11), cos(t_11)));
        var _S513 : bool;
        if(sample_2 == i32(0))
        {
            _S513 = true;
        }
        else
        {
            _S513 = sample_2 == i32(8);
        }
        var _S514 : f32;
        if(_S513)
        {
            _S514 = 1.0f;
        }
        else
        {
            if((sample_2 % i32(2)) == i32(0))
            {
                _S514 = 2.0f;
            }
            else
            {
                _S514 = 4.0f;
            }
        }
        var sum_5 : f32 = sum_4 + speed_0 * _S514;
        sample_2 = sample_2 + i32(1);
        sum_4 = sum_5;
    }
    return sum_4 * angle_1 / 24.0f;
}

fn borderRoundedContour_0( point_24 : vec2<f32>,  size_16 : vec2<f32>,  radii_7 : vec4<f32>,  widths_0 : vec4<f32>,  normal_3 : ptr<function, vec2<f32>>) -> vec3<f32>
{
    var _S515 : vec2<f32> = vec2<f32>(0.5f);
    var inset_3 : vec2<f32> = widths_0.wx * _S515;
    var _S516 : vec2<f32> = widths_0.yz * _S515;
    var _S517 : vec2<f32> = vec2<f32>(0.0f);
    var extent_4 : vec2<f32> = max(size_16 - inset_3 - _S516, _S517);
    var p_0 : vec2<f32> = point_24 - inset_3;
    var _S518 : vec2<f32> = max(vec2<f32>(radii_7.y) - widths_0.yx * _S515, _S517);
    var _S519 : vec2<f32> = max(vec2<f32>(radii_7.z) - _S516, _S517);
    var _S520 : vec2<f32> = max(vec2<f32>(radii_7.w) - widths_0.wz * _S515, _S517);
    var r_0 : array<vec2<f32>, i32(4)>;
    r_0[i32(0)] = max(vec2<f32>(radii_7.x) - inset_3, _S517);
    r_0[i32(1)] = _S518;
    r_0[i32(2)] = _S519;
    r_0[i32(3)] = _S520;
    var i_0 : i32 = i32(0);
    for(;;)
    {
        if(i_0 < i32(4))
        {
        }
        else
        {
            break;
        }
        if((min(r_0[i_0].x, r_0[i_0].y)) <= 0.0f)
        {
            r_0[i_0] = _S517;
        }
        i_0 = i_0 + i32(1);
    }
    var _S521 : f32 = extent_4.x;
    var _S522 : f32 = extent_4.y;
    var sides_0 : vec4<f32> = max(vec4<f32>(_S521, _S522, _S521, _S522) - vec4<f32>(r_0[i32(0)].x + r_0[i32(1)].x, r_0[i32(1)].y + r_0[i32(2)].y, r_0[i32(2)].x + r_0[i32(3)].x, r_0[i32(3)].y + r_0[i32(0)].y), vec4<f32>(0.0f));
    var _S523 : f32 = borderEllipseArc_0(r_0[i32(1)].yx, 1.57079637050628662f);
    var _S524 : f32 = borderEllipseArc_0(r_0[i32(2)], 1.57079637050628662f);
    var _S525 : f32 = borderEllipseArc_0(r_0[i32(3)].yx, 1.57079637050628662f);
    var perimeter_0 : f32 = dot(sides_0 + vec4<f32>(borderEllipseArc_0(r_0[i32(0)], 1.57079637050628662f), _S523, _S524, _S525), vec4<f32>(1.0f));
    var _S526 : f32 = sides_0.x + _S523;
    var _S527 : f32 = _S526 + sides_0.y + _S524;
    var starts_0 : vec4<f32> = vec4<f32>(0.0f, _S526, _S527, _S527 + sides_0.z + _S525);
    var _S528 : f32 = p_0.y;
    var _S529 : f32 = p_0.x;
    var _S530 : f32 = _S521 - _S529;
    var _S531 : f32 = _S522 - _S528;
    var distances_1 : vec4<f32> = vec4<f32>(_S528, _S530, _S531, _S529);
    var _S532 : bool;
    if(_S528 <= _S530)
    {
        _S532 = _S528 <= _S531;
    }
    else
    {
        _S532 = false;
    }
    if(_S532)
    {
        _S532 = _S528 <= _S529;
    }
    else
    {
        _S532 = false;
    }
    var side_2 : u32;
    if(_S532)
    {
        side_2 = u32(0);
    }
    else
    {
        if(_S530 <= _S531)
        {
            _S532 = _S530 <= _S529;
        }
        else
        {
            _S532 = false;
        }
        if(_S532)
        {
            side_2 = u32(1);
        }
        else
        {
            if(_S531 <= _S529)
            {
                side_2 = u32(2);
            }
            else
            {
                side_2 = u32(3);
            }
        }
    }
    var coordinates_0 : vec4<f32> = vec4<f32>(_S529 - r_0[i32(0)].x, _S528 - r_0[i32(1)].y, _S521 - r_0[i32(2)].x - _S529, _S522 - r_0[i32(3)].y - _S528);
    var normals_0 : array<vec2<f32>, i32(4)> = array<vec2<f32>, i32(4)>( vec2<f32>(0.0f, -1.0f), vec2<f32>(1.0f, 0.0f), vec2<f32>(0.0f, 1.0f), vec2<f32>(-1.0f, 0.0f) );
    (*normal_3) = normals_0[side_2];
    var _S533 : f32 = starts_0[side_2] + clamp(coordinates_0[side_2], 0.0f, sides_0[side_2]);
    var _S534 : f32 = - distances_1[side_2];
    var _S535 : vec2<f32> = r_0[i32(0)];
    var _S536 : f32 = _S521 - r_0[i32(1)].x;
    var _S537 : f32 = r_0[i32(1)].y;
    var _S538 : vec2<f32> = extent_4 - r_0[i32(2)];
    var _S539 : f32 = r_0[i32(3)].x;
    var _S540 : f32 = _S522 - r_0[i32(3)].y;
    var centers_0 : array<vec2<f32>, i32(4)> = array<vec2<f32>, i32(4)>( r_0[i32(0)], vec2<f32>(_S536, _S537), _S538, vec2<f32>(_S539, _S540) );
    if(_S529 < (r_0[i32(0)].x))
    {
        _S532 = _S528 < (_S535.y);
    }
    else
    {
        _S532 = false;
    }
    var corner_2 : i32;
    if(_S532)
    {
        corner_2 = i32(0);
    }
    else
    {
        if(_S529 > _S536)
        {
            _S532 = _S528 < _S537;
        }
        else
        {
            _S532 = false;
        }
        if(_S532)
        {
            i_0 = i32(1);
        }
        else
        {
            if(_S529 > (_S538.x))
            {
                _S532 = _S528 > (_S538.y);
            }
            else
            {
                _S532 = false;
            }
            if(_S532)
            {
                i_0 = i32(2);
            }
            else
            {
                if(_S529 < _S539)
                {
                    _S532 = _S528 > _S540;
                }
                else
                {
                    _S532 = false;
                }
                if(_S532)
                {
                    i_0 = i32(3);
                }
                else
                {
                    i_0 = i32(-1);
                }
            }
        }
        corner_2 = i_0;
    }
    if(corner_2 >= i32(0))
    {
        _S532 = (min(r_0[corner_2].x, r_0[corner_2].y)) > 0.0f;
    }
    else
    {
        _S532 = false;
    }
    var along_3 : f32;
    var across_1 : f32;
    if(_S532)
    {
        var q_6 : vec2<f32> = p_0 - centers_0[corner_2];
        var axes_1 : vec2<f32> = r_0[corner_2];
        var local_1 : vec2<f32> = abs(q_6);
        var _S541 : f32 = local_1.y;
        var _S542 : f32 = local_1.x;
        var _S543 : f32 = atan2(_S541, _S542);
        var _S544 : f32 = r_0[corner_2].x;
        var _S545 : f32 = r_0[corner_2].y;
        if(_S544 != _S545)
        {
            along_3 = atan2(_S541 / _S545, _S542 / _S544);
            var iteration_2 : i32 = i32(0);
            for(;;)
            {
                if(iteration_2 < i32(4))
                {
                }
                else
                {
                    break;
                }
                var _S546 : f32 = cos(along_3);
                var _S547 : f32 = sin(along_3);
                var tangent_7 : vec2<f32> = axes_1 * vec2<f32>(- _S547, _S546);
                var _S548 : vec2<f32> = axes_1 * vec2<f32>(_S546, _S547);
                var delta_1 : vec2<f32> = _S548 - local_1;
                var _S549 : f32 = clamp(along_3 - dot(delta_1, tangent_7) / max(dot(tangent_7, tangent_7) - dot(delta_1, _S548), 0.00009999999747379f), 0.0f, 1.57079637050628662f);
                var _S550 : i32 = iteration_2 + i32(1);
                along_3 = _S549;
                iteration_2 = _S550;
            }
            var radial_0 : vec2<f32> = vec2<f32>(cos(along_3), sin(along_3));
            var _S551 : vec2<f32> = normalize(radial_0 / axes_1) * vec2<f32>((vec2<i32>(sign((q_6)))));
            (*normal_3) = _S551;
            across_1 = dot(local_1 - axes_1 * radial_0, abs(_S551));
        }
        else
        {
            var distance_15 : f32 = length(q_6);
            (*normal_3) = q_6 / vec2<f32>(distance_15);
            var _S552 : f32 = distance_15 - _S544;
            along_3 = _S543;
            across_1 = _S552;
        }
        var previousSide_0 : u32 = ((u32(corner_2) + u32(3)) & (u32(3)));
        var _S553 : bool = ((corner_2 & (i32(1)))) == i32(0);
        var turn_1 : f32;
        if(_S553)
        {
            turn_1 = along_3;
        }
        else
        {
            turn_1 = 1.57079637050628662f - along_3;
        }
        var arcRadii_0 : vec2<f32>;
        if(_S553)
        {
            arcRadii_0 = axes_1;
        }
        else
        {
            arcRadii_0 = axes_1.yx;
        }
        along_3 = starts_0[previousSide_0] + sides_0[previousSide_0] + borderEllipseArc_0(arcRadii_0, turn_1);
    }
    else
    {
        along_3 = _S533;
        across_1 = _S534;
    }
    return vec3<f32>(along_3, perimeter_0, across_1);
}

fn shadeBorder_0( point_25 : vec2<f32>,  pointDx_7 : vec2<f32>,  pointDy_7 : vec2<f32>)
{
    var size_17 : vec2<f32> = gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].rect_0.zw;
    var footprint_1 : vec2<f32> = abs(pointDx_7) + abs(pointDy_7);
    if((max(max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].stopPositions_0.x, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].stopPositions_0.y), max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].stopPositions_0.z, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].stopPositions_0.w))) <= 0.0f)
    {
        borderRenderRectangular_0(point_25, size_17, footprint_1);
        return;
    }
    var outerRadii_0 : vec4<f32> = gooNormalizeRadii_0(size_17, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].stopPositions_0);
    var _S554 : f32 = size_17.y;
    var _S555 : f32 = min(max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.x, 0.0f), _S554);
    var _S556 : f32 = size_17.x;
    var _S557 : f32 = min(max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.y, 0.0f), _S556);
    var _S558 : f32 = min(max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.z, 0.0f), max(_S554 - _S555, 0.0f));
    var _S559 : f32 = min(max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.w, 0.0f), max(_S556 - _S557, 0.0f));
    var _S560 : f32 = max(_S555, _S557);
    var _S561 : f32 = max(_S558, _S559);
    var _S562 : f32 = max(_S560, _S561);
    var _S563 : vec2<f32> = vec2<f32>((max(max(max(outerRadii_0.x, outerRadii_0.y), max(outerRadii_0.z, outerRadii_0.w)), _S562) + length(footprint_1)));
    var _S564 : bool;
    if((all((point_25 > _S563))))
    {
        _S564 = (all((point_25 < (size_17 - _S563))));
    }
    else
    {
        _S564 = false;
    }
    if(_S564)
    {
        outColor_0 = vec4<f32>(0.0f);
        return;
    }
    var outerDistance_0 : f32 = gooRoundedRectDistance_0(point_25, size_17, outerRadii_0);
    var outerCoverage_0 : f32 = gooRoundedRectCoverage_0(point_25, size_17, outerRadii_0, pointDx_7, pointDy_7);
    var innerSize_1 : vec2<f32> = max(size_17 - vec2<f32>(_S559 + _S557, _S555 + _S558), vec2<f32>(0.0f));
    var _S565 : f32 = max(borderEdgeWidth_0(borderRoundedEdge_0(point_25, size_17), size_17), 0.00009999999747379f);
    if((innerSize_1.x) > 0.0f)
    {
        _S564 = (innerSize_1.y) > 0.0f;
    }
    else
    {
        _S564 = false;
    }
    var innerCoverage_0 : f32;
    var conditionalCoverage_0 : f32;
    if(_S564)
    {
        var innerRadii_0 : vec4<f32> = gooNormalizeRadii_0(innerSize_1, max(outerRadii_0 - vec4<f32>(max(_S555, _S559), _S560, max(_S558, _S557), _S561), vec4<f32>(0.0f)));
        var _S566 : vec2<f32> = point_25 - vec2<f32>(_S559, _S555);
        var innerCoverage_1 : f32 = 1.0f - gooRoundedRectCoverage_0(_S566, innerSize_1, innerRadii_0, pointDx_7, pointDy_7);
        if((gooRoundedRectDistance_0(_S566, innerSize_1, innerRadii_0)) > outerDistance_0)
        {
            innerCoverage_0 = innerCoverage_1;
        }
        else
        {
            innerCoverage_0 = 0.0f;
        }
        var _S567 : f32 = innerCoverage_0;
        innerCoverage_0 = innerCoverage_1;
        conditionalCoverage_0 = _S567;
    }
    else
    {
        innerCoverage_0 = 1.0f;
        conditionalCoverage_0 = 1.0f;
    }
    var _S568 : f32 = max(outerCoverage_0 - (1.0f - innerCoverage_0), 0.0f);
    var coverage_13 : f32;
    if((gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColorsExtra_0.z) != u32(0))
    {
        if(outerCoverage_0 > 0.0f)
        {
            innerCoverage_0 = _S568 / outerCoverage_0;
        }
        else
        {
            innerCoverage_0 = conditionalCoverage_0;
        }
        coverage_13 = innerCoverage_0;
    }
    else
    {
        coverage_13 = _S568;
    }
    var edge_7 : u32 = borderRoundedEdge_0(point_25, size_17);
    if(edge_7 == u32(4))
    {
        outColor_0 = vec4<f32>(0.0f);
        return;
    }
    if((gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColorsExtra_0.w) == u32(1))
    {
        _S564 = true;
    }
    else
    {
        _S564 = (gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColorsExtra_0.w) == u32(2);
    }
    var patternCoverage_1 : f32;
    if(_S564)
    {
        var normal_4 : vec2<f32>;
        var contour_0 : vec3<f32> = borderRoundedContour_0(point_25, size_17, outerRadii_0, vec4<f32>(_S555, _S557, _S558, _S559), &(normal_4));
        var _S569 : f32 = max(_S562, 0.00009999999747379f);
        if((gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColorsExtra_0.w) == u32(1))
        {
            innerCoverage_0 = 6.0f;
        }
        else
        {
            innerCoverage_0 = 3.0f;
        }
        var _S570 : f32 = contour_0.y;
        var _S571 : f32 = max(_S570 / max(round(_S570 / (_S569 * innerCoverage_0)), 1.0f), 0.00009999999747379f);
        var coordinate_0 : f32 = fract(contour_0.x / _S571) * _S571;
        var _S572 : f32 = max(dot(abs(vec2<f32>(- normal_4.y, normal_4.x)), footprint_1), 0.00009999999747379f);
        if((gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColorsExtra_0.w) == u32(1))
        {
            var _S573 : f32 = _S571 * 0.5f;
            patternCoverage_1 = max(1.0f - smoothstep(_S573 - _S572, _S573 + _S572, coordinate_0), smoothstep(_S571 - _S572, _S571, coordinate_0));
        }
        else
        {
            var _S574 : f32 = max(max(_S572, dot(abs(normal_4), footprint_1)), 0.00009999999747379f);
            var dotRadius_0 : f32 = _S565 * 0.5f;
            patternCoverage_1 = 1.0f - smoothstep(dotRadius_0 - _S574, dotRadius_0 + _S574, length(vec2<f32>(min(coordinate_0, _S571 - coordinate_0), contour_0.z)));
        }
    }
    else
    {
        patternCoverage_1 = 1.0f;
    }
    outColor_0 = borderEdgeColor_0(edge_7) * vec4<f32>(coverage_13) * vec4<f32>(patternCoverage_1);
    return;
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

fn gradientStopPosition_0( index_16 : u32) -> f32
{
    var _S575 : GooPrimitiveRecord_std430_0 = gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0];
    var stops_0 : GooPrimitiveRecord_0;
    var _S576 : u32;
    if((gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColorsExtra_0.z) > u32(4))
    {
        var _S577 : GooPrimitiveRecord_std430_0 = gooPrimitiveBuffer_0[gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColorsExtra_0.w + index_16 / u32(4)];
        var _S578 : u32 = index_16 % u32(4);
        stops_0.rect_0 = _S577.rect_0;
        stops_0.transform0_0 = _S577.transform0_0;
        stops_0.transform1_0 = _S577.transform1_0;
        stops_0.radii_0 = _S577.radii_0;
        stops_0.params_0 = _S577.params_0;
        stops_0.stopPositions_0 = _S577.stopPositions_0;
        stops_0.packedColors_0 = _S577.packedColors_0;
        stops_0.packedColorsExtra_0 = _S577.packedColorsExtra_0;
        _S576 = _S578;
    }
    else
    {
        stops_0.rect_0 = _S575.rect_0;
        stops_0.transform0_0 = _S575.transform0_0;
        stops_0.transform1_0 = _S575.transform1_0;
        stops_0.radii_0 = _S575.radii_0;
        stops_0.params_0 = _S575.params_0;
        stops_0.stopPositions_0 = _S575.stopPositions_0;
        stops_0.packedColors_0 = _S575.packedColors_0;
        stops_0.packedColorsExtra_0 = _S575.packedColorsExtra_0;
        _S576 = index_16;
    }
    if(_S576 == u32(0))
    {
        return stops_0.stopPositions_0.x;
    }
    if(_S576 == u32(1))
    {
        return stops_0.stopPositions_0.y;
    }
    if(_S576 == u32(2))
    {
        return stops_0.stopPositions_0.z;
    }
    return stops_0.stopPositions_0.w;
}

fn gradientStopColor_0( index_17 : u32) -> vec4<f32>
{
    var _S579 : GooPrimitiveRecord_std430_0 = gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0];
    var stops_1 : GooPrimitiveRecord_0;
    var _S580 : u32;
    if((gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColorsExtra_0.z) > u32(4))
    {
        var _S581 : GooPrimitiveRecord_std430_0 = gooPrimitiveBuffer_0[gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColorsExtra_0.w + index_17 / u32(4)];
        var _S582 : u32 = index_17 % u32(4);
        stops_1.rect_0 = _S581.rect_0;
        stops_1.transform0_0 = _S581.transform0_0;
        stops_1.transform1_0 = _S581.transform1_0;
        stops_1.radii_0 = _S581.radii_0;
        stops_1.params_0 = _S581.params_0;
        stops_1.stopPositions_0 = _S581.stopPositions_0;
        stops_1.packedColors_0 = _S581.packedColors_0;
        stops_1.packedColorsExtra_0 = _S581.packedColorsExtra_0;
        _S580 = _S582;
    }
    else
    {
        stops_1.rect_0 = _S579.rect_0;
        stops_1.transform0_0 = _S579.transform0_0;
        stops_1.transform1_0 = _S579.transform1_0;
        stops_1.radii_0 = _S579.radii_0;
        stops_1.params_0 = _S579.params_0;
        stops_1.stopPositions_0 = _S579.stopPositions_0;
        stops_1.packedColors_0 = _S579.packedColors_0;
        stops_1.packedColorsExtra_0 = _S579.packedColorsExtra_0;
        _S580 = index_17;
    }
    if(_S580 == u32(0))
    {
        return unpackColor_0(stops_1.packedColors_0.x, stops_1.packedColors_0.w, u32(0));
    }
    if(_S580 == u32(1))
    {
        return unpackColor_0(stops_1.packedColors_0.y, stops_1.packedColors_0.w, u32(1));
    }
    if(_S580 == u32(2))
    {
        return unpackColor_0(stops_1.packedColors_0.z, stops_1.packedColors_0.w, u32(2));
    }
    return unpackColor_0(stops_1.packedColorsExtra_0.x, stops_1.packedColorsExtra_0.y, u32(0));
}

fn gradientInterpolateStops_0( value_12 : f32) -> vec4<f32>
{
    var count_7 : u32 = gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColorsExtra_0.z;
    if(value_12 < (gradientStopPosition_0(u32(0))))
    {
        return gradientStopColor_0(u32(0));
    }
    var low_5 : u32 = u32(1);
    var high_6 : u32 = count_7;
    for(;;)
    {
        if(low_5 < high_6)
        {
        }
        else
        {
            break;
        }
        var middle_3 : u32 = low_5 + (high_6 - low_5) / u32(2);
        if((gradientStopPosition_0(middle_3)) <= value_12)
        {
            low_5 = middle_3 + u32(1);
        }
        else
        {
            high_6 = middle_3;
        }
    }
    if(low_5 == count_7)
    {
        return gradientStopColor_0(count_7 - u32(1));
    }
    var _S583 : u32 = low_5 - u32(1);
    var left_2 : f32 = gradientStopPosition_0(_S583);
    return mix(gradientStopColor_0(_S583), gradientStopColor_0(low_5), vec4<f32>(clamp((value_12 - left_2) / (gradientStopPosition_0(low_5) - left_2), 0.0f, 1.0f)));
}

fn ditherBatchedGradient_0( color_1 : vec4<f32>) -> vec4<f32>
{
    var _S584 : f32 = color_1.w;
    if(_S584 <= 0.0f)
    {
        return color_1;
    }
    var _S585 : vec3<f32> = vec3<f32>(_S584);
    return vec4<f32>(saturate(saturate(color_1.xyz / _S585) + vec3<f32>(((fract(52.98291778564453125f * fract(dot(floor(gooFragmentPosition_0.xy + gooScrollDither_0), vec2<f32>(0.06711056083440781f, 0.00583714991807938f)))) - 0.5f) / 255.0f))) * _S585, _S584);
}

fn shadeLinearGradient_0( point_26 : vec2<f32>,  pointDx_8 : vec2<f32>,  pointDy_8 : vec2<f32>)
{
    var direction_8 : vec2<f32> = gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.zw - gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.xy;
    outColor_0 = ditherBatchedGradient_0(gradientInterpolateStops_0(clamp(dot(uv_0 - gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.xy, direction_8) / max(dot(direction_8, direction_8), 0.00009999999747379f), 0.0f, 1.0f))) * vec4<f32>(gooRoundedRectCoverage_0(point_26, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].rect_0.zw, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0, pointDx_8, pointDy_8));
    return;
}

fn shadeRadialGradient_0( point_27 : vec2<f32>,  pointDx_9 : vec2<f32>,  pointDy_9 : vec2<f32>)
{
    outColor_0 = ditherBatchedGradient_0(gradientInterpolateStops_0(clamp(length((uv_0 - gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.xy) / max(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.zw, vec2<f32>(0.00009999999747379f))), 0.0f, 1.0f))) * vec4<f32>(gooRoundedRectCoverage_0(point_27, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].rect_0.zw, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0, pointDx_9, pointDy_9));
    return;
}

fn shadeSampledImage_0( uvDx_0 : vec2<f32>,  uvDy_0 : vec2<f32>)
{
    var sourceUv_0 : vec2<f32> = gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.xy + uv_0 * gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.zw;
    var uvScale_0 : vec2<f32> = gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].params_0.zw;
    var _S586 : bool;
    if((gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.y) > 0.5f)
    {
        _S586 = (any(((gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].stopPositions_0.xy) != vec2<f32>(1.0f))));
    }
    else
    {
        _S586 = false;
    }
    var sourceUv_1 : vec2<f32>;
    var uvScale_1 : vec2<f32>;
    if(_S586)
    {
        var edge_8 : vec2<f32> = (bitcast<vec2<f32>>((gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].packedColors_0.xy)));
        var uvScale_2 : vec2<f32> = uvScale_0 * gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].stopPositions_0.xy;
        sourceUv_1 = clamp(sourceUv_0 * gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].stopPositions_0.xy, edge_8, gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].stopPositions_0.xy - edge_8);
        uvScale_1 = uvScale_2;
    }
    else
    {
        sourceUv_1 = sourceUv_0;
        uvScale_1 = uvScale_0;
    }
    var _S587 : vec4<f32> = (textureSampleGrad((imageTexture_texture_0), (imageTexture_sampler_0), (sourceUv_1), (uvDx_0 * uvScale_1), (uvDy_0 * uvScale_1)));
    var opacity_0 : f32 = clamp(gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.x, 0.0f, 1.0f);
    var alpha_0 : f32 = _S587.w * opacity_0;
    var colorScale_0 : f32;
    if((gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].radii_0.y) > 0.5f)
    {
        colorScale_0 = opacity_0;
    }
    else
    {
        colorScale_0 = alpha_0;
    }
    outColor_0 = vec4<f32>(_S587.xyz * vec3<f32>(colorScale_0), alpha_0);
    return;
}

struct BatchedUiFragmentOutput_0
{
    @location(0) color_2 : vec4<f32>,
};

struct pixelInput_0
{
    @location(0) uv_1 : vec2<f32>,
    @interpolate(flat) @location(1) scrollDither_0 : vec2<f32>,
    @interpolate(flat) @location(2) scissorChainId_0 : u32,
    @interpolate(flat) @location(3) primitiveRecordOrdinal_0 : u32,
};

@fragment
fn main( _S588 : pixelInput_0, @builtin(position) position_1 : vec4<f32>) -> BatchedUiFragmentOutput_0
{
    uv_0 = _S588.uv_1;
    gooScrollDither_0 = _S588.scrollDither_0;
    gooClipDrawOrdinal_0 = _S588.scissorChainId_0;
    gooPrimitiveRecordOrdinal_0 = _S588.primitiveRecordOrdinal_0;
    gooFragmentPosition_0 = position_1;
    var uvDx_1 : vec2<f32> = dpdx(_S588.uv_1);
    var uvDy_1 : vec2<f32> = dpdy(_S588.uv_1);
    var clipCoverage_0 : f32 = gooClipCoverage_0();
    if(clipCoverage_0 <= 0.0f)
    {
        discard;
    }
    var point_28 : vec2<f32> = _S588.uv_1 * gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].rect_0.zw;
    var pointDx_10 : vec2<f32> = uvDx_1 * gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].rect_0.zw;
    var pointDy_10 : vec2<f32> = uvDy_1 * gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].rect_0.zw;
    switch(((((bitcast<u32>((gooPrimitiveBuffer_0[gooPrimitiveRecordOrdinal_0].transform1_0.w))) >> (u32(1)))) & (u32(7))))
    {
    case u32(0):
        {
            shadeSolid_0(point_28, pointDx_10, pointDy_10);
        }
    case u32(1):
        {
            shadeShadow_0(point_28, pointDx_10, pointDy_10);
        }
    case u32(2):
        {
            shadeBorder_0(point_28, pointDx_10, pointDy_10);
        }
    case u32(3):
        {
            shadeLinearGradient_0(point_28, pointDx_10, pointDy_10);
        }
    case u32(4):
        {
            shadeRadialGradient_0(point_28, pointDx_10, pointDy_10);
        }
    default :
        {
            shadeSampledImage_0(uvDx_1, uvDy_1);
        }
    }
    var _S589 : bool;
    if((outColor_0.w) <= 0.0f)
    {
        _S589 = (all(((outColor_0.xyz) <= vec3<f32>(0.0f))));
    }
    else
    {
        _S589 = false;
    }
    if(_S589)
    {
        discard;
    }
    var output_0 : BatchedUiFragmentOutput_0;
    output_0.color_2 = outColor_0 * vec4<f32>(clipCoverage_0);
    return output_0;
}

