import { v2 as cloudinary } from 'cloudinary';

let configured = false;

const isCloudinaryConfigured = () =>
  Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET
  );

const ensureCloudinaryConfigured = () => {
  if (!isCloudinaryConfigured()) return false;
  if (!configured) {
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET,
      secure: true,
    });
    configured = true;
  }
  return true;
};

// Configure immediately if environment variables are already loaded
ensureCloudinaryConfigured();

export { cloudinary, isCloudinaryConfigured, ensureCloudinaryConfigured };
