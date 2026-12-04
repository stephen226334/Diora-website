import axios from 'axios';

/**
 * Resolves and normalizes the backend API base URL from Vite environment variables.
 * - Accepts either a bare backend origin (e.g. "https://diora-api.vercel.app")
 *   or a full API base (e.g. "https://diora-api.vercel.app/api" or "/api").
 * - Strips trailing slashes and guarantees a single "/api" suffix without duplicates.
 * - Never falls back to localhost in production builds.
 */
const resolveApiConfig = () => {
  const rawEnvUrl = (import.meta.env.VITE_API_URL || '').trim();

  if (!rawEnvUrl) {
    if (import.meta.env.PROD) {
      throw new Error(
        'VITE_API_URL is not configured. Set VITE_API_URL in your deployment environment variables (e.g. https://your-backend.vercel.app).'
      );
    }
    // In local Vite dev, relative "/api" is proxied to the local Express backend via vite.config.js
    return {
      apiUrl: '/api',
      serverOrigin: '',
    };
  }

  const cleaned = rawEnvUrl.replace(/\/+$/, '');
  const apiUrl = cleaned === '/api' || cleaned.endsWith('/api') ? cleaned : `${cleaned}/api`;
  const serverOrigin = apiUrl === '/api' ? '' : apiUrl.replace(/\/api$/, '');

  return { apiUrl, serverOrigin };
};

const { apiUrl: API_URL, serverOrigin: SERVER_ORIGIN } = resolveApiConfig();

export { API_URL, SERVER_ORIGIN };

const api = axios.create({
  baseURL: API_URL,
  withCredentials: true,
  timeout: 20000,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('diora_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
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
  (response) => response,
  (error) => {
    if (error?.response?.status === 401) {
      const url = error?.config?.url || '';
      if (!url.includes('/auth/login') && !url.includes('/auth/register')) {
        localStorage.removeItem('diora_token');
      }
    }
    return Promise.reject(error);
  }
);

export default api;
