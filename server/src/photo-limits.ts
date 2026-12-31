// What Claude can see of a photo, looked up on 2026-12-31 in
// https://platform.claude.com/docs/en/build-with-claude/vision. An image costs one token per
// square of 28 pixels. The models with the higher resolution take up to 2576 pixels on the
// long side and 4784 tokens, everything above is made smaller before it is read.
export const MAX_EDGE = 2576;
export const MAX_IMAGE_TOKENS = 4784;
const SQUARE = 28;

export const imageTokens = (width: number, height: number) => Math.ceil(width / SQUARE) * Math.ceil(height / SQUARE);

/** The largest size that is read as it is. Never larger than the photo. */
export function readableSize(width: number, height: number): { width: number; height: number } {
  let scale = Math.min(1, MAX_EDGE / Math.max(width, height), Math.sqrt((MAX_IMAGE_TOKENS * SQUARE * SQUARE) / (width * height)));
  const size = () => ({ width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) });
  // Squares at the edge count as whole ones.
  while (imageTokens(size().width, size().height) > MAX_IMAGE_TOKENS) scale *= 0.995;
  return size();
}
