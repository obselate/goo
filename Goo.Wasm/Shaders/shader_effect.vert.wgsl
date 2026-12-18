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

@binding(0) @group(3) var<storage, read> gooPrimitiveBuffer_0 : array<GooPrimitiveRecord_std430_0>;

var<private> positions_0 : array<vec2<f32>, i32(4)> = array<vec2<f32>, i32(4)>( vec2<f32>(0.0f, 0.0f), vec2<f32>(1.0f, 0.0f), vec2<f32>(0.0f, 1.0f), vec2<f32>(1.0f, 1.0f) );
struct ShaderEffectVertexOutput_0
{
    @builtin(position) position_0 : vec4<f32>,
    @location(0) uv_0 : vec2<f32>,
    @interpolate(flat) @location(1) rect_1 : vec4<f32>,
    @interpolate(flat) @location(2) params_1 : vec4<f32>,
    @interpolate(flat) @location(3) state_0 : vec4<f32>,
};

@vertex
fn main(@builtin(vertex_index) vertexIndex_0 : u32, @builtin(instance_index) instanceIndex_0 : u32) -> ShaderEffectVertexOutput_0
{
    var primitive_0 : GooPrimitiveRecord_std430_0 = gooPrimitiveBuffer_0[((vertexIndex_0 >> (u32(2)))) + instanceIndex_0];
    var _S1 : vec2<f32> = primitive_0.rect_0.zw;
    var uvPadding_0 : vec2<f32> = vec2<f32>(primitive_0.transform1_0.w) / max(_S1, vec2<f32>(0.00009999999747379f));
    var expandedUv_0 : vec2<f32> = positions_0[(vertexIndex_0 & (u32(3)))] * (vec2<f32>(1.0f) + uvPadding_0 * vec2<f32>(2.0f)) - uvPadding_0;
    var homogeneous_0 : vec3<f32> = vec3<f32>(primitive_0.rect_0.xy + expandedUv_0 * _S1, 1.0f);
    var _S2 : f32 = dot(primitive_0.transform1_0.xyz, homogeneous_0);
    var position_1 : vec2<f32> = vec2<f32>(dot(primitive_0.transform0_0.xyz, homogeneous_0), _S2);
    position_1[i32(1)] = - _S2;
    var output_0 : ShaderEffectVertexOutput_0;
    output_0.position_0 = vec4<f32>(position_1, 0.0f, 1.0f);
    output_0.uv_0 = primitive_0.stopPositions_0.yz + expandedUv_0 * vec2<f32>(primitive_0.stopPositions_0.w, primitive_0.radii_0.y);
    output_0.rect_1 = primitive_0.rect_0;
    output_0.params_1 = primitive_0.params_0;
    output_0.state_0 = vec4<f32>(primitive_0.stopPositions_0.x, primitive_0.radii_0.x, (bitcast<f32>((primitive_0.packedColorsExtra_0.w))), 0.0f);
    return output_0;
}

