import { useState, type ReactNode } from "react";
import { useAuth } from "../contexts/AuthContext";
import Footer from "./Footer";
import Navbar from "./Navbar";

type AppLayoutProps = {
  children: ReactNode;
};

export default function AppLayout({ children }: AppLayoutProps) {
  const { status } = useAuth();
  const isAuthenticated = status === "authenticated";
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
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
        onToggleSidebar={() =>
          setIsSidebarCollapsed((collapsed) => !collapsed)
        }
      />
      <div className="br-app-content">
        <main id="main-content" tabIndex={-1} className="br-focusable">
          {children}
        </main>
        <Footer />
      </div>
    </div>
  );
}
