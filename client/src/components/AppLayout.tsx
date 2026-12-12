import { useEffect, useRef, useState, type ReactNode } from "react";
import { LoaderCircle, LogOut } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { AuthRequestError } from "../services/authService";
import { navigateTo } from "../services/navigation";
import Footer from "./Footer";
import Navbar from "./Navbar";
import NotificationBell from "./NotificationBell";

type AppLayoutProps = {
  children: ReactNode;
};

function AuthenticatedApplicationHeader({
  email,
  logout,
  onLogoutSuccess,
}: {
  email: string;
  logout: () => Promise<void>;
  onLogoutSuccess: () => void;
}) {
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);
  const profileButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isProfileOpen) {
      return;
    }

    function handleOutsideClick(event: MouseEvent) {
      if (
        event.target instanceof Node &&
        !profileRef.current?.contains(event.target)
      ) {
        setIsProfileOpen(false);
      }
    }

    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [isProfileOpen]);

  async function handleLogout() {
    setLogoutError("");
    setIsLoggingOut(true);
    try {
      await logout();
      onLogoutSuccess();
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

  return (
    <header className="br-app-header">
      <div className="br-app-header-controls">
        <NotificationBell />
        <div
          ref={profileRef}
          className="br-app-header-profile"
          onKeyDown={(event) => {
            if (event.key === "Escape" && isProfileOpen) {
              setIsProfileOpen(false);
              profileButtonRef.current?.focus();
            }
          }}
        >
          <button
            ref={profileButtonRef}
            type="button"
            className="br-btn br-btn-secondary br-auth-nav-account br-app-header-profile-button"
            aria-label="Profile"
            aria-expanded={isProfileOpen}
            aria-controls="profile-details"
            aria-haspopup="true"
            onClick={() => setIsProfileOpen((open) => !open)}
          >
            <span className="br-account-avatar" aria-hidden="true">
              {email.slice(0, 1).toUpperCase()}
            </span>
            <span className="br-account-details">
              <span className="br-account-caption">Signed in as</span>
              <span className="br-account-email">{email}</span>
            </span>
          </button>
          {isProfileOpen && (
            <section
              id="profile-details"
              className="br-app-header-profile-menu"
              aria-label="Profile details"
            >
              <p className="br-app-header-profile-menu-title">Profile</p>
              <p className="br-app-header-profile-menu-caption">Signed in as</p>
              <p className="br-app-header-profile-menu-email">{email}</p>
            </section>
          )}
        </div>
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
          <span>Log out</span>
        </button>
      </div>
      {logoutError && (
        <p
          className="br-alert br-alert-error br-app-header-error"
          role="alert"
        >
          {logoutError}
        </p>
      )}
    </header>
  );
}

export default function AppLayout({ children }: AppLayoutProps) {
  const { status, user, logout } = useAuth();
  const isAuthenticated = status === "authenticated" && user !== null;
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const shellClassName = [
    "br-app-shell",
    isAuthenticated && "br-app-shell-authenticated",
    isAuthenticated && isSidebarCollapsed && "br-app-shell-sidebar-collapsed",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={shellClassName}>
      <a
        href="#main-content"
        className="br-focusable sr-only z-50 rounded-md bg-slate-100 px-4 py-2 text-sm font-semibold text-indigo-700 shadow focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Skip to content
      </a>
      <Navbar
        isSidebarCollapsed={isSidebarCollapsed}
        isMenuOpen={isMenuOpen}
        onMenuOpenChange={setIsMenuOpen}
        onToggleSidebar={() =>
          setIsSidebarCollapsed((collapsed) => !collapsed)
        }
      />
      <div className="br-app-content">
        {isAuthenticated && (
          <AuthenticatedApplicationHeader
            email={user.email}
            logout={logout}
            onLogoutSuccess={() => setIsMenuOpen(false)}
          />
        )}
        <main id="main-content" tabIndex={-1} className="br-focusable">
          {children}
        </main>
        <Footer />
      </div>
    </div>
  );
}
