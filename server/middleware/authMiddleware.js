import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import RevokedToken from '../models/RevokedToken.js';
import AppError from '../utils/AppError.js';
import asyncHandler from '../utils/asyncHandler.js';
import { getJwtSecret } from '../config/env.js';

export const JWT_ALGORITHM = 'HS256';
export const JWT_ISSUER = 'diora-api';
export const JWT_AUDIENCE = 'diora-client';

export const extractTokenWithSource = (req) => {
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    const token = req.headers.authorization.slice(7).trim();
    if (token) return { token, source: 'bearer' };
  }
  if (req.cookies && req.cookies.diora_token) {
    return { token: String(req.cookies.diora_token).trim(), source: 'cookie' };
  }
  return { token: null, source: null };
};

export const signToken = (userId, role, tokenVersion = 0, { expiresIn } = {}) => {
  const jti = crypto.randomBytes(16).toString('hex');
  return jwt.sign(
    {
      id: String(userId),
      role,
      tv: Number(tokenVersion || 0),
    },
    getJwtSecret(),
    {
      algorithm: JWT_ALGORITHM,
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      jwtid: jti,
      expiresIn: expiresIn || process.env.JWT_EXPIRE || '7d',
    }
  );
};

/**
 * Verifies a JWT strictly enforcing HS256, issuer, audience, signature, and expiration.
 * Rejects tokens attempting algorithm confusion (`none`, `RS256`, etc.).
 */
export const verifyTokenStrict = (token, { ignoreExpiration = false } = {}) => {
  if (!token || typeof token !== 'string') {
    throw new AppError('Authentication required. Please sign in to continue.', 401);
  }

  // Inspect unverified header first to reject disallowed algorithms before crypto verification
  const decodedComplete = jwt.decode(token, { complete: true });
  if (!decodedComplete || !decodedComplete.header || decodedComplete.header.alg !== JWT_ALGORITHM) {
    throw new AppError('Your session has expired or is invalid. Please sign in again.', 401);
  }

  try {
    return jwt.verify(token, getJwtSecret(), {
      algorithms: [JWT_ALGORITHM],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      ignoreExpiration,
    });
  } catch {
    throw new AppError('Your session has expired or is invalid. Please sign in again.', 401);
  }
};

export const revokeTokenJti = async ({ jti, userId, exp, reason = 'logout' }) => {
  if (!jti || !userId) return;
  const expiresAt = exp ? new Date(exp * 1000) : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  if (expiresAt.getTime() <= Date.now()) return;

  await RevokedToken.updateOne(
    { jti },
    { $setOnInsert: { jti, user: userId, reason, expiresAt } },
    { upsert: true }
  );
};

export const protect = asyncHandler(async (req, res, next) => {
  const { token, source } = extractTokenWithSource(req);
  if (!token) {
    throw new AppError('Authentication required. Please sign in to continue.', 401);
  }

  const decoded = verifyTokenStrict(token);

  if (decoded.jti) {
    const isRevoked = await RevokedToken.exists({ jti: decoded.jti });
    if (isRevoked) {
      throw new AppError('Your session has been signed out or revoked. Please sign in again.', 401);
    }
  }

  const user = await User.findById(decoded.id);
  if (!user) {
    throw new AppError('Account associated with this session no longer exists.', 401);
  }
  if (!user.isActive) {
    throw new AppError('Your account has been suspended. Please contact DIORA support.', 403);
  }

  // Invalidate any token issued prior to a password change or password reset
  const tokenVersion = Number(decoded.tv ?? 0);
  const currentVersion = Number(user.tokenVersion ?? 0);
  if (tokenVersion !== currentVersion) {
    throw new AppError('Your session is no longer valid. Please sign in again.', 401);
  }

  req.user = user;
  req.auth = {
    jti: decoded.jti || null,
    exp: decoded.exp || null,
    source,
    tokenVersion,
  };
  next();
});

export const optionalAuth = asyncHandler(async (req, res, next) => {
  const { token, source } = extractTokenWithSource(req);
  if (!token) return next();

  try {
    const decoded = verifyTokenStrict(token);
    if (decoded.jti) {
      const isRevoked = await RevokedToken.exists({ jti: decoded.jti });
      if (isRevoked) return next();
    }
    const user = await User.findById(decoded.id);
    const tokenVersion = Number(decoded.tv ?? 0);
    const currentVersion = Number(user?.tokenVersion ?? 0);
    if (user && user.isActive && tokenVersion === currentVersion) {
      req.user = user;
      req.auth = { jti: decoded.jti || null, exp: decoded.exp || null, source, tokenVersion };
    }
  } catch {
    // Ignore invalid optional token on public routes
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
