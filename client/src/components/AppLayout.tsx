import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  KeyRound,
  LoaderCircle,
  LogOut,
  MoreVertical,
  UserRoundPlus,
} from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { AuthRequestError } from "../services/authService";
import { navigateTo } from "../services/navigation";
import { getAvatarInitial } from "../utils/avatarInitial";
import ChangePasswordDialog from "./ChangePasswordDialog";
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
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const [passwordChangeMessage, setPasswordChangeMessage] = useState("");
  const profileRef = useRef<HTMLDivElement>(null);
  const profileButtonRef = useRef<HTMLButtonElement>(null);
  const profileDetailsRef = useRef<HTMLElement>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const accountMenuButtonRef = useRef<HTMLButtonElement>(null);
  const accountMenuPanelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isProfileOpen && !isAccountMenuOpen) {
      return;
    }

    function handleOutsideClick(event: MouseEvent) {
      if (event.target instanceof Node) {
        if (!profileRef.current?.contains(event.target)) {
          setIsProfileOpen(false);
        }
        if (!accountMenuRef.current?.contains(event.target)) {
          setIsAccountMenuOpen(false);
        }
      }
    }

    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [isProfileOpen, isAccountMenuOpen]);

  useEffect(() => {
    if (isProfileOpen) {
      profileDetailsRef.current?.focus();
    }
  }, [isProfileOpen]);

  useEffect(() => {
    if (!isAccountMenuOpen) {
      return;
    }
    accountMenuPanelRef.current
      ?.querySelector<HTMLButtonElement>('[role="menuitem"]')
      ?.focus();
  }, [isAccountMenuOpen]);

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

  function handleAccountMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!isAccountMenuOpen) {
      return;
    }

    const menuItems = Array.from(
      accountMenuPanelRef.current?.querySelectorAll<HTMLButtonElement>(
        '[role="menuitem"]',
      ) ?? [],
    );
    if (menuItems.length === 0) {
      return;
    }

    const currentIndex = menuItems.findIndex(
      (item) => item === document.activeElement,
    );
    let nextIndex: number | null = null;
    if (event.key === "ArrowDown") {
      nextIndex = (currentIndex + 1) % menuItems.length;
    } else if (event.key === "ArrowUp") {
      nextIndex =
        (currentIndex - 1 + menuItems.length) % menuItems.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = menuItems.length - 1;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      menuItems[nextIndex]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      setIsAccountMenuOpen(false);
      accountMenuButtonRef.current?.focus();
    }
  }

  function closeChangePasswordDialog() {
    setIsChangePasswordOpen(false);
    accountMenuButtonRef.current?.focus();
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
          onBlur={(event) => {
            if (
              event.relatedTarget instanceof Node &&
              !profileRef.current?.contains(event.relatedTarget)
            ) {
              setIsProfileOpen(false);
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
            aria-haspopup="dialog"
            onClick={() => {
              setIsAccountMenuOpen(false);
              setIsProfileOpen((open) => !open);
            }}
          >
            <span className="br-account-avatar" aria-hidden="true">
              {getAvatarInitial(undefined, email)}
            </span>
          </button>
          {isProfileOpen && (
            <section
              ref={profileDetailsRef}
              id="profile-details"
              className="br-app-header-profile-menu"
              role="dialog"
              aria-label="Profile details"
              tabIndex={-1}
            >
              <p className="br-app-header-profile-menu-title">Profile</p>
              <p className="br-app-header-profile-menu-caption">Signed in as</p>
              <p className="br-app-header-profile-menu-email">{email}</p>
            </section>
          )}
        </div>
        <div
          ref={accountMenuRef}
          className="br-app-header-account-menu"
          onKeyDown={handleAccountMenuKeyDown}
          onBlur={(event) => {
            if (
              event.relatedTarget instanceof Node &&
              !accountMenuRef.current?.contains(event.relatedTarget)
            ) {
              setIsAccountMenuOpen(false);
            }
          }}
        >
          <button
            ref={accountMenuButtonRef}
            type="button"
            aria-label="Account options"
            aria-expanded={isAccountMenuOpen}
            aria-controls="account-options-menu"
            aria-haspopup="menu"
            onClick={() => {
              setIsProfileOpen(false);
              setIsAccountMenuOpen((open) => !open);
            }}
            className="br-btn br-btn-secondary br-app-header-account-trigger"
          >
            <MoreVertical size={18} aria-hidden="true" />
          </button>
          {isAccountMenuOpen && (
            <div
              ref={accountMenuPanelRef}
              id="account-options-menu"
              className="br-app-header-account-panel"
              role="menu"
              aria-label="Account options"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setIsAccountMenuOpen(false);
                  void handleLogout();
                }}
                disabled={isLoggingOut}
                className="br-account-menu-item"
              >
                {isLoggingOut ? (
                  <LoaderCircle
                    className="animate-spin"
                    size={16}
                    aria-hidden="true"
                  />
                ) : (
                  <LogOut size={16} aria-hidden="true" />
                )}
                Logout
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setIsAccountMenuOpen(false);
                  void handleLogout();
                }}
                disabled={isLoggingOut}
                className="br-account-menu-item"
              >
                <UserRoundPlus size={16} aria-hidden="true" />
                Another account
              </button>
              <button
                type="button"
                role="menuitem"
                className="br-account-menu-item"
                onClick={() => {
                  setIsAccountMenuOpen(false);
                  setPasswordChangeMessage("");
                  setIsChangePasswordOpen(true);
                }}
              >
                <KeyRound size={16} aria-hidden="true" />
                Change password
              </button>
            </div>
          )}
        </div>
      </div>
      {logoutError && (
        <p
          className="br-alert br-alert-error br-app-header-error"
          role="alert"
        >
          {logoutError}
        </p>
      )}
      {passwordChangeMessage && (
        <p className="br-alert br-alert-success br-app-header-error" role="status">
          {passwordChangeMessage}
        </p>
      )}
      {isChangePasswordOpen && (
        <ChangePasswordDialog
          onClose={closeChangePasswordDialog}
          onSuccess={() =>
            setPasswordChangeMessage(
              "Password updated. Other active sessions have been signed out.",
            )
          }
        />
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
