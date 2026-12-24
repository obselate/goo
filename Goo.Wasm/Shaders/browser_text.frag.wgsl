@binding(0) @group(1) var<storage, read> gooScissorBuffer_0 : array<u32>;

@binding(1) @group(1) var<storage, read> gooClipPathBuffer_0 : array<u32>;

@binding(0) @group(0) var hb_gpu_atlas_0 : texture_2d<i32>;

var<private> weights_0 : array<f32, i32(8)> = array<f32, i32(8)>( 0.12384139746427536f, 0.12384139746427536f, 0.12384139746427536f, 0.12384139746427536f, 0.07511360943317413f, 0.07511360943317413f, 0.07511360943317413f, 0.07511360943317413f );
var<private> directions_0 : array<vec2<f32>, i32(8)> = array<vec2<f32>, i32(8)>( vec2<f32>(1.0f, 0.0f), vec2<f32>(-1.0f, 0.0f), vec2<f32>(0.0f, 1.0f), vec2<f32>(0.0f, -1.0f), vec2<f32>(1.0f, 1.0f), vec2<f32>(-1.0f, 1.0f), vec2<f32>(1.0f, -1.0f), vec2<f32>(-1.0f, -1.0f) );
var<private> directions_1 : array<vec2<f32>, i32(8)> = array<vec2<f32>, i32(8)>( vec2<f32>(1.0f, 0.0f), vec2<f32>(-1.0f, 0.0f), vec2<f32>(0.0f, 1.0f), vec2<f32>(0.0f, -1.0f), vec2<f32>(0.70710676908493042f, 0.70710676908493042f), vec2<f32>(-0.70710676908493042f, 0.70710676908493042f), vec2<f32>(0.70710676908493042f, -0.70710676908493042f), vec2<f32>(-0.70710676908493042f, -0.70710676908493042f) );
var<private> offsets_0 : array<vec2<f32>, i32(4)> = array<vec2<f32>, i32(4)>( vec2<f32>(-1.0f, -1.0f), vec2<f32>(1.0f, -1.0f), vec2<f32>(1.0f, 1.0f), vec2<f32>(-1.0f, 1.0f) );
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

fn texelFetch_0( atlas_0 : texture_2d<i32>,  offset_4 : i32) -> vec4<i32>
{
    var _S257 : vec3<i32> = vec3<i32>(offset_4 % i32(1024), offset_4 / i32(1024), i32(0));
    return (textureLoad((atlas_0), ((_S257)).xy, ((_S257)).z));
}

fn hb_gpu_fetch_0( offset_5 : i32) -> vec4<i32>
{
    return texelFetch_0(hb_gpu_atlas_0, offset_5);
}

fn _hb_gpu_calc_root_code_0( y1_0 : f32,  y2_0 : f32,  y3_0 : f32) -> u32
{
    return (((u32(11892) >> ((((((((bitcast<u32>((y3_0))) >> (u32(29)))) & (u32(4)))) | ((((((((((bitcast<u32>((y2_0))) >> (u32(30)))) & (u32(2)))) | ((((((bitcast<u32>((y1_0))) >> (u32(31)))) & (u32(4294967293))))))) & (u32(4294967291)))))))))) & (u32(257)));
}

fn _hb_gpu_solve_horiz_poly_0( a_1 : vec2<f32>,  b_1 : vec2<f32>,  p1_0 : vec2<f32>) -> vec2<f32>
{
    var _S258 : f32 = a_1.y;
    var ra_0 : f32 = 1.0f / _S258;
    var _S259 : f32 = b_1.y;
    var rb_0 : f32 = 0.5f / _S259;
    var _S260 : f32 = p1_0.y;
    var d_0 : f32 = sqrt(max(_S259 * _S259 - _S258 * _S260, 0.0f));
    var _S261 : f32 = (_S259 - d_0) * ra_0;
    var _S262 : f32 = (_S259 + d_0) * ra_0;
    var t1_0 : f32;
    var t2_0 : f32;
    if(_S258 == 0.0f)
    {
        var t2_1 : f32 = _S260 * rb_0;
        t1_0 = t2_1;
        t2_0 = t2_1;
    }
    else
    {
        t1_0 = _S261;
        t2_0 = _S262;
    }
    var _S263 : f32 = a_1.x;
    var _S264 : f32 = b_1.x * 2.0f;
    var _S265 : f32 = p1_0.x;
    return vec2<f32>((_S263 * t1_0 - _S264) * t1_0 + _S265, (_S263 * t2_0 - _S264) * t2_0 + _S265);
}

fn _hb_gpu_solve_vert_poly_0( a_2 : vec2<f32>,  b_2 : vec2<f32>,  p1_1 : vec2<f32>) -> vec2<f32>
{
    var _S266 : f32 = a_2.x;
    var ra_1 : f32 = 1.0f / _S266;
    var _S267 : f32 = b_2.x;
    var rb_1 : f32 = 0.5f / _S267;
    var _S268 : f32 = p1_1.x;
    var d_1 : f32 = sqrt(max(_S267 * _S267 - _S266 * _S268, 0.0f));
    var _S269 : f32 = (_S267 - d_1) * ra_1;
    var _S270 : f32 = (_S267 + d_1) * ra_1;
    var t1_1 : f32;
    var t2_2 : f32;
    if(_S266 == 0.0f)
    {
        var t2_3 : f32 = _S268 * rb_1;
        t1_1 = t2_3;
        t2_2 = t2_3;
    }
    else
    {
        t1_1 = _S269;
        t2_2 = _S270;
    }
    var _S271 : f32 = a_2.y;
    var _S272 : f32 = b_2.y * 2.0f;
    var _S273 : f32 = p1_1.y;
    return vec2<f32>((_S271 * t1_1 - _S272) * t1_1 + _S273, (_S271 * t2_2 - _S272) * t2_2 + _S273);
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
    var _S274 : i32 = bandIndex_0.y;
    if(_S274 != (*cachedHBand_0))
    {
        (*hbandData_0) = hb_gpu_fetch_0(bandBase_0 + _S274);
        (*cachedHBand_0) = _S274;
    }
    var _S275 : i32 = (*hbandData_0).x;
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
    var _S276 : i32 = ci_0 + i32(32768);
    var xwgt_1 : f32 = 0.0f;
    ci_0 = i32(0);
    var xcov_1 : f32 = 0.0f;
    for(;;)
    {
        if(ci_0 < _S275)
        {
        }
        else
        {
            break;
        }
        var _S277 : i32 = glyphLoc_0 + (hb_gpu_fetch_0(glyphLoc_0 + _S276 + ci_0).x + i32(32768));
        var q12_0 : vec4<f32> = vec4<f32>(hb_gpu_fetch_0(_S277)) * vec4<f32>(0.25f);
        var q3_0 : vec2<f32> = vec2<f32>(hb_gpu_fetch_0(_S277 + i32(1)).xy) * vec2<f32>(0.25f);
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
        var code_1 : u32 = _hb_gpu_calc_root_code_0(p12_0.y, p12_0.w, p3_0.y);
        if(code_1 != u32(0))
        {
            var _S278 : vec2<f32> = q12_0.xy;
            var _S279 : vec2<f32> = q12_0.zw;
            var r_0 : vec2<f32> = _hb_gpu_solve_horiz_poly_0(_S278 - _S279 * vec2<f32>(2.0f) + q3_0, _S278 - _S279, p12_0.xy) * vec2<f32>(pixelsPerEm_0.x);
            if(hLeftRay_0)
            {
                cov_1 = clamp(vec2<f32>(0.5f) - r_0, vec2<f32>(0.0f), vec2<f32>(1.0f));
            }
            else
            {
                cov_1 = clamp(r_0 + vec2<f32>(0.5f), vec2<f32>(0.0f), vec2<f32>(1.0f));
            }
            if(((code_1 & (u32(1)))) != u32(0))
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
            if(code_1 > u32(1))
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
    var _S280 : i32 = bandIndex_0.x;
    if(_S280 != (*cachedVBand_0))
    {
        (*vbandData_0) = hb_gpu_fetch_0(bandBase_0 + numHBands_0 + _S280);
        (*cachedVBand_0) = _S280;
    }
    var _S281 : i32 = (*vbandData_0).x;
    var vLeftRay_0 : bool = (renderCoord_0.y) < (f32((*vbandData_0).w) * 0.25f);
    if(vLeftRay_0)
    {
        ci_0 = (*vbandData_0).z;
    }
    else
    {
        ci_0 = (*vbandData_0).y;
    }
    var _S282 : i32 = ci_0 + i32(32768);
    ywgt_1 = 0.0f;
    ci_0 = i32(0);
    ycov_1 = 0.0f;
    for(;;)
    {
        if(ci_0 < _S281)
        {
        }
        else
        {
            break;
        }
        var _S283 : i32 = glyphLoc_0 + (hb_gpu_fetch_0(glyphLoc_0 + _S282 + ci_0).x + i32(32768));
        var q12_1 : vec4<f32> = vec4<f32>(hb_gpu_fetch_0(_S283)) * vec4<f32>(0.25f);
        var q3_1 : vec2<f32> = vec2<f32>(hb_gpu_fetch_0(_S283 + i32(1)).xy) * vec2<f32>(0.25f);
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
        var code_2 : u32 = _hb_gpu_calc_root_code_0(p12_1.x, p12_1.z, p3_1.x);
        if(code_2 != u32(0))
        {
            var _S284 : vec2<f32> = q12_1.xy;
            var _S285 : vec2<f32> = q12_1.zw;
            var r_1 : vec2<f32> = _hb_gpu_solve_vert_poly_0(_S284 - _S285 * vec2<f32>(2.0f) + q3_1, _S284 - _S285, p12_1.xy) * vec2<f32>(pixelsPerEm_0.y);
            if(vLeftRay_0)
            {
                cov_1 = clamp(vec2<f32>(0.5f) - r_1, vec2<f32>(0.0f), vec2<f32>(1.0f));
            }
            else
            {
                cov_1 = clamp(r_1 + vec2<f32>(0.5f), vec2<f32>(0.0f), vec2<f32>(1.0f));
            }
            if(((code_2 & (u32(1)))) != u32(0))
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
            if(code_2 > u32(1))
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
    var _S286 : bool;
    if(numHBands_1 <= i32(0))
    {
        _S286 = true;
    }
    else
    {
        _S286 = numVBands_1 <= i32(0);
    }
    if(_S286)
    {
        _S286 = true;
    }
    else
    {
        _S286 = (texcoord_0.x + pad_0.x) < (ext_0.x);
    }
    if(_S286)
    {
        _S286 = true;
    }
    else
    {
        _S286 = (texcoord_0.x - pad_0.x) > (ext_0.z);
    }
    if(_S286)
    {
        _S286 = true;
    }
    else
    {
        _S286 = (texcoord_0.y + pad_0.y) < (ext_0.y);
    }
    if(_S286)
    {
        _S286 = true;
    }
    else
    {
        _S286 = (texcoord_0.y - pad_0.y) > (ext_0.w);
    }
    if(_S286)
    {
        (*discarded_0) = true;
        return 0.0f;
    }
    var _S287 : vec2<f32> = ext_0.xy;
    var bandScale_1 : vec2<f32> = vec2<f32>(f32(numVBands_1), f32(numHBands_1)) / max(ext_0.zw - _S287, vec2<f32>(0.0000152587890625f));
    var bandOffset_1 : vec2<f32> = (vec2<f32>(0) - _S287) * bandScale_1;
    var bandBase_1 : i32 = glyphLoc_1 + i32(2);
    var cachedHBand_1 : i32 = i32(-1);
    var cachedVBand_1 : i32 = i32(-1);
    var _S288 : vec4<i32> = vec4<i32>(i32(0));
    var hbandData_1 : vec4<i32> = _S288;
    var vbandData_1 : vec4<i32> = _S288;
    var ppem_0 : f32 = min(f32(header1_0.z), f32(header1_0.w)) / max(max(emsPerPixel_0.x, emsPerPixel_0.y), 9.99999997475242708e-07f);
    if(ppem_0 >= 16.0f)
    {
        var _S289 : f32 = gooSlugSampleHoisted_0(texcoord_0, pixelsPerEm_1, glyphLoc_1, bandBase_1, numHBands_1, numVBands_1, bandScale_1, bandOffset_1, &(cachedHBand_1), &(hbandData_1), &(cachedVBand_1), &(vbandData_1));
        return _S289;
    }
    var _S290 : vec2<f32> = pixelsPerEm_1 * vec2<f32>(2.0f);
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
        var _S291 : f32 = gooSlugSampleHoisted_0(texcoord_0 + vec2<f32>(offsets_0[sampleIndex_0].x) * dx_0 + vec2<f32>(offsets_0[sampleIndex_0].y) * dy_0, _S290, glyphLoc_1, bandBase_1, numHBands_1, numVBands_1, bandScale_1, bandOffset_1, &(cachedHBand_1), &(hbandData_1), &(cachedVBand_1), &(vbandData_1));
        var msaa_1 : f32 = msaa_0 + _S291;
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

struct _hb_gpu_glyph_info_0
{
     glyphLoc_2 : i32,
     bandBase_2 : i32,
     bandIndex_1 : vec2<i32>,
     numHBands_2 : i32,
     numVBands_2 : i32,
     scale_1 : vec2<f32>,
};

fn _hb_gpu_decode_glyph_0( renderCoord_1 : vec2<f32>,  glyphLoc_3 : u32) -> _hb_gpu_glyph_info_0
{
    var gi_0 : _hb_gpu_glyph_info_0;
    var _S292 : i32 = i32(glyphLoc_3);
    gi_0.glyphLoc_2 = _S292;
    var header1_1 : vec4<i32> = hb_gpu_fetch_0(_S292 + i32(1));
    var ext_1 : vec4<f32> = vec4<f32>(hb_gpu_fetch_0(_S292)) * vec4<f32>(0.25f);
    var _S293 : i32 = header1_1.x;
    gi_0.numHBands_2 = _S293;
    var _S294 : i32 = header1_1.y;
    gi_0.numVBands_2 = _S294;
    gi_0.scale_1 = vec2<f32>(f32(header1_1.z), f32(header1_1.w));
    var _S295 : vec2<f32> = ext_1.xy;
    var bandScale_2 : vec2<f32> = vec2<f32>(f32(_S294), f32(_S293)) / max(ext_1.zw - _S295, vec2<f32>(0.0000152587890625f));
    gi_0.bandIndex_1 = clamp(vec2<i32>(renderCoord_1 * bandScale_2 + (vec2<f32>(0) - _S295) * bandScale_2), vec2<i32>(i32(0), i32(0)), vec2<i32>(_S294 - i32(1), _S293 - i32(1)));
    gi_0.bandBase_2 = _S292 + i32(2);
    return gi_0;
}

fn _hb_gpu_slug_single_0( renderCoord_2 : vec2<f32>,  pixelsPerEm_2 : vec2<f32>,  glyphLoc_4 : u32) -> f32
{
    var ywgt_4 : f32;
    var ycov_6 : f32;
    var ywgt_5 : f32;
    var ycov_7 : f32;
    var cov_2 : vec2<f32>;
    var gi_1 : _hb_gpu_glyph_info_0 = _hb_gpu_decode_glyph_0(renderCoord_2, glyphLoc_4);
    var hbandData_2 : vec4<i32> = hb_gpu_fetch_0(gi_1.bandBase_2 + gi_1.bandIndex_1.y);
    var _S296 : i32 = hbandData_2.x;
    var hLeftRay_1 : bool = (renderCoord_2.x) < (f32(hbandData_2.w) * 0.25f);
    var ci_1 : i32;
    if(hLeftRay_1)
    {
        ci_1 = hbandData_2.z;
    }
    else
    {
        ci_1 = hbandData_2.y;
    }
    var _S297 : i32 = ci_1 + i32(32768);
    var xwgt_2 : f32 = 0.0f;
    ci_1 = i32(0);
    var xcov_4 : f32 = 0.0f;
    for(;;)
    {
        if(ci_1 < _S296)
        {
        }
        else
        {
            break;
        }
        var _S298 : i32 = gi_1.glyphLoc_2 + (hb_gpu_fetch_0(gi_1.glyphLoc_2 + _S297 + ci_1).x + i32(32768));
        var q12_2 : vec4<f32> = vec4<f32>(hb_gpu_fetch_0(_S298)) * vec4<f32>(0.25f);
        var q3_2 : vec2<f32> = vec2<f32>(hb_gpu_fetch_0(_S298 + i32(1)).xy) * vec2<f32>(0.25f);
        var p12_2 : vec4<f32> = q12_2 - vec4<f32>(renderCoord_2, renderCoord_2);
        var p3_2 : vec2<f32> = q3_2 - renderCoord_2;
        if(hLeftRay_1)
        {
            if((min(min(p12_2.x, p12_2.z), p3_2.x) * pixelsPerEm_2.x) > 0.5f)
            {
                break;
            }
        }
        else
        {
            if((max(max(p12_2.x, p12_2.z), p3_2.x) * pixelsPerEm_2.x) < -0.5f)
            {
                break;
            }
        }
        var code_3 : u32 = _hb_gpu_calc_root_code_0(p12_2.y, p12_2.w, p3_2.y);
        if(code_3 != u32(0))
        {
            var _S299 : vec2<f32> = q12_2.xy;
            var _S300 : vec2<f32> = q12_2.zw;
            var r_2 : vec2<f32> = _hb_gpu_solve_horiz_poly_0(_S299 - _S300 * vec2<f32>(2.0f) + q3_2, _S299 - _S300, p12_2.xy) * vec2<f32>(pixelsPerEm_2.x);
            if(hLeftRay_1)
            {
                cov_2 = clamp(vec2<f32>(0.5f) - r_2, vec2<f32>(0.0f), vec2<f32>(1.0f));
            }
            else
            {
                cov_2 = clamp(r_2 + vec2<f32>(0.5f), vec2<f32>(0.0f), vec2<f32>(1.0f));
            }
            if(((code_3 & (u32(1)))) != u32(0))
            {
                var xcov_5 : f32 = xcov_4 + cov_2.x;
                ywgt_4 = max(xwgt_2, clamp(1.0f - abs(r_2.x) * 2.0f, 0.0f, 1.0f));
                ycov_6 = xcov_5;
            }
            else
            {
                ywgt_4 = xwgt_2;
                ycov_6 = xcov_4;
            }
            if(code_3 > u32(1))
            {
                var xcov_6 : f32 = ycov_6 - cov_2.y;
                ywgt_5 = max(ywgt_4, clamp(1.0f - abs(r_2.y) * 2.0f, 0.0f, 1.0f));
                ycov_7 = xcov_6;
            }
            else
            {
                ywgt_5 = ywgt_4;
                ycov_7 = ycov_6;
            }
            xwgt_2 = ywgt_5;
            xcov_4 = ycov_7;
        }
        ci_1 = ci_1 + i32(1);
    }
    if(hLeftRay_1)
    {
        xcov_4 = - xcov_4;
    }
    var vbandData_2 : vec4<i32> = hb_gpu_fetch_0(gi_1.bandBase_2 + gi_1.numHBands_2 + gi_1.bandIndex_1.x);
    var _S301 : i32 = vbandData_2.x;
    var vLeftRay_1 : bool = (renderCoord_2.y) < (f32(vbandData_2.w) * 0.25f);
    if(vLeftRay_1)
    {
        ci_1 = vbandData_2.z;
    }
    else
    {
        ci_1 = vbandData_2.y;
    }
    var _S302 : i32 = ci_1 + i32(32768);
    ywgt_4 = 0.0f;
    ci_1 = i32(0);
    ycov_6 = 0.0f;
    for(;;)
    {
        if(ci_1 < _S301)
        {
        }
        else
        {
            break;
        }
        var _S303 : i32 = gi_1.glyphLoc_2 + (hb_gpu_fetch_0(gi_1.glyphLoc_2 + _S302 + ci_1).x + i32(32768));
        var q12_3 : vec4<f32> = vec4<f32>(hb_gpu_fetch_0(_S303)) * vec4<f32>(0.25f);
        var q3_3 : vec2<f32> = vec2<f32>(hb_gpu_fetch_0(_S303 + i32(1)).xy) * vec2<f32>(0.25f);
        var p12_3 : vec4<f32> = q12_3 - vec4<f32>(renderCoord_2, renderCoord_2);
        var p3_3 : vec2<f32> = q3_3 - renderCoord_2;
        if(vLeftRay_1)
        {
            if((min(min(p12_3.y, p12_3.w), p3_3.y) * pixelsPerEm_2.y) > 0.5f)
            {
                break;
            }
        }
        else
        {
            if((max(max(p12_3.y, p12_3.w), p3_3.y) * pixelsPerEm_2.y) < -0.5f)
            {
                break;
            }
        }
        var code_4 : u32 = _hb_gpu_calc_root_code_0(p12_3.x, p12_3.z, p3_3.x);
        if(code_4 != u32(0))
        {
            var _S304 : vec2<f32> = q12_3.xy;
            var _S305 : vec2<f32> = q12_3.zw;
            var r_3 : vec2<f32> = _hb_gpu_solve_vert_poly_0(_S304 - _S305 * vec2<f32>(2.0f) + q3_3, _S304 - _S305, p12_3.xy) * vec2<f32>(pixelsPerEm_2.y);
            if(vLeftRay_1)
            {
                cov_2 = clamp(vec2<f32>(0.5f) - r_3, vec2<f32>(0.0f), vec2<f32>(1.0f));
            }
            else
            {
                cov_2 = clamp(r_3 + vec2<f32>(0.5f), vec2<f32>(0.0f), vec2<f32>(1.0f));
            }
            if(((code_4 & (u32(1)))) != u32(0))
            {
                var ycov_8 : f32 = ycov_6 - cov_2.x;
                ywgt_5 = max(ywgt_4, clamp(1.0f - abs(r_3.x) * 2.0f, 0.0f, 1.0f));
                ycov_7 = ycov_8;
            }
            else
            {
                ywgt_5 = ywgt_4;
                ycov_7 = ycov_6;
            }
            var ywgt_6 : f32;
            var ycov_9 : f32;
            if(code_4 > u32(1))
            {
                var ycov_10 : f32 = ycov_7 + cov_2.y;
                ywgt_6 = max(ywgt_5, clamp(1.0f - abs(r_3.y) * 2.0f, 0.0f, 1.0f));
                ycov_9 = ycov_10;
            }
            else
            {
                ywgt_6 = ywgt_5;
                ycov_9 = ycov_7;
            }
            ywgt_4 = ywgt_6;
            ycov_6 = ycov_9;
        }
        ci_1 = ci_1 + i32(1);
    }
    if(vLeftRay_1)
    {
        ycov_6 = - ycov_6;
    }
    return _hb_gpu_calc_coverage_0(xcov_4, ycov_6, xwgt_2, ywgt_4);
}

fn _hb_gpu_slug_0( renderCoord_3 : vec2<f32>,  pixelsPerEm_3 : vec2<f32>,  glyphLoc_5 : u32) -> f32
{
    return _hb_gpu_slug_single_0(renderCoord_3, pixelsPerEm_3, glyphLoc_5);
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
    @interpolate(flat) @location(1) glyphLoc_6 : u32,
    @interpolate(flat) @location(2) clipChains_0 : vec2<u32>,
    @interpolate(flat) @location(3) effectAndOrigin_0 : vec4<f32>,
    @interpolate(flat) @location(4) foreground_1 : vec4<f32>,
};

@fragment
fn main( _S306 : pixelInput_0, @builtin(position) fragPos_1 : vec4<f32>) -> pixelOutput_0
{
    var _S307 : vec2<f32> = dpdx(_S306.texcoord_1);
    var _S308 : vec2<f32> = dpdy(_S306.texcoord_1);
    var emsPerPixel_1 : vec2<f32> = abs(_S307) + abs(_S308);
    var pixelsPerEm_4 : vec2<f32> = vec2<f32>(1.0f) / emsPerPixel_1;
    var _S309 : vec2<f32> = vec2<f32>(0.25f);
    var dx_1 : vec2<f32> = _S307 * _S309;
    var dy_1 : vec2<f32> = _S308 * _S309;
    var _S310 : u32 = _S306.clipChains_0.x;
    var clipCoverage_0 : f32;
    if(_S310 != u32(0))
    {
        clipCoverage_0 = gooScissorChainCoverage_0(_S310, fragPos_1.xy);
    }
    else
    {
        clipCoverage_0 = 1.0f;
    }
    var _S311 : bool;
    if(clipCoverage_0 > 0.0f)
    {
        _S311 = (_S306.clipChains_0.y) != u32(0);
    }
    else
    {
        _S311 = false;
    }
    if(_S311)
    {
        clipCoverage_0 = clipCoverage_0 * gooScissorChainCoverage_0(_S306.clipChains_0.y, fragPos_1.xy);
    }
    if(clipCoverage_0 <= 0.0f)
    {
        discard;
    }
    var effectMode_0 : u32 = (bitcast<u32>((_S306.effectAndOrigin_0.y)));
    var coverage_3 : f32;
    if(effectMode_0 == u32(0))
    {
        var discarded_1 : bool = false;
        var _S312 : f32 = gooEvaluateSlugGlyph_0(_S306.texcoord_1, emsPerPixel_1, pixelsPerEm_4, dx_1, dy_1, _S306.glyphLoc_6, &(discarded_1));
        if(discarded_1)
        {
            discard;
        }
        coverage_3 = _S312;
    }
    else
    {
        coverage_3 = _hb_gpu_slug_0(_S306.texcoord_1, pixelsPerEm_4, _S306.glyphLoc_6);
    }
    if(effectMode_0 == u32(2))
    {
        _S311 = (_S306.effectAndOrigin_0.x) > 0.0f;
    }
    else
    {
        _S311 = false;
    }
    var index_5 : i32;
    if(_S311)
    {
        index_5 = i32(0);
        for(;;)
        {
            if(index_5 < i32(8))
            {
            }
            else
            {
                break;
            }
            var _S313 : f32 = max(coverage_3, _hb_gpu_slug_0(_S306.texcoord_1 + directions_1[index_5] * vec2<f32>(_S306.effectAndOrigin_0.x), pixelsPerEm_4, _S306.glyphLoc_6));
            var _S314 : i32 = index_5 + i32(1);
            coverage_3 = _S313;
            index_5 = _S314;
        }
    }
    else
    {
        if(effectMode_0 == u32(3))
        {
            _S311 = (_S306.effectAndOrigin_0.x) > 0.0f;
        }
        else
        {
            _S311 = false;
        }
        if(_S311)
        {
            var _S315 : vec2<f32> = vec2<f32>(max(_S306.effectAndOrigin_0.x * 0.5f, 0.00009999999747379f)) / max(pixelsPerEm_4, vec2<f32>(0.00009999999747379f));
            var _S316 : f32 = coverage_3 * 0.20417995750904083f;
            index_5 = i32(0);
            var blurred_0 : f32 = _S316;
            for(;;)
            {
                if(index_5 < i32(8))
                {
                }
                else
                {
                    break;
                }
                var blurred_1 : f32 = blurred_0 + _hb_gpu_slug_0(_S306.texcoord_1 + directions_0[index_5] * _S315, pixelsPerEm_4, _S306.glyphLoc_6) * weights_0[index_5];
                index_5 = index_5 + i32(1);
                blurred_0 = blurred_1;
            }
            coverage_3 = blurred_0;
        }
    }
    if(coverage_3 <= 0.0f)
    {
        discard;
    }
    if(effectMode_0 != u32(3))
    {
        _S311 = (_S306.foreground_1.w) > 0.0f;
    }
    else
    {
        _S311 = false;
    }
    if(_S311)
    {
        coverage_3 = gooTextContrast_0(coverage_3, _S306.foreground_1.xyz / vec3<f32>(_S306.foreground_1.w));
    }
    var _S317 : pixelOutput_0 = pixelOutput_0( vec4<f32>(_S306.foreground_1.xyz * vec3<f32>(coverage_3), _S306.foreground_1.w * coverage_3) * vec4<f32>(clipCoverage_0) );
    return _S317;
}

