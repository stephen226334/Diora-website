import axios from 'axios';

/**
 * Resolves and normalizes the backend API base URL from Vite environment variables.
 * - Accepts either a bare backend origin (e.g. "https://diora-api.vercel.app")
 *   or a full API base (e.g. "https://diora-api.vercel.app/api" or "/api").
 * - Strips trailing slashes and guarantees a single "/api" suffix without duplicates.
 * - Never falls back to localhost in production; defaults safely to same-origin "/api"
 *   so the app never crashes to a blank screen if VITE_API_URL is not yet configured.
 */
const resolveApiConfig = () => {
  const rawEnvUrl = (import.meta.env.VITE_API_URL || '').trim();

  if (!rawEnvUrl) {
    if (import.meta.env.PROD) {
      console.warn(
        '[DIORA] VITE_API_URL is not set. Using same-origin "/api". If your backend is deployed as a separate Vercel project, set VITE_API_URL=https://<your-backend>.vercel.app in Vercel Frontend Environment Variables and redeploy.'
      );
    }
    return {
      apiUrl: '/api',
      serverOrigin: '',
      isConfigured: false,
    };
  }

  const cleaned = rawEnvUrl.replace(/\/+$/, '');
  const apiUrl = cleaned === '/api' || cleaned.endsWith('/api') ? cleaned : `${cleaned}/api`;
  const serverOrigin = apiUrl === '/api' ? '' : apiUrl.replace(/\/api$/, '');

  return { apiUrl, serverOrigin, isConfigured: true };
};

const { apiUrl: API_URL, serverOrigin: SERVER_ORIGIN, isConfigured: IS_API_CONFIGURED } =
  resolveApiConfig();

export { API_URL, SERVER_ORIGIN, IS_API_CONFIGURED };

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
  (response) => {
    const contentType = String(response?.headers?.['content-type'] || '').toLowerCase();
    if (typeof response.data === 'string' && contentType.includes('text/html')) {
      return Promise.reject(
        new Error(
          'Backend API is not connected. Set VITE_API_URL to your deployed backend URL in Vercel Environment Variables and redeploy.'
        )
      );
    }
    return response;
  },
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
