// Base URL of the Python (FastAPI) backend.
// Set VITE_API_BASE_URL in .env (local) or in the hosting dashboard (production).
const raw = import.meta.env.VITE_API_BASE_URL as string | undefined;

export const API_BASE_URL = (raw && raw.trim() ? raw.trim() : "http://127.0.0.1:8000").replace(/\/+$/, "");
