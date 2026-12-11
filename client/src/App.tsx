import { lazy, Suspense, useEffect, useState } from "react";
import AppLayout from "./components/AppLayout";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { ThemeProvider } from "./contexts/ThemeContext";
import AuthPage, { type AuthMode } from "./pages/AuthPage";
import AnalysisHistoryPage from "./pages/AnalysisHistoryPage";
import HomePage from "./pages/HomePage";
import SavedAnalysisPage from "./pages/SavedAnalysisPage";
import { authenticationExpiredEvent } from "./services/authEvents";
import { navigateTo, usePathname } from "./services/navigation";
import ClientPortalPage from "./pages/ClientPortalPage";
import ForgotPasswordPage from "./pages/ForgotPasswordPage";
import ResetPasswordPage from "./pages/ResetPasswordPage";

const LatestAnalysisJsonPage = import.meta.env.DEV
  ? lazy(() => import("./pages/LatestAnalysisJsonPage"))
  : null;

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </ThemeProvider>
  );
}

function AppRoutes() {
  const {
    status,
    user,
    errorMessage,
    retrySessionRestore,
    signup,
    login,
    invalidateSessionAfterPasswordReset,
  } = useAuth();
  const pathname = usePathname();
  const [sessionExpired, setSessionExpired] = useState(false);
  const isForgotPasswordPath = pathname === "/forgot-password";
  const isResetPasswordPath = pathname === "/reset-password";
  const isAuthPath =
    pathname === "/login" ||
    pathname === "/signup" ||
    isForgotPasswordPath ||
    isResetPasswordPath;
  const isPortalPath = /^\/portal\/[^/]+$/.test(pathname);
  const savedAnalysisMatch = pathname.match(/^\/analyses\/([^/]+)$/);
  const clientPortalMatch = pathname.match(/^\/portal\/([^/]+)$/);
  const isLatestAnalysisJsonPath =
    import.meta.env.DEV && pathname === "/dev/latest-analysis-json";

  useEffect(() => {
    function handleSessionExpired() {
      setSessionExpired(true);
      navigateTo("/login?reason=expired", true);
    }
    window.addEventListener(
      authenticationExpiredEvent,
      handleSessionExpired,
    );
    return () =>
      window.removeEventListener(
        authenticationExpiredEvent,
        handleSessionExpired,
      );
  }, []);

  useEffect(() => {
    if (status === "unauthenticated" && !isAuthPath && !isPortalPath) {
      navigateTo("/login", true);
    } else if (
      status === "authenticated" &&
      (pathname === "/login" || pathname === "/signup")
    ) {
      navigateTo("/", true);
    }
  }, [status, isAuthPath, isPortalPath, pathname]);

  if (isForgotPasswordPath) {
    return (
      <AppLayout>
        <ForgotPasswordPage />
      </AppLayout>
    );
  }
  if (isResetPasswordPath) {
    return (
      <AppLayout>
        <ResetPasswordPage
          onPasswordReset={invalidateSessionAfterPasswordReset}
        />
      </AppLayout>
    );
  }

  if (clientPortalMatch) {
    return (
      <AppLayout>
        <ClientPortalPage token={clientPortalMatch[1]} />
      </AppLayout>
    );
  }

  if (status === "checking") {
    return (
      <AppLayout>
        <div className="flex min-h-[50vh] items-center justify-center px-5">
          <p className="text-sm font-medium text-slate-600" role="status">
            Restoring your BriefReady session...
          </p>
        </div>
      </AppLayout>
    );
  }

  if (status === "error") {
    return (
      <AppLayout>
        <section className="mx-auto flex min-h-[50vh] max-w-xl flex-col items-center justify-center px-5 text-center">
          <h1 className="text-2xl font-bold text-slate-950">
            We couldn&apos;t restore your session
          </h1>
          <p className="mt-3 text-sm leading-6 text-slate-600" role="alert">
            {errorMessage}
          </p>
          <button
            type="button"
            onClick={retrySessionRestore}
            className="br-btn br-btn-primary mt-6"
          >
            Try again
          </button>
        </section>
      </AppLayout>
    );
  }

  if (status === "unauthenticated" || !user) {
    const mode: AuthMode = pathname === "/signup" ? "signup" : "login";
    const onSubmit = mode === "signup" ? signup : login;
    return (
      <AppLayout>
        <AuthPage
          mode={mode}
          sessionExpired={
            sessionExpired ||
            (mode === "login" &&
              new URLSearchParams(window.location.search).get("reason") ===
                "expired")
          }
          onSwitchMode={(nextMode) =>
            navigateTo(nextMode === "signup" ? "/signup" : "/login")
          }
          onSubmit={onSubmit}
        />
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      {isLatestAnalysisJsonPath && LatestAnalysisJsonPage ? (
        <Suspense
          fallback={
            <p className="px-5 py-12 text-center text-sm text-[var(--br-color-text-muted)]" role="status">
              Loading development inspector...
            </p>
          }
        >
          <LatestAnalysisJsonPage />
        </Suspense>
      ) : pathname === "/history" ? (
        <AnalysisHistoryPage />
      ) : savedAnalysisMatch ? (
        <SavedAnalysisPage
          key={savedAnalysisMatch[1]}
          analysisId={savedAnalysisMatch[1]}
        />
      ) : (
        <HomePage />
      )}
    </AppLayout>
  );
}
