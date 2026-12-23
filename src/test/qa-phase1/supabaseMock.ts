import { vi } from "vitest";

type Listener = (event: string, session: unknown) => void;

export const authState: {
  session: any;
  roleResult: Promise<{ data: any; error: any }> | null;
  listeners: Listener[];
} = { session: null, roleResult: null, listeners: [] };

export const roleQueries: string[] = [];

export const mockSupabase = {
  auth: {
    getSession: vi.fn(() => Promise.resolve({ data: { session: authState.session } })),
    onAuthStateChange: vi.fn((cb: Listener) => {
      authState.listeners.push(cb);
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    }),
    signOut: vi.fn(() => Promise.resolve({ error: null })),
    signInWithPassword: vi.fn(() => Promise.resolve({ error: null })),
    signUp: vi.fn(() => Promise.resolve({ error: null })),
  },
  from: vi.fn((table: string) => {
    const chain: any = {
      select: () => chain,
      eq: (_c: string, v: string) => {
        roleQueries.push(`${table}:${v}`);
        return chain;
      },
      order: () => chain,
      limit: () => chain,
      maybeSingle: () => authState.roleResult ?? Promise.resolve({ data: null, error: null }),
      single: () => authState.roleResult ?? Promise.resolve({ data: null, error: null }),
      then: (res: any) => Promise.resolve({ data: [], error: null }).then(res),
    };
    return chain;
  }),
};

export function makeSession(email: string, id = "user-1") {
  return { access_token: "t", user: { id, email } };
}

export function reset() {
  authState.session = null;
  authState.roleResult = null;
  authState.listeners = [];
  roleQueries.length = 0;
}
