import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";

const user = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "person@example.test",
  createdAt: "2026-12-10T12:00:00.000Z",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function setPath(path: string) {
  window.history.replaceState(null, "", path);
}

function authenticatedFetch() {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    if (path === "/api/v1/auth/me") {
      return jsonResponse({ user });
    }
    if (
      path === "/api/v1/analyses?limit=5&offset=0" ||
      path === "/api/v1/analyses?limit=3&offset=0"
    ) {
      const limit = path.includes("limit=3") ? 3 : 5;
      return jsonResponse({
        analyses: [],
        pagination: {
          limit,
          offset: 0,
          total: 0,
          hasMore: false,
        },
      });
    }
    if (path === "/api/v1/analyses/latest") {
      return jsonResponse({ analysis: null });
    }
    if (path === "/api/v1/auth/logout") {
      return new Response(null, { status: 204 });
    }
    if (path === "/api/v1/auth/change-password") {
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected request: ${path} ${init?.method ?? "GET"}`);
  });
}

beforeEach(() => {
  setPath("/");
  window.localStorage.clear();
  document.documentElement.dataset.theme = "dark";
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  setPath("/");
});

describe("frontend authentication flow", () => {
  it("shows a public welcome page at the root and routes its CTA to sign in", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === "/api/v1/auth/me") {
        return jsonResponse({ error: { code: "UNAUTHENTICATED" } }, 401);
      }
      throw new Error(`Unexpected request: ${String(input)}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    expect(
      await screen.findByRole("heading", {
        name: "Hey, Welcome to BriefReady! 👋",
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Turn your ideas into clear requirements. Transform your project ideas into structured briefs, actionable requirements, and clear deliverables — all in one place.",
      ),
    ).toBeTruthy();
    expect(
      screen.queryByRole("heading", { name: "Sign in to BriefReady" }),
    ).toBeNull();
    expect(
      screen.queryByRole("link", { name: "Create account" }),
    ).toBeNull();
    expect(screen.queryByText("Create account")).toBeNull();

    fireEvent.click(
      screen.getByRole("link", {
        name: "Click Here to Enter BriefReady",
      }),
    );
    expect(
      await screen.findByRole("heading", { name: "Sign in to BriefReady" }),
    ).toBeTruthy();
    expect(window.location.pathname).toBe("/login");
  });

  it("lets an authenticated visitor on the welcome page continue to the dashboard", async () => {
    setPath("/welcome");
    const fetchMock = authenticatedFetch();
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    expect(
      await screen.findByRole("heading", {
        name: "Hey, Welcome to BriefReady! 👋",
      }),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("link", { name: "Continue to Dashboard" }),
    );

    expect(
      await screen.findByRole("heading", { name: "Welcome back" }),
    ).toBeTruthy();
    expect(window.location.pathname).toBe("/");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/analyses?limit=5&offset=0",
      { credentials: "include" },
    );
  });

  it("keeps the Create account navigation available on the sign-in page", async () => {
    setPath("/login");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === "/api/v1/auth/me") {
          return jsonResponse({ error: { code: "UNAUTHENTICATED" } }, 401);
        }
        throw new Error(`Unexpected request: ${String(input)}`);
      }),
    );
    render(<App />);

    fireEvent.click(await screen.findByRole("link", { name: "Create account" }));
    expect(
      await screen.findByRole("heading", {
        name: "Create your BriefReady account",
      }),
    ).toBeTruthy();
    expect(window.location.pathname).toBe("/signup");
  });

  it("shows a development-only latest-analysis inspector link and loads through the authenticated endpoint", async () => {
    const fetchMock = authenticatedFetch();
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    const inspectorLink = await screen.findByRole("link", {
      name: "Latest analysis JSON",
    });
    fireEvent.click(inspectorLink);

    expect(
      await screen.findByText("No saved analysis was found for this account."),
    ).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/analyses/latest",
      { credentials: "include" },
    );
  });

  it("defaults to dark mode and persists theme changes across app remounts", async () => {
    vi.stubGlobal("fetch", authenticatedFetch());
    const firstRender = render(<App />);

    await screen.findByRole("heading", { name: "Welcome back" });
    const darkModeButton = screen.getByRole("button", { name: "Dark mode" });
    const lightModeButton = screen.getByRole("button", { name: "Light mode" });
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(darkModeButton.getAttribute("aria-pressed")).toBe("true");
    expect(lightModeButton.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(lightModeButton);
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(window.localStorage.getItem("briefready-theme")).toBe("light");
    expect(lightModeButton.getAttribute("aria-pressed")).toBe("true");

    firstRender.unmount();
    vi.stubGlobal("fetch", authenticatedFetch());
    render(<App />);

    await screen.findByRole("heading", { name: "Welcome back" });
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(screen.getByRole("button", { name: "Light mode" }).getAttribute(
      "aria-pressed",
    )).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Dark mode" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(window.localStorage.getItem("briefready-theme")).toBe("dark");
  });

  it("validates and submits signup, then opens the protected dashboard", async () => {
    setPath("/signup");
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const path = String(input);
        if (path === "/api/v1/auth/me") {
          return jsonResponse({ error: { code: "UNAUTHENTICATED" } }, 401);
        }
        if (path === "/api/v1/auth/signup") {
          return jsonResponse({ user }, 201);
        }
        if (path === "/api/v1/analyses?limit=5&offset=0") {
          return jsonResponse({
            analyses: [],
            pagination: {
              limit: 5,
              offset: 0,
              total: 0,
              hasMore: false,
            },
          });
        }
        if (path === "/api/v1/analyses/latest") {
          return jsonResponse({ analysis: null });
        }
        throw new Error(`Unexpected request: ${path} ${init?.method ?? "GET"}`);
      },
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    await screen.findByRole("heading", {
      name: "Create your BriefReady account",
      level: 1,
    });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Enter a valid email address.",
    );
    expect(
      screen.getByLabelText("Email address").getAttribute("aria-invalid"),
    ).toBe("true");

    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: user.email },
    });
    expect(
      screen.getByLabelText("Email address").getAttribute("aria-invalid"),
    ).toBe("false");
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "short" },
    });
    fireEvent.change(screen.getByLabelText("Confirm password"), {
      target: { value: "short" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Password must be between 12 and 128 characters.",
    );
    expect(
      screen.getByLabelText("Password").getAttribute("aria-invalid"),
    ).toBe("true");

    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "correct horse battery staple" },
    });
    fireEvent.change(screen.getByLabelText("Confirm password"), {
      target: { value: "correct horse battery staple" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));

    expect(
      await screen.findByRole("heading", {
        name: "Start with your client's request",
      }),
    ).toBeTruthy();
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/auth/signup",
        expect.objectContaining({
          method: "POST",
          credentials: "include",
          body: JSON.stringify({
            email: user.email,
            password: "correct horse battery staple",
          }),
        }),
      );
    });
    fireEvent.click(await screen.findByRole("button", { name: "Profile" }));
    expect(screen.getByText(user.email)).toBeTruthy();
  });

  it("shows login failures safely and signs in after valid credentials", async () => {
    setPath("/login");
    let loginAttempts = 0;
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const path = String(input);
        if (path === "/api/v1/auth/me") {
          return jsonResponse({ error: { code: "UNAUTHENTICATED" } }, 401);
        }
        if (path === "/api/v1/auth/login") {
          loginAttempts += 1;
          if (loginAttempts === 1) {
            return jsonResponse(
              {
                error: {
                  code: "INVALID_CREDENTIALS",
                  message: "Sensitive backend detail",
                },
              },
              401,
            );
          }
          return jsonResponse({ user });
        }
        if (path === "/api/v1/analyses?limit=5&offset=0") {
          return jsonResponse({
            analyses: [],
            pagination: {
              limit: 5,
              offset: 0,
              total: 0,
              hasMore: false,
            },
          });
        }
        if (path === "/api/v1/analyses/latest") {
          return jsonResponse({ analysis: null });
        }
        if (path === "/api/v1/analyses?limit=5&offset=0") {
          return jsonResponse({
            analyses: [],
            pagination: {
              limit: 5,
              offset: 0,
              total: 0,
              hasMore: false,
            },
          });
        }
        throw new Error(`Unexpected request: ${path} ${init?.method ?? "GET"}`);
      },
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    await screen.findByRole("heading", {
      name: "Sign in to BriefReady",
      level: 1,
    });
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: user.email },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "correct horse battery staple" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Email or password is incorrect.",
    );
    expect(screen.queryByText("Sensitive backend detail")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(
      await screen.findByRole("heading", {
        name: "Start with your client's request",
      }),
    ).toBeTruthy();
    expect(loginAttempts).toBe(2);
  });

  it("shows safe signup errors and keeps the signup form available", async () => {
    setPath("/signup");
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === "/api/v1/auth/me") {
        return jsonResponse({ error: { code: "UNAUTHENTICATED" } }, 401);
      }
      if (String(input) === "/api/v1/auth/signup") {
        return jsonResponse(
          {
            error: {
              code: "EMAIL_ALREADY_REGISTERED",
              message: "Internal database details",
            },
          },
          409,
        );
      }
      throw new Error(`Unexpected request: ${String(input)}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    await screen.findByRole("heading", {
      name: "Create your BriefReady account",
    });
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: user.email },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "correct horse battery staple" },
    });
    fireEvent.change(screen.getByLabelText("Confirm password"), {
      target: { value: "correct horse battery staple" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));

    expect((await screen.findByRole("alert")).textContent).toContain(
      "An account with this email already exists. Try logging in.",
    );
    expect(screen.queryByText("Internal database details")).toBeNull();
    expect(
      screen.getByRole("heading", {
        name: "Create your BriefReady account",
      }),
    ).toBeTruthy();
  });

  it("reveals and hides signup passwords with accessible controls", async () => {
    setPath("/signup");
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === "/api/v1/auth/me") {
        return jsonResponse({ error: { code: "UNAUTHENTICATED" } }, 401);
      }
      throw new Error(`Unexpected request: ${String(input)}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    await screen.findByRole("heading", {
      name: "Create your BriefReady account",
    });
    const password = screen.getByLabelText("Password") as HTMLInputElement;
    const confirmPassword = screen.getByLabelText(
      "Confirm password",
    ) as HTMLInputElement;

    expect(password.type).toBe("password");
    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(password.type).toBe("text");
    expect(
      screen.getByRole("button", { name: "Hide password" }).getAttribute(
        "aria-pressed",
      ),
    ).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Hide password" }));
    expect(password.type).toBe("password");

    expect(confirmPassword.type).toBe("password");
    fireEvent.click(
      screen.getByRole("button", { name: "Show confirmation password" }),
    );
    expect(confirmPassword.type).toBe("text");
    fireEvent.click(
      screen.getByRole("button", { name: "Hide confirmation password" }),
    );
    expect(confirmPassword.type).toBe("password");
  });

  it("restores the session after refresh and logs out through the backend", async () => {
    const fetchMock = authenticatedFetch();
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    const profileButton = await screen.findByRole("button", {
      name: "Profile",
    });
    expect(profileButton.textContent?.trim()).toBe("P");
    expect(screen.queryByText(user.email)).toBeNull();
    fireEvent.click(profileButton);
    expect(await screen.findByText(user.email)).toBeTruthy();
    expect(screen.getByRole("main").getAttribute("tabindex")).toBe("-1");
    expect(
      await screen.findByRole("heading", {
        name: "Start with your client's request",
      }),
    ).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/auth/me", {
      credentials: "include",
    });

    fireEvent.click(screen.getByRole("button", { name: "Account options" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Logout" }));
    expect(await screen.findByRole("heading", { name: "Sign in to BriefReady" }))
      .toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/auth/logout", {
      method: "POST",
      credentials: "include",
    });
  });

  it("places account controls together in the top application header", async () => {
    const fetchMock = authenticatedFetch();
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    await screen.findByRole("heading", { name: "Welcome back" });
    const appHeader = document.querySelector(".br-app-header");

    expect(appHeader).toBeTruthy();
    const profileButton = appHeader?.querySelector(
      'button[aria-label="Profile"]',
    ) as HTMLButtonElement | null;
    expect(profileButton).toBeTruthy();
    expect(
      appHeader?.querySelector('[aria-label="Account options"]'),
    ).toBeTruthy();
    expect(appHeader?.textContent).not.toContain(user.email);
    expect(
      appHeader?.querySelector('[aria-label="Notifications"]'),
    ).toBeTruthy();
    expect(
      document.querySelectorAll('[aria-label="Account options"]'),
    ).toHaveLength(1);
    expect(
      document.querySelectorAll('[aria-label="Notifications"]'),
    ).toHaveLength(1);

    fireEvent.click(profileButton!);
    expect(profileButton?.getAttribute("aria-expanded")).toBe("true");
    const profileDetails = screen.getByRole("dialog", {
      name: "Profile details",
    });
    expect(profileDetails.textContent).toContain(user.email);

    fireEvent.keyDown(profileDetails, { key: "Escape" });
    expect(profileButton?.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(profileButton);
    fireEvent.click(profileButton!);
    fireEvent.mouseDown(document.body);
    expect(
      screen.queryByRole("dialog", { name: "Profile details" }),
    ).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Account options" }));
    const accountMenu = screen.getByRole("menu", { name: "Account options" });
    const logoutItem = screen.getByRole("menuitem", { name: "Logout" });
    await waitFor(() => expect(document.activeElement).toBe(logoutItem));
    fireEvent.keyDown(accountMenu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(
      screen.getByRole("menuitem", { name: "Another account" }),
    );
    fireEvent.keyDown(accountMenu, { key: "ArrowDown" });
    const changePassword = screen.getByRole("menuitem", {
      name: "Change password",
    });
    expect(document.activeElement).toBe(changePassword);
    fireEvent.click(changePassword);
    const changePasswordDialog = screen.getByRole("dialog", {
      name: "Change password",
    });
    expect(changePasswordDialog).toBeTruthy();
    expect(
      changePasswordDialog.closest(".br-password-dialog-backdrop")
        ?.parentElement,
    ).toBe(document.body);
    fireEvent.keyDown(changePasswordDialog, { key: "Escape" });
    expect(
      screen.queryByRole("dialog", { name: "Change password" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Account options" }),
    ).toBe(document.activeElement);
    expect(fetchMock).not.toHaveBeenCalledWith(
      "/api/v1/auth/logout",
      expect.anything(),
    );

    fireEvent.click(screen.getByRole("button", { name: "Account options" }));
    fireEvent.keyDown(
      screen.getByRole("menu", { name: "Account options" }),
      { key: "Escape" },
    );
    expect(
      screen.queryByRole("menu", { name: "Account options" }),
    ).toBeNull();
    fireEvent.mouseDown(document.body);
    expect(
      screen.queryByRole("menu", { name: "Account options" }),
    ).toBeNull();
  });

  it("uses the logout flow to reach login when another account is selected", async () => {
    const fetchMock = authenticatedFetch();
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    await screen.findByRole("heading", { name: "Welcome back" });
    fireEvent.click(screen.getByRole("button", { name: "Account options" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Another account" }));

    expect(
      await screen.findByRole("heading", { name: "Sign in to BriefReady" }),
    ).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/auth/logout", {
      method: "POST",
      credentials: "include",
    });
  });

  it("submits a password change through the authenticated API", async () => {
    const fetchMock = authenticatedFetch();
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    await screen.findByRole("heading", { name: "Welcome back" });
    fireEvent.click(screen.getByRole("button", { name: "Account options" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Change password" }));

    fireEvent.change(screen.getByLabelText("Current password"), {
      target: { value: "old secure password" },
    });
    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "new secure password" },
    });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "new secure password" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Update password" }),
    );

    expect(
      (await screen.findByRole("status")).textContent,
    ).toContain("Password updated. Other active sessions have been signed out.");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/auth/change-password",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        body: JSON.stringify({
          currentPassword: "old secure password",
          newPassword: "new secure password",
        }),
      }),
    );
  });

  it("does not submit mismatched new passwords", async () => {
    const fetchMock = authenticatedFetch();
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    await screen.findByRole("heading", { name: "Welcome back" });
    fireEvent.click(screen.getByRole("button", { name: "Account options" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Change password" }));
    fireEvent.change(screen.getByLabelText("Current password"), {
      target: { value: "old secure password" },
    });
    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "new secure password" },
    });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "different secure password" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Update password" }),
    );

    expect((await screen.findByRole("alert")).textContent).toContain(
      "The new passwords don't match.",
    );
    expect(fetchMock).not.toHaveBeenCalledWith(
      "/api/v1/auth/change-password",
      expect.anything(),
    );
  });

  it("routes the latest-three dashboard scope to its filtered history view", async () => {
    setPath("/history/recent/needs-review");
    const fetchMock = authenticatedFetch();
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    expect(
      await screen.findByRole("heading", {
        name: "Needs review in the latest three",
      }),
    ).toBeTruthy();
    expect(await screen.findByText("Nothing needs review right now")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/analyses?limit=3&offset=0",
      { credentials: "include" },
    );
  });

  it("routes the requirements destination to its dedicated records list", async () => {
    setPath("/history/recent/requirements");
    const fetchMock = authenticatedFetch();
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    expect(
      await screen.findByRole("heading", {
        name: "Requirements from the latest three",
      }),
    ).toBeTruthy();
    expect(await screen.findByText("No saved analyses are available yet."))
      .toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/analyses?limit=3&offset=0",
      { credentials: "include" },
    );
  });

  it("associates collapsed theme tooltips with their controls", async () => {
    vi.stubGlobal("fetch", authenticatedFetch());
    render(<App />);

    await screen.findByRole("heading", { name: "Welcome back" });
    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));

    const expectedTooltips = [
      { label: "Dark mode", id: "theme-tooltip-dark" },
      { label: "Light mode", id: "theme-tooltip-light" },
    ];

    for (const { label, id } of expectedTooltips) {
      const control = screen.getByRole("button", { name: label });
      const tooltip = document.getElementById(id);

      expect(control.getAttribute("aria-describedby")).toBe(id);
      expect(tooltip?.getAttribute("role")).toBe("tooltip");
      expect(tooltip?.textContent?.trim()).toBe(label);

      control.focus();
      expect(document.activeElement).toBe(control);
    }

    fireEvent.click(screen.getByRole("button", { name: "Expand sidebar" }));
    expect(document.querySelectorAll('[role="tooltip"]')).toHaveLength(0);
  });

  it("supports responsive navigation between dashboard, history, and new analysis", async () => {
    const fetchMock = authenticatedFetch();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));
    render(<App />);

    expect(await screen.findByRole("heading", { name: "Welcome back" }))
      .toBeTruthy();
    const menuButton = screen.getByRole("button", {
      name: "Open navigation",
    });
    expect(menuButton.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(menuButton);
    fireEvent.keyDown(menuButton, { key: "Escape" });
    expect(menuButton.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(menuButton);
    fireEvent.click(menuButton);
    expect(menuButton.getAttribute("aria-expanded")).toBe("true");
    const historyLink = screen.getByRole("link", {
      name: /analysis history/i,
    });
    expect(fireEvent.click(historyLink, { ctrlKey: true })).toBe(true);
    expect(window.location.pathname).toBe("/");

    expect(
      screen.getByRole("button", { name: "Close navigation" }).getAttribute(
        "aria-expanded",
      ),
    ).toBe("true");

    fireEvent.click(screen.getByRole("link", { name: /analysis history/i }));
    expect(
      await screen.findByRole("heading", { name: "Analysis history" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: /analysis history/i }).getAttribute(
        "aria-current",
      ),
    ).toBe("page");
    expect(
      screen.getByRole("link", { name: "Dashboard" }).getAttribute(
        "aria-current",
      ),
    ).toBeNull();

    fireEvent.click(screen.getByRole("link", { name: /new analysis/i }));
    expect(
      await screen.findByRole("heading", { name: "Welcome back" }),
    ).toBeTruthy();
    expect(window.location.hash).toBe("#request-input");
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenLastCalledWith({
      behavior: "auto",
    });
  });

  describe("Privacy Notice", () => {
    it("renders the public notice and footer link for signed-out visitors", async () => {
      setPath("/privacy");
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === "/api/v1/auth/me") {
          return jsonResponse({ error: { code: "UNAUTHENTICATED" } }, 401);
        }
        throw new Error(`Unexpected request: ${String(input)}`);
      });
      vi.stubGlobal("fetch", fetchMock);
      render(<App />);

      expect(
        await screen.findByRole("heading", {
          name: "Privacy Notice",
          level: 1,
        }),
      ).toBeTruthy();
      expect(
        screen.getByRole("heading", { name: "Information you provide" }),
      ).toBeTruthy();
      expect(
        screen.getByRole("heading", { name: "Retention and deletion" }),
      ).toBeTruthy();
      const sectionText = (name: string) =>
        screen
          .getByRole("region", { name })
          .textContent?.replace(/\s+/g, " ") ?? "";
      expect(sectionText("How analysis works")).toMatch(/store:\s*false/i);
      expect(sectionText("How analysis works")).toMatch(
        /does not guarantee Google.s retention or other handling practices/i,
      );
      expect(sectionText("What BriefReady stores")).toMatch(
        /hashes client network addresses and submitted email addresses.*in-memory rate-limit buckets/i,
      );
      expect(sectionText("What BriefReady stores")).toMatch(
        /raw addresses and email values are not stored in those buckets/i,
      );
      expect(sectionText("Security and its limits")).toMatch(
        /owner-facing account and analysis access is authenticated and scoped to the owning account/i,
      );
      expect(sectionText("Security and its limits")).toMatch(
        /clients can access limited clarification-portal functionality through valid invitation links/i,
      );
      expect(
        screen.getByText(
          /For privacy-related questions or concerns, please contact the administrator who provided you access to BriefReady\. No dedicated project privacy contact is currently published\./,
        ),
      ).toBeTruthy();
      expect(
        screen.getByRole("link", { name: "Privacy Notice" }),
      ).toBeTruthy();
    });

    it("navigates to the notice from the unauthenticated footer", async () => {
      setPath("/login");
      vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
          jsonResponse({ error: { code: "UNAUTHENTICATED" } }, 401),
        ),
      );
      render(<App />);

      await screen.findByRole("heading", { name: "Sign in to BriefReady" });
      fireEvent.click(screen.getByRole("link", { name: "Privacy Notice" }));

      expect(
        await screen.findByRole("heading", {
          name: "Privacy Notice",
          level: 1,
        }),
      ).toBeTruthy();
    });

    it("shows the footer link and navigates to the notice when authenticated", async () => {
      vi.stubGlobal("fetch", authenticatedFetch());
      render(<App />);

      await screen.findByRole("heading", { name: "Welcome back" });
      fireEvent.click(screen.getByRole("link", { name: "Privacy Notice" }));

      expect(
        await screen.findByRole("heading", {
          name: "Privacy Notice",
          level: 1,
        }),
      ).toBeTruthy();
    });
  });

  it("collapses and expands the desktop sidebar with an accessible toggle", async () => {
    vi.stubGlobal("fetch", authenticatedFetch());
    render(<App />);

    await screen.findByRole("heading", { name: "Welcome back" });
    const collapseButton = screen.getByRole("button", {
      name: "Collapse sidebar",
    });
    expect(collapseButton.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(collapseButton);
    const expandButton = screen.getByRole("button", {
      name: "Expand sidebar",
    });
    expect(expandButton.getAttribute("aria-pressed")).toBe("true");
    expect(
      document
        .querySelector(".br-app-shell")
        ?.classList.contains("br-app-shell-sidebar-collapsed"),
    ).toBe(true);

    fireEvent.click(expandButton);
    expect(
      document
        .querySelector(".br-app-shell")
        ?.classList.contains("br-app-shell-sidebar-collapsed"),
    ).toBe(false);
  });

  it("associates collapsed navigation tooltips with their links", async () => {
    vi.stubGlobal("fetch", authenticatedFetch());
    render(<App />);

    await screen.findByRole("heading", { name: "Welcome back" });
    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));

    const expectedTooltips = [
      { label: "Dashboard", id: "nav-tooltip-dashboard" },
      { label: "Analysis history", id: "nav-tooltip-history" },
      { label: "New analysis", id: "nav-tooltip-new-analysis" },
      {
        label: "Latest analysis JSON",
        id: "nav-tooltip-latest-analysis-json",
      },
    ];

    for (const { label, id } of expectedTooltips) {
      const link = screen.getByRole("link", { name: label });
      const tooltip = document.getElementById(id);

      expect(link.getAttribute("aria-describedby")).toBe(id);
      expect(tooltip?.getAttribute("role")).toBe("tooltip");
      expect(tooltip?.textContent?.trim()).toBe(label);

      fireEvent.mouseEnter(link);
      link.focus();
      expect(document.activeElement).toBe(link);
      expect(tooltip?.textContent?.trim()).toBe(label);
    }

    fireEvent.click(screen.getByRole("button", { name: "Expand sidebar" }));
    expect(document.querySelectorAll('[role="tooltip"]')).toHaveLength(0);
    for (const { label } of expectedTooltips) {
      expect(
        screen.getByRole("link", { name: label }).hasAttribute(
          "aria-describedby",
        ),
      ).toBe(false);
    }
  });

  it("opens a selected history item with the authenticated detail API", async () => {
    setPath("/history");
    const analysisId = "00000000-0000-4000-8000-000000000001";
    const savedAnalysis = {
      id: analysisId,
      createdAt: "2026-12-10T12:00:00.000Z",
      reviewRevision: "a".repeat(64),
      inputText: "A saved request from the history list.",
      extraction: { candidates: [] },
      reviewItems: [],
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path === "/api/v1/auth/me") {
        return jsonResponse({ user });
      }
      if (path === "/api/v1/analyses?limit=10&offset=0") {
        return jsonResponse({
          analyses: [
            {
              id: analysisId,
              description: "A saved request from the history list.",
              createdAt: savedAnalysis.createdAt,
              status: "needs_review",
              requirementCount: 0,
            },
          ],
          pagination: {
            limit: 10,
            offset: 0,
            total: 1,
            hasMore: false,
          },
        });
      }
      if (path === `/api/v1/analyses/${analysisId}`) {
        return jsonResponse(savedAnalysis);
      }
      throw new Error(`Unexpected request: ${path}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    fireEvent.click(
      await screen.findByRole("link", {
        name: "Open analysis: A saved request from the history list.",
      }),
    );
    expect(
      await screen.findByRole("heading", { name: "Analysis details" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: /analysis history/i }).getAttribute(
        "aria-current",
      ),
    ).toBe("page");
    expect(
      screen.getByText("A saved request from the history list."),
    ).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/v1/analyses/${analysisId}`,
      { credentials: "include" },
    );
    expect(window.location.pathname).toBe(`/analyses/${analysisId}`);
  });

  it("keeps the user signed in and shows a safe message if logout fails", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path === "/api/v1/auth/me") {
        return jsonResponse({ user });
      }
      if (path === "/api/v1/analyses/latest") {
        return jsonResponse({ analysis: null });
      }
      if (path === "/api/v1/analyses?limit=5&offset=0") {
        return jsonResponse({
          analyses: [],
          pagination: {
            limit: 5,
            offset: 0,
            total: 0,
            hasMore: false,
          },
        });
      }
      if (path === "/api/v1/auth/logout") {
        return jsonResponse(
          {
            error: {
              code: "INTERNAL_SERVER_ERROR",
              message: "Database path or query details",
            },
          },
          500,
        );
      }
      throw new Error(`Unexpected request: ${path}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: "Profile" }));
    expect(screen.getByText(user.email)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Account options" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Logout" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "BriefReady is having trouble right now. Please try again.",
    );
    expect(screen.queryByText("Database path or query details")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Profile" }));
    expect(screen.getByText(user.email)).toBeTruthy();
  });

  it("shows the public welcome page instead of dashboard data to unauthenticated visitors", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === "/api/v1/auth/me") {
        return jsonResponse({ error: { code: "UNAUTHENTICATED" } }, 401);
      }
      return jsonResponse({ analysis: null });
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    expect(
      await screen.findByRole("heading", {
        name: "Hey, Welcome to BriefReady! 👋",
      }),
    )
      .toBeTruthy();
    expect(
      screen.queryByRole("heading", { name: "Start with your client's request" }),
    ).toBeNull();
    expect(fetchMock).not.toHaveBeenCalledWith(
      "/api/v1/analyses/latest",
      expect.anything(),
    );
  });

  it("renders analysis history only after restoring an authenticated session", async () => {
    setPath("/history");
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path === "/api/v1/auth/me") {
        return jsonResponse({ user });
      }
      if (path === "/api/v1/analyses?limit=10&offset=0") {
        return jsonResponse({
          analyses: [
            {
              id: "history-item-1",
              description: "Private account analysis.",
              createdAt: "2026-12-10T12:00:00.000Z",
              status: "needs_review",
              requirementCount: 1,
            },
          ],
          pagination: {
            limit: 10,
            offset: 0,
            total: 1,
            hasMore: false,
          },
        });
      }
      throw new Error(`Unexpected request: ${path}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    expect(await screen.findByText("Private account analysis.")).toBeTruthy();
    expect(screen.getByRole("link", { name: /history/i })).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/analyses?limit=10&offset=0",
      { credentials: "include" },
    );
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/auth/me", {
      credentials: "include",
    });
  });

  it("redirects unauthenticated history visitors to login without fetching history", async () => {
    setPath("/history");
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === "/api/v1/auth/me") {
        return jsonResponse({ error: { code: "UNAUTHENTICATED" } }, 401);
      }
      return jsonResponse({ analyses: [], pagination: {} });
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    expect(await screen.findByRole("heading", { name: "Sign in to BriefReady" }))
      .toBeTruthy();
    expect(
      fetchMock.mock.calls.some(([input]) =>
        String(input).startsWith("/api/v1/analyses?"),
      ),
    ).toBe(false);
  });

  it("redirects to login with a clear message when an analysis session expires", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path === "/api/v1/auth/me") {
        return jsonResponse({ user });
      }
      if (path === "/api/v1/analyses/latest") {
        return jsonResponse({ error: { code: "UNAUTHENTICATED" } }, 401);
      }
      throw new Error(`Unexpected request: ${path}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    expect(
      await screen.findByText("Your session expired. Sign in again to continue."),
    ).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Sign in to BriefReady" }))
      .toBeTruthy();
  });

  it("shows a retryable error when session restoration has a network failure", async () => {
    let attempts = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === "/api/v1/auth/me") {
        attempts += 1;
        if (attempts === 1) {
          throw new TypeError("private network details");
        }
        return jsonResponse({ user });
      }
      if (String(input) === "/api/v1/analyses/latest") {
        return jsonResponse({ analysis: null });
      }
      throw new Error(`Unexpected request: ${String(input)}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    expect(
      await screen.findByRole("heading", {
        name: "We couldn't restore your session",
      }),
    ).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain(
      "Could not connect to BriefReady. Check your connection and try again.",
    );
    expect(screen.queryByText("private network details")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    fireEvent.click(await screen.findByRole("button", { name: "Profile" }));
    expect(await screen.findByText(user.email)).toBeTruthy();
    expect(attempts).toBe(2);
  });
});
