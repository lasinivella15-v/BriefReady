import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, Eye, EyeOff, LoaderCircle, LockKeyhole } from "lucide-react";
import PasswordStrengthIndicator from "../components/PasswordStrengthIndicator";
import {
  AuthRequestError,
  resetPassword,
} from "../services/authService";
import {
  navigateTo,
  shouldHandleClientNavigation,
} from "../services/navigation";

export default function ResetPasswordPage({
  onPasswordReset,
}: {
  onPasswordReset?: () => void;
}) {
  const [token, setToken] = useState(() => {
    const resetToken = window.location.hash.slice(1);
    return /^[a-f0-9]{64}$/.test(resetToken) ? resetToken : "";
  });
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const [isConfirmPasswordVisible, setIsConfirmPasswordVisible] = useState(false);
  const [errorMessage, setErrorMessage] = useState(() =>
    /^[a-f0-9]{64}$/.test(window.location.hash.slice(1))
      ? ""
      : "This password reset link is invalid or expired. Request a new link.",
  );
  const [success, setSuccess] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${window.location.search}`,
      );
    }
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage("");
    if (password.length < 12 || password.length > 128) {
      setErrorMessage("Password must be between 12 and 128 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage("Passwords do not match.");
      return;
    }
    setIsSubmitting(true);
    try {
      await resetPassword(token, password);
      setPassword("");
      setConfirmPassword("");
      setToken("");
      setSuccess(true);
      onPasswordReset?.();
    } catch (error) {
      setErrorMessage(
        error instanceof AuthRequestError
          ? error.message
          : "We couldn't reset your password. Please try again.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section className="bg-transparent px-4 py-10 sm:px-6 sm:py-16">
      <div className="br-card br-card-raised mx-auto w-full max-w-md p-6 sm:p-8">
        <p className="br-eyebrow">Account recovery</p>
        <h1 className="br-section-title mt-2">Set a new password</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Choose a new password for your BriefReady account. You’ll need to sign
          in again on your devices.
        </p>

        {success ? (
          <>
            <p className="br-alert br-alert-success mt-6" role="status">
              Your password was reset and all active sessions were signed out.
            </p>
            <a
              href="/login"
              onClick={(event) => {
                if (shouldHandleClientNavigation(event)) {
                  event.preventDefault();
                  navigateTo("/login", true);
                }
              }}
              className="br-btn br-btn-primary br-btn-lg mt-5 w-full"
            >
              Sign in
              <ArrowRight size={16} aria-hidden="true" />
            </a>
          </>
        ) : (
          <form
            onSubmit={(event) => void handleSubmit(event)}
            aria-busy={isSubmitting}
            className="mt-6 space-y-4"
          >
            <div>
              <label htmlFor="new-password" className="br-field-label">
                New password
              </label>
              <div className="relative mt-1.5">
                <input
                  id="new-password"
                  name="password"
                  type={isPasswordVisible ? "text" : "password"}
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={128}
                  required
                  value={password}
                  onChange={(event) => {
                    setPassword(event.currentTarget.value);
                    setErrorMessage("");
                  }}
                  disabled={!token || isSubmitting}
                  aria-describedby="reset-password-help reset-password-strength"
                  className="br-input pr-12"
                />
                <button
                  type="button"
                  className="br-btn br-btn-quiet br-password-toggle"
                  aria-label={isPasswordVisible ? "Hide password" : "Show password"}
                  aria-pressed={isPasswordVisible}
                  aria-controls="new-password"
                  onClick={() => setIsPasswordVisible((visible) => !visible)}
                  disabled={isSubmitting}
                >
                  {isPasswordVisible ? (
                    <EyeOff size={17} aria-hidden="true" />
                  ) : (
                    <Eye size={17} aria-hidden="true" />
                  )}
                </button>
              </div>
              <PasswordStrengthIndicator
                password={password}
                id="reset-password-strength"
              />
              <p
                id="reset-password-help"
                className="mt-1.5 text-xs leading-5 text-slate-500"
              >
                Use 12 to 128 characters. Avoid common or reused passwords;
                the server checks new passwords against known breaches.
              </p>
            </div>

            <div>
              <label htmlFor="confirm-new-password" className="br-field-label">
                Confirm new password
              </label>
              <div className="relative mt-1.5">
                <input
                  id="confirm-new-password"
                  name="confirmPassword"
                  type={isConfirmPasswordVisible ? "text" : "password"}
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={128}
                  required
                  value={confirmPassword}
                  onChange={(event) => {
                    setConfirmPassword(event.currentTarget.value);
                    setErrorMessage("");
                  }}
                  disabled={!token || isSubmitting}
                  className="br-input pr-12"
                />
                <button
                  type="button"
                  className="br-btn br-btn-quiet br-password-toggle"
                  aria-label={
                    isConfirmPasswordVisible
                      ? "Hide confirmation password"
                      : "Show confirmation password"
                  }
                  aria-pressed={isConfirmPasswordVisible}
                  aria-controls="confirm-new-password"
                  onClick={() =>
                    setIsConfirmPasswordVisible((visible) => !visible)
                  }
                  disabled={isSubmitting}
                >
                  {isConfirmPasswordVisible ? (
                    <EyeOff size={17} aria-hidden="true" />
                  ) : (
                    <Eye size={17} aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {errorMessage && (
              <p className="br-alert br-alert-error" role="alert">
                {errorMessage}
              </p>
            )}

            <button
              type="submit"
              disabled={!token || isSubmitting}
              className="br-btn br-btn-primary br-btn-lg w-full"
            >
              {isSubmitting ? "Resetting password..." : "Reset password"}
              {isSubmitting ? (
                <LoaderCircle className="animate-spin" size={16} aria-hidden="true" />
              ) : (
                <LockKeyhole size={16} aria-hidden="true" />
              )}
            </button>
          </form>
        )}

        {!success && (
          <a
            href="/login"
            onClick={(event) => {
              if (shouldHandleClientNavigation(event)) {
                event.preventDefault();
                navigateTo("/login");
              }
            }}
            className="br-link mt-6 inline-flex min-h-11 items-center text-sm font-semibold"
          >
            Back to sign in
          </a>
        )}
      </div>
    </section>
  );
}
