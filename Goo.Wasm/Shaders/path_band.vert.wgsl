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
var<private> positions_0 : array<vec2<f32>, i32(4)> = array<vec2<f32>, i32(4)>( vec2<f32>(1.0f, 0.0f), vec2<f32>(0.0f, 0.0f), vec2<f32>(1.0f, 1.0f), vec2<f32>(0.0f, 1.0f) );
struct PathBandVertexOutput_0
{
    @builtin(position) position_0 : vec4<f32>,
    @location(0) pathPosition_0 : vec2<f32>,
    @interpolate(flat) @location(2) clipDrawOrdinal_0 : u32,
    @interpolate(flat) @location(3) primitiveRecordOrdinal_0 : u32,
};

@vertex
fn main(@builtin(vertex_index) vertexIndex_0 : u32, @builtin(instance_index) instanceIndex_0 : u32) -> PathBandVertexOutput_0
{
    var primitiveSlot_0 : u32 = gooPrimitiveOrderBuffer_0[((vertexIndex_0 >> (u32(2)))) + instanceIndex_0];
    var rec_0 : GooPrimitiveRecord_std430_0 = gooPrimitiveBuffer_0[primitiveSlot_0];
    var tr_0 : GooTransformRecord_std430_0 = gooTransformBuffer_0[rec_0.packedColors_0.w];
    var minimum_0 : vec2<f32> = rec_0.rect_0.xy;
    var maximum_0 : vec2<f32> = rec_0.rect_0.zw;
    var stroked_0 : bool = (rec_0.packedColors_0.z) != u32(0);
    var origin_0 : vec2<f32>;
    if(stroked_0)
    {
        origin_0 = vec2<f32>(0.0f);
    }
    else
    {
        origin_0 = minimum_0;
    }
    var inflation_0 : vec2<f32> = abs(rec_0.radii_0.zw);
    var path_0 : vec2<f32> = mix(minimum_0 - origin_0 - inflation_0, maximum_0 - origin_0 + inflation_0, positions_0[(vertexIndex_0 & (u32(3)))]);
    var contentPixel_0 : vec2<f32>;
    if(stroked_0)
    {
        var globalPath_0 : vec3<f32> = vec3<f32>(path_0, 1.0f);
        contentPixel_0 = vec2<f32>(dot(rec_0.transform0_0.xyz, globalPath_0), dot(rec_0.transform1_0.xyz, globalPath_0));
    }
    else
    {
        var anchor_0 : vec3<f32> = vec3<f32>(origin_0, 1.0f);
        contentPixel_0 = vec2<f32>(dot(rec_0.transform0_0.xyz, anchor_0), dot(rec_0.transform1_0.xyz, anchor_0)) + vec2<f32>(dot(rec_0.transform0_0.xy, path_0), dot(rec_0.transform1_0.xy, path_0));
    }
    var contentH_0 : vec3<f32> = vec3<f32>(contentPixel_0, 1.0f);
    var _S1 : vec2<f32> = (vec2<f32>(dot(tr_0.row0_0.xyz, contentH_0), dot(tr_0.row1_0.xyz, contentH_0)) - gooPassConstants_0.targetTransform_0.xy) * gooPassConstants_0.targetTransform_0.zw - vec2<f32>(1.0f);
    var clip_0 : vec2<f32> = _S1;
    clip_0[i32(1)] = - _S1.y;
    var output_0 : PathBandVertexOutput_0;
    output_0.position_0 = vec4<f32>(clip_0, 0.0f, 1.0f);
    output_0.pathPosition_0 = path_0;
    output_0.clipDrawOrdinal_0 = (bitcast<u32>((rec_0.transform0_0.w)));
    output_0.primitiveRecordOrdinal_0 = primitiveSlot_0;
    return output_0;
}

