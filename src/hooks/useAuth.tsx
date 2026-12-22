import { createContext, useCallback, useContext, useEffect, useRef, useState, ReactNode } from "react";
import { User, Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { linkMyAgentProfile, normalizeAgentCode, type LinkResult } from "@/lib/accountLink";

type AppRole = "admin" | "agent";

/** "loading" until known; "linked" when profiles.id = this login; "unlinked" otherwise. */
export type ProfileStatus = "loading" | "linked" | "unlinked";

export interface MyProfile {
  agent_code: string;
  full_name: string | null;
  rank: string | null;
  status: string | null;
}

interface AuthContextType {
  user: User | null;
  session: Session | null;
  role: AppRole | null;
  /** Single source of truth for admin checks across the app. */
  isAdmin: boolean;
  /** True until the session AND (for a logged-in user) the role are known. */
  isLoading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signUp: (email: string, password: string, fullName: string, agentCode: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
  /** The agent profile linked to this login (null for admins without one / unlinked agents). */
  profile: MyProfile | null;
  profileStatus: ProfileStatus;
  /** Why the automatic link after sign-up failed, if it did. */
  linkError: string | null;
  /** Link this login to an agent code (email must match the master listing). */
  linkAgent: (agentCode: string) => Promise<LinkResult>;
  refreshProfile: () => Promise<void>;
  /** Send a password reset email. */
  requestPasswordReset: (email: string) => Promise<{ error: Error | null }>;
  /** Set a new password (after following the reset link). */
  updatePassword: (password: string) => Promise<{ error: Error | null }>;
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
  const [profile, setProfile] = useState<MyProfile | null>(null);
  const [profileStatus, setProfileStatus] = useState<ProfileStatus>("loading");
  const [linkError, setLinkError] = useState<string | null>(null);
  const roleLoadedFor = useRef<string | null>(null);
  const currentUserId = useRef<string | null>(null);
  const autoLinkTried = useRef<string | null>(null);

  const loadProfile = useCallback(async (u: User | null) => {
    if (!u) {
      setProfile(null);
      setProfileStatus("unlinked");
      return;
    }
    const { data, error } = await supabase
      .from("profiles")
      .select("agent_code, full_name, rank, status")
      .eq("id", u.id)
      .maybeSingle();
    if (currentUserId.current !== u.id) return; // user changed meanwhile
    if (error) console.error("Error loading profile:", error);
    if (data) {
      setProfile(data);
      setProfileStatus("linked");
      setLinkError(null);
      return;
    }
    // Not linked yet: try the agent code typed at sign-up, once per login.
    const pending = typeof u.user_metadata?.agent_code === "string" ? u.user_metadata.agent_code : "";
    if (pending && autoLinkTried.current !== u.id) {
      autoLinkTried.current = u.id;
      const result = await linkMyAgentProfile(pending);
      if (currentUserId.current !== u.id) return;
      if (result.ok) {
        await loadProfile(u);
        return;
      }
      setLinkError(result.message ?? null);
    }
    setProfile(null);
    setProfileStatus("unlinked");
  }, []);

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
        setProfile(null);
        setProfileStatus("unlinked");
        setLinkError(null);
        setIsLoading(false);
        return;
      }
      // Only refetch (and show loading) when the signed-in user actually changes,
      // not on every token refresh.
      if (roleLoadedFor.current !== next.user.id) {
        setIsLoading(true);
        setProfileStatus("loading");
        const nextUser = next.user;
        // Defer: Supabase recommends not awaiting other calls inside the listener.
        setTimeout(() => {
          fetchUserRole(nextUser.id);
          loadProfile(nextUser);
        }, 0);
      }
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, next) => applySession(next));
    supabase.auth.getSession().then(({ data: { session: current } }) => applySession(current));

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [loadProfile]);

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error as Error | null };
  };

  const signUp = async (email: string, password: string, fullName: string, agentCode: string) => {
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/auth`,
        // agent_code is used to link the profile after the first sign-in (email must match).
        data: { full_name: fullName, agent_code: normalizeAgentCode(agentCode) },
      },
    });
    return { error: error as Error | null };
  };

  const linkAgent = async (agentCode: string): Promise<LinkResult> => {
    const result = await linkMyAgentProfile(agentCode);
    if (result.ok) await loadProfile(user);
    else setLinkError(result.message ?? null);
    return result;
  };

  const refreshProfile = async () => loadProfile(user);

  const requestPasswordReset = async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    return { error: error as Error | null };
  };

  const updatePassword = async (password: string) => {
    const { error } = await supabase.auth.updateUser({ password });
    return { error: error as Error | null };
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setRole(null);
  };

  const isAdmin = role === "admin" || (!!user?.email && ADMIN_EMAILS.includes(user.email.toLowerCase()));

  return (
    <AuthContext.Provider
      value={{
        user, session, role, isAdmin, isLoading, signIn, signUp, signOut,
        profile, profileStatus, linkError, linkAgent, refreshProfile, requestPasswordReset, updatePassword,
      }}
    >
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
