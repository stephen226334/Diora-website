import Address from '../models/Address.js';
import AppError from '../utils/AppError.js';
import asyncHandler from '../utils/asyncHandler.js';

export const getAddresses = asyncHandler(async (req, res) => {
  const addresses = await Address.find({ user: req.user._id }).sort({ isDefault: -1, createdAt: -1 });
  res.status(200).json({ success: true, addresses });
});

export const createAddress = asyncHandler(async (req, res) => {
  const { label, fullName, phone, line1, line2, landmark, city, state, postalCode, country, isDefault } = req.body;
  if (!fullName || !phone || !line1 || !city || !state || !postalCode) {
    throw new AppError('Please fill in all required address fields.', 400);
  }

  const count = await Address.countDocuments({ user: req.user._id });
  const shouldBeDefault = count === 0 || Boolean(isDefault);

  if (shouldBeDefault) {
    await Address.updateMany({ user: req.user._id }, { isDefault: false });
  }

  const address = await Address.create({
    user: req.user._id,
    label: label || 'Home',
    fullName,
    phone,
    line1,
    line2: line2 || '',
    landmark: landmark || '',
    city,
    state,
    postalCode,
    country: country || 'India',
    isDefault: shouldBeDefault,
  });

  res.status(201).json({
    success: true,
    message: 'Address saved.',
    address,
  });
});

export const updateAddress = asyncHandler(async (req, res) => {
  const address = await Address.findOne({ _id: req.params.id, user: req.user._id });
  if (!address) {
    throw new AppError('Address not found.', 404);
  }

  if (req.body.isDefault) {
    await Address.updateMany({ user: req.user._id }, { isDefault: false });
  }

  const fields = ['label', 'fullName', 'phone', 'line1', 'line2', 'landmark', 'city', 'state', 'postalCode', 'country', 'isDefault'];
  for (const field of fields) {
    if (req.body[field] !== undefined) address[field] = req.body[field];
  }

  await address.save();
  res.status(200).json({ success: true, message: 'Address updated.', address });
});

export const setDefaultAddress = asyncHandler(async (req, res) => {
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
