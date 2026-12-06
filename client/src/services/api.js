import axios from 'axios';

/**
 * Resolves and normalizes the backend API base URL from Vite environment variables.
 * - Accepts either a bare backend origin (e.g. "https://api.example.com")
 *   or a full API base (e.g. "https://api.example.com/api" or "/api").
 * - Strips trailing slashes and guarantees a single "/api" suffix without duplicates.
 * - Never falls back to localhost in production; defaults safely to same-origin "/api".
 */
const isLoopbackUrl = (url = '') =>
  /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i.test(url);

const isBrowserLocalhost = () =>
  typeof window !== 'undefined' &&
  ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname);

const resolveApiConfig = () => {
  const rawEnvUrl = (import.meta.env.VITE_API_URL || '').trim();

  if (!rawEnvUrl) {
    if (import.meta.env.PROD && typeof console !== 'undefined') {
      console.info(
        '[DIORA] Using same-origin "/api" endpoint. For split frontend/backend deployments, configure VITE_API_URL in hosting environment variables and rebuild.'
      );
    }
    return {
      apiUrl: '/api',
      serverOrigin: '',
      isConfigured: false,
    };
  }

  const cleaned = rawEnvUrl.replace(/\/+$/, '');

  // Never allow a production storefront hosted on a non-local domain to call localhost
  if (import.meta.env.PROD && isLoopbackUrl(cleaned) && !isBrowserLocalhost()) {
    if (typeof console !== 'undefined') {
      console.warn(
        '[DIORA] Ignored loopback VITE_API_URL in production build; falling back to same-origin "/api". Update VITE_API_URL to your live backend HTTPS URL and redeploy.'
      );
    }
    return {
      apiUrl: '/api',
      serverOrigin: '',
      isConfigured: false,
    };
  }

  const apiUrl = cleaned === '/api' || cleaned.endsWith('/api') ? cleaned : `${cleaned}/api`;
  const serverOrigin = apiUrl === '/api' ? '' : apiUrl.replace(/\/api$/, '');

  return { apiUrl, serverOrigin, isConfigured: true };
};

const { apiUrl: API_URL, serverOrigin: SERVER_ORIGIN, isConfigured: IS_API_CONFIGURED } =
  resolveApiConfig();

export { API_URL, SERVER_ORIGIN, IS_API_CONFIGURED };

let inMemoryCsrfToken = '';
export const setInMemoryCsrfToken = (token = '') => {
  inMemoryCsrfToken = String(token || '');
};

const readCookie = (name) => {
  if (typeof document === 'undefined' || !document.cookie) return '';
  const prefix = `${name}=`;
  const parts = document.cookie.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }
  return '';
};

const MUTATING_METHODS = new Set(['post', 'put', 'patch', 'delete']);

const api = axios.create({
  baseURL: API_URL,
  withCredentials: true, // Uses HttpOnly `diora_token` cookie instead of localStorage
  timeout: 20000,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  const method = String(config.method || 'get').toLowerCase();
  if (MUTATING_METHODS.has(method)) {
    const csrfToken = readCookie('diora_csrf') || inMemoryCsrfToken;
    if (csrfToken) {
      config.headers['X-CSRF-Token'] = csrfToken;
    }
  }

  // Allow browser/Axios to generate multipart boundary automatically for FormData uploads
  if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
    if (typeof config.headers?.delete === 'function') {
      config.headers.delete('Content-Type');
    } else if (config.headers) {
      delete config.headers['Content-Type'];
    }
  }
  return config;
});

api.interceptors.response.use(
  (response) => {
    const contentType = String(response?.headers?.['content-type'] || '').toLowerCase();
    if (typeof response.data === 'string' && contentType.includes('text/html')) {
      return Promise.reject(
        new Error(
          'Backend API is not connected. Set VITE_API_URL to your deployed backend URL and rebuild.'
        )
      );
    }
    return response;
  },
  (error) => Promise.reject(error)
);

export default api;
