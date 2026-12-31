/** An address under which the page can show `bytes`, until it is given to `dropUrl`. */
export function makeUrl(bytes: ArrayBuffer, type: string): string {
  return URL.createObjectURL(new Blob([bytes], { type }));
}

export function dropUrl(url: string): void {
  URL.revokeObjectURL(url);
}
