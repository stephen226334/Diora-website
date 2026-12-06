const RAZORPAY_SDK_URL = 'https://checkout.razorpay.com/v1/checkout.js';

let loaderPromise = null;

/**
 * Dynamically loads Razorpay's official Checkout.js browser SDK on demand.
 * - Never embeds gateway secrets in the client bundle.
 * - Fails gracefully if offline or blocked so the checkout UI remains usable.
 */
export const loadRazorpayCheckout = (timeoutMs = 12000) => {
  if (typeof window === 'undefined') {
    return Promise.resolve(false);
  }
  if (typeof window.Razorpay === 'function') {
    return Promise.resolve(true);
  }
  if (loaderPromise) {
    return loaderPromise;
  }

  loaderPromise = new Promise((resolve) => {
    const existing = document.querySelector(`script[src="${RAZORPAY_SDK_URL}"]`);
    let settled = false;

    const finish = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (!ok) {
        loaderPromise = null;
      }
      resolve(ok);
    };

    const timer = setTimeout(() => finish(false), timeoutMs);

    if (existing) {
      existing.addEventListener('load', () => finish(typeof window.Razorpay === 'function'), {
        once: true,
      });
      existing.addEventListener('error', () => finish(false), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = RAZORPAY_SDK_URL;
    script.async = true;
    script.onload = () => finish(typeof window.Razorpay === 'function');
    script.onerror = () => {
      script.remove();
      finish(false);
    };
    document.body.appendChild(script);
  });

  return loaderPromise;
};
