import multer from 'multer';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { ApiError } from '../utils/apiError.js';
import { logger } from '../utils/logger.js';

export let uploadDir = path.resolve('uploads');
try {
  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }
} catch (err) {
  // If permission denied in container or serverless, fallback to system temp directory
  uploadDir = path.join(os.tmpdir(), 'bakwas-uploads');
  try {
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
  } catch (fallbackErr) {
    uploadDir = os.tmpdir();
  }
  logger.info(`Upload directory set to fallback writable directory: ${uploadDir}`);
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const rawExt = path.extname(file.originalname || '');
    const safeExt = rawExt.replace(/[^a-zA-Z0-9.]/g, '').slice(0, 10);
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `${uniqueSuffix}${safeExt}`);
  }
});

const allowedMimeTypes = [
  // Images
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  // Audio
  'audio/mpeg',
  'audio/mp3',
  'audio/ogg',
  'audio/wav',
  'audio/webm',
  'audio/mp4',
  // Video
  'video/mp4',
  'video/webm',
  'video/quicktime',
  // Documents
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/zip',
  'application/x-zip-compressed',
  'text/plain',
  'text/csv'
];

// Block active-content MIME types that can trigger stored XSS if opened directly
const blockedMimeTypes = new Set([
  'image/svg+xml',
  'text/html',
  'text/javascript',
  'application/javascript',
  'application/xhtml+xml'
]);

const fileFilter = (req, file, cb) => {
  const mime = (file.mimetype || '').toLowerCase().split(';')[0].trim();

  if (blockedMimeTypes.has(mime)) {
    return cb(new ApiError(400, `Unsafe file type rejected: ${file.mimetype}.`), false);
  }

  const isAllowed =
    mime.startsWith('image/') ||
    mime.startsWith('audio/') ||
    mime.startsWith('video/') ||
    allowedMimeTypes.includes(mime);

  if (isAllowed) {
    cb(null, true);
  } else {
    cb(new ApiError(400, `Unsupported file type: ${file.mimetype}. Permitted types: images, audio, video, documents (PDF, DOCX, ZIP, TXT).`), false);
  }
};

export const upload = multer({
  storage,
  limits: {
    fileSize: 50 * 1024 * 1024 // 50 MB max
  },
  fileFilter
});
