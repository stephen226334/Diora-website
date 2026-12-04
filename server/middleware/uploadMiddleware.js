import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import AppError from '../utils/AppError.js';
import { cloudinary, ensureCloudinaryConfigured } from '../config/cloudinary.js';
import { isServerlessEnv } from '../config/env.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsRoot = path.resolve(__dirname, '../uploads');

const ALLOWED_MIME = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

const fileFilter = (req, file, cb) => {
  if (ALLOWED_MIME.has(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new AppError('Only JPEG, PNG, and WEBP image files are accepted.', 400), false);
  }
};

const createUploader = (folderName, maxFiles = 5) => {
  // On Vercel/serverless runtimes the deployment filesystem is read-only: use memoryStorage
  // and never run fs.mkdirSync at module import time.
  const storage = isServerlessEnv()
    ? multer.memoryStorage()
    : multer.diskStorage({
        destination: (req, file, cb) => {
          const destinationDir = path.join(uploadsRoot, folderName);
          try {
            fs.mkdirSync(destinationDir, { recursive: true });
            cb(null, destinationDir);
          } catch (err) {
            cb(err);
          }
        },
        filename: (req, file, cb) => {
          const ext = path.extname(file.originalname).toLowerCase() || '.jpg';
          const safeExt = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : '.jpg';
          const unique = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${safeExt}`;
          cb(null, unique);
        },
      });

  return multer({
    storage,
    fileFilter,
    limits: {
      fileSize: 5 * 1024 * 1024, // 5MB
      files: maxFiles,
    },
  });
};

export const uploadProductImages = createUploader('products', 6);
export const uploadCustomReferenceImages = createUploader('custom-orders', 5);

export const persistUploadedFile = async (file, folderName) => {
  if (!file) return null;

  if (ensureCloudinaryConfigured()) {
    try {
      const uploadSource = file.buffer
        ? `data:${file.mimetype};base64,${file.buffer.toString('base64')}`
        : file.path;

      const uploaded = await cloudinary.uploader.upload(uploadSource, {
        folder: `diora/${folderName}`,
        resource_type: 'image',
      });

      if (file.path) {
        fs.unlink(file.path, () => {});
      }

      return {
        url: uploaded.secure_url,
        publicId: uploaded.public_id,
        originalName: file.originalname,
      };
    } catch (err) {
      if (isServerlessEnv()) {
        throw new AppError('Failed to upload image to Cloudinary storage. Please try again.', 502);
      }
      console.warn('[Cloudinary fallback] Using local upload:', err.message);
    }
  }

  if (isServerlessEnv()) {
    throw new AppError(
      'Direct file uploads in serverless production require Cloudinary credentials (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET). Alternatively, provide an image URL.',
      503
    );
  }

  return {
    url: `/uploads/${folderName}/${file.filename}`,
    publicId: '',
    originalName: file.originalname,
  };
};
