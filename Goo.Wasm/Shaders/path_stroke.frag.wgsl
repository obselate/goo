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

@binding(1) @group(1) var<storage, read> gooClipPathBuffer_0 : array<u32>;

@binding(0) @group(3) var<storage, read> strokeDataBuffer_0 : array<u32>;

@binding(0) @group(1) var<storage, read> gooScissorBuffer_0 : array<u32>;

var<private> gooStrokeSampleOffsets_0 : array<vec2<f32>, i32(8)> = array<vec2<f32>, i32(8)>( vec2<f32>(-0.375f, -0.25f), vec2<f32>(-0.125f, -0.25f), vec2<f32>(0.125f, -0.25f), vec2<f32>(0.375f, -0.25f), vec2<f32>(-0.375f, 0.25f), vec2<f32>(-0.125f, 0.25f), vec2<f32>(0.125f, 0.25f), vec2<f32>(0.375f, 0.25f) );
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

var<private> pathPosition_0 : vec2<f32>;

var<private> gooFragmentPosition_0 : vec4<f32>;

var<private> gooClipDrawOrdinal_0 : u32;

fn gooPathHBandBase_0() -> u32
{
    return u32(12);
}

fn gooSolveCoord_0( value_0 : vec2<f32>,  vertical_0 : bool) -> f32
{
    var _S8 : f32;
    if(vertical_0)
    {
        _S8 = value_0.x;
    }
    else
    {
        _S8 = value_0.y;
    }
    return _S8;
}

fn gooRayCoord_0( value_1 : vec2<f32>,  vertical_1 : bool) -> f32
{
    var _S9 : f32;
    if(vertical_1)
    {
        _S9 = value_1.y;
    }
    else
    {
        _S9 = value_1.x;
    }
    return _S9;
}

struct GooPathContext_0
{
     baseWord_0 : u32,
     fillRule_0 : u32,
     origin_0 : vec2<f32>,
     extent_0 : vec2<f32>,
};

fn gooEndpointTolerance_0( ctx_0 : GooPathContext_0,  point_0 : vec2<f32>,  pixelsPerPath_0 : vec2<f32>,  vertical_2 : bool) -> f32
{
    return min(max(1.00000001168609742e-07f, max(abs(gooSolveCoord_0(point_0, vertical_2)), gooSolveCoord_0(ctx_0.extent_0, vertical_2)) * 9.99999997475242708e-07f), 1.0f / (2048.0f * gooSolveCoord_0(pixelsPerPath_0, vertical_2)));
}

struct GooQuadraticCurve_0
{
     start_0 : vec2<f32>,
     control_0 : vec2<f32>,
     finish_0 : vec2<f32>,
};

fn gooDirTolerance_0( curve_0 : GooQuadraticCurve_0,  vertical_3 : bool) -> f32
{
    var first_0 : f32;
    if(vertical_3)
    {
        first_0 = abs(curve_0.control_0.x - curve_0.start_0.x);
    }
    else
    {
        first_0 = abs(curve_0.control_0.y - curve_0.start_0.y);
    }
    var second_0 : f32;
    if(vertical_3)
    {
        second_0 = abs(curve_0.finish_0.x - curve_0.control_0.x);
    }
    else
    {
        second_0 = abs(curve_0.finish_0.y - curve_0.control_0.y);
    }
    return max(1.00000001168609742e-07f, max(first_0, second_0) * 9.99999997475242708e-07f);
}

fn gooCurveDeriv_0( curve_1 : GooQuadraticCurve_0,  t_0 : f32,  vertical_4 : bool) -> f32
{
    var _S10 : f32 = gooSolveCoord_0(curve_1.control_0, vertical_4);
    return 2.0f * ((1.0f - t_0) * (_S10 - gooSolveCoord_0(curve_1.start_0, vertical_4)) + t_0 * (gooSolveCoord_0(curve_1.finish_0, vertical_4) - _S10));
}

fn gooNearContourEndpoint_0( curve_2 : GooQuadraticCurve_0,  point_1 : vec2<f32>,  pixelsPerPath_1 : vec2<f32>,  vertical_5 : bool,  tolerance_0 : f32,  tangent_0 : ptr<function, bool>) -> bool
{
    var first_1 : vec2<f32> = curve_2.start_0 - point_1;
    var last_0 : vec2<f32> = curve_2.finish_0 - point_1;
    var pixels_0 : f32 = gooRayCoord_0(pixelsPerPath_1, vertical_5);
    var firstNear_0 : bool;
    if((abs(gooSolveCoord_0(first_1, vertical_5))) <= tolerance_0)
    {
        firstNear_0 = (abs(gooRayCoord_0(first_1, vertical_5)) * pixels_0) <= 0.5f;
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
    var _S11 : bool;
    if(firstNear_0)
    {
        _S11 = firstTangent_0;
    }
    else
    {
        _S11 = false;
    }
    if(_S11)
    {
        _S11 = true;
    }
    else
    {
        if(lastNear_0)
        {
            _S11 = lastTangent_0;
        }
        else
        {
            _S11 = false;
        }
    }
    (*tangent_0) = _S11;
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

fn gooRootCode_0( first_2 : f32,  second_1 : f32,  third_0 : f32) -> u32
{
    return (((u32(11892) >> ((((((((bitcast<u32>((third_0))) >> (u32(29)))) & (u32(4)))) | ((((((((((bitcast<u32>((second_1))) >> (u32(30)))) & (u32(2)))) | ((((((bitcast<u32>((first_2))) >> (u32(31)))) & (u32(4294967293))))))) & (u32(4294967291)))))))))) & (u32(257)));
}

fn gooCoeffTolerance_0( first_3 : f32,  second_2 : f32,  quadratic_0 : f32) -> f32
{
    return max(1.00000001168609742e-07f, max(max(abs(first_3), abs(2.0f * second_2)), abs(quadratic_0)) * 9.99999997475242708e-07f);
}

struct GooAxisRoots_0
{
     first_4 : f32,
     second_3 : f32,
     code_0 : u32,
};

fn gooSolveRoots_0( curve_3 : GooQuadraticCurve_0,  point_2 : vec2<f32>,  vertical_6 : bool,  offset_0 : f32) -> GooAxisRoots_0
{
    var first_5 : f32 = gooSolveCoord_0(curve_3.start_0 - point_2, vertical_6) - offset_0;
    var second_4 : f32 = gooSolveCoord_0(curve_3.control_0 - point_2, vertical_6) - offset_0;
    var third_1 : f32 = gooSolveCoord_0(curve_3.finish_0 - point_2, vertical_6) - offset_0;
    var result_0 : GooAxisRoots_0;
    var _S12 : u32 = gooRootCode_0(first_5, second_4, third_1);
    result_0.code_0 = _S12;
    result_0.second_3 = -1.0f;
    result_0.first_4 = -1.0f;
    if(_S12 == u32(0))
    {
        return result_0;
    }
    var a_0 : f32 = first_5 - second_4 * 2.0f + third_1;
    var b_0 : f32 = first_5 - second_4;
    var tolerance_1 : f32 = gooCoeffTolerance_0(first_5, b_0, a_0);
    if((abs(a_0)) > tolerance_1)
    {
        var discriminant_0 : f32 = b_0 * b_0 - a_0 * first_5;
        if(discriminant_0 < 0.0f)
        {
            result_0.code_0 = u32(0);
            return result_0;
        }
        var root_0 : f32 = sqrt(discriminant_0);
        var _S13 : bool = b_0 < 0.0f;
        var nearRoot_0 : f32;
        if(_S13)
        {
            nearRoot_0 = - root_0;
        }
        else
        {
            nearRoot_0 = root_0;
        }
        var q_0 : f32 = b_0 + nearRoot_0;
        if(q_0 == 0.0f)
        {
            nearRoot_0 = 0.0f;
        }
        else
        {
            nearRoot_0 = first_5 / q_0;
        }
        var farRoot_0 : f32 = q_0 / a_0;
        var _S14 : f32;
        if(_S13)
        {
            _S14 = farRoot_0;
        }
        else
        {
            _S14 = nearRoot_0;
        }
        result_0.first_4 = _S14;
        if(_S13)
        {
        }
        else
        {
            nearRoot_0 = farRoot_0;
        }
        result_0.second_3 = nearRoot_0;
    }
    else
    {
        if((abs(b_0)) > tolerance_1)
        {
            var _S15 : f32 = 0.5f * first_5 / b_0;
            result_0.second_3 = _S15;
            result_0.first_4 = _S15;
        }
        else
        {
            result_0.code_0 = u32(0);
        }
    }
    return result_0;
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
        (*root_1) = roots_0.first_4;
        return true;
    }
    if((roots_0.code_0) <= u32(1))
    {
        return false;
    }
    (*root_1) = roots_0.second_3;
    return true;
}

fn gooEndpointDirection_0( curve_4 : GooQuadraticCurve_0,  root_2 : f32,  vertical_7 : bool) -> f32
{
    var parameter_0 : f32 = clamp(root_2, 0.0f, 1.0f);
    var direction_1 : f32 = gooCurveDeriv_0(curve_4, parameter_0, vertical_7);
    var _S16 : bool;
    if((abs(direction_1)) <= (gooDirTolerance_0(curve_4, vertical_7)))
    {
        if(parameter_0 <= 0.0f)
        {
            _S16 = true;
        }
        else
        {
            _S16 = parameter_0 >= 1.0f;
        }
    }
    else
    {
        _S16 = false;
    }
    var direction_2 : f32;
    if(_S16)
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

fn gooRayDistance_0( curve_6 : GooQuadraticCurve_0,  point_3 : vec2<f32>,  root_3 : f32,  forward_0 : bool,  vertical_9 : bool) -> f32
{
    var _S17 : GooQuadraticCurve_0 = curve_6;
    _S17.start_0 = _S17.start_0 - point_3;
    _S17.control_0 = _S17.control_0 - point_3;
    _S17.finish_0 = _S17.finish_0 - point_3;
    var distance_0 : f32 = gooCurveCoord_0(_S17, clamp(root_3, 0.0f, 1.0f), vertical_9);
    var _S18 : f32;
    if(forward_0)
    {
        _S18 = distance_0;
    }
    else
    {
        _S18 = - distance_0;
    }
    return _S18;
}

fn gooAccumulateRootDirections_0( distancePixels_0 : f32,  rootSign_0 : f32,  includeWeight_0 : bool,  value_2 : ptr<function, f32>,  weight_0 : ptr<function, f32>,  oppositeValue_0 : ptr<function, f32>,  oppositeWeight_0 : ptr<function, f32>)
{
    var _S19 : bool;
    if(isnan_0(distancePixels_0))
    {
        _S19 = true;
    }
    else
    {
        _S19 = isinf_0(distancePixels_0);
    }
    if(_S19)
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
    var _S20 : GooRayAccumulator_0;
    _S20.value_3 = value_4;
    _S20.weight_1 = weight_2;
    _S20.count_0 = count_1;
    _S20.parity_0 = parity_1;
    _S20.overflow_0 = overflow_1;
    return _S20;
}

fn gooRootHit_0( point_4 : vec2<f32>,  curve_7 : GooQuadraticCurve_0,  root_4 : f32,  forward_1 : bool,  pixelsPerPath_2 : vec2<f32>,  vertical_10 : bool,  distancePixels_1 : ptr<function, f32>,  direction_3 : ptr<function, f32>) -> bool
{
    (*distancePixels_1) = 0.0f;
    (*direction_3) = 0.0f;
    if(!isfinite_0(root_4))
    {
        return false;
    }
    var _S21 : f32 = gooEndpointDirection_0(curve_7, root_4, vertical_10);
    (*direction_3) = _S21;
    if((abs(_S21)) <= (gooDirTolerance_0(curve_7, vertical_10)))
    {
        return false;
    }
    var _S22 : f32 = gooRayDistance_0(curve_7, point_4, root_4, forward_1, vertical_10) * gooRayCoord_0(pixelsPerPath_2, vertical_10);
    (*distancePixels_1) = _S22;
    var _S23 : bool;
    if(_S22 < -0.5f)
    {
        _S23 = true;
    }
    else
    {
        _S23 = isnan_0((*distancePixels_1));
    }
    if(_S23)
    {
        _S23 = true;
    }
    else
    {
        _S23 = isinf_0((*distancePixels_1));
    }
    if(_S23)
    {
        return false;
    }
    return true;
}

fn gooRootFollows_0( distance_1 : f32,  curveIndex_0 : u32,  slot_1 : u32,  hasLast_0 : bool,  lastDistance_0 : f32,  lastCurve_0 : u32,  lastSlot_0 : u32) -> bool
{
    var _S24 : bool;
    if(!hasLast_0)
    {
        _S24 = true;
    }
    else
    {
        _S24 = distance_1 > lastDistance_0;
    }
    if(_S24)
    {
        return true;
    }
    if(distance_1 < lastDistance_0)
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

fn gooRootPrecedes_0( distance_2 : f32,  curveIndex_1 : u32,  slot_2 : u32,  found_0 : bool,  bestDistance_0 : f32,  bestCurve_0 : u32,  bestSlot_0 : u32) -> bool
{
    var _S25 : bool;
    if(!found_0)
    {
        _S25 = true;
    }
    else
    {
        _S25 = distance_2 < bestDistance_0;
    }
    if(_S25)
    {
        return true;
    }
    if(distance_2 > bestDistance_0)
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

fn strokePoint_0( a_1 : vec2<f32>,  b_1 : vec2<f32>,  c_0 : vec2<f32>,  t_2 : f32) -> vec2<f32>
{
    var _S26 : vec2<f32> = vec2<f32>(t_2);
    return mix(mix(a_1, b_1, _S26), mix(b_1, c_0, _S26), _S26);
}

fn gooStrokeMinimumY_0( curve_8 : GooQuadraticCurve_0) -> f32
{
    var _S27 : f32 = curve_8.start_0.y;
    var _S28 : f32 = curve_8.finish_0.y;
    var _S29 : f32 = min(_S27, _S28);
    var _S30 : f32 = curve_8.control_0.y;
    var denominator_0 : f32 = _S27 - 2.0f * _S30 + _S28;
    var result_1 : f32;
    if((abs(denominator_0)) > 9.99999968265522539e-21f)
    {
        var t_3 : f32 = (_S27 - _S30) / denominator_0;
        var _S31 : bool;
        if(t_3 > 0.0f)
        {
            _S31 = t_3 < 1.0f;
        }
        else
        {
            _S31 = false;
        }
        if(_S31)
        {
            result_1 = min(_S29, strokePoint_0(curve_8.start_0, curve_8.control_0, curve_8.finish_0, t_3).y);
        }
        else
        {
            result_1 = _S29;
        }
    }
    else
    {
        result_1 = _S29;
    }
    return result_1;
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

fn gooStrokeHost_0( point_5 : vec2<f32>,  state_0 : GooStrokeState_0) -> vec2<f32>
{
    return vec2<f32>(dot(state_0.matrix_0.xy, point_5), dot(state_0.matrix_0.zw, point_5));
}

fn strokeLengthPrimitive_0( a_2 : f32,  b_2 : f32,  c_1 : f32,  t_4 : f32) -> f32
{
    var _S32 : f32 = a_2 * t_4;
    var x_3 : f32 = _S32 + b_2;
    var _S33 : f32 = max(a_2 * c_1 - b_2 * b_2, 0.0f);
    var _S34 : f32 = 2.0f * a_2;
    var value_5 : f32 = x_3 * sqrt(max(_S32 * t_4 + 2.0f * b_2 * t_4 + c_1, 0.0f)) / _S34;
    var value_6 : f32;
    if(_S33 > 1.00000001335143196e-10f)
    {
        var ratio_0 : f32 = x_3 / sqrt(_S33);
        if(ratio_0 < 0.0f)
        {
            value_6 = -1.0f;
        }
        else
        {
            value_6 = 1.0f;
        }
        value_6 = value_5 + _S33 * (value_6 * log(abs(ratio_0) + sqrt(ratio_0 * ratio_0 + 1.0f))) / (_S34 * sqrt(a_2));
    }
    else
    {
        value_6 = value_5;
    }
    return value_6;
}

fn strokeLength_0( p0_0 : vec2<f32>,  p1_0 : vec2<f32>,  p2_0 : vec2<f32>,  t_5 : f32) -> f32
{
    var _S35 : vec2<f32> = vec2<f32>(2.0f);
    var linear_0 : vec2<f32> = _S35 * (p1_0 - p0_0);
    var quadratic_1 : vec2<f32> = _S35 * (p0_0 - _S35 * p1_0 + p2_0);
    var _S36 : f32 = max(max(abs(linear_0.x), abs(linear_0.y)), max(abs(quadratic_1.x), abs(quadratic_1.y)));
    var result_2 : f32;
    if(_S36 >= 9.99999968265522539e-21f)
    {
        var _S37 : vec2<f32> = vec2<f32>(_S36);
        var linear_1 : vec2<f32> = linear_0 / _S37;
        var quadratic_2 : vec2<f32> = quadratic_1 / _S37;
        var a_3 : f32 = dot(quadratic_2, quadratic_2);
        var b_3 : f32 = dot(quadratic_2, linear_1);
        var c_2 : f32 = dot(linear_1, linear_1);
        if(a_3 < 1.00000001335143196e-10f)
        {
            result_2 = sqrt(c_2) * _S36 * t_5;
        }
        else
        {
            result_2 = max(strokeLengthPrimitive_0(a_3, b_3, c_2, t_5) - strokeLengthPrimitive_0(a_3, b_3, c_2, 0.0f), 0.0f) * _S36;
        }
    }
    else
    {
        result_2 = 0.0f;
    }
    return result_2;
}

fn strokeParameter_0( a_4 : vec2<f32>,  b_4 : vec2<f32>,  c_3 : vec2<f32>,  distance_3 : f32,  total_0 : f32) -> f32
{
    var result_3 : f32;
    if(distance_3 > 0.0f)
    {
        if(distance_3 >= total_0)
        {
            result_3 = 1.0f;
        }
        else
        {
            var bend_0 : vec2<f32> = a_4 - vec2<f32>(2.0f) * b_4 + c_3;
            var _S38 : vec2<f32> = c_3 - a_4;
            if((dot(bend_0, bend_0)) < (1.00000001335143196e-10f * max(dot(_S38, _S38), 9.99999968265522539e-21f)))
            {
                result_3 = distance_3 / total_0;
            }
            else
            {
                result_3 = 0.0f;
                var high_0 : f32 = 1.0f;
                var index_0 : u32 = u32(0);
                for(;;)
                {
                    if(index_0 < u32(24))
                    {
                    }
                    else
                    {
                        break;
                    }
                    var middle_0 : f32 = (result_3 + high_0) * 0.5f;
                    if((strokeLength_0(a_4, b_4, c_3, middle_0)) < distance_3)
                    {
                        result_3 = middle_0;
                    }
                    else
                    {
                        high_0 = middle_0;
                    }
                    index_0 = index_0 + u32(1);
                }
                result_3 = (result_3 + high_0) * 0.5f;
            }
        }
    }
    else
    {
        result_3 = 0.0f;
    }
    return result_3;
}

fn strokeTangent_0( a_5 : vec2<f32>,  b_5 : vec2<f32>,  c_4 : vec2<f32>,  t_6 : f32) -> vec2<f32>
{
    var tangent_1 : vec2<f32> = mix(b_5 - a_5, c_4 - b_5, vec2<f32>(t_6));
    var tangent_2 : vec2<f32>;
    if((dot(tangent_1, tangent_1)) < 9.99999968265522539e-21f)
    {
        tangent_2 = c_4 - a_5;
    }
    else
    {
        tangent_2 = tangent_1;
    }
    const _S39 : vec2<f32> = vec2<f32>(1.0f, 0.0f);
    var result_4 : vec2<f32>;
    if((dot(tangent_2, tangent_2)) >= 9.99999968265522539e-21f)
    {
        result_4 = tangent_2 / vec2<f32>(max(length(tangent_2), 9.99999968265522539e-21f));
    }
    else
    {
        result_4 = _S39;
    }
    return result_4;
}

struct GooStrokeCandidates_0
{
     first_6 : vec4<f32>,
     second_5 : vec4<f32>,
     count_2 : u32,
     normalMask_0 : u32,
};

fn gooStrokeCandidatePush_0( set_0 : ptr<function, GooStrokeCandidates_0>,  value_7 : f32,  markNormal_0 : bool)
{
    var slot_3 : u32 = (*set_0).count_2;
    var _S40 : f32 = (*set_0).first_6.x;
    var _S41 : f32 = (*set_0).first_6.y;
    var _S42 : f32;
    if(((*set_0).count_2) == u32(2))
    {
        _S42 = value_7;
    }
    else
    {
        _S42 = (*set_0).first_6.z;
    }
    var _S43 : f32;
    if(slot_3 == u32(3))
    {
        _S43 = value_7;
    }
    else
    {
        _S43 = (*set_0).first_6.w;
    }
    (*set_0).first_6 = vec4<f32>(_S40, _S41, _S42, _S43);
    if(slot_3 == u32(4))
    {
        _S42 = value_7;
    }
    else
    {
        _S42 = (*set_0).second_5.x;
    }
    if(slot_3 == u32(5))
    {
        _S43 = value_7;
    }
    else
    {
        _S43 = (*set_0).second_5.y;
    }
    var _S44 : f32;
    if(slot_3 == u32(6))
    {
        _S44 = value_7;
    }
    else
    {
        _S44 = (*set_0).second_5.z;
    }
    (*set_0).second_5 = vec4<f32>(_S42, _S43, _S44, (*set_0).second_5.w);
    var _S45 : bool;
    if(markNormal_0)
    {
        _S45 = slot_3 < u32(7);
    }
    else
    {
        _S45 = false;
    }
    if(_S45)
    {
        (*set_0).normalMask_0 = (((*set_0).normalMask_0) | (((u32(1) << (slot_3)))));
    }
    if(slot_3 < u32(7))
    {
        (*set_0).count_2 = slot_3 + u32(1);
    }
    return;
}

fn gooStrokePartitionSet_0( partitions_0 : ptr<function, vec4<f32>>,  index_1 : u32,  value_8 : f32)
{
    var _S46 : f32;
    if(index_1 == u32(0))
    {
        _S46 = value_8;
    }
    else
    {
        _S46 = (*partitions_0).x;
    }
    var _S47 : f32;
    if(index_1 == u32(1))
    {
        _S47 = value_8;
    }
    else
    {
        _S47 = (*partitions_0).y;
    }
    var _S48 : f32;
    if(index_1 == u32(2))
    {
        _S48 = value_8;
    }
    else
    {
        _S48 = (*partitions_0).z;
    }
    var _S49 : f32;
    if(index_1 >= u32(3))
    {
        _S49 = value_8;
    }
    else
    {
        _S49 = (*partitions_0).w;
    }
    (*partitions_0) = vec4<f32>(_S46, _S47, _S48, _S49);
    return;
}

fn gooStrokePartitionGet_0( partitions_1 : vec4<f32>,  index_2 : u32) -> f32
{
    var _S50 : f32;
    if(index_2 < u32(2))
    {
        if(index_2 == u32(0))
        {
            _S50 = partitions_1.x;
        }
        else
        {
            _S50 = partitions_1.y;
        }
    }
    else
    {
        if(index_2 == u32(2))
        {
            _S50 = partitions_1.z;
        }
        else
        {
            _S50 = partitions_1.w;
        }
    }
    return _S50;
}

fn strokePolynomial_0( coefficients_0 : vec4<f32>,  t_7 : f32) -> f32
{
    return ((coefficients_0.x * t_7 + coefficients_0.y) * t_7 + coefficients_0.z) * t_7 + coefficients_0.w;
}

fn strokeParameters_0( a_6 : vec2<f32>,  h1_0 : vec2<f32>,  h2_0 : vec2<f32>,  low_0 : f32,  high_1 : f32) -> GooStrokeCandidates_0
{
    var set_1 : GooStrokeCandidates_0;
    set_1.first_6 = vec4<f32>(low_0, high_1, 0.0f, 0.0f);
    set_1.second_5 = vec4<f32>(0.0f, 0.0f, 0.0f, 0.0f);
    set_1.count_2 = u32(2);
    set_1.normalMask_0 = u32(0);
    var _S51 : f32 = max(max(abs(h1_0.x), abs(h1_0.y)), max(abs(h2_0.x), abs(h2_0.y)));
    if(_S51 >= 9.99999968265522539e-21f)
    {
        var _S52 : vec2<f32> = vec2<f32>(max(max(abs(a_6.x), abs(a_6.y)), _S51));
        var _S53 : vec2<f32> = a_6 / _S52;
        var _S54 : vec2<f32> = vec2<f32>(2.0f) * h1_0;
        var linear_2 : vec2<f32> = _S54 / _S52;
        var quadratic_3 : vec2<f32> = (h2_0 - _S54) / _S52;
        var _S55 : f32 = 2.0f * dot(quadratic_3, quadratic_3);
        var _S56 : f32 = 3.0f * dot(linear_2, quadratic_3);
        var _S57 : f32 = dot(linear_2, linear_2) + 2.0f * dot(_S53, quadratic_3);
        var _S58 : f32 = dot(_S53, linear_2);
        var coefficients_1 : vec4<f32> = vec4<f32>(_S55, _S56, _S57, _S58) / vec4<f32>(max(max(max(abs(_S55), abs(_S56)), max(abs(_S57), abs(_S58))), 1.00000000317107685e-30f));
        var _S59 : f32 = coefficients_1.x;
        var second_6 : f32;
        var _S60 : bool;
        if((abs(_S59)) < 1.00000001168609742e-07f)
        {
            var _S61 : f32 = coefficients_1.y;
            if((abs(_S61)) < 1.00000001168609742e-07f)
            {
                var _S62 : f32 = coefficients_1.z;
                if((abs(_S62)) > 9.99999968265522539e-21f)
                {
                    var root_5 : f32 = - coefficients_1.w / _S62;
                    if(root_5 >= low_0)
                    {
                        _S60 = root_5 <= high_1;
                    }
                    else
                    {
                        _S60 = false;
                    }
                    if(_S60)
                    {
                        gooStrokeCandidatePush_0(&(set_1), root_5, true);
                    }
                }
            }
            else
            {
                var _S63 : f32 = coefficients_1.z;
                var _S64 : f32 = coefficients_1.w;
                var discriminant_1 : f32 = _S63 * _S63 - 4.0f * _S61 * _S64;
                if(discriminant_1 >= 0.0f)
                {
                    var root_6 : f32 = sqrt(discriminant_1);
                    if(_S63 < 0.0f)
                    {
                        second_6 = - root_6;
                    }
                    else
                    {
                        second_6 = root_6;
                    }
                    var q_1 : f32 = -0.5f * (_S63 + second_6);
                    var first_7 : f32 = q_1 / _S61;
                    if(q_1 == 0.0f)
                    {
                        second_6 = 0.0f;
                    }
                    else
                    {
                        second_6 = _S64 / q_1;
                    }
                    if(first_7 >= low_0)
                    {
                        _S60 = first_7 <= high_1;
                    }
                    else
                    {
                        _S60 = false;
                    }
                    if(_S60)
                    {
                        gooStrokeCandidatePush_0(&(set_1), first_7, true);
                    }
                    if(second_6 >= low_0)
                    {
                        _S60 = second_6 <= high_1;
                    }
                    else
                    {
                        _S60 = false;
                    }
                    if(_S60)
                    {
                        gooStrokeCandidatePush_0(&(set_1), second_6, true);
                    }
                }
            }
        }
        else
        {
            var partitions_2 : vec4<f32> = vec4<f32>(low_0, 0.0f, 0.0f, 0.0f);
            var _S65 : f32 = coefficients_1.y;
            var _S66 : f32 = 3.0f * _S59;
            var _S67 : f32 = coefficients_1.z;
            var discriminant_2 : f32 = _S65 * _S65 - _S66 * _S67;
            var count_3 : u32;
            if(discriminant_2 >= 0.0f)
            {
                var root_7 : f32 = sqrt(discriminant_2);
                var _S68 : f32 = - _S65;
                if(_S65 < 0.0f)
                {
                    second_6 = - root_7;
                }
                else
                {
                    second_6 = root_7;
                }
                var q_2 : f32 = _S68 - second_6;
                var farRoot_1 : f32 = q_2 / _S66;
                if(q_2 == 0.0f)
                {
                    second_6 = 0.0f;
                }
                else
                {
                    second_6 = _S67 / q_2;
                }
                var _S69 : f32 = min(farRoot_1, second_6);
                var _S70 : f32 = max(farRoot_1, second_6);
                if(_S69 > low_0)
                {
                    _S60 = _S69 < high_1;
                }
                else
                {
                    _S60 = false;
                }
                if(_S60)
                {
                    gooStrokePartitionSet_0(&(partitions_2), u32(1), _S69);
                    gooStrokeCandidatePush_0(&(set_1), _S69, false);
                    count_3 = u32(2);
                }
                else
                {
                    count_3 = u32(1);
                }
                if(_S70 > low_0)
                {
                    _S60 = _S70 < high_1;
                }
                else
                {
                    _S60 = false;
                }
                if(_S60)
                {
                    gooStrokePartitionSet_0(&(partitions_2), count_3, _S70);
                    var count_4 : u32 = count_3 + u32(1);
                    gooStrokeCandidatePush_0(&(set_1), _S70, false);
                    count_3 = count_4;
                }
            }
            else
            {
                count_3 = u32(1);
            }
            gooStrokePartitionSet_0(&(partitions_2), count_3, high_1);
            var count_5 : u32 = count_3 + u32(1);
            var index_3 : u32 = u32(1);
            for(;;)
            {
                if(index_3 < count_5)
                {
                }
                else
                {
                    break;
                }
                var left_0 : f32 = gooStrokePartitionGet_0(partitions_2, index_3 - u32(1));
                var right_0 : f32 = gooStrokePartitionGet_0(partitions_2, index_3);
                var _S71 : f32 = strokePolynomial_0(coefficients_1, left_0);
                if(!((_S71 * strokePolynomial_0(coefficients_1, right_0)) > 0.0f))
                {
                    second_6 = left_0;
                    var right_1 : f32 = right_0;
                    var leftValue_0 : f32 = _S71;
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
                        var middle_1 : f32 = (second_6 + right_1) * 0.5f;
                        var _S72 : f32 = strokePolynomial_0(coefficients_1, middle_1);
                        if((leftValue_0 * _S72) <= 0.0f)
                        {
                            right_1 = middle_1;
                        }
                        else
                        {
                            second_6 = middle_1;
                            leftValue_0 = _S72;
                        }
                        step_0 = step_0 + u32(1);
                    }
                    gooStrokeCandidatePush_0(&(set_1), (second_6 + right_1) * 0.5f, true);
                }
                index_3 = index_3 + u32(1);
            }
        }
    }
    return set_1;
}

fn gooStrokeCandidateGet_0( set_2 : GooStrokeCandidates_0,  index_4 : u32) -> f32
{
    var lowHalf_0 : f32;
    if(index_4 < u32(2))
    {
        if(index_4 == u32(0))
        {
            lowHalf_0 = set_2.first_6.x;
        }
        else
        {
            lowHalf_0 = set_2.first_6.y;
        }
    }
    else
    {
        if(index_4 == u32(2))
        {
            lowHalf_0 = set_2.first_6.z;
        }
        else
        {
            lowHalf_0 = set_2.first_6.w;
        }
    }
    var highHalf_0 : f32;
    if(index_4 < u32(6))
    {
        if(index_4 == u32(4))
        {
            highHalf_0 = set_2.second_5.x;
        }
        else
        {
            highHalf_0 = set_2.second_5.y;
        }
    }
    else
    {
        highHalf_0 = set_2.second_5.z;
    }
    if(index_4 < u32(4))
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
            var _S73 : f32 = state_1.halfWidth_0;
            hit_0 = (dot(center_0, center_0)) <= (_S73 * _S73);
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

fn gooStrokeDashCap_0( a_8 : vec2<f32>,  h1_1 : vec2<f32>,  h2_1 : vec2<f32>,  distance_4 : f32,  total_1 : f32,  start_1 : bool,  dotCap_0 : bool,  lowDistance_0 : f32,  highDistance_0 : f32,  state_2 : GooStrokeState_0) -> bool
{
    var hit_1 : bool;
    if(distance_4 >= lowDistance_0)
    {
        hit_1 = distance_4 <= highDistance_0;
    }
    else
    {
        hit_1 = false;
    }
    if(hit_1)
    {
        var _S74 : vec2<f32> = vec2<f32>(0.0f);
        var t_8 : f32 = strokeParameter_0(_S74, h1_1, h2_1, distance_4, total_1);
        var point_6 : vec2<f32> = a_8 + strokePoint_0(_S74, h1_1, h2_1, t_8);
        var tangent_3 : vec2<f32> = strokeTangent_0(_S74, h1_1, h2_1, t_8);
        var _S75 : vec2<f32>;
        if(start_1)
        {
            _S75 = (vec2<f32>(0) - tangent_3);
        }
        else
        {
            _S75 = tangent_3;
        }
        var hit_2 : bool = gooStrokeCap_0(point_6, _S75, state_2);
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
                _S75 = tangent_3;
            }
            else
            {
                _S75 = (vec2<f32>(0) - tangent_3);
            }
            hit_1 = gooStrokeCap_0(point_6, _S75, state_2);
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
    var _S76 : vec2<f32> = b_7 - a_9;
    var hit_3 : bool;
    if((abs(gooStrokeCross_0(_S76, c_5 - a_9))) >= 9.99999968265522539e-21f)
    {
        var ab_0 : f32 = gooStrokeCross_0(_S76, (vec2<f32>(0) - a_9));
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
            var _S77 : f32 = state_3.halfWidth_0;
            mitered_0 = (dot(center_1, center_1)) <= (_S77 * _S77);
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
            var _S78 : f32 = state_3.halfWidth_0;
            if((dot(center_1, center_1)) <= (_S78 * _S78))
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
            var _S79 : vec2<f32> = vec2<f32>(state_3.halfWidth_0);
            var p0_1 : vec2<f32> = center_1 + n0_0 * _S79;
            var p1_1 : vec2<f32> = center_1 + n1_0 * _S79;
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
                var miter_0 : vec2<f32> = (n0_0 + n1_0) * _S79 / vec2<f32>(denominator_1);
                if((length(miter_0)) <= (state_3.halfWidth_0 * state_3.miterLimit_0))
                {
                    var _S80 : vec2<f32> = center_1 + miter_0;
                    if(gooStrokeTriangle_0(center_1, p0_1, _S80))
                    {
                        mitered_0 = true;
                    }
                    else
                    {
                        mitered_0 = gooStrokeTriangle_0(center_1, _S80, p1_1);
                    }
                    var _S81 : bool = mitered_0;
                    mitered_0 = true;
                    hit_4 = _S81;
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

fn gooNormalizeRadii_0( size_0 : vec2<f32>,  source_0 : vec4<f32>) -> vec4<f32>
{
    if((all((source_0 <= vec4<f32>(0.0f)))))
    {
        return vec4<f32>(0.0f);
    }
    var result_5 : vec4<f32> = max(source_0, vec4<f32>(0.0f));
    var _S82 : f32 = result_5.x;
    var _S83 : f32 = result_5.y;
    var sum_0 : f32 = _S82 + _S83;
    var _S84 : f32 = size_0.x;
    var _S85 : bool;
    if(sum_0 > _S84)
    {
        _S85 = sum_0 > 0.0f;
    }
    else
    {
        _S85 = false;
    }
    var scale_0 : f32;
    if(_S85)
    {
        scale_0 = min(1.0f, _S84 / sum_0);
    }
    else
    {
        scale_0 = 1.0f;
    }
    var _S86 : f32 = result_5.w;
    var _S87 : f32 = result_5.z;
    var sum_1 : f32 = _S86 + _S87;
    if(sum_1 > _S84)
    {
        _S85 = sum_1 > 0.0f;
    }
    else
    {
        _S85 = false;
    }
    if(_S85)
    {
        scale_0 = min(scale_0, _S84 / sum_1);
    }
    var sum_2 : f32 = _S82 + _S86;
    var _S88 : f32 = size_0.y;
    if(sum_2 > _S88)
    {
        _S85 = sum_2 > 0.0f;
    }
    else
    {
        _S85 = false;
    }
    if(_S85)
    {
        scale_0 = min(scale_0, _S88 / sum_2);
    }
    var sum_3 : f32 = _S83 + _S87;
    if(sum_3 > _S88)
    {
        _S85 = sum_3 > 0.0f;
    }
    else
    {
        _S85 = false;
    }
    if(_S85)
    {
        scale_0 = min(scale_0, _S88 / sum_3);
    }
    return result_5 * vec4<f32>(scale_0);
}

fn gooTransformedEdgeCoverage_0( point_7 : vec2<f32>,  size_1 : vec2<f32>,  cornerRadii_0 : vec4<f32>,  pointDx_0 : vec2<f32>,  pointDy_0 : vec2<f32>) -> f32
{
    var _S89 : vec2<f32> = size_1 * vec2<f32>(0.5f);
    var centered_0 : vec2<f32> = point_7 - _S89;
    var _S90 : bool = (centered_0.x) < 0.0f;
    var radius_0 : f32;
    if(_S90)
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
    var q_3 : vec2<f32> = abs(centered_0) - _S89 + vec2<f32>(radius_0);
    var normal_0 : vec2<f32> = max(q_3, vec2<f32>(0.0f));
    var normal_1 : vec2<f32>;
    if((dot(normal_0, normal_0)) > 0.0f)
    {
        normal_1 = normalize(normal_0);
    }
    else
    {
        if((q_3.x) > (q_3.y))
        {
            normal_1 = vec2<f32>(1.0f, 0.0f);
        }
        else
        {
            normal_1 = vec2<f32>(0.0f, 1.0f);
        }
    }
    var _S91 : f32;
    if(_S90)
    {
        _S91 = -1.0f;
    }
    else
    {
        _S91 = 1.0f;
    }
    var _S92 : f32;
    if((centered_0.y) < 0.0f)
    {
        _S92 = -1.0f;
    }
    else
    {
        _S92 = 1.0f;
    }
    var normal_2 : vec2<f32> = normal_1 * vec2<f32>(_S91, _S92);
    var gradient_0 : vec2<f32> = abs(vec2<f32>(dot(normal_2, pointDx_0), dot(normal_2, pointDy_0)));
    var width_0 : f32 = length(gradient_0);
    var distance_5 : f32 = radius_0 - length(normal_0) - min(max(q_3.x, q_3.y), 0.0f);
    if(width_0 < 0.00009999999747379f)
    {
        if(distance_5 >= 0.0f)
        {
            radius_0 = 1.0f;
        }
        else
        {
            radius_0 = 0.0f;
        }
        return radius_0;
    }
    var _S93 : f32 = gradient_0.x;
    var _S94 : f32 = gradient_0.y;
    var span_0 : vec2<f32> = vec2<f32>(max(_S93, _S94), max(min(_S93, _S94), 9.99999997475242708e-07f * width_0)) / vec2<f32>(width_0);
    var offset_1 : f32 = distance_5 / width_0;
    var _S95 : f32 = span_0.x;
    var _S96 : f32 = span_0.y;
    var _S97 : f32 = abs(offset_1);
    var _S98 : f32 = max((_S95 + _S96) * 0.5f - _S97, 0.0f);
    var tail_0 : f32 = _S98 * _S98 / (2.0f * _S95 * _S96);
    if(_S97 <= ((_S95 - _S96) * 0.5f))
    {
        radius_0 = 0.5f + offset_1 / _S95;
    }
    else
    {
        if(offset_1 > 0.0f)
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

fn gooCornerCut_0( offset_2 : vec2<f32>,  radius_1 : f32,  extent_1 : vec2<f32>) -> f32
{
    var _S99 : vec2<f32> = vec2<f32>(radius_1);
    var _S100 : vec2<f32> = offset_2 + _S99;
    var _S101 : vec2<f32> = vec2<f32>(0.0f);
    var low_1 : vec2<f32> = clamp(_S100 - extent_1, _S101, _S99);
    var high_2 : vec2<f32> = clamp(_S100 + extent_1, _S101, _S99);
    if((any((high_2 <= low_1))))
    {
        return 0.0f;
    }
    var _S102 : f32 = high_2.y;
    var _S103 : f32 = low_1.x;
    var _S104 : f32 = high_2.x;
    var first_8 : f32 = clamp(sqrt((radius_1 - _S102) * (radius_1 + _S102)), _S103, _S104);
    var _S105 : f32 = low_1.y;
    var second_7 : f32 = clamp(sqrt((radius_1 - _S105) * (radius_1 + _S105)), _S103, _S104);
    var firstHeight_0 : f32 = sqrt((radius_1 - first_8) * (radius_1 + first_8));
    var secondHeight_0 : f32 = sqrt((radius_1 - second_7) * (radius_1 + second_7));
    var _S106 : f32 = second_7 - first_8;
    var angle_0 : f32 = 2.0f * asin(min(length(vec2<f32>(_S106, firstHeight_0 - secondHeight_0)) / max(2.0f * radius_1, 9.99999997475242708e-07f), 1.0f));
    var angleSquared_0 : f32 = angle_0 * angle_0;
    var _S107 : f32 = _S102 - _S105;
    return (_S104 - _S103) * _S107 - (_S107 * (first_8 - _S103) + _S106 * ((firstHeight_0 + secondHeight_0) * 0.5f - _S105) + radius_1 * radius_1 * angle_0 * angleSquared_0 / 12.0f * (1.0f - angleSquared_0 / 20.0f + angleSquared_0 * angleSquared_0 / 840.0f));
}

fn gooRoundedRectCoverage_0( point_8 : vec2<f32>,  size_2 : vec2<f32>,  cornerRadii_1 : vec4<f32>,  pointDx_1 : vec2<f32>,  pointDy_1 : vec2<f32>) -> f32
{
    var _S108 : f32 = pointDx_1.y;
    var _S109 : f32 = pointDy_1.x;
    var _S110 : f32 = pointDx_1.x;
    var _S111 : f32 = pointDy_1.y;
    if((abs(_S108) + abs(_S109)) > (0.00009999999747379f * (abs(_S110) + abs(_S111))))
    {
        return gooTransformedEdgeCoverage_0(point_8, size_2, cornerRadii_1, pointDx_1, pointDy_1);
    }
    var _S112 : vec2<f32> = vec2<f32>(0.5f);
    var extent_2 : vec2<f32> = max(_S112 * vec2<f32>(length(vec2<f32>(_S110, _S109)), length(vec2<f32>(_S108, _S111))), vec2<f32>(0.00009999999747379f));
    var _S113 : f32 = cornerRadii_1.x;
    var _S114 : f32 = cornerRadii_1.y;
    var _S115 : f32 = cornerRadii_1.z;
    var _S116 : f32 = cornerRadii_1.w;
    var _S117 : f32 = max(max(_S113, _S114), max(_S115, _S116));
    var interiorMargin_0 : vec2<f32> = vec2<f32>(_S117) + extent_2;
    var _S118 : bool;
    if((all((point_8 >= interiorMargin_0))))
    {
        _S118 = (all((point_8 <= (size_2 - interiorMargin_0))));
    }
    else
    {
        _S118 = false;
    }
    if(_S118)
    {
        return 1.0f;
    }
    var _S119 : vec2<f32> = size_2 * _S112;
    var centered_1 : vec2<f32> = point_8 - _S119;
    var _S120 : vec2<f32> = vec2<f32>(2.0f) * extent_2;
    var overlap_0 : vec2<f32> = min(saturate(_S112 + (_S119 - abs(centered_1)) / _S120), size_2 / _S120);
    if(_S117 <= 0.0f)
    {
        return saturate(overlap_0.x * overlap_0.y);
    }
    var _S121 : f32 = centered_1.x;
    var _S122 : f32 = centered_1.y;
    var _S123 : array<vec2<f32>, i32(4)> = array<vec2<f32>, i32(4)>( (vec2<f32>(0) - centered_1) - _S119, vec2<f32>(_S121, - _S122) - _S119, centered_1 - _S119, vec2<f32>(- _S121, _S122) - _S119 );
    var _S124 : array<f32, i32(4)> = array<f32, i32(4)>( _S113, _S114, _S115, _S116 );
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
        var _S125 : i32 = corner_0;
        if((_S124[corner_0]) > 0.0f)
        {
            cut_0 = cut_0 + gooCornerCut_0(_S123[corner_0], _S124[_S125], extent_2);
        }
        corner_0 = corner_0 + i32(1);
    }
    return saturate(overlap_0.x * overlap_0.y - cut_0 / (4.0f * extent_2.x * extent_2.y));
}

fn gooPathWord_0( _S126 : u32,  _S127 : u32) -> u32
{
    return gooClipPathBuffer_0[_S126 + _S127];
}

fn gooPathHBandCount_0( _S128 : u32) -> u32
{
    return gooPathWord_0(_S128, u32(2));
}

fn gooPathVBandCount_0( _S129 : u32) -> u32
{
    return gooPathWord_0(_S129, u32(3));
}

fn gooPathCurveCount_0( _S130 : u32) -> u32
{
    return gooPathWord_0(_S130, u32(6));
}

fn gooValidPathHeader_0( _S131 : u32,  _S132 : u32) -> bool
{
    var requiredRule_0 : u32;
    if(_S132 == u32(1))
    {
        requiredRule_0 = u32(2);
    }
    else
    {
        requiredRule_0 = u32(1);
    }
    var _S133 : bool;
    if((((gooPathWord_0(_S131, u32(1))) & (requiredRule_0))) != u32(0))
    {
        _S133 = (gooPathHBandCount_0(_S131)) != u32(0);
    }
    else
    {
        _S133 = false;
    }
    if(_S133)
    {
        _S133 = (gooPathVBandCount_0(_S131)) != u32(0);
    }
    else
    {
        _S133 = false;
    }
    if(_S133)
    {
        _S133 = (gooPathCurveCount_0(_S131)) != u32(0);
    }
    else
    {
        _S133 = false;
    }
    return _S133;
}

fn gooPathFloat_0( _S134 : u32,  _S135 : u32) -> f32
{
    return (bitcast<f32>((gooPathWord_0(_S134, _S135))));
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

fn gooPathVBandBase_0( _S136 : u32) -> u32
{
    return gooPathHBandBase_0() + gooPathHBandCount_0(_S136) * u32(8);
}

fn gooPathBandBase_0( _S137 : u32,  _S138 : bool) -> u32
{
    var _S139 : u32;
    if(_S138)
    {
        _S139 = gooPathVBandBase_0(_S137);
    }
    else
    {
        _S139 = gooPathHBandBase_0();
    }
    return _S139;
}

fn gooPathBandCount_0( _S140 : u32,  _S141 : bool) -> u32
{
    var _S142 : u32;
    if(_S141)
    {
        _S142 = gooPathVBandCount_0(_S140);
    }
    else
    {
        _S142 = gooPathHBandCount_0(_S140);
    }
    return _S142;
}

fn gooReadBand_0( _S143 : GooPathContext_0,  _S144 : u32) -> GooAnalyticBand_0
{
    var vertical_11 : bool = _S144 >= (gooPathVBandBase_0(_S143.baseWord_0));
    var origin_1 : f32 = gooSolveCoord_0(_S143.origin_0, vertical_11);
    var result_6 : GooAnalyticBand_0;
    result_6.minimum_0 = gooPathFloat_0(_S143.baseWord_0, _S144) - origin_1;
    result_6.maximum_0 = gooPathFloat_0(_S143.baseWord_0, _S144 + u32(1)) - origin_1;
    result_6.split_0 = gooPathFloat_0(_S143.baseWord_0, _S144 + u32(2)) - gooRayCoord_0(_S143.origin_0, vertical_11);
    result_6.forwardStart_0 = gooPathWord_0(_S143.baseWord_0, _S144 + u32(3));
    result_6.forwardCount_0 = gooPathWord_0(_S143.baseWord_0, _S144 + u32(4));
    result_6.reverseStart_0 = gooPathWord_0(_S143.baseWord_0, _S144 + u32(5));
    result_6.reverseCount_0 = gooPathWord_0(_S143.baseWord_0, _S144 + u32(6));
    result_6.flags_0 = gooPathWord_0(_S143.baseWord_0, _S144 + u32(7));
    return result_6;
}

fn gooBandIndexAt_0( _S145 : GooPathContext_0,  _S146 : f32,  _S147 : bool,  _S148 : f32) -> u32
{
    var _S149 : u32 = gooPathBandCount_0(_S145.baseWord_0, _S147);
    var _S150 : u32 = gooPathBandBase_0(_S145.baseWord_0, _S147);
    var low_2 : u32 = u32(0);
    var high_3 : u32 = _S149;
    for(;;)
    {
        if(low_2 < high_3)
        {
        }
        else
        {
            break;
        }
        var middle_2 : u32 = low_2 + (high_3 - low_2) / u32(2);
        if((gooReadBand_0(_S145, _S150 + middle_2 * u32(8)).maximum_0 - _S146) >= _S148)
        {
            high_3 = middle_2;
        }
        else
        {
            low_2 = middle_2 + u32(1);
        }
    }
    if(_S149 == u32(0))
    {
        low_2 = u32(0);
    }
    else
    {
        if(low_2 < _S149)
        {
        }
        else
        {
            low_2 = _S149 - u32(1);
        }
    }
    return low_2;
}

fn gooBandAt_0( _S151 : GooPathContext_0,  _S152 : f32,  _S153 : bool,  _S154 : f32) -> GooAnalyticBand_0
{
    return gooReadBand_0(_S151, gooPathBandBase_0(_S151.baseWord_0, _S153) + gooBandIndexAt_0(_S151, _S152, _S153, _S154) * u32(8));
}

fn gooPathHIndexBase_0( _S155 : u32) -> u32
{
    return gooPathVBandBase_0(_S155) + gooPathVBandCount_0(_S155) * u32(8);
}

fn gooPathHIndexCount_0( _S156 : u32) -> u32
{
    return gooPathWord_0(_S156, u32(4));
}

fn gooPathVIndexBase_0( _S157 : u32) -> u32
{
    return gooPathHIndexBase_0(_S157) + gooPathHIndexCount_0(_S157);
}

fn gooPathVIndexCount_0( _S158 : u32) -> u32
{
    return gooPathWord_0(_S158, u32(5));
}

fn gooPathCurveBase_0( _S159 : u32) -> u32
{
    return gooPathVIndexBase_0(_S159) + gooPathVIndexCount_0(_S159);
}

fn gooCurveAt_0( _S160 : GooPathContext_0,  _S161 : u32) -> GooQuadraticCurve_0
{
    var base_0 : u32 = gooPathCurveBase_0(_S160.baseWord_0) + _S161 * u32(8);
    var result_7 : GooQuadraticCurve_0;
    result_7.start_0 = vec2<f32>(gooPathFloat_0(_S160.baseWord_0, base_0), gooPathFloat_0(_S160.baseWord_0, base_0 + u32(1))) - _S160.origin_0;
    result_7.control_0 = vec2<f32>(gooPathFloat_0(_S160.baseWord_0, base_0 + u32(2)), gooPathFloat_0(_S160.baseWord_0, base_0 + u32(3))) - _S160.origin_0;
    result_7.finish_0 = vec2<f32>(gooPathFloat_0(_S160.baseWord_0, base_0 + u32(4)), gooPathFloat_0(_S160.baseWord_0, base_0 + u32(5))) - _S160.origin_0;
    return result_7;
}

fn gooOutsideBand_0( _S162 : GooPathContext_0,  _S163 : f32,  _S164 : f32,  _S165 : GooAnalyticBand_0,  _S166 : bool) -> bool
{
    if((_S165.forwardCount_0) == u32(0))
    {
        return true;
    }
    var indices_0 : u32;
    if(_S166)
    {
        indices_0 = gooPathVIndexBase_0(_S162.baseWord_0);
    }
    else
    {
        indices_0 = gooPathHIndexBase_0(_S162.baseWord_0);
    }
    var _S167 : GooQuadraticCurve_0 = gooCurveAt_0(_S162, gooPathWord_0(_S162.baseWord_0, indices_0 + _S165.forwardStart_0));
    var _S168 : GooQuadraticCurve_0 = gooCurveAt_0(_S162, gooPathWord_0(_S162.baseWord_0, indices_0 + _S165.reverseStart_0));
    var near_0 : vec3<f32>;
    if(_S166)
    {
        near_0 = vec3<f32>(_S167.start_0.y, _S167.control_0.y, _S167.finish_0.y);
    }
    else
    {
        near_0 = vec3<f32>(_S167.start_0.x, _S167.control_0.x, _S167.finish_0.x);
    }
    var far_0 : vec3<f32>;
    if(_S166)
    {
        far_0 = vec3<f32>(_S168.start_0.y, _S168.control_0.y, _S168.finish_0.y);
    }
    else
    {
        far_0 = vec3<f32>(_S168.start_0.x, _S168.control_0.x, _S168.finish_0.x);
    }
    var _S169 : bool;
    if(_S163 < (min(min(near_0.x, near_0.y), near_0.z) - _S164))
    {
        _S169 = true;
    }
    else
    {
        _S169 = _S163 > (max(max(far_0.x, far_0.y), far_0.z) + _S164);
    }
    return _S169;
}

fn gooPathIndexBase_0( _S170 : u32,  _S171 : bool) -> u32
{
    var _S172 : u32;
    if(_S171)
    {
        _S172 = gooPathVIndexBase_0(_S170);
    }
    else
    {
        _S172 = gooPathHIndexBase_0(_S170);
    }
    return _S172;
}

fn gooNonZeroAxisCoverage_0( _S173 : GooPathContext_0,  _S174 : vec2<f32>,  _S175 : vec2<f32>,  _S176 : GooAnalyticBand_0,  _S177 : bool,  _S178 : f32,  _S179 : f32,  _S180 : ptr<function, bool>) -> vec2<f32>
{
    var _S181 : f32;
    var _S182 : bool;
    (*_S180) = false;
    var forward_2 : bool = (gooRayCoord_0(_S174, _S177)) < (_S176.split_0);
    var _S183 : u32 = gooPathIndexBase_0(_S173.baseWord_0, _S177);
    var _S184 : u32;
    if(forward_2)
    {
        _S184 = _S176.forwardStart_0;
    }
    else
    {
        _S184 = _S176.reverseStart_0;
    }
    var _S185 : u32;
    if(forward_2)
    {
        _S185 = _S176.forwardCount_0;
    }
    else
    {
        _S185 = _S176.reverseCount_0;
    }
    var _S186 : u32 = gooPathCurveCount_0(_S173.baseWord_0);
    var value_9 : f32 = 0.0f;
    var weight_3 : f32 = 0.0f;
    var oppositeValue_1 : f32 = 0.0f;
    var oppositeWeight_1 : f32 = 0.0f;
    var index_5 : u32 = u32(0);
    for(;;)
    {
        if(index_5 < _S185)
        {
        }
        else
        {
            break;
        }
        var _S187 : u32 = gooPathWord_0(_S173.baseWord_0, _S183 + _S184 + index_5);
        if(_S187 >= _S186)
        {
            index_5 = index_5 + u32(1);
            continue;
        }
        var _S188 : GooQuadraticCurve_0 = gooCurveAt_0(_S173, _S187);
        var tangent_4 : bool;
        var endpoint_0 : bool = gooNearContourEndpoint_0(_S188, _S174, _S175, _S177, _S179, &(tangent_4));
        if((*_S180))
        {
            _S182 = true;
        }
        else
        {
            if(_S178 == 0.0f)
            {
                _S182 = endpoint_0;
            }
            else
            {
                _S182 = false;
            }
        }
        (*_S180) = _S182;
        var _S189 : GooAxisRoots_0 = gooSolveRoots_0(_S188, _S174, _S177, _S178);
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
            var root_8 : f32;
            var _S190 : bool = gooRootAt_0(_S189, slot_4, &(root_8));
            var _S191 : bool;
            if(_S190)
            {
                _S191 = isfinite_0(root_8);
            }
            else
            {
                _S191 = false;
            }
            if(_S191)
            {
                var direction_4 : f32 = gooEndpointDirection_0(_S188, root_8, _S177);
                if(!((abs(direction_4)) <= (gooDirTolerance_0(_S188, _S177))))
                {
                    var _S192 : f32 = gooRayDistance_0(_S188, _S174, root_8, forward_2, _S177) * gooRayCoord_0(_S175, _S177);
                    var _S193 : bool;
                    if(_S177)
                    {
                        _S193 = direction_4 < 0.0f;
                    }
                    else
                    {
                        _S193 = direction_4 > 0.0f;
                    }
                    if(_S193)
                    {
                        _S181 = 1.0f;
                    }
                    else
                    {
                        _S181 = -1.0f;
                    }
                    gooAccumulateRootDirections_0(_S192, _S181, !tangent_4, &(value_9), &(weight_3), &(oppositeValue_1), &(oppositeWeight_1));
                }
            }
            slot_4 = slot_4 + u32(1);
        }
        index_5 = index_5 + u32(1);
    }
    if(forward_2)
    {
        _S181 = value_9;
    }
    else
    {
        _S181 = - value_9;
    }
    var _S194 : f32 = weight_3;
    var _S195 : f32;
    if(forward_2)
    {
        _S195 = - oppositeValue_1;
    }
    else
    {
        _S195 = oppositeValue_1;
    }
    var _S196 : f32 = oppositeWeight_1;
    if(oppositeWeight_1 > _S194)
    {
        _S182 = true;
    }
    else
    {
        if(_S196 == _S194)
        {
            _S182 = (abs(_S195)) > (abs(_S181));
        }
        else
        {
            _S182 = false;
        }
    }
    if(_S182)
    {
        return vec2<f32>(_S195, max(_S194, _S196));
    }
    return vec2<f32>(_S181, max(_S194, _S196));
}

fn gooAccumulateEvenOddOrdered_0( _S197 : GooPathContext_0,  _S198 : vec2<f32>,  _S199 : u32,  _S200 : u32,  _S201 : u32,  _S202 : bool,  _S203 : vec2<f32>,  _S204 : bool,  _S205 : f32,  _S206 : u32,  _S207 : ptr<function, f32>,  _S208 : ptr<function, f32>)
{
    var bestDistance_1 : f32;
    var bestDistance_2 : f32;
    var _S209 : u32 = _S201 * u32(2);
    var _S210 : u32 = gooPathCurveCount_0(_S197.baseWord_0);
    var hasLast_1 : bool = false;
    var lastDistance_1 : f32 = 0.0f;
    var lastCurve_1 : u32 = u32(0);
    var lastSlot_1 : u32 = u32(0);
    var iteration_0 : u32 = u32(0);
    var fractionalCount_0 : u32 = u32(0);
    for(;;)
    {
        if(iteration_0 < _S209)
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
        var index_6 : u32 = u32(0);
        for(;;)
        {
            if(index_6 < _S201)
            {
            }
            else
            {
                break;
            }
            var _S211 : u32 = gooPathWord_0(_S197.baseWord_0, _S199 + _S200 + index_6);
            var found_2 : bool;
            var bestTangent_1 : bool;
            var bestCurve_2 : u32;
            var bestSlot_2 : u32;
            if(_S211 >= _S210)
            {
                found_2 = found_1;
                bestDistance_1 = bestDistance_3;
                bestCurve_2 = bestCurve_1;
                bestSlot_2 = bestSlot_1;
                bestTangent_1 = bestTangent_0;
                var index_7 : u32 = index_6 + u32(1);
                found_1 = found_2;
                bestDistance_3 = bestDistance_1;
                bestCurve_1 = bestCurve_2;
                bestSlot_1 = bestSlot_2;
                bestTangent_0 = bestTangent_1;
                index_6 = index_7;
                continue;
            }
            var _S212 : GooQuadraticCurve_0 = gooCurveAt_0(_S197, _S211);
            var tangent_5 : bool;
            var _S213 : bool = gooNearContourEndpoint_0(_S212, _S198, _S203, _S204, gooEndpointTolerance_0(_S197, _S198, _S203, _S204), &(tangent_5));
            var _S214 : GooAxisRoots_0 = gooSolveRoots_0(_S212, _S198, _S204, _S205);
            found_2 = found_1;
            bestDistance_1 = bestDistance_3;
            bestCurve_2 = bestCurve_1;
            bestSlot_2 = bestSlot_1;
            bestTangent_1 = bestTangent_0;
            var slot_5 : u32 = u32(0);
            for(;;)
            {
                if(slot_5 < u32(2))
                {
                }
                else
                {
                    break;
                }
                var root_9 : f32;
                var _S215 : bool = gooRootAt_0(_S214, slot_5, &(root_9));
                if(!_S215)
                {
                    slot_5 = slot_5 + u32(1);
                    continue;
                }
                var distancePixels_2 : f32;
                var direction_5 : f32;
                var _S216 : bool = gooRootHit_0(_S198, _S212, root_9, _S202, _S203, _S204, &(distancePixels_2), &(direction_5));
                var _S217 : bool;
                if(!_S216)
                {
                    _S217 = true;
                }
                else
                {
                    _S217 = distancePixels_2 >= 0.5f;
                }
                var _S218 : bool;
                if(_S217)
                {
                    _S218 = true;
                }
                else
                {
                    _S218 = !gooRootFollows_0(distancePixels_2, _S211, slot_5, hasLast_1, lastDistance_1, lastCurve_1, lastSlot_1);
                }
                if(_S218)
                {
                    slot_5 = slot_5 + u32(1);
                    continue;
                }
                var found_3 : bool;
                var bestTangent_2 : bool;
                var bestCurve_3 : u32;
                var bestSlot_3 : u32;
                if(gooRootPrecedes_0(distancePixels_2, _S211, slot_5, found_2, bestDistance_1, bestCurve_2, bestSlot_2))
                {
                    found_3 = true;
                    bestDistance_2 = distancePixels_2;
                    bestCurve_3 = _S211;
                    bestSlot_3 = slot_5;
                    bestTangent_2 = tangent_5;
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
                slot_5 = slot_5 + u32(1);
            }
            var index_7 : u32 = index_6 + u32(1);
            found_1 = found_2;
            bestDistance_3 = bestDistance_1;
            bestCurve_1 = bestCurve_2;
            bestSlot_1 = bestSlot_2;
            bestTangent_0 = bestTangent_1;
            index_6 = index_7;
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
        (*_S207) = (*_S207) + bestDistance_1 * amount_0;
        var _S219 : f32 = (*_S208);
        if(bestTangent_0)
        {
            bestDistance_2 = 0.0f;
        }
        else
        {
            bestDistance_2 = clamp(1.0f - abs(bestDistance_3) * 2.0f, 0.0f, 1.0f);
        }
        (*_S208) = max(_S219, bestDistance_2);
        var _S220 : u32 = fractionalCount_0 + u32(1);
        var iteration_1 : u32 = iteration_0 + u32(1);
        hasLast_1 = true;
        lastDistance_1 = bestDistance_3;
        lastCurve_1 = bestCurve_1;
        lastSlot_1 = bestSlot_1;
        iteration_0 = iteration_1;
        fractionalCount_0 = _S220;
    }
    var _S221 : u32 = (fractionalCount_0 & (u32(1)));
    if(((_S206 ^ (_S221))) != u32(0))
    {
        if(_S221 == u32(0))
        {
            lastDistance_1 = 1.0f;
        }
        else
        {
            lastDistance_1 = -1.0f;
        }
        (*_S207) = (*_S207) + lastDistance_1;
    }
    return;
}

fn gooAxisCoverageAt_0( _S222 : GooPathContext_0,  _S223 : vec2<f32>,  _S224 : vec2<f32>,  _S225 : GooAnalyticBand_0,  _S226 : bool,  _S227 : f32,  _S228 : ptr<function, bool>) -> vec2<f32>
{
    var forwardRay_0 : GooRayAccumulator_0;
    var slot_6 : u32;
    var side_0 : u32;
    var _S229 : bool;
    var _S230 : f32;
    var insert_0 : u32;
    (*_S228) = false;
    var tolerance_2 : f32 = gooEndpointTolerance_0(_S222, _S223, _S224, _S226);
    if((_S222.fillRule_0) != u32(1))
    {
        var _S231 : vec2<f32> = gooNonZeroAxisCoverage_0(_S222, _S223, _S224, _S225, _S226, _S227, tolerance_2, &((*_S228)));
        return _S231;
    }
    var forward_3 : bool = (gooRayCoord_0(_S223, _S226)) < (_S225.split_0);
    var _S232 : u32 = gooPathIndexBase_0(_S222.baseWord_0, _S226);
    var _S233 : u32 = gooPathCurveCount_0(_S222.baseWord_0);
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
    var _S234 : GooRayAccumulator_0 = GooRayAccumulator_x24init_0(0.0f, 0.0f, u32(0), u32(0), false);
    var forwardRay_1 : GooRayAccumulator_0 = _S234;
    var reverseRay_0 : GooRayAccumulator_0 = _S234;
    var index_8 : u32 = u32(0);
    for(;;)
    {
        if(index_8 < (_S225.forwardCount_0))
        {
        }
        else
        {
            break;
        }
        var _S235 : u32 = gooPathWord_0(_S222.baseWord_0, _S232 + _S225.forwardStart_0 + index_8);
        if(_S235 >= _S233)
        {
            index_8 = index_8 + u32(1);
            continue;
        }
        var _S236 : GooQuadraticCurve_0 = gooCurveAt_0(_S222, _S235);
        var tangent_6 : bool;
        var endpoint_1 : bool = gooNearContourEndpoint_0(_S236, _S223, _S224, _S226, tolerance_2, &(tangent_6));
        if((*_S228))
        {
            _S229 = true;
        }
        else
        {
            if(_S227 == 0.0f)
            {
                _S229 = endpoint_1;
            }
            else
            {
                _S229 = false;
            }
        }
        (*_S228) = _S229;
        var _S237 : GooAxisRoots_0 = gooSolveRoots_0(_S236, _S223, _S226, _S227);
        forwardRay_0 = forwardRay_1;
        var reverseRay_1 : GooRayAccumulator_0 = reverseRay_0;
        slot_6 = u32(0);
        for(;;)
        {
            if(slot_6 < u32(2))
            {
            }
            else
            {
                break;
            }
            var root_10 : f32;
            var _S238 : bool = gooRootAt_0(_S237, slot_6, &(root_10));
            var forwardRay_2 : GooRayAccumulator_0;
            var reverseRay_2 : GooRayAccumulator_0;
            if(!_S238)
            {
                forwardRay_2 = forwardRay_0;
                reverseRay_2 = reverseRay_1;
                var slot_7 : u32 = slot_6 + u32(1);
                forwardRay_0 = forwardRay_2;
                reverseRay_1 = reverseRay_2;
                slot_6 = slot_7;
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
                var _S239 : bool = gooRootHit_0(_S223, _S236, root_10, forwardSide_0, _S224, _S226, &(distancePixels_3), &(direction_6));
                if(!_S239)
                {
                    side_0 = side_0 + u32(1);
                    continue;
                }
                var ray_0 : GooRayAccumulator_0;
                var _S240 : GooRayAccumulator_0;
                if(forwardSide_0)
                {
                    _S240 = forwardRay_2;
                }
                else
                {
                    _S240 = reverseRay_2;
                }
                ray_0 = _S240;
                var _S241 : f32 = ray_0.weight_1;
                if(tangent_6)
                {
                    _S230 = 0.0f;
                }
                else
                {
                    _S230 = clamp(1.0f - abs(distancePixels_3) * 2.0f, 0.0f, 1.0f);
                }
                ray_0.weight_1 = max(_S241, _S230);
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
                        var _S242 : u32 = ray_0.count_0;
                        var existing_0 : u32 = u32(0);
                        for(;;)
                        {
                            if(existing_0 < (ray_0.count_0))
                            {
                            }
                            else
                            {
                                insert_0 = _S242;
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
                            var _S243 : u32 = base_1 + move_0;
                            distances_0[_S243] = distances_0[_S243 - u32(1)];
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
            var slot_7 : u32 = slot_6 + u32(1);
            forwardRay_0 = forwardRay_2;
            reverseRay_1 = reverseRay_2;
            slot_6 = slot_7;
        }
        forwardRay_1 = forwardRay_0;
        reverseRay_0 = reverseRay_1;
        index_8 = index_8 + u32(1);
    }
    slot_6 = u32(0);
    for(;;)
    {
        if(slot_6 < u32(2))
        {
        }
        else
        {
            break;
        }
        var forwardSide_1 : bool = slot_6 == u32(0);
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
                index_8 = _S225.forwardStart_0;
            }
            else
            {
                index_8 = _S225.reverseStart_0;
            }
            if(forwardSide_1)
            {
                side_0 = _S225.forwardCount_0;
            }
            else
            {
                side_0 = _S225.reverseCount_0;
            }
            var _S244 : f32 = ray_1.value_3;
            var _S245 : f32 = ray_1.weight_1;
            gooAccumulateEvenOddOrdered_0(_S222, _S223, _S232, index_8, side_0, forwardSide_1, _S224, _S226, _S227, ray_1.parity_0, &(_S244), &(_S245));
            ray_1.value_3 = _S244;
            ray_1.weight_1 = _S245;
        }
        else
        {
            if(forwardSide_1)
            {
                index_8 = u32(0);
            }
            else
            {
                index_8 = u32(32);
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
                var amount_1 : f32 = clamp(distances_0[index_8 + side_0] + 0.5f, 0.0f, 1.0f);
                if(((side_0 & (u32(1)))) == u32(0))
                {
                    _S230 = amount_1;
                }
                else
                {
                    _S230 = - amount_1;
                }
                ray_1.value_3 = ray_1.value_3 + _S230;
                side_0 = side_0 + u32(1);
            }
            if((((ray_1.parity_0) ^ ((((ray_1.count_0) & (u32(1))))))) != u32(0))
            {
                if((((ray_1.count_0) & (u32(1)))) == u32(0))
                {
                    _S230 = 1.0f;
                }
                else
                {
                    _S230 = -1.0f;
                }
                ray_1.value_3 = ray_1.value_3 + _S230;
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
        slot_6 = slot_6 + u32(1);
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
    var _S246 : f32 = opposite_0.y;
    var _S247 : f32 = primary_0.y;
    if(_S246 > _S247)
    {
        _S229 = true;
    }
    else
    {
        if(_S246 == _S247)
        {
            _S229 = (abs(opposite_0.x)) > (abs(primary_0.x));
        }
        else
        {
            _S229 = false;
        }
    }
    if(_S229)
    {
        return vec2<f32>(opposite_0.x, max(_S247, _S246));
    }
    return vec2<f32>(primary_0.x, max(_S247, _S246));
}

fn gooAxisCoverage_0( _S248 : GooPathContext_0,  _S249 : vec2<f32>,  _S250 : vec2<f32>,  _S251 : GooAnalyticBand_0,  _S252 : bool) -> vec2<f32>
{
    var _S253 : f32 = gooEndpointTolerance_0(_S248, _S249, _S250, _S252) * 2.0f;
    var weight_4 : f32 = 0.0f;
    var sample_0 : u32 = u32(0);
    var value_10 : f32 = 0.0f;
    for(;;)
    {
        if(sample_0 < u32(3))
        {
        }
        else
        {
            break;
        }
        var _S254 : bool = sample_0 == u32(0);
        var offset_3 : f32;
        if(_S254)
        {
            offset_3 = 0.0f;
        }
        else
        {
            if(sample_0 == u32(1))
            {
                offset_3 = - _S253;
            }
            else
            {
                offset_3 = _S253;
            }
        }
        var sampleBand_0 : GooAnalyticBand_0;
        if(_S254)
        {
            sampleBand_0 = _S251;
        }
        else
        {
            sampleBand_0 = gooBandAt_0(_S248, gooSolveCoord_0(_S249, _S252), _S252, offset_3);
        }
        var nearEndpoint_0 : bool;
        var _S255 : vec2<f32> = gooAxisCoverageAt_0(_S248, _S249, _S250, sampleBand_0, _S252, offset_3, &(nearEndpoint_0));
        if(_S254)
        {
            if(!nearEndpoint_0)
            {
                return _S255;
            }
        }
        else
        {
            var value_11 : f32 = value_10 + _S255.x * 0.5f;
            weight_4 = max(weight_4, _S255.y);
            value_10 = value_11;
        }
        sample_0 = sample_0 + u32(1);
    }
    return vec2<f32>(value_10, weight_4);
}

fn gooEvaluatePathCoverage_0( _S256 : u32,  _S257 : u32,  _S258 : vec2<f32>,  _S259 : vec2<f32>,  _S260 : bool) -> f32
{
    if(!gooValidPathHeader_0(_S256, _S257))
    {
        return 0.0f;
    }
    var headerOrigin_0 : vec2<f32> = vec2<f32>(gooPathFloat_0(_S256, u32(8)), gooPathFloat_0(_S256, u32(9)));
    var ctx_1 : GooPathContext_0;
    ctx_1.baseWord_0 = _S256;
    ctx_1.fillRule_0 = _S257;
    ctx_1.origin_0 = headerOrigin_0;
    ctx_1.extent_0 = vec2<f32>(gooPathFloat_0(_S256, u32(10)), gooPathFloat_0(_S256, u32(11))) - headerOrigin_0;
    var point_9 : vec2<f32>;
    if(_S260)
    {
        point_9 = _S258 - headerOrigin_0;
    }
    else
    {
        point_9 = _S258;
    }
    var pixels_1 : vec2<f32> = max(_S259, vec2<f32>(0.0000152587890625f));
    var margin_0 : vec2<f32> = vec2<f32>(1.0f) / pixels_1;
    var _S261 : f32 = point_9.x;
    var _S262 : f32 = margin_0.x;
    var _S263 : bool;
    if(_S261 < (- _S262))
    {
        _S263 = true;
    }
    else
    {
        _S263 = (point_9.y) < (- margin_0.y);
    }
    if(_S263)
    {
        _S263 = true;
    }
    else
    {
        _S263 = _S261 > (ctx_1.extent_0.x + _S262);
    }
    if(_S263)
    {
        _S263 = true;
    }
    else
    {
        _S263 = (point_9.y) > (ctx_1.extent_0.y + margin_0.y);
    }
    if(_S263)
    {
        return 0.0f;
    }
    var _S264 : f32 = point_9.y;
    var _S265 : GooAnalyticBand_0 = gooBandAt_0(ctx_1, _S264, false, 0.0f);
    var _S266 : GooAnalyticBand_0 = gooBandAt_0(ctx_1, _S261, true, 0.0f);
    if(gooOutsideBand_0(ctx_1, _S261, 1.0f / pixels_1.x, _S265, false))
    {
        _S263 = gooOutsideBand_0(ctx_1, _S264, 1.0f / pixels_1.y, _S266, true);
    }
    else
    {
        _S263 = false;
    }
    if(_S263)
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
            band_0 = _S266;
        }
        else
        {
            band_0 = _S265;
        }
        axes_0[axis_0] = gooAxisCoverage_0(ctx_1, point_9, pixels_1, band_0, vertical_12);
        axis_0 = axis_0 + u32(1);
    }
    var _S267 : f32 = axes_0[i32(0)].x;
    var _S268 : f32 = axes_0[i32(0)].y;
    var _S269 : f32 = axes_0[i32(1)].x;
    var _S270 : f32 = axes_0[i32(1)].y;
    return clamp(max(abs(_S267 * _S268 + _S269 * _S270) / max(_S268 + _S270, 0.0000152587890625f), min(abs(_S267), abs(_S269))), 0.0f, 1.0f);
}

fn gooEvaluateScissorPathRecord_0( recordBase_0 : u32,  screen_0 : vec2<f32>) -> f32
{
    var _S271 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(4)])));
    var _S272 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(5)])));
    var _S273 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(6)])));
    var _S274 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(7)])));
    var _S275 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(8)])));
    var _S276 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(9)])));
    var _S277 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(10)])));
    var _S278 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(11)])));
    var _S279 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(12)])));
    var _S280 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(13)])));
    var _S281 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(14)])));
    var _S282 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(15)])));
    var _S283 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(16)])));
    var _S284 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(17)])));
    var _S285 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(18)])));
    var _S286 : f32 = (bitcast<f32>((gooScissorBuffer_0[recordBase_0 + u32(19)])));
    var pathWordOffset_0 : u32 = gooScissorBuffer_0[recordBase_0 + u32(21)];
    var fillRule_1 : u32 = gooScissorBuffer_0[recordBase_0 + u32(22)];
    var _S287 : bool;
    if(_S282 > 0.0f)
    {
        _S287 = _S286 > 0.0f;
    }
    else
    {
        _S287 = false;
    }
    var borderCoverage_0 : f32;
    if(_S287)
    {
        var borderH_0 : vec3<f32> = vec3<f32>(screen_0, 1.0f);
        var borderCoverage_1 : f32 = gooRoundedRectCoverage_0(vec2<f32>(dot(vec3<f32>(_S279, _S280, _S281), borderH_0), dot(vec3<f32>(_S283, _S284, _S285), borderH_0)), vec2<f32>(_S282, _S286), vec4<f32>(0.0f), vec2<f32>(_S279, _S283), vec2<f32>(_S280, _S284));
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
    return gooEvaluatePathCoverage_0(pathWordOffset_0, fillRule_1, vec2<f32>(dot(vec3<f32>(_S271, _S272, _S273), screenH_0), dot(vec3<f32>(_S275, _S276, _S277), screenH_0)), vec2<f32>(_S274, _S278), true) * borderCoverage_0;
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
    var _S288 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(1)])));
    var _S289 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(2)])));
    var _S290 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(3)])));
    var _S291 : f32 = screen_1.x;
    var _S292 : bool;
    if(_S291 < (bitcast<f32>((gooScissorBuffer_0[entryBase_0]))))
    {
        _S292 = true;
    }
    else
    {
        _S292 = (screen_1.y) < _S288;
    }
    if(_S292)
    {
        _S292 = true;
    }
    else
    {
        _S292 = _S291 >= _S289;
    }
    if(_S292)
    {
        _S292 = true;
    }
    else
    {
        _S292 = (screen_1.y) >= _S290;
    }
    if(_S292)
    {
        return 0.0f;
    }
    if(kind_0 == u32(1))
    {
        var _S293 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(17)])));
        var _S294 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(18)])));
        var _S295 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(19)])));
        if(_S291 >= (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(16)]))))
        {
            _S292 = (screen_1.y) >= _S293;
        }
        else
        {
            _S292 = false;
        }
        if(_S292)
        {
            _S292 = _S291 <= _S294;
        }
        else
        {
            _S292 = false;
        }
        if(_S292)
        {
            _S292 = (screen_1.y) <= _S295;
        }
        else
        {
            _S292 = false;
        }
        if(_S292)
        {
            return 1.0f;
        }
        var _S296 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(4)])));
        var _S297 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(5)])));
        var _S298 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(8)])));
        var _S299 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(9)])));
        var screenH_1 : vec3<f32> = vec3<f32>(screen_1, 1.0f);
        var size_3 : vec2<f32> = vec2<f32>((bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(7)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(11)]))));
        return gooRoundedRectCoverage_0(vec2<f32>(dot(vec3<f32>(_S296, _S297, (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(6)])))), screenH_1), dot(vec3<f32>(_S298, _S299, (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(10)])))), screenH_1)), size_3, gooNormalizeRadii_0(size_3, vec4<f32>((bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(12)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(13)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(14)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(15)]))))), vec2<f32>(_S296, _S298), vec2<f32>(_S297, _S299));
    }
    if(kind_0 == u32(3))
    {
        var _S300 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(17)])));
        var _S301 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(18)])));
        var _S302 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(19)])));
        if(_S291 >= (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(16)]))))
        {
            _S292 = (screen_1.y) >= _S300;
        }
        else
        {
            _S292 = false;
        }
        if(_S292)
        {
            _S292 = _S291 <= _S301;
        }
        else
        {
            _S292 = false;
        }
        if(_S292)
        {
            _S292 = (screen_1.y) <= _S302;
        }
        else
        {
            _S292 = false;
        }
        if(_S292)
        {
            return 1.0f;
        }
        var _S303 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(7)])));
        var _S304 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(11)])));
        var _S305 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(12)])));
        var _S306 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(13)])));
        var _S307 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(14)])));
        var _S308 : f32 = (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(15)])));
        var screenH_2 : vec3<f32> = vec3<f32>(screen_1, 1.0f);
        var _S309 : f32 = dot(vec3<f32>((bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(4)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(5)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(6)])))), screenH_2);
        var _S310 : f32 = dot(vec3<f32>((bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(8)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(9)]))), (bitcast<f32>((gooScissorBuffer_0[entryBase_0 + u32(10)])))), screenH_2);
        var cov_0 : f32;
        if(_S308 > 0.0f)
        {
            cov_0 = saturate(_S309 / _S308);
        }
        else
        {
            cov_0 = 1.0f;
        }
        if(_S305 > 0.0f)
        {
            cov_0 = cov_0 * saturate(_S310 / _S305);
        }
        if(_S306 > 0.0f)
        {
            cov_0 = cov_0 * saturate((_S303 - _S309) / _S306);
        }
        if(_S307 > 0.0f)
        {
            cov_0 = cov_0 * saturate((_S304 - _S310) / _S307);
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
    var _S311 : u32 = min(gooScissorBuffer_0[chainBase_0], u32(10));
    if(_S311 == u32(0))
    {
        return 1.0f;
    }
    var _S312 : vec2<f32> = fragPos_0 * vec2<f32>((bitcast<f32>((gooScissorBuffer_0[chainBase_0 + u32(12)]))), (bitcast<f32>((gooScissorBuffer_0[chainBase_0 + u32(13)])))) + vec2<f32>((bitcast<f32>((gooScissorBuffer_0[chainBase_0 + u32(14)]))), (bitcast<f32>((gooScissorBuffer_0[chainBase_0 + u32(15)]))));
    var index_9 : u32 = u32(0);
    var coverage_0 : f32 = 1.0f;
    for(;;)
    {
        if(index_9 < _S311)
        {
        }
        else
        {
            break;
        }
        var coverage_1 : f32 = coverage_0 * gooScissorRecordCoverage_0(gooScissorBuffer_0[chainBase_0 + u32(1) + index_9], _S312);
        if(coverage_1 <= 0.0f)
        {
            return 0.0f;
        }
        index_9 = index_9 + u32(1);
        coverage_0 = coverage_1;
    }
    return coverage_0;
}

fn gooClipCoverage_0() -> f32
{
    return gooScissorChainCoverage_0(gooClipDrawOrdinal_0, gooFragmentPosition_0.xy);
}

var<private> outColor_0 : vec4<f32>;

struct PathBandFragmentOutput_0
{
    @location(0) color_0 : vec4<f32>,
};

struct pixelInput_0
{
    @location(0) pathPosition_1 : vec2<f32>,
    @interpolate(flat) @location(2) clipDrawOrdinal_0 : u32,
    @interpolate(flat) @location(3) primitiveRecordOrdinal_0 : u32,
};

fn gooStrokeFloat_0( _S313 : u32) -> f32
{
    return (bitcast<f32>((strokeDataBuffer_0[_S313])));
}

fn gooStrokePrefix_0( _S314 : u32,  _S315 : GooStrokeState_0,  _S316 : u32) -> f32
{
    var _S317 : f32;
    if((_S315.localMetrics_0) != u32(0))
    {
        _S317 = gooPathFloat_0(_S314, _S315.localMetrics_0 + _S316 * u32(2)) * _S315.metricScale_0;
    }
    else
    {
        _S317 = gooStrokeFloat_0(_S315.metrics_0 + _S316 * u32(2));
    }
    return _S317;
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

fn gooStrokeCurveLength_0( _S318 : u32,  _S319 : GooStrokeState_0,  _S320 : u32) -> f32
{
    var _S321 : f32;
    if((_S319.localMetrics_0) != u32(0))
    {
        _S321 = gooPathFloat_0(_S318, _S319.localMetrics_0 + _S320 * u32(2) + u32(1)) * _S319.metricScale_0;
    }
    else
    {
        _S321 = gooStrokeFloat_0(_S319.metrics_0 + _S320 * u32(2) + u32(1));
    }
    return _S321;
}

fn gooStrokeDash_0( _S322 : GooStrokeState_0,  _S323 : f32,  _S324 : bool,  _S325 : ptr<function, f32>,  _S326 : ptr<function, f32>,  _S327 : ptr<function, bool>,  _S328 : ptr<function, bool>) -> bool
{
    (*_S325) = 0.0f;
    (*_S326) = 0.0f;
    (*_S327) = false;
    (*_S328) = false;
    var matched_0 : bool;
    if((_S322.dashCount_0) != u32(0))
    {
        matched_0 = (_S322.dashTotal_0) > 0.0f;
    }
    else
    {
        matched_0 = false;
    }
    var on_0 : bool;
    if(matched_0)
    {
        var phase_0 : f32 = _S323 + _S322.dashOffset_0;
        var phase_1 : f32 = phase_0 - floor(phase_0 / _S322.dashTotal_0) * _S322.dashTotal_0;
        if(_S324)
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
            phase_2 = _S322.dashTotal_0;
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
            var _S329 : bool;
            if(index_11 < (_S322.dashCount_0))
            {
                _S329 = !matched_0;
            }
            else
            {
                _S329 = false;
            }
            if(_S329)
            {
            }
            else
            {
                break;
            }
            var end_0 : f32 = cursor_0 + gooStrokeFloat_0(_S322.dashes_0 + index_11);
            var _S330 : bool;
            if(_S324)
            {
                if(phase_2 > cursor_0)
                {
                    _S330 = phase_2 <= end_0;
                }
                else
                {
                    _S330 = false;
                }
            }
            else
            {
                if(phase_2 >= cursor_0)
                {
                    _S330 = phase_2 < end_0;
                }
                else
                {
                    _S330 = false;
                }
            }
            if(_S330)
            {
                (*_S325) = phase_2 - cursor_0;
                (*_S326) = end_0 - phase_2;
                var on_1 : bool = ((index_11 & (u32(1)))) == u32(0);
                if(!on_1)
                {
                    var _S331 : u32 = (index_11 + _S322.dashCount_0 - u32(1)) % _S322.dashCount_0;
                    (*_S327) = (gooStrokeFloat_0(_S322.dashes_0 + _S331)) == 0.0f;
                    var _S332 : u32 = (index_11 + u32(1)) % _S322.dashCount_0;
                    (*_S328) = (gooStrokeFloat_0(_S322.dashes_0 + _S332)) == 0.0f;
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

fn gooStrokeDashOn_0( _S333 : GooStrokeState_0,  _S334 : f32,  _S335 : bool) -> bool
{
    var previous_0 : f32 = 0.0f;
    var next_0 : f32 = 0.0f;
    var previousDot_0 : bool = false;
    var nextDot_0 : bool = false;
    var _S336 : bool = gooStrokeDash_0(_S333, _S334, _S335, &(previous_0), &(next_0), &(previousDot_0), &(nextDot_0));
    return _S336;
}

fn gooPrepareStrokeCurve_0( _S337 : GooPathContext_0,  _S338 : u32,  _S339 : u32,  _S340 : GooQuadraticCurve_0,  _S341 : GooStrokeState_0,  _S342 : ptr<function, GooStrokeCurveSetup_0>) -> bool
{
    (*_S342).index_10 = _S338;
    (*_S342).first_9 = u32(0);
    (*_S342).last_1 = u32(0);
    (*_S342).prefix_0 = 0.0f;
    (*_S342).total_2 = 0.0f;
    (*_S342).dashStart_0 = 0.0f;
    (*_S342).lowDistance_1 = 0.0f;
    (*_S342).highDistance_1 = 0.0f;
    var _S343 : vec2<f32> = vec2<f32>(0.0f);
    (*_S342).h1_2 = _S343;
    (*_S342).h2_2 = _S343;
    (*_S342).low_3 = 0.0f;
    (*_S342).high_4 = 1.0f;
    (*_S342).hasStartCap_0 = false;
    (*_S342).hasEndCap_0 = false;
    (*_S342).hasJoin_0 = false;
    (*_S342).startCapOffset_0 = _S343;
    const _S344 : vec2<f32> = vec2<f32>(1.0f, 0.0f);
    (*_S342).startCapOutward_0 = _S344;
    (*_S342).endCapOffset_0 = _S343;
    (*_S342).endCapOutward_0 = _S344;
    (*_S342).joinBefore_0 = _S344;
    (*_S342).joinAfter_0 = _S344;
    var curveWords_0 : u32 = gooPathCurveBase_0(_S337.baseWord_0) + _S338 * u32(8);
    var _S345 : u32 = gooPathWord_0(_S337.baseWord_0, curveWords_0 + u32(6));
    var active_0 : bool;
    if(((_S345 & (u32(8)))) == u32(0))
    {
        var _S346 : u32 = _S339 - u32(1);
        var _S347 : u32 = min(gooPathWord_0(_S337.baseWord_0, curveWords_0 + u32(7)), _S346);
        var _S348 : u32 = min((_S345 >> (u32(4))), _S346);
        var contourStart_0 : f32;
        var prefix_1 : f32;
        var total_3 : f32;
        var contourEnd_0 : f32;
        if(_S341.measured_0)
        {
            var _S349 : f32 = gooStrokePrefix_0(_S337.baseWord_0, _S341, _S338);
            var _S350 : f32 = gooStrokeCurveLength_0(_S337.baseWord_0, _S341, _S338);
            var _S351 : f32 = gooStrokePrefix_0(_S337.baseWord_0, _S341, _S348) + gooStrokeCurveLength_0(_S337.baseWord_0, _S341, _S348);
            contourStart_0 = gooStrokePrefix_0(_S337.baseWord_0, _S341, _S347);
            prefix_1 = _S349;
            total_3 = _S350;
            contourEnd_0 = _S351;
        }
        else
        {
            contourStart_0 = 0.0f;
            prefix_1 = 0.0f;
            total_3 = 0.0f;
            contourEnd_0 = 0.0f;
        }
        var _S352 : f32 = max(contourStart_0, _S341.trimStart_0);
        var _S353 : f32 = max(_S341.trimStart_0 - prefix_1, 0.0f);
        var _S354 : f32 = min(_S341.trimEnd_0 - prefix_1, total_3);
        if(_S354 < _S353)
        {
            active_0 = true;
        }
        else
        {
            if(_S354 == _S353)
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
            if(((_S345 & (u32(4)))) != u32(0))
            {
                active_0 = (_S341.trimStart_0) <= contourStart_0;
            }
            else
            {
                active_0 = false;
            }
            if(active_0)
            {
                active_0 = (_S341.trimEnd_0) >= contourEnd_0;
            }
            else
            {
                active_0 = false;
            }
            var startCap_0 : bool;
            if(active_0)
            {
                startCap_0 = (all(((_S340.start_0) == (_S340.control_0))));
            }
            else
            {
                startCap_0 = false;
            }
            if(startCap_0)
            {
                startCap_0 = (all(((_S340.start_0) == (_S340.finish_0))));
            }
            else
            {
                startCap_0 = false;
            }
            if(startCap_0)
            {
                var local_0 : u32 = gooPathWord_0(_S337.baseWord_0, u32(7)) + u32(1);
                active_0 = (gooPathFloat_0(_S337.baseWord_0, local_0 + _S347 * u32(2))) != (gooPathFloat_0(_S337.baseWord_0, local_0 + (_S348 + u32(1)) * u32(2)));
            }
            var h1_3 : vec2<f32> = gooStrokeHost_0(_S340.control_0 - _S340.start_0, _S341);
            var h2_3 : vec2<f32> = gooStrokeHost_0(_S340.finish_0 - _S340.start_0, _S341);
            var low_4 : f32;
            if(_S341.measured_0)
            {
                low_4 = strokeParameter_0(_S343, h1_3, h2_3, _S353, total_3);
            }
            else
            {
                low_4 = 0.0f;
            }
            var high_5 : f32;
            if(_S341.measured_0)
            {
                high_5 = strokeParameter_0(_S343, h1_3, h2_3, _S354, total_3);
            }
            else
            {
                high_5 = 1.0f;
            }
            var lowAlong_0 : f32 = prefix_1 + _S353 - _S352;
            var highAlong_0 : f32 = prefix_1 + _S354 - _S352;
            var _S355 : bool = gooStrokeDashOn_0(_S341, lowAlong_0, false);
            var _S356 : bool = gooStrokeDashOn_0(_S341, highAlong_0, true);
            if(_S353 > 0.0f)
            {
                startCap_0 = true;
            }
            else
            {
                if(_S338 == _S347)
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
                if(_S341.measured_0)
                {
                    startCap_0 = (_S341.trimStart_0) == prefix_1;
                }
                else
                {
                    startCap_0 = false;
                }
                if(startCap_0)
                {
                    if(active_0)
                    {
                        startCap_0 = _S338 == _S347;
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
                if(_S355)
                {
                    var _S357 : bool = gooStrokeDashOn_0(_S341, lowAlong_0, true);
                    startCap_0 = !_S357;
                }
                else
                {
                    startCap_0 = false;
                }
            }
            var endCap_0 : bool;
            if(_S354 < total_3)
            {
                endCap_0 = true;
            }
            else
            {
                if(_S338 == _S348)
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
                if(_S341.measured_0)
                {
                    endCap_0 = (_S341.trimEnd_0) == (prefix_1 + total_3);
                }
                else
                {
                    endCap_0 = false;
                }
                if(endCap_0)
                {
                    if(active_0)
                    {
                        endCap_0 = _S338 == _S348;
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
                if(_S356)
                {
                    var _S358 : bool = gooStrokeDashOn_0(_S341, highAlong_0, false);
                    endCap_0 = !_S358;
                }
                else
                {
                    endCap_0 = false;
                }
            }
            var closing_0 : bool = _S338 == _S348;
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
                if(!_S341.measured_0)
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
                    active_0 = !((_S341.trimEnd_0) <= (prefix_1 + total_3));
                }
            }
            else
            {
                active_0 = false;
            }
            if(active_0)
            {
                active_0 = _S356;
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
                var _S359 : bool = gooStrokeDashOn_0(_S341, contourStart_0, false);
                hasJoin_1 = _S359;
            }
            else
            {
                hasJoin_1 = false;
            }
            (*_S342).first_9 = _S347;
            (*_S342).last_1 = _S348;
            (*_S342).prefix_0 = prefix_1;
            (*_S342).total_2 = total_3;
            (*_S342).dashStart_0 = _S352;
            (*_S342).lowDistance_1 = _S353;
            (*_S342).highDistance_1 = _S354;
            (*_S342).h1_2 = h1_3;
            (*_S342).h2_2 = h2_3;
            (*_S342).low_3 = low_4;
            (*_S342).high_4 = high_5;
            if(startCap_0)
            {
                active_0 = _S355;
            }
            else
            {
                active_0 = false;
            }
            (*_S342).hasStartCap_0 = active_0;
            if(endCap_0)
            {
                active_0 = _S356;
            }
            else
            {
                active_0 = false;
            }
            (*_S342).hasEndCap_0 = active_0;
            (*_S342).hasJoin_0 = hasJoin_1;
            if((*_S342).hasStartCap_0)
            {
                (*_S342).startCapOffset_0 = strokePoint_0(_S343, h1_3, h2_3, low_4);
                (*_S342).startCapOutward_0 = (vec2<f32>(0) - strokeTangent_0(_S343, h1_3, h2_3, low_4));
            }
            if((*_S342).hasEndCap_0)
            {
                (*_S342).endCapOffset_0 = strokePoint_0(_S343, h1_3, h2_3, high_5);
                (*_S342).endCapOutward_0 = strokeTangent_0(_S343, h1_3, h2_3, high_5);
            }
            if(hasJoin_1)
            {
                var nextIndex_0 : u32;
                if(closing_0)
                {
                    nextIndex_0 = _S347;
                }
                else
                {
                    nextIndex_0 = _S338 + u32(1);
                }
                var _S360 : GooQuadraticCurve_0 = gooCurveAt_0(_S337, nextIndex_0);
                (*_S342).joinBefore_0 = strokeTangent_0(_S343, h1_3, h2_3, 1.0f);
                (*_S342).joinAfter_0 = strokeTangent_0(_S343, gooStrokeHost_0(_S360.control_0 - _S360.start_0, _S341), gooStrokeHost_0(_S360.finish_0 - _S360.start_0, _S341), 0.0f);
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

fn gooStrokeDash_1( _S361 : GooStrokeState_0,  _S362 : f32,  _S363 : bool,  _S364 : ptr<function, f32>,  _S365 : ptr<function, f32>,  _S366 : ptr<function, bool>,  _S367 : ptr<function, bool>) -> bool
{
    (*_S364) = 0.0f;
    (*_S365) = 0.0f;
    (*_S366) = false;
    (*_S367) = false;
    var matched_1 : bool;
    if((_S361.dashCount_0) != u32(0))
    {
        matched_1 = (_S361.dashTotal_0) > 0.0f;
    }
    else
    {
        matched_1 = false;
    }
    var on_2 : bool;
    if(matched_1)
    {
        var phase_3 : f32 = _S362 + _S361.dashOffset_0;
        var phase_4 : f32 = phase_3 - floor(phase_3 / _S361.dashTotal_0) * _S361.dashTotal_0;
        if(_S363)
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
            phase_5 = _S361.dashTotal_0;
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
            var _S368 : bool;
            if(index_13 < (_S361.dashCount_0))
            {
                _S368 = !matched_1;
            }
            else
            {
                _S368 = false;
            }
            if(_S368)
            {
            }
            else
            {
                break;
            }
            var end_1 : f32 = cursor_1 + gooStrokeFloat_0(_S361.dashes_0 + index_13);
            var _S369 : bool;
            if(_S363)
            {
                if(phase_5 > cursor_1)
                {
                    _S369 = phase_5 <= end_1;
                }
                else
                {
                    _S369 = false;
                }
            }
            else
            {
                if(phase_5 >= cursor_1)
                {
                    _S369 = phase_5 < end_1;
                }
                else
                {
                    _S369 = false;
                }
            }
            if(_S369)
            {
                (*_S364) = phase_5 - cursor_1;
                (*_S365) = end_1 - phase_5;
                var on_3 : bool = ((index_13 & (u32(1)))) == u32(0);
                if(!on_3)
                {
                    var _S370 : u32 = (index_13 + _S361.dashCount_0 - u32(1)) % _S361.dashCount_0;
                    (*_S366) = (gooStrokeFloat_0(_S361.dashes_0 + _S370)) == 0.0f;
                    var _S371 : u32 = (index_13 + u32(1)) % _S361.dashCount_0;
                    (*_S367) = (gooStrokeFloat_0(_S361.dashes_0 + _S371)) == 0.0f;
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

fn gooStrokeSampleHit_0( _S372 : GooStrokeCurveSetup_0,  _S373 : vec2<f32>,  _S374 : GooStrokeState_0) -> bool
{
    var _S375 : bool;
    var _S376 : GooStrokeCandidates_0 = strokeParameters_0(_S373, _S372.h1_2, _S372.h2_2, _S372.low_3, _S372.high_4);
    var hit_5 : bool = false;
    var slot_8 : u32 = u32(0);
    for(;;)
    {
        if(slot_8 < (_S376.count_2))
        {
            _S375 = !hit_5;
        }
        else
        {
            _S375 = false;
        }
        if(_S375)
        {
        }
        else
        {
            break;
        }
        var t_9 : f32 = gooStrokeCandidateGet_0(_S376, slot_8);
        var _S377 : vec2<f32> = vec2<f32>(0.0f);
        var position_0 : vec2<f32> = _S373 + strokePoint_0(_S377, _S372.h1_2, _S372.h2_2, t_9);
        var normalHit_0 : bool;
        if((((_S376.normalMask_0) & (((u32(1) << (slot_8)))))) != u32(0))
        {
            var _S378 : f32 = _S374.halfWidth_0;
            normalHit_0 = (dot(position_0, position_0)) <= (_S378 * _S378);
        }
        else
        {
            normalHit_0 = false;
        }
        if(!_S374.measured_0)
        {
            hit_5 = normalHit_0;
        }
        else
        {
            var distance_6 : f32 = strokeLength_0(_S377, _S372.h1_2, _S372.h2_2, t_9);
            var along_1 : f32 = _S372.prefix_0 + distance_6 - _S372.dashStart_0;
            var previous_1 : f32 = 0.0f;
            var next_1 : f32 = 0.0f;
            var previousDot_1 : bool = false;
            var nextDot_1 : bool = false;
            var _S379 : bool = gooStrokeDash_1(_S374, along_1, false, &(previous_1), &(next_1), &(previousDot_1), &(nextDot_1));
            var _S380 : bool;
            if(_S379)
            {
                _S380 = normalHit_0;
            }
            else
            {
                _S380 = false;
            }
            var hit_6 : bool;
            if(_S380)
            {
                hit_6 = true;
            }
            else
            {
                var _S381 : bool = !_S379;
                var _S382 : bool;
                if(_S381)
                {
                    _S382 = (_S374.cap_0) != u32(0);
                }
                else
                {
                    _S382 = false;
                }
                var _S383 : bool;
                if(_S382)
                {
                    _S383 = true;
                }
                else
                {
                    _S383 = (_S374.cap_0) == u32(2);
                }
                if(_S383)
                {
                    var endDistance_0 : f32 = distance_6 - previous_1;
                    var startDistance_0 : f32 = distance_6 + next_1;
                    var _S384 : bool;
                    if(endDistance_0 > 0.0f)
                    {
                        _S384 = true;
                    }
                    else
                    {
                        _S384 = (_S372.index_10) == (_S372.first_9);
                    }
                    var _S385 : bool;
                    if(_S384)
                    {
                        _S385 = gooStrokeDashCap_0(_S373, _S372.h1_2, _S372.h2_2, endDistance_0, _S372.total_2, _S379, previousDot_1, _S372.lowDistance_1, _S372.highDistance_1, _S374);
                    }
                    else
                    {
                        _S385 = false;
                    }
                    if(_S385)
                    {
                        hit_6 = true;
                    }
                    else
                    {
                        var _S386 : bool;
                        if(startDistance_0 < (_S372.total_2))
                        {
                            _S386 = true;
                        }
                        else
                        {
                            _S386 = (_S372.index_10) == (_S372.last_1);
                        }
                        var _S387 : bool;
                        if(_S386)
                        {
                            _S387 = gooStrokeDashCap_0(_S373, _S372.h1_2, _S372.h2_2, startDistance_0, _S372.total_2, _S381, nextDot_1, _S372.lowDistance_1, _S372.highDistance_1, _S374);
                        }
                        else
                        {
                            _S387 = false;
                        }
                        if(_S387)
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
        if(_S372.hasStartCap_0)
        {
            _S375 = gooStrokeCap_0(_S373 + _S372.startCapOffset_0, _S372.startCapOutward_0, _S374);
        }
        else
        {
            _S375 = false;
        }
        if(_S375)
        {
            hit_5 = true;
        }
        else
        {
            if(_S372.hasEndCap_0)
            {
                _S375 = gooStrokeCap_0(_S373 + _S372.endCapOffset_0, _S372.endCapOutward_0, _S374);
            }
            else
            {
                _S375 = false;
            }
            if(_S375)
            {
                hit_5 = true;
            }
            else
            {
                if(_S372.hasJoin_0)
                {
                    hit_5 = gooStrokeJoin_0(_S373 + _S372.h2_2, _S372.joinBefore_0, _S372.joinAfter_0, _S374);
                }
            }
        }
    }
    return hit_5;
}

fn gooEvaluatePathStroke_0( _S388 : u32,  _S389 : u32,  _S390 : u32,  _S391 : vec2<f32>,  _S392 : vec2<f32>,  _S393 : vec2<f32>,  _S394 : vec2<f32>) -> f32
{
    var _S395 : bool;
    if(gooValidPathHeader_0(_S388, _S390))
    {
        _S395 = _S389 != u32(0);
    }
    else
    {
        _S395 = false;
    }
    var coverage_2 : u32;
    if(_S395)
    {
        var ctx_2 : GooPathContext_0;
        ctx_2.baseWord_0 = _S388;
        ctx_2.fillRule_0 = _S390;
        ctx_2.origin_0 = vec2<f32>(0.0f);
        ctx_2.extent_0 = vec2<f32>(gooPathFloat_0(_S388, u32(10)), gooPathFloat_0(_S388, u32(11))) - vec2<f32>(gooPathFloat_0(_S388, u32(8)), gooPathFloat_0(_S388, u32(9)));
        var style_0 : u32 = _S389 - u32(1);
        var request_0 : u32 = strokeDataBuffer_0[style_0];
        var state_4 : GooStrokeState_0;
        state_4.matrix_0 = vec4<f32>(gooStrokeFloat_0(request_0 + u32(4)), gooStrokeFloat_0(request_0 + u32(5)), gooStrokeFloat_0(request_0 + u32(6)), gooStrokeFloat_0(request_0 + u32(7)));
        state_4.metrics_0 = strokeDataBuffer_0[request_0 + u32(2)];
        state_4.localMetrics_0 = u32(0);
        state_4.metricScale_0 = gooStrokeFloat_0(request_0 + u32(3));
        state_4.dashes_0 = strokeDataBuffer_0[style_0 + u32(1)];
        var _S396 : u32 = strokeDataBuffer_0[style_0 + u32(2)];
        state_4.dashCount_0 = _S396;
        state_4.cap_0 = strokeDataBuffer_0[style_0 + u32(3)];
        state_4.halfWidth_0 = gooStrokeFloat_0(style_0 + u32(4)) * 0.5f;
        state_4.miterLimit_0 = gooStrokeFloat_0(style_0 + u32(5));
        state_4.trimStart_0 = gooStrokeFloat_0(style_0 + u32(6));
        state_4.trimEnd_0 = gooStrokeFloat_0(style_0 + u32(7));
        if(_S396 != u32(0))
        {
            _S395 = true;
        }
        else
        {
            _S395 = (state_4.trimStart_0) != 0.0f;
        }
        if(_S395)
        {
            _S395 = true;
        }
        else
        {
            _S395 = (state_4.trimEnd_0) != 1.0f;
        }
        state_4.measured_0 = _S395;
        var _S397 : u32 = gooPathCurveCount_0(_S388);
        if(_S395)
        {
            if((state_4.metricScale_0) > 0.0f)
            {
                var _S398 : u32 = gooPathWord_0(_S388, u32(7));
                state_4.localMetrics_0 = _S398 + u32(1);
                state_4.metricScale_0 = state_4.metricScale_0 * gooPathFloat_0(_S388, _S398);
            }
            var _S399 : f32 = gooStrokePrefix_0(_S388, state_4, _S397);
            state_4.trimStart_0 = state_4.trimStart_0 * _S399;
            state_4.trimEnd_0 = state_4.trimEnd_0 * _S399;
        }
        else
        {
            state_4.trimEnd_0 = 0.0f;
            state_4.trimStart_0 = 0.0f;
        }
        state_4.dashOffset_0 = gooStrokeFloat_0(style_0 + u32(8));
        state_4.dashTotal_0 = gooStrokeFloat_0(style_0 + u32(9));
        state_4.join_0 = strokeDataBuffer_0[style_0 + u32(10)];
        var _S400 : f32 = _S391.y;
        var _S401 : f32 = abs(_S394.y);
        var _S402 : f32 = _S400 - _S401;
        var _S403 : u32 = gooBandIndexAt_0(ctx_2, _S402, false, 0.0f);
        var _S404 : f32 = _S400 + _S401;
        var _S405 : u32 = gooBandIndexAt_0(ctx_2, _S404, false, 0.0f);
        var bandIndex_0 : u32 = _S403;
        var coverage_3 : u32 = u32(0);
        for(;;)
        {
            if(bandIndex_0 <= _S405)
            {
                _S395 = coverage_3 != u32(255);
            }
            else
            {
                _S395 = false;
            }
            if(_S395)
            {
            }
            else
            {
                break;
            }
            var _S406 : GooAnalyticBand_0 = gooReadBand_0(ctx_2, gooPathBandBase_0(_S388, false) + bandIndex_0 * u32(8));
            var _S407 : bool;
            if((_S406.maximum_0) < _S402)
            {
                _S407 = true;
            }
            else
            {
                _S407 = (_S406.minimum_0) > _S404;
            }
            if(!_S407)
            {
                var candidate_0 : u32 = u32(0);
                var coverage_4 : u32 = coverage_3;
                for(;;)
                {
                    var _S408 : bool;
                    if(candidate_0 < (_S406.forwardCount_0))
                    {
                        _S408 = coverage_4 != u32(255);
                    }
                    else
                    {
                        _S408 = false;
                    }
                    if(_S408)
                    {
                    }
                    else
                    {
                        break;
                    }
                    var _S409 : u32 = gooPathWord_0(_S388, gooPathIndexBase_0(_S388, false) + _S406.forwardStart_0 + candidate_0);
                    if(_S409 < _S397)
                    {
                        var _S410 : GooQuadraticCurve_0 = gooCurveAt_0(ctx_2, _S409);
                        var duplicateBand_0 : bool;
                        if(bandIndex_0 > _S403)
                        {
                            duplicateBand_0 = (gooStrokeMinimumY_0(_S410)) <= (gooReadBand_0(ctx_2, gooPathBandBase_0(_S388, false) + (bandIndex_0 - u32(1)) * u32(8)).maximum_0);
                        }
                        else
                        {
                            duplicateBand_0 = false;
                        }
                        if(!duplicateBand_0)
                        {
                            var _S411 : f32 = _S410.start_0.x;
                            var _S412 : f32 = _S410.control_0.x;
                            var _S413 : f32 = _S410.finish_0.x;
                            var _S414 : f32 = max(max(_S411, _S412), _S413);
                            var _S415 : f32 = _S391.x;
                            var _S416 : f32 = abs(_S394.x);
                            var _S417 : bool;
                            if(_S415 < (min(min(_S411, _S412), _S413) - _S416))
                            {
                                _S417 = true;
                            }
                            else
                            {
                                _S417 = _S415 > (_S414 + _S416);
                            }
                            if(!_S417)
                            {
                                var setup_0 : GooStrokeCurveSetup_0;
                                var _S418 : bool = gooPrepareStrokeCurve_0(ctx_2, _S409, _S397, _S410, state_4, &(setup_0));
                                if(_S418)
                                {
                                    var sample_1 : u32 = u32(0);
                                    coverage_2 = coverage_4;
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
                                        if(((coverage_2 & (bit_0))) == u32(0))
                                        {
                                            var _S419 : f32 = gooStrokeSampleOffsets_0[sample_1].x;
                                            var _S420 : f32 = gooStrokeSampleOffsets_0[sample_1].y;
                                            var _S421 : bool = gooStrokeSampleHit_0(setup_0, gooStrokeHost_0(vec2<f32>(_S411 - (_S415 + _S392.x * _S419 + _S393.x * _S420), _S410.start_0.y - (_S400 + _S392.y * _S419 + _S393.y * _S420)), state_4), state_4);
                                            var coverage_5 : u32;
                                            if(_S421)
                                            {
                                                coverage_5 = (coverage_2 | (bit_0));
                                            }
                                            else
                                            {
                                                coverage_5 = coverage_2;
                                            }
                                            coverage_2 = coverage_5;
                                        }
                                        sample_1 = sample_1 + u32(1);
                                    }
                                }
                                else
                                {
                                    coverage_2 = coverage_4;
                                }
                            }
                            else
                            {
                                coverage_2 = coverage_4;
                            }
                        }
                        else
                        {
                            coverage_2 = coverage_4;
                        }
                    }
                    else
                    {
                        coverage_2 = coverage_4;
                    }
                    candidate_0 = candidate_0 + u32(1);
                    coverage_4 = coverage_2;
                }
                coverage_2 = coverage_4;
            }
            else
            {
                coverage_2 = coverage_3;
            }
            bandIndex_0 = bandIndex_0 + u32(1);
            coverage_3 = coverage_2;
        }
        coverage_2 = coverage_3;
    }
    else
    {
        coverage_2 = u32(0);
    }
    var bits_0 : u32 = coverage_2 - ((((coverage_2 >> (u32(1)))) & (u32(85))));
    var bits_1 : u32 = ((bits_0 & (u32(51)))) + ((((bits_0 >> (u32(2)))) & (u32(51))));
    return f32(((bits_1 + ((bits_1 >> (u32(4))))) & (u32(15)))) * 0.125f;
}

@fragment
fn main( _S422 : pixelInput_0, @builtin(position) position_1 : vec4<f32>) -> PathBandFragmentOutput_0
{
    var output_0 : PathBandFragmentOutput_0;
    var rec_0 : GooPrimitiveRecord_std430_0 = gooPrimitiveBuffer_0[_S422.primitiveRecordOrdinal_0];
    pathPosition_0 = _S422.pathPosition_1;
    gooFragmentPosition_0 = position_1;
    gooClipDrawOrdinal_0 = _S422.clipDrawOrdinal_0;
    var stepX_0 : vec2<f32> = dpdx(_S422.pathPosition_1);
    var stepY_0 : vec2<f32> = dpdy(_S422.pathPosition_1);
    var _S423 : u32 = rec_0.packedColors_0.z;
    var alpha_0 : f32;
    if(_S423 == u32(0))
    {
        alpha_0 = gooEvaluatePathCoverage_0(rec_0.packedColors_0.x, rec_0.packedColors_0.y, pathPosition_0, rec_0.radii_0.xy, false);
    }
    else
    {
        var _S424 : f32 = gooEvaluatePathStroke_0(rec_0.packedColors_0.x, _S423, rec_0.packedColors_0.y, pathPosition_0, stepX_0, stepY_0, abs(rec_0.radii_0.zw));
        alpha_0 = _S424;
    }
    var _S425 : vec4<f32> = rec_0.params_0 * vec4<f32>(alpha_0) * vec4<f32>(gooClipCoverage_0());
    outColor_0 = _S425;
    output_0.color_0 = _S425;
    return output_0;
}

