import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import validator from 'validator';
import User from '../models/User.js';
import AppError from '../utils/AppError.js';
import asyncHandler from '../utils/asyncHandler.js';
import {
  signToken,
  extractTokenWithSource,
  verifyTokenStrict,
  revokeTokenJti,
} from '../middleware/authMiddleware.js';
import {
  getCookieSameSite,
  issueCsrfCookie,
  clearCsrfCookie,
} from '../middleware/csrfMiddleware.js';
import {
  assertAllowedBodyFields,
  assertStrongPassword,
  normalizeAndValidateEmail,
  normalizeOptionalPhone,
} from '../utils/validation.js';
import { sendPasswordResetEmail, sendEmail } from '../services/emailService.js';
import { isProductionEnv, getPrimaryClientUrl } from '../config/env.js';

// Precomputed valid bcrypt hash used to equalize login latency when email is unknown (anti-enumeration)
const DUMMY_BCRYPT_HASH = '$2a$12$C6UzMDM.H6dfI/f/IKxGhu6P2kK7pV7lB9jO9u9x5N3H1n2e5bQ2K';

const parseDurationToMs = (raw = '7d') => {
  const str = String(raw || '7d').trim();
  const match = str.match(/^(\d+)([smhd])$/i);
  if (!match) return 7 * 24 * 60 * 60 * 1000;
  const value = Number(match[1]);
  const unit = match[2].toLowerCase();
  const multipliers = { s: 1000, m: 60000, h: 3600000, d: 86400000 };
  return Math.max(60000, value * multipliers[unit]);
};

const serializeSafeUser = (user) => ({
  _id: user._id,
  name: user.name,
  email: user.email,
  phone: user.phone,
  role: user.role,
  avatar: user.avatar,
  newsletterSubscribed: user.newsletterSubscribed,
  createdAt: user.createdAt,
});

const sendAuthResponse = (user, statusCode, res, message = 'Success') => {
  const token = signToken(user._id, user.role, user.tokenVersion || 0);
  const isProd = isProductionEnv();
  const sameSite = getCookieSameSite();
  const maxAge = parseDurationToMs(process.env.JWT_EXPIRE || '7d');

  res.cookie('diora_token', token, {
    httpOnly: true,
    secure: isProd || sameSite === 'none',
    sameSite,
    maxAge,
    path: '/',
  });

  const csrfToken = issueCsrfCookie(res, maxAge);

  res.status(statusCode).json({
    success: true,
    message,
    token,
    csrfToken,
    user: serializeSafeUser(user),
  });
};

export const register = asyncHandler(async (req, res) => {
  assertAllowedBodyFields(req.body, ['name', 'email', 'password', 'phone']);
  const { name, email, password, phone = '' } = req.body;

  if (!name || !email || !password) {
    throw new AppError('Name, email, and password are required.', 400);
  }

  const cleanName = String(name).trim();
  if (cleanName.length < 2 || cleanName.length > 80) {
    throw new AppError('Full name must be between 2 and 80 characters.', 400);
  }

  const normalizedEmail = normalizeAndValidateEmail(email);
  assertStrongPassword(password);
  const cleanPhone = normalizeOptionalPhone(phone);

  const existing = await User.findOne({ email: normalizedEmail });
  if (existing) {
    throw new AppError('An account with this email already exists.', 409);
  }

  // Always create customer role via public registration (never allow privilege escalation)
  const user = await User.create({
    name: cleanName,
    email: normalizedEmail,
    password: String(password),
    phone: cleanPhone,
    role: 'customer',
    tokenVersion: 0,
  });

  sendEmail({
    to: user.email,
    subject: 'Welcome to DIORA Atelier',
    title: 'Welcome to the World of DIORA',
    html: `<p>Dear ${user.name},</p><p>Thank you for joining DIORA. Explore our handcrafted collections, save your favourite designs, or commission a one-of-a-kind heirloom.</p>`,
  }).catch(() => {});

  sendAuthResponse(user, 201, res, 'Account created successfully. Welcome to DIORA!');
});

export const login = asyncHandler(async (req, res) => {
  assertAllowedBodyFields(req.body, ['email', 'password']);
  const { email, password } = req.body;

  if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
    throw new AppError('Email and password are required.', 400);
  }

  const normalizedEmail = email.toLowerCase().trim();
  if (!validator.isEmail(normalizedEmail) || password.length > 128) {
    await bcrypt.compare(password.slice(0, 72), DUMMY_BCRYPT_HASH);
    throw new AppError('Invalid email or password.', 401);
  }

  const user = await User.findOne({ email: normalizedEmail }).select('+password');
  if (!user) {
    // Run constant-work bcrypt compare to prevent timing-based account enumeration
    await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
    throw new AppError('Invalid email or password.', 401);
  }

  const isMatch = await user.comparePassword(password);
  if (!isMatch) {
    throw new AppError('Invalid email or password.', 401);
  }

  if (!user.isActive) {
    throw new AppError('Your account has been deactivated. Please contact DIORA support.', 403);
  }

  user.lastLogin = new Date();
  await user.save({ validateBeforeSave: false });

  sendAuthResponse(user, 200, res, 'Signed in successfully.');
});

export const logout = asyncHandler(async (req, res) => {
  // Revoke the caller's active JWT on the server so replaying the token fails with 401
  const { token } = extractTokenWithSource(req);
  if (token) {
    try {
      const decoded = verifyTokenStrict(token, { ignoreExpiration: true });
      if (decoded?.jti && decoded?.id) {
        await revokeTokenJti({
          jti: decoded.jti,
          userId: decoded.id,
          exp: decoded.exp,
          reason: 'logout',
        });
      }
    } catch {
      // Ignore malformed tokens on logout while still clearing cookies
    }
  }

  const isProd = isProductionEnv();
  const sameSite = getCookieSameSite();
  res.cookie('diora_token', '', {
    httpOnly: true,
    expires: new Date(0),
    sameSite,
    secure: isProd || sameSite === 'none',
    path: '/',
  });
  clearCsrfCookie(res);

  res.status(200).json({
    success: true,
    message: 'Signed out successfully.',
  });
});

export const getMe = asyncHandler(async (req, res) => {
  // Refresh/ensure CSRF cookie exists for active cookie-authenticated sessions
  if (req.auth?.source === 'cookie' && !req.cookies?.diora_csrf) {
    issueCsrfCookie(res, parseDurationToMs(process.env.JWT_EXPIRE || '7d'));
  }

  res.status(200).json({
    success: true,
    user: serializeSafeUser(req.user),
  });
});

export const updateProfile = asyncHandler(async (req, res) => {
  assertAllowedBodyFields(req.body, ['name', 'phone', 'newsletterSubscribed']);
  const { name, phone, newsletterSubscribed } = req.body;
  const user = await User.findById(req.user._id);

  if (name !== undefined) {
    const cleanName = String(name).trim();
    if (cleanName.length < 2 || cleanName.length > 80) {
      throw new AppError('Name must be between 2 and 80 characters.', 400);
    }
    user.name = cleanName;
  }
  if (phone !== undefined) {
    user.phone = normalizeOptionalPhone(phone);
  }
  if (newsletterSubscribed !== undefined) {
    user.newsletterSubscribed = Boolean(newsletterSubscribed);
  }

  await user.save();

  res.status(200).json({
    success: true,
    message: 'Profile updated successfully.',
    user: serializeSafeUser(user),
  });
});

export const updatePassword = asyncHandler(async (req, res) => {
  assertAllowedBodyFields(req.body, ['currentPassword', 'newPassword']);
  const { currentPassword, newPassword } = req.body;

  if (!currentPassword || !newPassword) {
    throw new AppError('Current password and new password are required.', 400);
  }
  assertStrongPassword(newPassword, 'New password');

  const user = await User.findById(req.user._id).select('+password');
  if (!(await user.comparePassword(String(currentPassword)))) {
    throw new AppError('Current password is incorrect.', 400);
  }

  // Revoke current token & bump tokenVersion so ALL existing sessions are invalidated immediately
  if (req.auth?.jti) {
    await revokeTokenJti({
      jti: req.auth.jti,
      userId: user._id,
      exp: req.auth.exp,
      reason: 'password_change',
    });
  }

  user.password = String(newPassword);
  user.tokenVersion = Number(user.tokenVersion || 0) + 1;
  await user.save();

  sendAuthResponse(user, 200, res, 'Password updated successfully. All previous sessions have been signed out.');
});

export const forgotPassword = asyncHandler(async (req, res) => {
  assertAllowedBodyFields(req.body, ['email']);
  const { email } = req.body;
  if (!email) {
    throw new AppError('Please provide your registered email address.', 400);
  }

  const normalizedEmail = String(email).toLowerCase().trim();
  const genericMessage = 'If an account matches that email, password reset instructions have been sent.';

  if (!validator.isEmail(normalizedEmail)) {
    return res.status(200).json({ success: true, message: genericMessage });
  }

  const user = await User.findOne({ email: normalizedEmail });
  if (!user) {
    return res.status(200).json({ success: true, message: genericMessage });
  }

  const resetToken = user.createPasswordResetToken();
  await user.save({ validateBeforeSave: false });

  const clientUrl = getPrimaryClientUrl();
  const resetUrl = `${clientUrl}/reset-password/${resetToken}`;
  await sendPasswordResetEmail(user, resetUrl);

  res.status(200).json({
    success: true,
    message: genericMessage,
    ...(process.env.NODE_ENV === 'development' && !isProductionEnv() && !process.env.EMAIL_USER
      ? { devResetUrl: resetUrl }
      : {}),
  });
});

export const resetPassword = asyncHandler(async (req, res) => {
  assertAllowedBodyFields(req.body, ['token', 'password']);
  const { token, password } = req.body;
  if (!token || !password) {
    throw new AppError('Reset token and new password are required.', 400);
  }
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/i.test(token.trim())) {
    throw new AppError('Password reset link is invalid or has expired.', 400);
  }
  assertStrongPassword(password, 'Password');

  const hashedToken = crypto.createHash('sha256').update(token.trim()).digest('hex');
  const user = await User.findOne({
    resetPasswordToken: hashedToken,
    resetPasswordExpire: { $gt: Date.now() },
  }).select('+resetPasswordToken +resetPasswordExpire');

  if (!user) {
    throw new AppError('Password reset link is invalid or has expired.', 400);
  }

  user.password = String(password);
  user.resetPasswordToken = undefined;
  user.resetPasswordExpire = undefined;
  // Invalidate every existing session/JWT issued prior to this password reset
  user.tokenVersion = Number(user.tokenVersion || 0) + 1;
  await user.save();

  sendAuthResponse(user, 200, res, 'Your password has been reset successfully.');
});
