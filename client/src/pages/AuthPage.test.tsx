import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import AuthPage from "./AuthPage";

afterEach(cleanup);

describe("signup password guidance", () => {
  it("updates the accessible strength meter as password length changes", () => {
    render(
      <AuthPage
        mode="signup"
        onSwitchMode={vi.fn()}
        onSubmit={vi.fn(async () => undefined)}
      />,
    );

    const meter = screen.getByRole("meter", {
      name: "Password strength estimate",
    });
    const passwordInput = screen.getByLabelText("Password");

    expect(meter.getAttribute("aria-valuetext")).toBe("Enter a password");
    fireEvent.change(passwordInput, { target: { value: "short" } });
    expect(meter.getAttribute("aria-valuenow")).toBe("1");
    expect(meter.getAttribute("aria-valuetext")).toBe("Weak");

    fireEvent.change(passwordInput, { target: { value: "twelvechars!" } });
    expect(meter.getAttribute("aria-valuenow")).toBe("2");
    expect(meter.getAttribute("aria-valuetext")).toBe("Fair");

    fireEvent.change(passwordInput, {
      target: { value: "Password123456" },
    });
    expect(meter.getAttribute("aria-valuetext")).toBe("Weak");

    fireEvent.change(passwordInput, {
      target: { value: "a much longer passphrase" },
    });
    expect(meter.getAttribute("aria-valuenow")).toBe("3");
    expect(meter.getAttribute("aria-valuetext")).toBe("Strong");
    expect(screen.getByRole("status").textContent).toContain("Strong");
  });

  it("rejects new passwords shorter than 12 characters before submitting", () => {
    const onSubmit = vi.fn(async () => undefined);
    render(
      <AuthPage
        mode="signup"
        onSwitchMode={vi.fn()}
        onSubmit={onSubmit}
      />,
    );

    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "person@example.test" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "short" },
    });
    fireEvent.change(screen.getByLabelText("Confirm password"), {
      target: { value: "short" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));

    expect(screen.getByRole("alert").textContent).toContain(
      "Password must be between 12 and 128 characters.",
    );
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe("existing-password login", () => {
  it("submits an existing password shorter than 12 characters", async () => {
    const onSubmit = vi.fn(async () => undefined);
    render(
      <AuthPage
        mode="login"
        onSwitchMode={vi.fn()}
        onSubmit={onSubmit}
      />,
    );

    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "person@example.test" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "legacy123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        "person@example.test",
        "legacy123",
      );
    });
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
