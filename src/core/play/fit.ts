// The largest integer in [min, max] that fits, or `min` when none does.
// Every size below a fitting one has to fit too.
export function largestFit(min: number, max: number, fits: (size: number) => boolean): number {
  let low = min;
  let high = max;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (fits(middle)) low = middle;
    else high = middle - 1;
  }
  return low;
}
