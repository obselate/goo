#include "batched_scissor.slang"

float2 gooClipScreenPosition()
{
    return gooScissorScreenPosition(gooClipDrawOrdinal, gooFragmentPosition.xy);
}

float gooClipCoverage()
{
    return gooScissorChainCoverage(gooClipDrawOrdinal, gooFragmentPosition.xy);
}
