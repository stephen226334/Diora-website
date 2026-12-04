import crypto from 'crypto';
import validator from 'validator';
import User from '../models/User.js';
import AppError from '../utils/AppError.js';
import asyncHandler from '../utils/asyncHandler.js';
import { signToken } from '../middleware/authMiddleware.js';
import { sendPasswordResetEmail, sendEmail } from '../services/emailService.js';

const sendAuthResponse = (user, statusCode, res, message = 'Success') => {
  const token = signToken(user._id, user.role);

  res.cookie('diora_token', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });

  res.status(statusCode).json({
    success: true,
    message,
    token,
    user: {
      _id: user._id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
      avatar: user.avatar,
      newsletterSubscribed: user.newsletterSubscribed,
      createdAt: user.createdAt,
    },
  });
};

export const register = asyncHandler(async (req, res) => {
  const { name, email, password, phone = '' } = req.body;

  if (!name || !email || !password) {
    throw new AppError('Name, email, and password are required.', 400);
  }
  if (!validator.isEmail(String(email))) {
    throw new AppError('Please provide a valid email address.', 400);
  }
  if (String(password).length < 8) {
    throw new AppError('Password must be at least 8 characters long.', 400);
  }

  const normalizedEmail = String(email).toLowerCase().trim();
  const existing = await User.findOne({ email: normalizedEmail });
  if (existing) {
    throw new AppError('An account with this email already exists.', 409);
  }

  // Always create customer role via public registration (never allow privilege escalation)
  const user = await User.create({
    name: String(name).trim(),
    email: normalizedEmail,
    password: String(password),
    phone: String(phone).trim(),
    role: 'customer',
    lastLogin: new Date(),
  });

  sendEmail({
    to: user.email,
    subject: 'Welcome to DIORA Atelier',
    title: `Welcome to DIORA, ${user.name}`,
    html: `<p>Thank you for joining the DIORA circle. Discover handcrafted jewellery made in small batches, save your favourite pieces, and commission bespoke creations tailored exclusively for you.</p>`,
  }).catch(() => {});

  sendAuthResponse(user, 201, res, 'Account created successfully.');
});

export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    throw new AppError('Please provide both email and password.', 400);
  }

  const user = await User.findOne({ email: String(email).toLowerCase().trim() }).select('+password');
  if (!user || !(await user.comparePassword(String(password)))) {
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
  res.cookie('diora_token', '', {
    httpOnly: true,
    expires: new Date(0),
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
    secure: process.env.NODE_ENV === 'production',
  });

  res.status(200).json({
    success: true,
    message: 'Signed out successfully.',
  });
});

export const getMe = asyncHandler(async (req, res) => {
  res.status(200).json({
    success: true,
    user: {
      _id: req.user._id,
      name: req.user.name,
      email: req.user.email,
      phone: req.user.phone,
      role: req.user.role,
      avatar: req.user.avatar,
      newsletterSubscribed: req.user.newsletterSubscribed,
      createdAt: req.user.createdAt,
    },
  });
});

export const updateProfile = asyncHandler(async (req, res) => {
  const { name, phone, newsletterSubscribed } = req.body;
  const user = await User.findById(req.user._id);

  if (name !== undefined) user.name = String(name).trim();
  if (phone !== undefined) user.phone = String(phone).trim();
  if (newsletterSubscribed !== undefined) user.newsletterSubscribed = Boolean(newsletterSubscribed);

  await user.save();

  res.status(200).json({
    success: true,
    message: 'Profile updated successfully.',
    user: {
      _id: user._id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
      avatar: user.avatar,
      newsletterSubscribed: user.newsletterSubscribed,
      createdAt: user.createdAt,
    },
  });
});

export const updatePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!currentPassword || !newPassword) {
    throw new AppError('Current password and new password are required.', 400);
  }
  if (String(newPassword).length < 8) {
    throw new AppError('New password must be at least 8 characters long.', 400);
  }

  const user = await User.findById(req.user._id).select('+password');
  if (!(await user.comparePassword(String(currentPassword)))) {
    throw new AppError('Current password is incorrect.', 400);
  }

  user.password = String(newPassword);
  await user.save();

  sendAuthResponse(user, 200, res, 'Password updated successfully.');
});

export const forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body;
  if (!email) {
    throw new AppError('Please provide your registered email address.', 400);
  }

  const user = await User.findOne({ email: String(email).toLowerCase().trim() });
  if (!user) {
    // Generic response to avoid account enumeration
    return res.status(200).json({
      success: true,
      message: 'If an account matches that email, password reset instructions have been sent.',
    });
  }

  const resetToken = user.createPasswordResetToken();
  await user.save({ validateBeforeSave: false });

  const clientUrl = process.env.CLIENT_URL || 'http://localhost:5173';
  const resetUrl = `${clientUrl}/reset-password/${resetToken}`;
  await sendPasswordResetEmail(user, resetUrl);

  res.status(200).json({
    success: true,
    message: 'If an account matches that email, password reset instructions have been sent.',
    ...(process.env.NODE_ENV === 'development' && !process.env.EMAIL_USER
      ? { devResetToken: resetToken, devResetUrl: resetUrl }
      : {}),
  });
});

export const resetPassword = asyncHandler(async (req, res) => {
  const { token, password } = req.body;
  if (!token || !password) {
    throw new AppError('Reset token and new password are required.', 400);
  }
  if (String(password).length < 8) {
    throw new AppError('Password must be at least 8 characters long.', 400);
  }

  const hashedToken = crypto.createHash('sha256').update(String(token)).digest('hex');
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
  await user.save();

  sendAuthResponse(user, 200, res, 'Your password has been reset successfully.');
});
