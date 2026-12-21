import { callNative, callNativeSync } from './bridge.ts';

/**
 * The expo-file-system calls the app uses, in the same shape, so a call site only changes its
 * import. The real work is java.io.File in Kotlin (`platform/filesystem/FileSystem.kt`), declared
 * to JS in `platform/filesystem/FileSystemModulePart.kt`.
 *
 * A `uri` stays a `file://` string like expo's, and is turned into a plain path just before a
 * native call. Nothing here invents an answer: when the native side is missing, an operation
 * fails with a plain error instead of pretending it worked.
 */

const UNAVAILABLE = "Files aren't available in this build.";

export type FileCreateOptions = { overwrite?: boolean; intermediates?: boolean; idempotent?: boolean };
export type DirectoryCreateOptions = { intermediates?: boolean; overwrite?: boolean; idempotent?: boolean };
export type DownloadOptions = { idempotent?: boolean };
export type FileWriteOptions = { encoding?: 'utf8' };

type Part = string | File | Directory;

/** Joins URI parts the way expo's constructors did: the first part, then each next one with one slash. */
function joinUri(parts: Part[]): string {
  const raw = parts.map((p) => (typeof p === 'string' ? p : p.uri)).filter((p) => p.length > 0);
  if (raw.length === 0) return '';
  let out = raw[0];
  for (let i = 1; i < raw.length; i++) {
    out = `${out.replace(/\/+$/, '')}/${raw[i].replace(/^\/+/, '')}`;
  }
  return out;
}

/** The plain path the Kotlin side takes, or a plain error for a location it cannot touch. */
function localPath(uri: string): string {
  const path = decodeURI(uri.replace(/^file:\/\//, ''));
  if (!path) throw new Error(UNAVAILABLE);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(path)) {
    throw new Error('Maglev can only use files in its own folders, not that location.');
  }
  return path;
}

/**
 * A path or a content:// address. Reading a file another app handed over (a picked bookmarks
 * file, for example) goes through Android's content resolver, so those addresses are kept whole;
 * writing still only happens in the app's own folders or a folder the user picked.
 */
function nativePath(uri: string): string {
  if (/^content:\/\//i.test(uri)) return uri;
  return localPath(uri);
}

function fileUri(path: string): string {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(path)) return path;
  return `file://${path.startsWith('/') ? '' : '/'}${path}`;
}

function baseName(uri: string): string {
  const path = uri.replace(/\/+$/, '');
  return decodeURI(path.slice(path.lastIndexOf('/') + 1));
}

/**
 * A file on the filesystem. It may not exist yet: the constructor only builds the path, as
 * expo's did.
 */
export class File {
  readonly uri: string;
  /** Set by Directory.createFile on a picked folder: the write goes through the folder's tree. */
  private tree?: { dir: string; name: string; mime: string };

  constructor(...parts: Part[]) {
    this.uri = joinUri(parts);
  }

  /** @internal Called by Directory.createFile, which knows the tree and the document name. */
  madeIn(dir: string, name: string, mime: string): this {
    this.tree = { dir, name, mime };
    return this;
  }

  get name(): string {
    return baseName(this.uri);
  }

  /** Bytes, from the file or the content provider; -1 when unknown. */
  get size(): number {
    if (!this.uri) return -1;
    const size = callNativeSync<number>('fileSystemSize', nativePath(this.uri));
    return typeof size === 'number' ? size : -1;
  }

  get extension(): string {
    const name = this.name;
    const dot = name.lastIndexOf('.');
    return dot > 0 ? name.slice(dot) : '';
  }

  get exists(): boolean {
    if (!this.uri) return false;
    return callNativeSync<boolean>('fileSystemExists', localPath(this.uri)) === true;
  }

  create(options: FileCreateOptions = {}): void {
    const path = localPath(this.uri);
    if (options.idempotent && callNativeSync<boolean>('fileSystemExists', path) === true) return;
    const done = callNativeSync<boolean>('fileSystemCreate', path, options.overwrite === true, options.intermediates === true);
    if (done !== true) throw new Error(`Couldn't make ${this.name}.`);
  }

  delete(): void {
    if (!this.uri) return;
    callNativeSync<boolean>('fileSystemDelete', localPath(this.uri));
  }

  text(): Promise<string> {
    const pending = callNative<string>('fileSystemReadText', nativePath(this.uri));
    if (!pending) throw new Error(UNAVAILABLE);
    return pending;
  }

  write(content: string | Uint8Array | ArrayBuffer, _options?: FileWriteOptions): Promise<void> {
    if (this.tree && typeof content === 'string') {
      const pending = callNative<string>('fileSystemWriteTextToTree', this.tree.dir, this.tree.name, this.tree.mime, content);
      if (!pending) throw new Error(UNAVAILABLE);
      return pending.then(() => undefined);
    }
    const path = localPath(this.uri);
    if (typeof content === 'string') {
      const pending = callNative<void>('fileSystemWriteText', path, content);
      if (!pending) throw new Error(UNAVAILABLE);
      return pending;
    }
    const bytes = content instanceof Uint8Array ? content : new Uint8Array(content);
    const pending = callNative<void>('fileSystemWriteBytes', path, Array.from(bytes));
    if (!pending) throw new Error(UNAVAILABLE);
    return pending;
  }

  /**
   * Downloads [url] into [destination]. A folder destination lets Kotlin name the file from the
   * link. Resolves to the file that was written.
   */
  static downloadFileAsync(url: string, destination: Directory | File, options: DownloadOptions = {}): Promise<File> {
    const targetPath = localPath(destination.uri);
    const pending = callNative<{ uri?: string }>('fileSystemDownload', url, targetPath, options.idempotent === true);
    if (!pending) throw new Error(UNAVAILABLE);
    return pending.then((result) => {
      const written = typeof result?.uri === 'string' && result.uri.length > 0 ? result.uri : targetPath;
      return new File(fileUri(written));
    });
  }
}

/** A folder on the filesystem. It may not exist yet. */
export class Directory {
  readonly uri: string;

  constructor(...parts: Part[]) {
    this.uri = joinUri(parts);
  }

  get name(): string {
    return baseName(this.uri);
  }

  get exists(): boolean {
    if (!this.uri) return false;
    return callNativeSync<boolean>('fileSystemExists', localPath(this.uri)) === true;
  }

  create(options: DirectoryCreateOptions = {}): void {
    const path = localPath(this.uri);
    if (options.idempotent && callNativeSync<boolean>('fileSystemExists', path) === true) return;
    const done = callNativeSync<boolean>('fileSystemMkdir', path, options.intermediates === true);
    if (done !== true) throw new Error(`Couldn't make ${this.name}.`);
  }

  createFile(name: string, mimeType: string | null): File {
    const file = new File(this, name);
    // A picked folder is a content:// tree: a new document there needs the provider, not a plain path.
    return /^content:\/\//i.test(this.uri) ? file.madeIn(this.uri, name, mimeType ?? 'application/octet-stream') : file;
  }

  createDirectory(name: string): Directory {
    return new Directory(this, name);
  }

  delete(): void {
    if (!this.uri) return;
    callNativeSync<boolean>('fileSystemDelete', localPath(this.uri));
  }

  /**
   * Opens Android's folder picker (ACTION_OPEN_DOCUMENT_TREE) through the module's existing
   * `pickFolder` call and rejects when the user backs out, as expo's did.
   */
  static pickDirectoryAsync(initialUri?: string): Promise<Directory> {
    const pending = callNative<{ ok?: boolean; cancelled?: boolean; uri?: string }>('pickFolder', initialUri ?? null);
    if (!pending) throw new Error(UNAVAILABLE);
    return pending.then((result) => {
      if (!result || result.cancelled || result.ok === false || !result.uri) throw new Error('No folder was picked.');
      return new Directory(result.uri);
    });
  }
}

// Read once: the app's folders do not change while it runs.
const nativePaths = callNativeSync<{ cache?: string; document?: string }>('fileSystemPaths');

/** The app's cache and document folders, like expo's Paths. */
export class Paths {
  static get cache(): Directory {
    return new Directory(nativePaths?.cache ? fileUri(nativePaths.cache) : '');
  }

  static get document(): Directory {
    return new Directory(nativePaths?.document ? fileUri(nativePaths.document) : '');
  }
}
