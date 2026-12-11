import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ForgotPasswordPage from "./ForgotPasswordPage";
import ResetPasswordPage from "./ResetPasswordPage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  window.history.replaceState(null, "", "/forgot-password");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("ForgotPasswordPage", () => {
  it("submits an email and shows the same generic confirmation message", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        message:
          "If an account exists for that email, a password reset link will be sent.",
      }, 202),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<ForgotPasswordPage />);

    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "person@example.test" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));

    expect(await screen.findByRole("status")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain(
      "If an account exists",
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/auth/password-reset/request",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ email: "person@example.test" }),
      }),
    );
  });

  it("shows a safe retry message when the request is rate limited", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({ error: { code: "PASSWORD_RESET_RATE_LIMITED" } }, 429),
      ),
    );
    render(<ForgotPasswordPage />);
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "person@example.test" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).not.toContain(
      "person@example.test",
    );
  });
});

describe("ResetPasswordPage", () => {
  it("removes the token fragment, submits matching passwords, and reports success", async () => {
    const token = "b".repeat(64);
    const onPasswordReset = vi.fn();
    window.history.replaceState(null, "", `/reset-password#${token}`);
    const fetchMock = vi.fn(async () =>
      jsonResponse({ message: "Password reset. Sign in with your new password." }),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<ResetPasswordPage onPasswordReset={onPasswordReset} />);

    await waitFor(() => {
      expect(window.location.hash).toBe("");
    });
    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "a fresh password-manager phrase" },
    });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "a fresh password-manager phrase" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Reset password" }));

    expect(await screen.findByText(/Your password was reset/)).toBeTruthy();
    expect(screen.getByText(/Your password was reset/).textContent).toContain(
      "all active sessions were signed out",
    );
    expect(onPasswordReset).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/auth/password-reset/confirm",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          token,
          password: "a fresh password-manager phrase",
        }),
      }),
    );
    expect(window.location.href.includes(token)).toBe(false);
  });

  it("does not submit without a valid token and reports a safe invalid-link message", async () => {
    window.history.replaceState(null, "", "/reset-password#not-a-token");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<ResetPasswordPage />);

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reset password" }).hasAttribute(
      "disabled",
    )).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("validates password confirmation before making a request", async () => {
    window.history.replaceState(
      null,
      "",
      `/reset-password#${"c".repeat(64)}`,
    );
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<ResetPasswordPage />);
    await screen.findByLabelText("New password");

    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "a fresh password-manager phrase" },
    });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "a different password-manager phrase" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Reset password" }));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain(
      "Passwords do not match.",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
