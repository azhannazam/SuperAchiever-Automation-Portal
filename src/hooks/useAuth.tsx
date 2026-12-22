import { createContext, useContext, useEffect, useRef, useState, ReactNode } from "react";
import { User, Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

type AppRole = "admin" | "agent";

interface AuthContextType {
  user: User | null;
  session: Session | null;
  role: AppRole | null;
  /** Single source of truth for admin checks across the app. */
  isAdmin: boolean;
  /** True until the session AND (for a logged-in user) the role are known. */
  isLoading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signUp: (email: string, password: string, fullName: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Temporary bridge: user_roles is empty today, so the admin account is recognised
// by email. Configure with VITE_ADMIN_EMAILS (comma separated). Real enforcement
// must come from Supabase RLS / user_roles (Phase 6).
const ADMIN_EMAILS = (import.meta.env.VITE_ADMIN_EMAILS || "admin@superachiever.com")
  .split(",")
  .map((e: string) => e.trim().toLowerCase())
  .filter(Boolean);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [role, setRole] = useState<AppRole | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const roleLoadedFor = useRef<string | null>(null);
  const currentUserId = useRef<string | null>(null);

  useEffect(() => {
    let active = true;

    const fetchUserRole = async (userId: string) => {
      try {
        const { data, error } = await supabase
          .from("user_roles")
          .select("role")
          .eq("user_id", userId)
          .maybeSingle();
        if (error) throw error;
        if (active && currentUserId.current === userId) setRole(data?.role === "admin" ? "admin" : "agent");
      } catch (error) {
        console.error("Error fetching user role:", error);
        if (active && currentUserId.current === userId) setRole("agent");
      } finally {
        // Ignore results for a user who has since signed out / switched account.
        if (active && currentUserId.current === userId) {
          roleLoadedFor.current = userId;
          setIsLoading(false);
        }
      }
    };

    const applySession = (next: Session | null) => {
      setSession(next);
      setUser(next?.user ?? null);
      currentUserId.current = next?.user?.id ?? null;
      if (!next?.user) {
        roleLoadedFor.current = null;
        setRole(null);
        setIsLoading(false);
        return;
      }
      // Only refetch (and show loading) when the signed-in user actually changes,
      // not on every token refresh.
      if (roleLoadedFor.current !== next.user.id) {
        setIsLoading(true);
        const id = next.user.id;
        // Defer: Supabase recommends not awaiting other calls inside the listener.
        setTimeout(() => fetchUserRole(id), 0);
      }
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, next) => applySession(next));
    supabase.auth.getSession().then(({ data: { session: current } }) => applySession(current));

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error as Error | null };
  };

  const signUp = async (email: string, password: string, fullName: string) => {
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/auth`,
        data: { full_name: fullName },
      },
    });
    return { error: error as Error | null };
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setRole(null);
  };

  const isAdmin = role === "admin" || (!!user?.email && ADMIN_EMAILS.includes(user.email.toLowerCase()));

  return (
    <AuthContext.Provider value={{ user, session, role, isAdmin, isLoading, signIn, signUp, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
