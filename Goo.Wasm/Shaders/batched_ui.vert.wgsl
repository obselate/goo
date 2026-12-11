@binding(2) @group(2) var<storage, read> gooPrimitiveOrderBuffer_0 : array<u32>;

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

struct GooTransformRecord_std430_0
{
    @align(16) row0_0 : vec4<f32>,
    @align(16) row1_0 : vec4<f32>,
};

@binding(1) @group(2) var<storage, read> gooTransformBuffer_0 : array<GooTransformRecord_std430_0>;

struct BatchedPrimitivePassConstants_std140_0
{
    @align(16) targetTransform_0 : vec4<f32>,
    @align(16) ditherOffset_0 : vec4<f32>,
};

@binding(3) @group(2) var<uniform> gooPassConstants_0 : BatchedPrimitivePassConstants_std140_0;
var<private> positions_0 : array<vec2<f32>, i32(4)> = array<vec2<f32>, i32(4)>( vec2<f32>(0.0f, 0.0f), vec2<f32>(1.0f, 0.0f), vec2<f32>(0.0f, 1.0f), vec2<f32>(1.0f, 1.0f) );
struct BatchedUiVertexOutput_0
{
    @builtin(position) position_0 : vec4<f32>,
    @location(0) uv_0 : vec2<f32>,
    @interpolate(flat) @location(1) scrollDither_0 : vec2<f32>,
    @interpolate(flat) @location(2) scissorChainId_0 : u32,
    @interpolate(flat) @location(3) primitiveRecordOrdinal_0 : u32,
};

@vertex
fn main(@builtin(vertex_index) vertexIndex_0 : u32, @builtin(instance_index) instanceIndex_0 : u32) -> BatchedUiVertexOutput_0
{
    var primitiveSlot_0 : u32 = gooPrimitiveOrderBuffer_0[((vertexIndex_0 >> (u32(2)))) + instanceIndex_0];
    var primitive_0 : GooPrimitiveRecord_std430_0 = gooPrimitiveBuffer_0[primitiveSlot_0];
    var tr_0 : GooTransformRecord_std430_0 = gooTransformBuffer_0[(bitcast<u32>((primitive_0.rect_0.x)))];
    var quadVertex_0 : u32 = (vertexIndex_0 & (u32(3)));
    var header_0 : u32 = (bitcast<u32>((primitive_0.transform1_0.w)));
    var _S1 : bool;
    if(((((header_0 >> (u32(1)))) & (u32(7)))) == u32(2))
    {
        _S1 = (primitive_0.packedColorsExtra_0.w) == u32(0);
    }
    else
    {
        _S1 = false;
    }
    if(_S1)
    {
        _S1 = (primitive_0.params_0.z) > (primitive_0.params_0.x);
    }
    else
    {
        _S1 = false;
    }
    var expandedUv_0 : vec2<f32>;
    if(_S1)
    {
        expandedUv_0 = mix(primitive_0.params_0.xy, primitive_0.params_0.zw, positions_0[quadVertex_0]);
    }
    else
    {
        var uvPadding_0 : vec2<f32> = vec2<f32>(f32((header_0 & (u32(1))))) / max(primitive_0.rect_0.zw, vec2<f32>(0.00009999999747379f));
        expandedUv_0 = positions_0[quadVertex_0] * (vec2<f32>(1.0f) + uvPadding_0 * vec2<f32>(2.0f)) - uvPadding_0;
    }
    var homogeneous_0 : vec3<f32> = vec3<f32>(expandedUv_0 * primitive_0.rect_0.zw, 1.0f);
    var contentH_0 : vec3<f32> = vec3<f32>(vec2<f32>(dot(primitive_0.transform0_0.xyz, homogeneous_0), dot(primitive_0.transform1_0.xyz, homogeneous_0)), 1.0f);
    var _S2 : vec2<f32> = (vec2<f32>(dot(tr_0.row0_0.xyz, contentH_0), dot(tr_0.row1_0.xyz, contentH_0)) - gooPassConstants_0.targetTransform_0.xy) * gooPassConstants_0.targetTransform_0.zw - vec2<f32>(1.0f);
    var position_1 : vec2<f32> = _S2;
    position_1[i32(1)] = - _S2.y;
    var output_0 : BatchedUiVertexOutput_0;
    output_0.position_0 = vec4<f32>(position_1, 0.0f, 1.0f);
    output_0.uv_0 = expandedUv_0;
    output_0.scrollDither_0 = vec2<f32>(tr_0.row0_0.w, tr_0.row1_0.w) + gooPassConstants_0.ditherOffset_0.xy;
    output_0.scissorChainId_0 = (bitcast<u32>((primitive_0.transform0_0.w)));
    output_0.primitiveRecordOrdinal_0 = primitiveSlot_0;
    return output_0;
}

