import 'dotenv/config';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import User from '../models/User.js';

/**
 * Secure Admin Seeding Script
 * Reads ADMIN_NAME, ADMIN_EMAIL, and ADMIN_PASSWORD strictly from environment variables.
 * Never exposes admin credentials in frontend bundles or client source code.
 */
export const ensureAdminUser = async () => {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  const name = process.env.ADMIN_NAME || 'DIORA Atelier Admin';

  if (!email || !password) {
    throw new Error(
      'ADMIN_EMAIL and ADMIN_PASSWORD must be configured in server/.env before seeding an admin account.'
    );
  }

  const normalizedEmail = email.toLowerCase().trim();
  const existing = await User.findOne({ email: normalizedEmail });

  if (existing) {
    existing.role = 'admin';
    existing.isActive = true;
    existing.name = name;
    existing.password = password;
    await existing.save();
    console.log(`Admin account verified/updated: ${normalizedEmail}`);
    return existing;
  }

  const admin = await User.create({
    name,
    email: normalizedEmail,
    password,
    phone: '+91 98204 71290',
    role: 'admin',
    isActive: true,
  });

  console.log(`Admin account created: ${admin.email}`);
  return admin;
};

if (process.argv[1] && process.argv[1].endsWith('seedAdmin.js')) {
  (async () => {
    try {
      await connectDB();
      await ensureAdminUser();
      await mongoose.disconnect();
      process.exit(0);
    } catch (err) {
      console.error('Admin seed failed:', err.message);
      process.exit(1);
    }
  })();
}
