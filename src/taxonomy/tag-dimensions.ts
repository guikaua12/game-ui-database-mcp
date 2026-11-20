/**
 * Minimal tag-ID -> taxonomy dimension lookup used by `search` to label filter
 * suggestions. Derived from docs/research/taxonomy.json plus the 17 controls/display
 * values in docs/research/01-network-map.md §3.3.
 *
 * Placeholder until the bundled taxonomy (#5) lands: replace the body of
 * `dimensionOfTag` with a lookup into that taxonomy; callers stay unchanged.
 */
const TAGS_BY_DIMENSION: Record<string, number[]> = {
  genre: [1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 26, 27, 30, 31],
  game_aesthetic: [20, 21, 22, 24, 25],
  age_rating: [28, 32, 33, 35, 36, 37, 38, 39, 45],
  camera: [40, 41, 42, 43, 44],
  theme: [50, 54, 56, 57, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 78, 97, 98, 104],
  controls_display: [80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96],
  ui_style: [100, 101, 102, 103, 105, 106, 107, 108, 109],
  ui_elements: [120, 122, 125, 127, 128, 129, 130, 131, 132, 133, 136],
  shape_pattern: [121, 123, 141, 142, 143, 144, 145, 146, 148, 150, 151, 152, 154, 155, 156, 157, 164, 168],
  material_texture: [149, 160, 161, 162, 163, 165, 166, 167, 169, 170, 171, 172, 175, 176],
  video_transition: [220, 221, 223, 224, 225, 226, 230, 233, 235, 239, 240],
  video_animation: [222, 229, 231, 234, 236, 238],
};

const DIMENSION_OF_TAG = new Map<number, string>(
  Object.entries(TAGS_BY_DIMENSION).flatMap(([dimension, ids]) => ids.map((id) => [id, dimension] as const)),
);

export function dimensionOfTag(tagId: number): string | undefined {
  return DIMENSION_OF_TAG.get(tagId);
}
