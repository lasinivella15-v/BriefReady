// @vitest-environment node

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getCurrentUser,
  login,
  logout,
  requestPasswordReset,
  resetPassword,
  signup,
  type AuthenticatedUser,
} from "./authService";

const user: AuthenticatedUser = {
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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("authService", () => {
  it("sends login credentials with cookies enabled and returns only the user", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ user }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      login({ email: " Person@Example.Test ", password: "a secure password" }),
    ).resolves.toEqual(user);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/auth/login",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        body: JSON.stringify({
          email: "person@example.test",
          password: "a secure password",
        }),
      }),
    );
  });

  it("restores no user for an expired or missing session", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ error: { code: "UNAUTHENTICATED" } }, 401),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(getCurrentUser()).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/auth/me", {
      credentials: "include",
    });
  });

  it("maps duplicate signups to a friendly message without exposing server details", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(
        {
          error: {
            code: "EMAIL_ALREADY_REGISTERED",
            message: "Internal server message",
          },
        },
        409,
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      signup({ email: user.email, password: "a secure password" }),
    ).rejects.toMatchObject({
      message: "An account with this email already exists. Try logging in.",
      code: "EMAIL_ALREADY_REGISTERED",
      status: 409,
    });
  });

  it.each([
    [
      "WEAK_PASSWORD",
      400,
      "Choose a less common password that is harder to guess.",
    ],
    [
      "COMPROMISED_PASSWORD",
      400,
      "This password appears in known data breaches. Please choose a different password.",
    ],
    [
      "PASSWORD_CHECK_UNAVAILABLE",
      503,
      "We couldn't verify this password's safety right now. Please try again later.",
    ],
  ])("maps %s signup errors to clear user guidance", async (code, status, message) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ error: { code } }, status)),
    );

    await expect(
      signup({ email: user.email, password: "a secure password" }),
    ).rejects.toMatchObject({ code, status, message });
  });

  it("requests password reset without receiving or returning a reset token", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ message: "generic" }, 202));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      requestPasswordReset(" Person@Example.Test "),
    ).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/auth/password-reset/request",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        body: JSON.stringify({ email: "person@example.test" }),
      }),
    );
  });

  it("submits a reset token only in the confirmation request body", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe("/api/v1/auth/password-reset/confirm");
      return jsonResponse({ message: "reset" });
    });
    vi.stubGlobal("fetch", fetchMock);
    const token = "a".repeat(64);

    await expect(
      resetPassword(token, "a fresh password-manager phrase"),
    ).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/auth/password-reset/confirm",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        body: JSON.stringify({
          token,
          password: "a fresh password-manager phrase",
        }),
      }),
    );
    expect(String(fetchMock.mock.calls[0][0]).includes(token)).toBe(false);
  });

  it("clears the session by posting logout with credentials enabled", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(logout()).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/auth/logout", {
      method: "POST",
      credentials: "include",
    });
  });

  it("converts network failures into safe user-facing errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("private network address");
      }),
    );

    await expect(
      login({ email: user.email, password: "a secure password" }),
    ).rejects.toMatchObject({
      code: "NETWORK_ERROR",
      message:
        "Could not connect to BriefReady. Check your connection and try again.",
    });
  });
});
