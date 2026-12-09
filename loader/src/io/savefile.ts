// Save a case file: in place through a file handle where the browser has one (Chrome, Edge), otherwise as a download.
type FsHandle = {
  createWritable(): Promise<{ write(b: BufferSource | Blob): Promise<void>; close(): Promise<void> }>;
  name: string;
};
type PickerWindow = {
  showSaveFilePicker?: (o: unknown) => Promise<FsHandle>;
  showOpenFilePicker?: (o: unknown) => Promise<(FsHandle & { getFile(): Promise<File> })[]>;
};
const W = () => window as unknown as PickerWindow;
export const canSaveInPlace = () => typeof window !== 'undefined' && typeof W().showSaveFilePicker === 'function';

export interface Saver {
  /** write the bytes; returns how: 'in place' (same file as before) or 'download' */
  save(bytes: Uint8Array, name: string): Promise<'in place' | 'download'>;
  handle: FsHandle | null;
}
export function createSaver(): Saver {
  const s: Saver = {
    handle: null,
    async save(bytes, name) {
      if (canSaveInPlace()) {
        try {
          if (!s.handle)
            s.handle = await W().showSaveFilePicker!({
              suggestedName: name,
              types: [
                {
                  description: 'Case file',
                  accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'] },
                },
              ],
            });
          const w = await s.handle.createWritable();
          await w.write(bytes as BufferSource);
          await w.close();
          return 'in place';
        } catch (e) {
          if ((e as Error).name === 'AbortError') throw e; // the person closed the dialog
          s.handle = null; // handle gone or refused: fall through to a download
        }
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([bytes as BufferSource], { type: 'application/octet-stream' }));
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      return 'download';
    },
  };
  return s;
}
