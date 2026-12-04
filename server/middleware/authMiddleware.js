import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import AppError from '../utils/AppError.js';
import asyncHandler from '../utils/asyncHandler.js';
import { getJwtSecret } from '../config/env.js';

const extractToken = (req) => {
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    return req.headers.authorization.split(' ')[1];
  }
  if (req.cookies && req.cookies.diora_token) {
    return req.cookies.diora_token;
  }
  return null;
};

export const signToken = (userId, role) =>
  jwt.sign({ id: userId, role }, getJwtSecret(), {
    expiresIn: process.env.JWT_EXPIRE || '7d',
  });

export const protect = asyncHandler(async (req, res, next) => {
  const token = extractToken(req);
  if (!token) {
    throw new AppError('Authentication required. Please sign in to continue.', 401);
  }

  const secret = getJwtSecret();
  let decoded;
  try {
    decoded = jwt.verify(token, secret);
  } catch {
    throw new AppError('Your session has expired or is invalid. Please sign in again.', 401);
  }

  const user = await User.findById(decoded.id);
  if (!user) {
    throw new AppError('Account associated with this session no longer exists.', 401);
  }
  if (!user.isActive) {
    throw new AppError('Your account has been suspended. Please contact DIORA support.', 403);
  }

  req.user = user;
  next();
});

export const optionalAuth = asyncHandler(async (req, res, next) => {
  const token = extractToken(req);
  if (!token) return next();

  try {
    const decoded = jwt.verify(token, getJwtSecret());
    const user = await User.findById(decoded.id);
    if (user && user.isActive) {
      req.user = user;
    }
  } catch {
    // Ignore invalid optional token
  }
  next();
});

export const authorize = (...roles) => (req, res, next) => {
  if (!req.user) {
    return next(new AppError('Authentication required.', 401));
  }
  if (!roles.includes(req.user.role)) {
    return next(new AppError('You do not have permission to access this resource.', 403));
  }
  next();
};
