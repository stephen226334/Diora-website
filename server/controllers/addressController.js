import Address from '../models/Address.js';
import AppError from '../utils/AppError.js';
import asyncHandler from '../utils/asyncHandler.js';
import {
  assertAllowedBodyFields,
  assertRequiredPhone,
  assertValidObjectId,
} from '../utils/validation.js';

const ADDRESS_ALLOWED_FIELDS = [
  'label',
  'fullName',
  'phone',
  'line1',
  'line2',
  'landmark',
  'city',
  'state',
  'postalCode',
  'country',
  'isDefault',
];

const VALID_LABELS = new Set(['Home', 'Work', 'Atelier', 'Other']);

const validatePostalCode = (code) => {
  const clean = String(code || '').trim();
  if (!/^[A-Za-z0-9\s-]{4,12}$/.test(clean)) {
    throw new AppError('Please provide a valid postal/PIN code.', 400);
  }
  return clean;
};

export const getAddresses = asyncHandler(async (req, res) => {
  const addresses = await Address.find({ user: req.user._id }).sort({ isDefault: -1, createdAt: -1 });
  res.status(200).json({ success: true, addresses });
});

export const createAddress = asyncHandler(async (req, res) => {
  assertAllowedBodyFields(req.body, ADDRESS_ALLOWED_FIELDS);
  const { label, fullName, phone, line1, line2, landmark, city, state, postalCode, country, isDefault } = req.body;
  if (!fullName || !phone || !line1 || !city || !state || !postalCode) {
    throw new AppError('Please fill in all required address fields.', 400);
  }

  const resolvedLabel = label || 'Home';
  if (!VALID_LABELS.has(resolvedLabel)) {
    throw new AppError('Address label must be Home, Work, Atelier, or Other.', 400);
  }

  const cleanPhone = assertRequiredPhone(phone);
  const cleanPostal = validatePostalCode(postalCode);

  const count = await Address.countDocuments({ user: req.user._id });
  const shouldBeDefault = count === 0 || Boolean(isDefault);

  if (shouldBeDefault) {
    await Address.updateMany({ user: req.user._id }, { isDefault: false });
  }

  const address = await Address.create({
    user: req.user._id,
    label: resolvedLabel,
    fullName: String(fullName).trim().slice(0, 100),
    phone: cleanPhone,
    line1: String(line1).trim().slice(0, 200),
    line2: String(line2 || '').trim().slice(0, 200),
    landmark: String(landmark || '').trim().slice(0, 150),
    city: String(city).trim().slice(0, 100),
    state: String(state).trim().slice(0, 100),
    postalCode: cleanPostal,
    country: String(country || 'India').trim().slice(0, 80),
    isDefault: shouldBeDefault,
  });

  res.status(201).json({
    success: true,
    message: 'Address saved.',
    address,
  });
});

export const updateAddress = asyncHandler(async (req, res) => {
  assertValidObjectId(req.params.id, 'address ID');
  assertAllowedBodyFields(req.body, ADDRESS_ALLOWED_FIELDS);

  const address = await Address.findOne({ _id: req.params.id, user: req.user._id });
  if (!address) {
    throw new AppError('Address not found.', 404);
  }

  if (req.body.label !== undefined && !VALID_LABELS.has(req.body.label)) {
    throw new AppError('Address label must be Home, Work, Atelier, or Other.', 400);
  }
  if (req.body.phone !== undefined) {
    req.body.phone = assertRequiredPhone(req.body.phone);
  }
  if (req.body.postalCode !== undefined) {
    req.body.postalCode = validatePostalCode(req.body.postalCode);
  }

  if (req.body.isDefault) {
    await Address.updateMany({ user: req.user._id }, { isDefault: false });
  }

  for (const field of ADDRESS_ALLOWED_FIELDS) {
    if (req.body[field] !== undefined) address[field] = req.body[field];
  }

  await address.save();
  res.status(200).json({ success: true, message: 'Address updated.', address });
});

export const setDefaultAddress = asyncHandler(async (req, res) => {
  assertValidObjectId(req.params.id, 'address ID');
  const address = await Address.findOne({ _id: req.params.id, user: req.user._id });
  if (!address) {
    throw new AppError('Address not found.', 404);
  }
  await Address.updateMany({ user: req.user._id }, { isDefault: false });
  address.isDefault = true;
  await address.save();

  const addresses = await Address.find({ user: req.user._id }).sort({ isDefault: -1, createdAt: -1 });
  res.status(200).json({ success: true, message: 'Default address updated.', addresses });
});

export const deleteAddress = asyncHandler(async (req, res) => {
  assertValidObjectId(req.params.id, 'address ID');
  const address = await Address.findOneAndDelete({ _id: req.params.id, user: req.user._id });
  if (!address) {
    throw new AppError('Address not found.', 404);
  }

  if (address.isDefault) {
    const nextDefault = await Address.findOne({ user: req.user._id }).sort({ createdAt: -1 });
    if (nextDefault) {
      nextDefault.isDefault = true;
      await nextDefault.save();
    }
  }

  res.status(200).json({ success: true, message: 'Address deleted.' });
});
