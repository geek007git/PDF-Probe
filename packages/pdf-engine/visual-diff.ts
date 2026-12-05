export function changedPixels(original: Uint8ClampedArray, revised: Uint8ClampedArray) {
  if (original.length !== revised.length || original.length % 4) throw new Error('Pixel grids do not match.')
  let changed = 0
  for (let index = 0; index < original.length; index += 4) {
    if (original[index] !== revised[index] || original[index + 1] !== revised[index + 1] ||
      original[index + 2] !== revised[index + 2] || original[index + 3] !== revised[index + 3]) changed++
  }
  return changed
}
