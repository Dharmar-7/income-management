// File-type helpers for the Documents vault, shared by the phone app and the
// website. The vault accepts ANY file type; these helpers only decide the MIME
// type to store, the icon to show, whether a file can be previewed in-app, and
// which extension to give it on download/open.

export const GENERIC_MIME = 'application/octet-stream';

const EXT_TO_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif',
  webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', bmp: 'image/bmp', svg: 'image/svg+xml',
  txt: 'text/plain', csv: 'text/csv', md: 'text/markdown', json: 'application/json', xml: 'application/xml',
  html: 'text/html', htm: 'text/html', rtf: 'application/rtf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  zip: 'application/zip', rar: 'application/vnd.rar', '7z': 'application/x-7z-compressed',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg',
  mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska',
  apk: 'application/vnd.android.package-archive', eml: 'message/rfc822',
};

const MIME_TO_EXT: Record<string, string> = Object.fromEntries(
  Object.entries(EXT_TO_MIME).reverse().map(([ext, mime]) => [mime, ext]),
);
MIME_TO_EXT['image/jpeg'] = 'jpg';
MIME_TO_EXT['text/html'] = 'html';
MIME_TO_EXT[GENERIC_MIME] = 'bin';


/**
 * The bare MIME type: lower-case, parameters (";charset=…") and stray
 * whitespace removed. Browsers trim/lower-case types themselves, so every
 * safety check must compare this form — never the raw stored string.
 */
export function bareMime(mime: string | null | undefined): string {
  return (mime ?? '').split(';')[0].trim().toLowerCase();
}

const MIME_SHAPE = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/;
/** True for a well-formed bare type like "image/png" (no spaces, commas, params). */
export function isValidMime(mime: string): boolean {
  return mime.length <= 100 && MIME_SHAPE.test(mime);
}

/** Lower-case extension of a filename, without the dot ('' if none). */
export function fileExtension(name: string | null | undefined): string {
  const m = /\.([a-z0-9]{1,8})$/i.exec(name ?? '');
  return m ? m[1].toLowerCase() : '';
}

/**
 * Best MIME type for a picked file. Browsers/pickers often report '' or
 * octet-stream for less common types, so fall back to the file extension.
 */
export function resolveMimeType(reported: string | null | undefined, fileName?: string | null): string {
  const r = bareMime(reported);
  if (r && r !== GENERIC_MIME && isValidMime(r)) return r;
  return EXT_TO_MIME[fileExtension(fileName)] ?? GENERIC_MIME;
}

/** Extension to use when saving/opening a stored file ('bin' when unknown). */
export function extensionForMime(mime: string): string {
  return MIME_TO_EXT[mime.toLowerCase()] ?? (mime.split('/')[1]?.replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'bin');
}

/**
 * Name to save a download/open as. Unknown types keep the extension the user's
 * own file had (stored in the name); known types get the right extension added.
 */
export function downloadName(name: string, mime: string): string {
  const own = fileExtension(name);
  if (mime.toLowerCase() === GENERIC_MIME && own) return name;
  const ext = extensionForMime(mime);
  return own === ext ? name : `${name}.${ext}`;
}

/**
 * Default document name from a picked file: the filename without its
 * extension — except for unknown types, where the extension is the only
 * record of what the file is, so it stays.
 */
export function defaultDocName(fileName: string, mime: string): string {
  return mime.toLowerCase() === GENERIC_MIME ? fileName : fileName.replace(/\.[^.]+$/, '');
}

/** Emoji icon for a file type. */
export function fileIcon(mime: string): string {
  const m = mime.toLowerCase();
  if (m === 'application/pdf') return '📄';
  if (m.startsWith('image/')) return '🖼️';
  if (m.startsWith('video/')) return '🎬';
  if (m.startsWith('audio/')) return '🎵';
  if (m.includes('spreadsheet') || m.includes('excel') || m === 'text/csv') return '📊';
  if (m.includes('presentation') || m.includes('powerpoint')) return '📽️';
  if (m.includes('word') || m.includes('opendocument.text') || m.startsWith('text/') || m === 'application/rtf') return '📝';
  if (m.includes('zip') || m.includes('rar') || m.includes('7z')) return '🗜️';
  return '📎';
}

/** Short human label, e.g. "PDF", "Word document", "JPG image". */
export function fileKindLabel(mime: string): string {
  const m = mime.toLowerCase();
  if (m === 'application/pdf') return 'PDF';
  if (m.startsWith('image/')) return `${extensionForMime(m).toUpperCase()} image`;
  if (m.startsWith('video/')) return 'Video';
  if (m.startsWith('audio/')) return 'Audio';
  if (m.includes('spreadsheet') || m.includes('excel')) return 'Spreadsheet';
  if (m === 'text/csv') return 'CSV file';
  if (m.includes('presentation') || m.includes('powerpoint')) return 'Slides';
  if (m.includes('word') || m.includes('opendocument.text')) return 'Word document';
  if (m.startsWith('text/')) return 'Text file';
  if (m.includes('zip') || m.includes('rar') || m.includes('7z')) return 'Archive';
  return 'File';
}

/**
 * Raster images that are safe to show inline. SVG is deliberately excluded:
 * it can carry script, so it is downloaded rather than opened in a tab.
 */
const PREVIEW_IMAGES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/gif', 'image/webp', 'image/bmp']);
export function isPreviewableImage(mime: string): boolean {
  return PREVIEW_IMAGES.has(bareMime(mime));
}

/**
 * Types a browser may open from a blob: URL without risk. Anything else
 * (HTML, SVG, XML, unknown) could run script in the site's own origin if
 * opened in a tab, so it is only offered as a download.
 */
const SAFE_MEDIA = new Set([
  'video/mp4', 'video/webm', 'video/quicktime', 'audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/ogg', 'audio/webm',
]);
export function isSafeToOpenInBrowser(mime: string): boolean {
  const m = bareMime(mime);
  return m === 'application/pdf' || m === 'text/plain' || m === 'text/csv' || PREVIEW_IMAGES.has(m) || SAFE_MEDIA.has(m);
}
