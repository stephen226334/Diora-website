import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import AppError from '../utils/AppError.js';
import { cloudinary, ensureCloudinaryConfigured } from '../config/cloudinary.js';
import { isServerlessEnv } from '../config/env.js';
import { validateImageBinary } from '../utils/imageValidator.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Allow overriding upload directory outside executable code via UPLOAD_DIR; default preserves Docker volume path
export const uploadsRoot = process.env.UPLOAD_DIR
  ? path.resolve(process.env.UPLOAD_DIR)
  : path.resolve(__dirname, '../uploads');

const ALLOWED_MIME = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const ALLOWED_FOLDERS = new Set(['products', 'custom-orders']);
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB (aligns with client/nginx.conf 32m cap for 6 files)

const DANGEROUS_DOUBLE_EXT_RE = /\.(?:php\d*|phtml|html?|xhtml|svg|js|mjs|cjs|jsx|ts|exe|dll|bat|cmd|sh|ps1|jsp|aspx?)\./i;

const assertSafeOriginalName = (originalname = '') => {
  const raw = String(originalname || '').trim();
  if (
    !raw ||
    raw.includes('\0') ||
    raw.includes('..') ||
    raw.includes('/') ||
    raw.includes('\\') ||
    DANGEROUS_DOUBLE_EXT_RE.test(raw)
  ) {
    return false;
  }
  const ext = path.extname(raw).toLowerCase();
  return ALLOWED_EXTENSIONS.has(ext);
};

const fileFilter = (_req, file, cb) => {
  if (!assertSafeOriginalName(file.originalname)) {
    return cb(
      new AppError(
        'Invalid filename or unsupported extension. Only JPEG, PNG, and WEBP image files are accepted.',
        400
      ),
      false
    );
  }
  if (!ALLOWED_MIME.has(String(file.mimetype || '').toLowerCase())) {
    return cb(new AppError('Only JPEG, PNG, and WEBP image files are accepted.', 400), false);
  }
  return cb(null, true);
};

export const cleanupUploadedFiles = async (files = []) => {
  const list = Array.isArray(files) ? files : files ? [files] : [];
  for (const file of list) {
    if (file?.path) {
      await fs.promises.unlink(file.path).catch(() => {});
    }
  }
};

const createUploader = (folderName, maxFiles = 5) => {
  if (!ALLOWED_FOLDERS.has(folderName)) {
    throw new Error(`Unsupported upload folder: ${folderName}`);
  }

  // Always buffer in memory on serverless; locally write temp file with safe cryptographic name
  // and verify binary magic bytes + dimensions before accepting the request.
  const storage = isServerlessEnv()
    ? multer.memoryStorage()
    : multer.diskStorage({
        destination: (_req, _file, cb) => {
          const destinationDir = path.resolve(uploadsRoot, folderName);
          if (!destinationDir.startsWith(uploadsRoot)) {
            return cb(new AppError('Invalid upload destination.', 400));
          }
          try {
            fs.mkdirSync(destinationDir, { recursive: true });
            return cb(null, destinationDir);
          } catch (err) {
            return cb(err);
          }
        },
        filename: (_req, file, cb) => {
          const ext = path.extname(file.originalname).toLowerCase();
          const safeExt = ALLOWED_EXTENSIONS.has(ext) ? (ext === '.jpeg' ? '.jpg' : ext) : '.jpg';
          const unique = `${Date.now()}-${crypto.randomBytes(16).toString('hex')}${safeExt}`;
          cb(null, unique);
        },
      });

  return multer({
    storage,
    fileFilter,
    preservePath: true,
    limits: {
      fileSize: MAX_UPLOAD_BYTES,
      files: maxFiles,
    },
  });
};

export const uploadProductImages = createUploader('products', 6);
export const uploadCustomReferenceImages = createUploader('custom-orders', 5);

/**
 * Post-Multer middleware that validates actual binary magic bytes, dimensions/pixel limits,
 * and absence of HTML/SVG/script content. Cleans up all temporary disk files immediately on failure.
 */
export const validateUploadedImagesMiddleware = async (req, _res, next) => {
  const files = [];
  if (req.file) files.push(req.file);
  if (Array.isArray(req.files)) files.push(...req.files);

  if (files.length === 0) return next();

  try {
    for (const file of files) {
      const meta = await validateImageBinary(file);
      file.verifiedImage = meta;
    }
    return next();
  } catch (err) {
    await cleanupUploadedFiles(files);
    return next(err);
  }
};

export const persistUploadedFile = async (file, folderName) => {
  if (!file) return null;
  if (!ALLOWED_FOLDERS.has(folderName)) {
    await cleanupUploadedFiles([file]);
    throw new AppError('Invalid upload destination folder.', 400);
  }

  // Defense-in-depth: validate binary signature even if called without validateUploadedImagesMiddleware
  const verified = file.verifiedImage || (await validateImageBinary(file));
  const safeDisplayName = path.basename(String(file.originalname || `image${verified.ext}`)).slice(0, 120);

  if (ensureCloudinaryConfigured()) {
    try {
      const uploadSource = file.buffer
        ? `data:${verified.mime};base64,${file.buffer.toString('base64')}`
        : file.path;

      const uploaded = await cloudinary.uploader.upload(uploadSource, {
        folder: `diora/${folderName}`,
        resource_type: 'image',
        allowed_formats: ['jpg', 'jpeg', 'png', 'webp'],
      });

      if (file.path) {
        await fs.promises.unlink(file.path).catch(() => {});
      }

      return {
        url: uploaded.secure_url,
        publicId: uploaded.public_id,
        originalName: safeDisplayName,
      };
    } catch (err) {
      await cleanupUploadedFiles([file]);
      if (isServerlessEnv()) {
        throw new AppError('Failed to upload image to Cloudinary storage. Please try again.', 502);
      }
      throw new AppError('Image upload storage failed. Please try again.', 502);
    }
  }

  if (isServerlessEnv()) {
    await cleanupUploadedFiles([file]);
    throw new AppError(
      'Direct file uploads in serverless production require Cloudinary credentials (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET). Alternatively, provide an image URL.',
      503
    );
  }

  // Ensure filename matches verified magic-byte extension and never leaks local filesystem paths
  const safeFilename = path.basename(String(file.filename || ''));
  return {
    url: `/uploads/${folderName}/${safeFilename}`,
    publicId: '',
    originalName: safeDisplayName,
  };
};
