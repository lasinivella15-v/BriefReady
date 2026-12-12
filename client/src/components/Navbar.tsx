import { useRef, useState } from "react";
import {
  ArrowUpRight,
  Braces,
  FilePlus2,
  History,
  Home,
  LogOut,
  LoaderCircle,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Sun,
  X,
} from "lucide-react";
import BriefReadyMark from "./BriefReadyMark";
import NotificationBell from "./NotificationBell";
import { useAuth } from "../contexts/AuthContext";
import { useTheme } from "../contexts/ThemeContext";
import { AuthRequestError } from "../services/authService";
import {
  getPreferredScrollBehavior,
  navigateTo,
  shouldHandleClientNavigation,
  usePathname,
} from "../services/navigation";

type NavbarProps = {
  isSidebarCollapsed: boolean;
  onToggleSidebar: () => void;
};

export default function Navbar({
  isSidebarCollapsed,
  onToggleSidebar,
}: NavbarProps) {
  const { status, user, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const pathname = usePathname();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const isDashboard = pathname === "/";
  const isHistory =
    pathname === "/history" || pathname.startsWith("/analyses/");
  const isSignup = pathname === "/signup";
  const isAuthenticated = status === "authenticated" && user !== null;

  async function handleLogout() {
    setLogoutError("");
    setIsLoggingOut(true);
    try {
      await logout();
      setIsMenuOpen(false);
      navigateTo("/login", true);
    } catch (error) {
      setLogoutError(
        error instanceof AuthRequestError
          ? error.message
          : "Couldn't sign out. Please try again.",
      );
    } finally {
      setIsLoggingOut(false);
    }
  }

  function navigate(path: string) {
    if (isMenuOpen) {
      menuButtonRef.current?.focus();
    }
    setIsMenuOpen(false);
    navigateTo(path);
  }

  function startAnalysis() {
    if (isMenuOpen) {
      menuButtonRef.current?.focus();
    }
    setIsMenuOpen(false);
    if (isDashboard) {
      window.history.pushState(null, "", "/#request-input");
      document.getElementById("request-input")?.scrollIntoView({
        behavior: getPreferredScrollBehavior(),
      });
      return;
    }
    navigateTo("/#request-input");
  }

  const brand = (
    <a
      href="/"
      onClick={(event) => {
        if (!shouldHandleClientNavigation(event)) {
          return;
        }
        event.preventDefault();
        navigate("/");
      }}
      className="br-focusable br-shell-brand"
      aria-label="BriefReady dashboard"
      title="BriefReady"
    >
      <BriefReadyMark />
      <span className="min-w-0 br-sidebar-collapsible-text">
        <span className="br-shell-brand-name">BriefReady</span>
        <span className="br-shell-brand-caption">
          Requirements workspace
        </span>
      </span>
    </a>
  );

  if (!isAuthenticated) {
    return (
      <header className="br-shell-header">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3.5 sm:px-8 sm:py-4">
          {brand}
          <a
            href={isSignup ? "/login" : "/signup"}
            onClick={(event) => {
              if (!shouldHandleClientNavigation(event)) {
                return;
              }
              event.preventDefault();
              navigate(isSignup ? "/login" : "/signup");
            }}
            className="br-btn br-btn-primary min-h-10 px-3"
          >
            {isSignup ? "Log in" : "Create account"}
          </a>
        </div>
      </header>
    );
  }

  return (
    <header
      className={`br-auth-nav ${isMenuOpen ? "br-auth-nav-open" : ""}`}
      onKeyDown={(event) => {
        if (event.key === "Escape" && isMenuOpen) {
          setIsMenuOpen(false);
          menuButtonRef.current?.focus();
        }
      }}
    >
      <div className="br-auth-nav-top">
        {brand}
        <div className="br-auth-nav-actions">
          <NotificationBell />
          <button
            type="button"
            aria-label="Log out"
            onClick={() => void handleLogout()}
            disabled={isLoggingOut}
            className="br-btn br-btn-secondary br-auth-nav-logout"
          >
            {isLoggingOut ? (
              <LoaderCircle className="animate-spin" size={16} aria-hidden="true" />
            ) : (
              <LogOut size={16} aria-hidden="true" />
            )}
            <span className="br-sidebar-collapsible-text">
              Log out
            </span>
          </button>
          <button
            type="button"
            aria-label={
              isSidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"
            }
            aria-pressed={isSidebarCollapsed}
            aria-controls="primary-navigation"
            title={isSidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            onClick={onToggleSidebar}
            className="br-btn br-btn-secondary br-auth-nav-collapse"
          >
            {isSidebarCollapsed ? (
              <PanelLeftOpen size={17} aria-hidden="true" />
            ) : (
              <PanelLeftClose size={17} aria-hidden="true" />
            )}
          </button>
          <button
            ref={menuButtonRef}
            type="button"
            aria-label={isMenuOpen ? "Close navigation" : "Open navigation"}
            aria-expanded={isMenuOpen}
            aria-controls="primary-navigation"
            onClick={() => setIsMenuOpen((open) => !open)}
            className="br-btn br-btn-secondary br-auth-nav-toggle"
          >
            {isMenuOpen ? (
              <X size={19} aria-hidden="true" />
            ) : (
              <Menu size={19} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      <p className="br-auth-nav-label">Workspace</p>
      <nav
        id="primary-navigation"
        aria-label="Main navigation"
        className={`br-auth-nav-links ${isMenuOpen ? "is-open" : ""}`}
      >
        <div className="br-nav-item">
          <a
            href="/"
            aria-current={isDashboard ? "page" : undefined}
            aria-describedby={
              isSidebarCollapsed ? "nav-tooltip-dashboard" : undefined
            }
            onClick={(event) => {
              if (!shouldHandleClientNavigation(event)) {
                return;
              }
              event.preventDefault();
              navigate("/");
            }}
            className="br-nav-link"
          >
            <Home size={17} aria-hidden="true" />
            <span className="br-nav-link-label br-sidebar-collapsible-text">
              Dashboard
            </span>
          </a>
          {isSidebarCollapsed && (
            <span
              id="nav-tooltip-dashboard"
              className="br-nav-tooltip"
              role="tooltip"
            >
              Dashboard
            </span>
          )}
        </div>
        <div className="br-nav-item">
          <a
            href="/history"
            aria-current={isHistory ? "page" : undefined}
            aria-describedby={
              isSidebarCollapsed ? "nav-tooltip-history" : undefined
            }
            onClick={(event) => {
              if (!shouldHandleClientNavigation(event)) {
                return;
              }
              event.preventDefault();
              navigate("/history");
            }}
            className="br-nav-link"
          >
            <History size={17} aria-hidden="true" />
            <span className="br-nav-link-label br-sidebar-collapsible-text">
              Analysis history
            </span>
          </a>
          {isSidebarCollapsed && (
            <span
              id="nav-tooltip-history"
              className="br-nav-tooltip"
              role="tooltip"
            >
              Analysis history
            </span>
          )}
        </div>
        <div className="br-nav-item">
          <a
            href="/#request-input"
            aria-describedby={
              isSidebarCollapsed ? "nav-tooltip-new-analysis" : undefined
            }
            onClick={(event) => {
              if (!shouldHandleClientNavigation(event)) {
                return;
              }
              event.preventDefault();
              startAnalysis();
            }}
            className="br-nav-link br-nav-link-cta"
          >
            <FilePlus2 size={17} aria-hidden="true" />
            <span className="br-nav-link-label br-sidebar-collapsible-text">
              New analysis
            </span>
            <ArrowUpRight className="br-nav-link-arrow" size={15} aria-hidden="true" />
          </a>
          {isSidebarCollapsed && (
            <span
              id="nav-tooltip-new-analysis"
              className="br-nav-tooltip"
              role="tooltip"
            >
              New analysis
            </span>
          )}
        </div>
        {import.meta.env.DEV && (
          <div className="br-nav-item">
            <a
              href="/dev/latest-analysis-json"
              aria-current={
                pathname === "/dev/latest-analysis-json" ? "page" : undefined
              }
              aria-describedby={
                isSidebarCollapsed ? "nav-tooltip-latest-analysis-json" : undefined
              }
              onClick={(event) => {
                if (!shouldHandleClientNavigation(event)) {
                  return;
                }
                event.preventDefault();
                navigate("/dev/latest-analysis-json");
              }}
              className="br-nav-link"
            >
              <Braces size={17} aria-hidden="true" />
              <span className="br-nav-link-label br-sidebar-collapsible-text">
                Latest analysis JSON
              </span>
            </a>
            {isSidebarCollapsed && (
              <span
                id="nav-tooltip-latest-analysis-json"
                className="br-nav-tooltip"
                role="tooltip"
              >
                Latest analysis JSON
              </span>
            )}
          </div>
        )}
      </nav>

      <div className="br-auth-nav-footer">
        <div className="br-theme-switch" role="group" aria-label="Color theme">
          <button
            type="button"
            aria-label="Dark mode"
            aria-pressed={theme === "dark"}
            onClick={() => setTheme("dark")}
            className="br-theme-option"
          >
            <Moon size={15} aria-hidden="true" />
            <span className="br-sidebar-collapsible-text">Dark</span>
          </button>
          <button
            type="button"
            aria-label="Light mode"
            aria-pressed={theme === "light"}
            onClick={() => setTheme("light")}
            className="br-theme-option"
          >
            <Sun size={15} aria-hidden="true" />
            <span className="br-sidebar-collapsible-text">Light</span>
          </button>
        </div>

        <div className="br-auth-nav-account">
          <span className="br-account-avatar" aria-hidden="true">
            {user?.email.slice(0, 1).toUpperCase()}
          </span>
          <span
            className="br-account-details br-sidebar-collapsible-text"
            title={user?.email ?? ""}
          >
            <span className="br-account-caption">Signed in as</span>
            <span className="br-account-email">{user?.email}</span>
          </span>
        </div>
      </div>

      {logoutError && (
        <p className="br-alert br-alert-error br-auth-nav-error" role="alert">
          {logoutError}
        </p>
      )}
    </header>
  );
}
