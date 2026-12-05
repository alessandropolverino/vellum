/**
 * Image media files, as written by the app (see src/services/imageMedia.ts): the database
 * holds `media://image/<content hash>.<ext>` and the file sits in `media/images/` next to it.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const IMAGE_REF_PREFIX = 'media://image/';
const IMAGE_NAME = /^[a-f0-9]{32}\.(png|jpg|webp|gif|bmp|avif|svg)$/;

/** First database version that keeps images as media files. */
export const IMAGE_MEDIA_SCHEMA_VERSION = 2;

const EXT_BY_MIME = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/bmp': 'bmp',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
};

export const isImageRef = (url) => typeof url === 'string' && url.startsWith(IMAGE_REF_PREFIX);

function imagePath(ref, dbPath) {
  const name = ref.slice(IMAGE_REF_PREFIX.length);
  return IMAGE_NAME.test(name) ? path.join(path.dirname(dbPath), 'media', 'images', name) : null;
}

/** Writes an inline image to the media folder and returns its reference; other values are kept. */
function storeImage(url, dbPath) {
  if (typeof url !== 'string' || !url.startsWith('data:')) return url;
  const header = /^data:([a-z+/.-]+);base64,/i.exec(url.slice(0, 64));
  const ext = header && EXT_BY_MIME[header[1].toLowerCase()];
  if (!ext) return url;
  const bytes = Buffer.from(url.slice(header[0].length), 'base64');
  const ref = `${IMAGE_REF_PREFIX}${crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 32)}.${ext}`;
  const target = imagePath(ref, dbPath);
  if (!fs.existsSync(target) || fs.statSync(target).size !== bytes.length) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const tmpPath = `${target}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmpPath, bytes);
    fs.renameSync(tmpPath, target);
  }
  return ref;
}

/** Returns a stored image as a data URL, or the value unchanged if it cannot be read. */
export function readImage(url, dbPath) {
  if (!isImageRef(url)) return url;
  const file = imagePath(url, dbPath);
  if (!file || !fs.existsSync(file)) return url;
  const ext = path.extname(file).slice(1);
  const mime = Object.keys(EXT_BY_MIME).find((type) => EXT_BY_MIME[type] === ext);
  return `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
}

/** Every [owner, field] pair of the database that holds a picture. */
function imageFields(db) {
  return [
    ...(db.characters || []).flatMap((c) => [
      [c, 'portraitUrl'],
      [c, 'portraitOriginalUrl'],
    ]),
    ...(db.assets || []).map((a) => [a, 'imageUrl']),
  ].filter(([owner, field]) => typeof owner?.[field] === 'string' && owner[field]);
}

/** Moves inline images of the database to media files, in place. */
export function externalizeImages(db, dbPath) {
  for (const [owner, field] of imageFields(db)) owner[field] = storeImage(owner[field], dbPath);
}

/** A self-contained copy of the database, with the stored images inline again. */
export function inlineImages(db, dbPath) {
  const copy = structuredClone(db);
  for (const [owner, field] of imageFields(copy)) owner[field] = readImage(owner[field], dbPath);
  return copy;
}

/** References whose file is not in the media folder. */
export function missingImages(db, dbPath) {
  const refs = new Set(imageFields(db).map(([owner, field]) => owner[field]).filter(isImageRef));
  return [...refs].filter((ref) => {
    const file = imagePath(ref, dbPath);
    return !file || !fs.existsSync(file);
  });
}
