import fs from 'fs';
import { cloudinary, isCloudinaryConfigured } from '../config/storage.js';
import { logger } from '../utils/logger.js';

/**
 * Resolves the public origin URL for the current request,
 * accounting for reverse proxies (Render, Cloudflare, Nginx).
 *
 * @param {import('express').Request} req
 * @returns {string} Base origin URL without trailing slash.
 */
export const resolveBaseUrl = (req) => {
  const forwardedProto = req.headers['x-forwarded-proto'];
  const isHttps =
    req.secure ||
    (typeof forwardedProto === 'string' && forwardedProto.split(',')[0].trim() === 'https') ||
    req.protocol === 'https';

  const protocol = isHttps ? 'https' : 'http';
  return `${protocol}://${req.get('host')}`;
};

const getCloudinaryResourceType = (mimeType = '') => {
  if (mimeType.startsWith('video/') || mimeType.startsWith('audio/')) {
    return 'video';
  }
  if (mimeType.startsWith('image/')) {
    return 'image';
  }
  return 'raw';
};

/**
 * Uploads a Multer file to Cloudinary when available and cleans up the
 * temporary disk file. Falls back cleanly to serving the local /uploads path
 * if Cloudinary is unconfigured or unreachable.
 *
 * @param {Express.Multer.File} file
 * @param {import('express').Request} req
 * @param {{ folder?: string, transformation?: Array }} [options]
 * @returns {Promise<{ url: string, publicId: string, storage: 'cloudinary' | 'local' }>}
 */
export const persistUploadedFile = async (file, req, options = {}) => {
  const { folder = 'bakwas/media', transformation } = options;
  const baseUrl = resolveBaseUrl(req);
  const localUrl = `${baseUrl}/uploads/${file.filename}`;

  if (!isCloudinaryConfigured) {
    return { url: localUrl, publicId: file.filename, storage: 'local' };
  }

  try {
    const uploadOptions = {
      folder,
      resource_type: getCloudinaryResourceType(file.mimetype)
    };
    if (transformation) {
      uploadOptions.transformation = transformation;
    }

    const result = await cloudinary.uploader.upload(file.path, uploadOptions);

    // Clean up local temp copy only after cloud persistence succeeds
    if (file.path && fs.existsSync(file.path)) {
      fs.unlink(file.path, () => {});
    }

    return {
      url: result.secure_url,
      publicId: result.public_id,
      storage: 'cloudinary'
    };
  } catch (err) {
    logger.warn(`Cloudinary upload failed (${err.message}); falling back to local storage for ${file.filename}`);
    return { url: localUrl, publicId: file.filename, storage: 'local' };
  }
};
