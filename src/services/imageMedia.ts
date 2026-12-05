/**
 * Images live as files next to the database (`media/images/`), which only holds a
 * `media://image/<content hash>.<ext>` reference. Inline data URLs are still understood
 * everywhere: they are what older databases and portable JSON exports contain, and what
 * the app keeps when no media store is reachable (static browser bundle).
 */
import { convertFileSrc, invoke } from '@tauri-apps/api/core';

export const IMAGE_REF_PREFIX = 'media://image/';

const EXT_BY_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/bmp': 'bmp',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
};

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
};

const DATA_URL_HEADER = /^data:([a-z+/.-]+);base64,/i;

export const isImageRef = (url: string | undefined): url is `media://image/${string}` =>
  Boolean(url?.startsWith(IMAGE_REF_PREFIX));

/** True for an inline image that can be moved to a media file. */
export function isStorableImage(url: string | undefined): url is `data:${string}` {
  if (!url?.startsWith('data:')) return false;
  const match = DATA_URL_HEADER.exec(url.slice(0, 64));
  return Boolean(match && EXT_BY_MIME[match[1].toLowerCase()]);
}

const isTauri = () =>
  typeof window !== 'undefined' &&
  Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);

type Store = { kind: 'tauri'; dir: string } | { kind: 'dev' };

let store: Store | null = null;

/** Finds the media store. Must resolve before `imageSrc` is used to render references. */
export async function initImageMedia(): Promise<boolean> {
  if (store) return true;
  try {
    if (isTauri()) {
      store = { kind: 'tauri', dir: await invoke<string>('image_media_dir') };
    } else {
      const res = await fetch('/api/media/image');
      if (res.ok && (await res.json())?.ok) store = { kind: 'dev' };
    }
  } catch (err) {
    console.warn('No image media store available:', err);
  }
  return store !== null;
}

/** URL usable as `<img src>` for a stored image; any other value is returned unchanged. */
export function imageSrc(url: string | undefined): string {
  if (!url) return '';
  if (!isImageRef(url)) return url;
  const name = url.slice(IMAGE_REF_PREFIX.length);
  if (store?.kind === 'tauri') {
    const sep = store.dir.includes('\\') ? '\\' : '/';
    return convertFileSrc(`${store.dir}${sep}${name}`);
  }
  return `/api/media/image/${encodeURIComponent(name)}`;
}

function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

const blobToDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/**
 * Writes an inline image to the media store and returns its reference. The name is a hash
 * of the content, so storing the same picture twice is harmless and files never change.
 * Other values are returned unchanged. Throws if the file cannot be written.
 */
export async function writeImage(url: string): Promise<string> {
  if (!isStorableImage(url) || !(await initImageMedia())) return url;
  const header = DATA_URL_HEADER.exec(url.slice(0, 64))!;
  const bytes = base64ToBytes(url.slice(header[0].length));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hash = Array.from(digest.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
  const name = `${hash}.${EXT_BY_MIME[header[1].toLowerCase()]}`;

  if (store?.kind === 'tauri') {
    // Raw IPC body: as a JSON argument every byte would become an array element.
    await invoke('save_image_media', bytes, { headers: { 'x-filename': name } });
  } else {
    const res = await fetch('/api/media/image', {
      method: 'POST',
      headers: { 'x-filename': name },
      body: bytes,
    });
    if (!res.ok) throw new Error(`Failed to store image (${res.status})`);
  }
  return `${IMAGE_REF_PREFIX}${name}`;
}

/** Like `writeImage`, but keeps the picture inline if it cannot be written, so nothing is lost. */
export async function storeImage(url: string): Promise<string> {
  try {
    return await writeImage(url);
  } catch (err) {
    console.warn('Keeping image inline:', err);
    return url;
  }
}

/**
 * Returns the picture as a data URL, for code that needs its pixels or bytes (canvas, PDF,
 * live session, portable export). Other values are returned unchanged.
 */
export async function loadImageDataUrl(url: string): Promise<string> {
  if (!isImageRef(url)) return url;
  if (!(await initImageMedia())) throw new Error('No image media store available.');
  const name = url.slice(IMAGE_REF_PREFIX.length);
  const type = MIME_BY_EXT[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'image/png';
  let data: ArrayBuffer;
  if (store?.kind === 'tauri') {
    data = await invoke<ArrayBuffer>('read_image_media', { filename: name });
  } else {
    const res = await fetch(imageSrc(url));
    if (!res.ok) throw new Error(`Image '${name}' not found`);
    data = await res.arrayBuffer();
  }
  return blobToDataUrl(new Blob([data], { type }));
}
