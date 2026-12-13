import { lazy, Suspense, useEffect, useState } from "react";
import AppLayout from "./components/AppLayout";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { ThemeProvider } from "./contexts/ThemeContext";
import AuthPage, { type AuthMode } from "./pages/AuthPage";
import AnalysisHistoryPage, {
  type AnalysisHistoryScope,
} from "./pages/AnalysisHistoryPage";
import RecentRequirementsPage from "./pages/RecentRequirementsPage";
import HomePage from "./pages/HomePage";
import WelcomePage from "./pages/WelcomePage";
import SavedAnalysisPage from "./pages/SavedAnalysisPage";
import { authenticationExpiredEvent } from "./services/authEvents";
import { navigateTo, usePathname } from "./services/navigation";
import ClientPortalPage from "./pages/ClientPortalPage";
import PrivacyNoticePage from "./pages/PrivacyNoticePage";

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
  } = useAuth();
  const pathname = usePathname();
  const [sessionExpired, setSessionExpired] = useState(false);
  const analysisHistoryScope: AnalysisHistoryScope | undefined =
    pathname === "/history/recent/needs-review"
      ? "needs-review"
      : undefined;
  const isRecentRequirementsPath =
    pathname === "/history/recent/requirements";
  const isAnalysisHistoryPath =
    pathname === "/history" || analysisHistoryScope !== undefined;
  const isPrivacyPath = pathname === "/privacy";
  const isWelcomePath = pathname === "/welcome";
  const isAuthPath = pathname === "/login" || pathname === "/signup";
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
    if (
      status === "unauthenticated" &&
      pathname !== "/" &&
      !isWelcomePath &&
      !isAuthPath &&
      !isPortalPath &&
      !isPrivacyPath
    ) {
      navigateTo("/login", true);
    } else if (
      status === "authenticated" &&
      (pathname === "/login" || pathname === "/signup")
    ) {
      navigateTo("/", true);
    }
  }, [status, isAuthPath, isPortalPath, isPrivacyPath, isWelcomePath, pathname]);

  if (isPrivacyPath) {
    return (
      <AppLayout>
        <PrivacyNoticePage />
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
    if (pathname === "/" || isWelcomePath) {
      return (
        <AppLayout>
          <WelcomePage />
        </AppLayout>
      );
    }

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
      {isWelcomePath ? (
        <WelcomePage isAuthenticated />
      ) : isLatestAnalysisJsonPath && LatestAnalysisJsonPage ? (
        <Suspense
          fallback={
            <p className="px-5 py-12 text-center text-sm text-[var(--br-color-text-muted)]" role="status">
              Loading development inspector...
            </p>
          }
        >
          <LatestAnalysisJsonPage />
        </Suspense>
      ) : isAnalysisHistoryPath ? (
        <AnalysisHistoryPage
          key={pathname}
          scope={analysisHistoryScope}
        />
      ) : isRecentRequirementsPath ? (
        <RecentRequirementsPage key={pathname} />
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
