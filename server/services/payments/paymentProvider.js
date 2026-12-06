import AppError from '../../utils/AppError.js';
import { getPaymentConfig } from '../../config/paymentConfig.js';
import { RazorpayProvider } from './razorpayProvider.js';

const providers = new Map([['razorpay', new RazorpayProvider()]]);

export const registerPaymentProvider = (name, providerInstance) => {
  const key = String(name || '').trim().toLowerCase();
  if (!key || !providerInstance) {
    throw new Error('Provider name and implementation are required.');
  }
  providers.set(key, providerInstance);
};

export const resetDefaultPaymentProviders = () => {
  providers.clear();
  providers.set('razorpay', new RazorpayProvider());
};

export const getPaymentProvider = (providerName = null) => {
  const target = String(providerName || getPaymentConfig().provider || 'razorpay')
    .trim()
    .toLowerCase();

  const provider = providers.get(target);
  if (!provider) {
    throw new AppError(`Payment provider "${target}" is not registered.`, 500);
  }
  return provider;
};
