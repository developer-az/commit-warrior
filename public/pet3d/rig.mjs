// The one skeleton every pet shares: [bone, parent]. A pet model must contain
// nodes with these names and identity rest rotations; proportions are free.
// Order matters: parents come before children.
export const BONES = [
  ["hips", null],
  ["spine", "hips"],
  ["chest", "spine"],
  ["neck", "chest"],
  ["head", "neck"],
  ["earL", "head"],
  ["earR", "head"],
  ["frontUpperL", "chest"],
  ["frontLowerL", "frontUpperL"],
  ["frontPawL", "frontLowerL"],
  ["frontUpperR", "chest"],
  ["frontLowerR", "frontUpperR"],
  ["frontPawR", "frontLowerR"],
  ["hindUpperL", "hips"],
  ["hindLowerL", "hindUpperL"],
  ["hindPawL", "hindLowerL"],
  ["hindUpperR", "hips"],
  ["hindLowerR", "hindUpperR"],
  ["hindPawR", "hindLowerR"],
  ["tail1", "hips"],
  ["tail2", "tail1"],
  ["tail3", "tail2"],
  ["tail4", "tail3"],
  ["tail5", "tail4"],
  ["tail6", "tail5"],
];
export const LEGS = ["frontL", "frontR", "hindL", "hindR"];
