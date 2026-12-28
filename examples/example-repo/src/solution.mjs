export function clamp(n, low, high) {
  // Bug: the lower bound is ignored.
  return Math.min(n, high);
}
