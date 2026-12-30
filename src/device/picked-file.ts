/** A picked file, read a part at a time. `read` rejects when the browser cannot get at the file, or no longer can. */
export function pickedFile(file: File): { size: number; read(start: number, end: number): Promise<Uint8Array> } {
  return {
    size: file.size,
    read: async (start, end) => new Uint8Array(await file.slice(start, end).arrayBuffer()),
  };
}
