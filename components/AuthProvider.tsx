"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase, type Profile } from "@/lib/supabase";

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  bannedNotice: string | null;
  clearBannedNotice: () => void;
  authModalOpen: boolean;
  openAuthModal: () => void;
  closeAuthModal: () => void;
  passwordRecoveryMode: boolean;
  clearPasswordRecoveryMode: () => void;
  passwordChangedToast: string | null;
  notifyPasswordChanged: (msg?: string) => void;
  clearPasswordChangedToast: () => void;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const BANNED_MESSAGE =
  "Tu cuenta está suspendida indefinidamente por un administrador. Se ha cerrado tu sesión automáticamente.";

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [bannedNotice, setBannedNotice] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [passwordRecoveryMode, setPasswordRecoveryMode] = useState(false);
  const [passwordChangedToast, setPasswordChangedToast] = useState<
    string | null
  >(null);

  const lastCheckedUserIdRef = useRef<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const notifyPasswordChanged = useCallback((msg?: string) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setPasswordChangedToast(
      msg ??
        "¡Contraseña actualizada! Hemos enviado una notificación de seguridad a tu correo electrónico."
    );
    toastTimerRef.current = window.setTimeout(() => {
      setPasswordChangedToast(null);
      toastTimerRef.current = null;
    }, 8000);
  }, []);

  const clearPasswordChangedToast = useCallback(() => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setPasswordChangedToast(null);
  }, []);

  const loadProfileAndCheckBan = useCallback(
    async (activeUser: User | null, force = false) => {
      if (!activeUser) {
        lastCheckedUserIdRef.current = null;
        setProfile(null);
        return;
      }

      if (!force && lastCheckedUserIdRef.current === activeUser.id) {
        return;
      }
      lastCheckedUserIdRef.current = activeUser.id;

      try {
        const { data, error } = await supabase
          .from("profiles")
          .select("*")
          .eq("id", activeUser.id)
          .maybeSingle();

        if (error) {
          setProfile({
            id: activeUser.id,
            full_name:
              (activeUser.user_metadata?.full_name as string | undefined) ??
              null,
            role: "neighbor",
            is_banned: false,
            muted_until: null,
          });
          return;
        }

        const fetchedProfile = data as Profile | null;

        if (fetchedProfile?.is_banned) {
          await supabase.auth.signOut();
          lastCheckedUserIdRef.current = null;
          setSession(null);
          setUser(null);
          setProfile(null);
          setBannedNotice(BANNED_MESSAGE);
          return;
        }

        if (fetchedProfile) {
          setProfile(fetchedProfile);
        } else {
          const fallbackName =
            (activeUser.user_metadata?.full_name as string | undefined) ?? null;
          setProfile({
            id: activeUser.id,
            full_name: fallbackName,
            role: "neighbor",
            is_banned: false,
            muted_until: null,
          });
        }
      } catch {
        setProfile({
          id: activeUser.id,
          full_name:
            (activeUser.user_metadata?.full_name as string | undefined) ?? null,
          role: "neighbor",
          is_banned: false,
          muted_until: null,
        });
      }
    },
    []
  );

  const refreshProfile = useCallback(async () => {
    const {
      data: { session: currentSession },
    } = await supabase.auth.getSession();
    setSession(currentSession);
    setUser(currentSession?.user ?? null);
    await loadProfileAndCheckBan(currentSession?.user ?? null, true);
  }, [loadProfileAndCheckBan]);

  useEffect(() => {
    let mounted = true;

    const init = async () => {
      try {
        const {
          data: { session: initialSession },
        } = await supabase.auth.getSession();
        if (!mounted) return;
        setSession(initialSession);
        setUser(initialSession?.user ?? null);
        await loadProfileAndCheckBan(initialSession?.user ?? null, true);
      } finally {
        if (mounted) setLoading(false);
      }
    };

    void init();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      setLoading(false);

      if (event === "PASSWORD_RECOVERY") {
        setPasswordRecoveryMode(true);
        setAuthModalOpen(true);
      }

      if (event === "INITIAL_SESSION") return;

      window.setTimeout(() => {
        if (mounted) {
          void loadProfileAndCheckBan(
            nextSession?.user ?? null,
            event === "SIGNED_IN" ||
              event === "USER_UPDATED" ||
              event === "PASSWORD_RECOVERY"
          );
        }
      }, 0);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [loadProfileAndCheckBan]);

  // Listen to live moderation updates (muted_until / is_banned) on the current user's profile
  useEffect(() => {
    if (!user?.id) return;

    const channel = supabase
      .channel(`profile-watch-${user.id}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "profiles",
          filter: `id=eq.${user.id}`,
        },
        (payload) => {
          const updated = payload.new as Profile | undefined;
          if (!updated) return;

          if (updated.is_banned) {
            void supabase.auth.signOut();
            lastCheckedUserIdRef.current = null;
            setSession(null);
            setUser(null);
            setProfile(null);
            setBannedNotice(BANNED_MESSAGE);
            return;
          }

          setProfile(updated);
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user?.id]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    lastCheckedUserIdRef.current = null;
    setSession(null);
    setUser(null);
    setProfile(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        session,
        user,
        profile,
        loading,
        bannedNotice,
        clearBannedNotice: () => setBannedNotice(null),
        authModalOpen,
        openAuthModal: () => setAuthModalOpen(true),
        closeAuthModal: () => setAuthModalOpen(false),
        passwordRecoveryMode,
        clearPasswordRecoveryMode: () => setPasswordRecoveryMode(false),
        passwordChangedToast,
        notifyPasswordChanged,
        clearPasswordChangedToast,
        refreshProfile,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth debe usarse dentro de AuthProvider");
  }
  return ctx;
}
