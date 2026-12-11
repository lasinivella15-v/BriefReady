import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  AuthRequestError,
  getCurrentUser,
  login as loginRequest,
  logout as logoutRequest,
  signup as signupRequest,
  type AuthenticatedUser,
} from "../services/authService";
import { authenticationExpiredEvent } from "../services/authEvents";

type AuthStatus =
  | "checking"
  | "authenticated"
  | "unauthenticated"
  | "error";

interface AuthContextValue {
  status: AuthStatus;
  user: AuthenticatedUser | null;
  errorMessage: string;
  retrySessionRestore: () => void;
  signup: (email: string, password: string) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  invalidateSessionAfterPasswordReset: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("checking");
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [restoreAttempt, setRestoreAttempt] = useState(0);

  useEffect(() => {
    let active = true;

    async function restoreSession() {
      setStatus("checking");
      setErrorMessage("");
      try {
        const currentUser = await getCurrentUser();
        if (!active) {
          return;
        }
        setUser(currentUser);
        setStatus(currentUser ? "authenticated" : "unauthenticated");
      } catch (error) {
        if (!active) {
          return;
        }
        setUser(null);
        setErrorMessage(
          error instanceof AuthRequestError
            ? error.message
            : "Couldn't restore your session. Please try again.",
        );
        setStatus("error");
      }
    }

    void restoreSession();
    return () => {
      active = false;
    };
  }, [restoreAttempt]);

  useEffect(() => {
    function handleAuthenticationExpired() {
      setUser(null);
      setStatus("unauthenticated");
      setErrorMessage("");
    }
    window.addEventListener(
      authenticationExpiredEvent,
      handleAuthenticationExpired,
    );
    return () =>
      window.removeEventListener(
        authenticationExpiredEvent,
        handleAuthenticationExpired,
      );
  }, []);

  const retrySessionRestore = useCallback(() => {
    setRestoreAttempt((attempt) => attempt + 1);
  }, []);

  const signup = useCallback(async (email: string, password: string) => {
    const authenticatedUser = await signupRequest({ email, password });
    setUser(authenticatedUser);
    setStatus("authenticated");
    setErrorMessage("");
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const authenticatedUser = await loginRequest({ email, password });
    setUser(authenticatedUser);
    setStatus("authenticated");
    setErrorMessage("");
  }, []);

  const logout = useCallback(async () => {
    await logoutRequest();
    setUser(null);
    setStatus("unauthenticated");
    setErrorMessage("");
  }, []);

  const invalidateSessionAfterPasswordReset = useCallback(() => {
    setUser(null);
    setStatus("unauthenticated");
    setErrorMessage("");
  }, []);

  const value = useMemo(
    () => ({
      status,
      user,
      errorMessage,
      retrySessionRestore,
      signup,
      login,
      logout,
      invalidateSessionAfterPasswordReset,
    }),
    [
      status,
      user,
      errorMessage,
      retrySessionRestore,
      signup,
      login,
      logout,
      invalidateSessionAfterPasswordReset,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider.");
  }
  return context;
}
