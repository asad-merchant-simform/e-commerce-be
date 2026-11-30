import { AppError } from "../../lib/errors.js";

export const MAX_AVATAR_BYTES = 1_048_576; // 1 MB decoded

export type Avatar = { mime: "image/png" | "image/jpeg" | "image/webp"; base64: string };

const DATA_URL = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/;

const startsWith = (buf: Buffer, bytes: number[], offset = 0) => bytes.every((b, i) => buf[offset + i] === b);

// The declared mime must match the real file signature, so a renamed non-image is rejected.
function matchesSignature(mime: Avatar["mime"], buf: Buffer): boolean {
  switch (mime) {
    case "image/png":
      return startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "image/jpeg":
      return startsWith(buf, [0xff, 0xd8, 0xff]);
    case "image/webp":
      return startsWith(buf, [0x52, 0x49, 0x46, 0x46]) && startsWith(buf, [0x57, 0x45, 0x42, 0x50], 8);
  }
}

const invalid = (msg = "Image must be a base64 data URL of a PNG, JPEG or WebP file") =>
  new AppError(400, "INVALID_AVATAR", msg);

export function parseAvatar(dataUrl: string): Avatar {
  const m = DATA_URL.exec(dataUrl);
  if (!m || m[2].length % 4 !== 0) throw invalid();
  const mime = m[1] as Avatar["mime"];
  const buf = Buffer.from(m[2], "base64");
  if (buf.length > MAX_AVATAR_BYTES) throw new AppError(400, "AVATAR_TOO_LARGE", "Image must be 1 MB or smaller");
  if (!matchesSignature(mime, buf)) throw invalid("File content does not match the declared image type");
  return { mime, base64: m[2] };
}
