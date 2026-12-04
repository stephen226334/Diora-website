import '../config/env.js';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import User from '../models/User.js';

const PLACEHOLDER_PASSWORDS = new Set(['ChangeMe@Diora2026!', 'Admin@123', 'Password@123', 'admin123']);

/**
 * Secure Admin Provisioning Script
 * - Reads ADMIN_NAME, ADMIN_EMAIL, and ADMIN_PASSWORD strictly from environment variables.
 * - Never prints passwords or embeds credentials in frontend code.
 * - Idempotent by default: preserves existing admin accounts unless overwriteExisting=true (--rotate).
 */
export const ensureAdminUser = async ({ overwriteExisting = false, requireConfigured = true } = {}) => {
  const email = (process.env.ADMIN_EMAIL || '').trim();
  const password = (process.env.ADMIN_PASSWORD || '').trim();
  const name = (process.env.ADMIN_NAME || 'DIORA Atelier Admin').trim();
  const isProd = process.env.NODE_ENV === 'production';

  if (!email || !password) {
    if (requireConfigured) {
      throw new Error(
        'ADMIN_EMAIL and ADMIN_PASSWORD must be configured in environment variables before seeding an admin account.'
      );
    }
    console.log('Admin provisioning skipped: ADMIN_EMAIL or ADMIN_PASSWORD not configured.');
    return { action: 'skipped', admin: null };
  }

  const normalizedEmail = email.toLowerCase();
  const existing = await User.findOne({ email: normalizedEmail });

  if (existing) {
    if (!overwriteExisting) {
      if (existing.role !== 'admin') {
        existing.role = 'admin';
        existing.isActive = true;
        await existing.save({ validateBeforeSave: false });
        console.log(`Existing user promoted to admin (password preserved): ${normalizedEmail}`);
        return { action: 'updated', admin: existing };
      }
      console.log(`Admin account already exists (preserved without overwriting): ${normalizedEmail}`);
      return { action: 'existing', admin: existing };
    }

    if (isProd && (password.length < 12 || PLACEHOLDER_PASSWORDS.has(password))) {
      throw new Error(
        'Refusing to set a weak or placeholder ADMIN_PASSWORD in production. Use a unique 12+ character password.'
      );
    }

    existing.role = 'admin';
    existing.isActive = true;
    existing.name = name;
    existing.password = password;
    await existing.save();
    console.log(`Admin account password rotated: ${normalizedEmail}`);
    return { action: 'rotated', admin: existing };
  }

  if (password.length < 8) {
    throw new Error('ADMIN_PASSWORD must be at least 8 characters long.');
  }
  if (isProd && (password.length < 12 || PLACEHOLDER_PASSWORDS.has(password))) {
    throw new Error(
      'Refusing to create a production admin with a weak or placeholder ADMIN_PASSWORD. Use a unique 12+ character password.'
    );
  }

  const admin = await User.create({
    name,
    email: normalizedEmail,
    password,
    phone: '+91 98204 71290',
    role: 'admin',
    isActive: true,
  });

  console.log(`Admin account created securely: ${admin.email}`);
  return { action: 'created', admin };
};

if (process.argv[1] && process.argv[1].endsWith('seedAdmin.js')) {
  const rotate = process.argv.includes('--rotate');
  (async () => {
    try {
      await connectDB();
      await ensureAdminUser({ overwriteExisting: rotate, requireConfigured: true });
      await mongoose.disconnect();
      process.exit(0);
    } catch (err) {
      console.error('Admin seed failed:', err.message);
      await mongoose.disconnect().catch(() => {});
      process.exit(1);
    }
  })();
}
