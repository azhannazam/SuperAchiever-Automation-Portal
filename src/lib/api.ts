import { supabase } from "@/integrations/supabase/client";

// Base URL of the Python (FastAPI) backend.
// Set VITE_API_BASE_URL in .env (local) or in the hosting dashboard (production).
const raw = import.meta.env.VITE_API_BASE_URL as string | undefined;

export const API_BASE_URL = (raw && raw.trim() ? raw.trim() : "http://127.0.0.1:8000").replace(/\/+$/, "");


/**
 * fetch() to the backend with the signed-in user's login token attached. The backend
 * accepts only admins; anyone else gets 401/403.
 */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const { data } = await supabase.auth.getSession();
  const headers = new Headers(init.headers);
  const token = data.session?.access_token;
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return fetch(`${API_BASE_URL}${path}`, { ...init, headers });
}
