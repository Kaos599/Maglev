import { callNative } from './bridge.ts';

/**
 * The document picker, in the shape expo-document-picker exposed, so call sites only change their import.
 * On Android the system picker is opened by platform/docpicker/DocumentPicker in Kotlin; on web it falls
 * back to a file input.
 */

export interface DocumentPickerAsset {
  uri: string;
  name: string;
  size?: number | null;
  mimeType?: string | null;
}

export interface DocumentPickerResult {
  canceled: boolean;
  assets: DocumentPickerAsset[] | null;
}

export interface DocumentPickerOptions {
  /** A MIME type or a list of them. Anything is allowed when it is left out. */
  type?: string | string[];
  multiple?: boolean;
  copyToCacheDirectory?: boolean;
}

/** The MIME list Android expects, with the "any file" default expo used. */
function typeList(type: string | string[] | undefined): string[] {
  const list = Array.isArray(type) ? type : type ? [type] : [];
  return list.length ? list : ['*/*'];
}

export async function getDocumentAsync(options: DocumentPickerOptions = {}): Promise<DocumentPickerResult> {
  const pending = callNative<DocumentPickerResult>(
    'documentPickerPick',
    typeList(options.type),
    options.multiple ?? false,
    options.copyToCacheDirectory ?? true,
  );
  // A rejection is a real failure (no screen, the picker would not open): the caller's catch shows it.
  if (pending) return pending;
  return pickOnWeb(options);
}

/** The browser's file input, for the web build where there is no Kotlin module. */
function pickOnWeb(options: DocumentPickerOptions): Promise<DocumentPickerResult> {
  if (typeof document === 'undefined') return Promise.resolve({ canceled: true, assets: null });
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = options.multiple ?? false;
    const accept = typeList(options.type)
      .filter((t) => t !== '*/*')
      .join(',');
    if (accept) input.accept = accept;
    input.style.display = 'none';
    document.body.appendChild(input);
    const done = (result: DocumentPickerResult) => {
      input.remove();
      resolve(result);
    };
    input.addEventListener('change', () => {
      const files = Array.from(input.files ?? []);
      if (!files.length) {
        done({ canceled: true, assets: null });
        return;
      }
      done({
        canceled: false,
        assets: files.map((file) => ({
          uri: URL.createObjectURL(file),
          name: file.name,
          size: file.size,
          mimeType: file.type || null,
        })),
      });
    });
    input.addEventListener('cancel', () => done({ canceled: true, assets: null }));
    input.click();
  });
}
