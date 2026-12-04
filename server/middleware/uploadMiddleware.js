import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import AppError from '../utils/AppError.js';
import { cloudinary, isCloudinaryConfigured } from '../config/cloudinary.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsRoot = path.resolve(__dirname, '../uploads');

const ALLOWED_MIME = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

const createUploader = (folderName, maxFiles = 5) => {
  const destinationDir = path.join(uploadsRoot, folderName);
  fs.mkdirSync(destinationDir, { recursive: true });

  const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, destinationDir),
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase() || '.jpg';
      const safeExt = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : '.jpg';
      const unique = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${safeExt}`;
      cb(null, unique);
    },
  });

  const fileFilter = (req, file, cb) => {
    if (ALLOWED_MIME.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new AppError('Only JPEG, PNG, and WEBP image files are accepted.', 400), false);
    }
  };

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

  if (isCloudinaryConfigured()) {
    try {
      const uploaded = await cloudinary.uploader.upload(file.path, {
        folder: `diora/${folderName}`,
        resource_type: 'image',
      });
      fs.unlink(file.path, () => {});
      return {
        url: uploaded.secure_url,
        publicId: uploaded.public_id,
        originalName: file.originalname,
      };
    } catch (err) {
      console.warn('[Cloudinary fallback] Using local upload:', err.message);
    }
  }

  return {
    url: `/uploads/${folderName}/${file.filename}`,
    publicId: '',
    originalName: file.originalname,
  };
};
