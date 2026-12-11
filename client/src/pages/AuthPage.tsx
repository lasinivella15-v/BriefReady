import { useState, type FormEvent } from "react";
import {
  ArrowRight,
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
  Mail,
} from "lucide-react";
import { AuthRequestError } from "../services/authService";
import { estimatePasswordStrength } from "../utils/passwordStrength";

export type AuthMode = "login" | "signup";

type CredentialField = "email" | "password" | "confirmPassword";

interface CredentialValidation {
  message: string;
  field: CredentialField | null;
}

interface AuthPageProps {
  mode: AuthMode;
  sessionExpired?: boolean;
  onSwitchMode: (mode: AuthMode) => void;
  onSubmit: (email: string, password: string) => Promise<void>;
}

function validateCredentials(
  mode: AuthMode,
  email: string,
  password: string,
  confirmPassword: string,
): CredentialValidation {
  const normalizedEmail = email.trim();
  if (
    !normalizedEmail ||
    normalizedEmail.length > 320 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)
  ) {
    return { message: "Enter a valid email address.", field: "email" };
  }
  if (password.length < 12 || password.length > 128) {
    return {
      message: "Password must be between 12 and 128 characters.",
      field: "password",
    };
  }
  if (mode === "signup" && password !== confirmPassword) {
    return { message: "Passwords do not match.", field: "confirmPassword" };
  }
  return { message: "", field: null };
}

export default function AuthPage({
  mode,
  sessionExpired = false,
  onSwitchMode,
  onSubmit,
}: AuthPageProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const [isConfirmPasswordVisible, setIsConfirmPasswordVisible] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [invalidField, setInvalidField] = useState<CredentialField | null>(
    null,
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSignup = mode === "signup";
  const passwordStrength = estimatePasswordStrength(password);
  const strengthColors = [
    "bg-slate-200",
    "bg-rose-500",
    "bg-amber-500",
    "bg-emerald-500",
  ];
  const strengthTextColors = [
    "text-slate-500",
    "text-rose-700",
    "text-amber-700",
    "text-emerald-700",
  ];

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validation = validateCredentials(
      mode,
      email,
      password,
      confirmPassword,
    );
    if (validation.message) {
      setErrorMessage(validation.message);
      setInvalidField(validation.field);
      return;
    }

    setErrorMessage("");
    setInvalidField(null);
    setIsSubmitting(true);
    try {
      await onSubmit(email.trim(), password);
    } catch (error) {
      setInvalidField(null);
      setErrorMessage(
        error instanceof AuthRequestError
          ? error.message
          : "We couldn't complete that request. Please try again.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section className="bg-transparent px-4 py-10 sm:px-6 sm:py-16">
      <div className="mx-auto grid min-h-[min(680px,calc(100vh-11rem))] max-w-5xl items-center gap-8 lg:grid-cols-[1fr_0.9fr] lg:gap-16">
        <div className="hidden lg:block">
          <p className="inline-flex items-center gap-2 rounded-full border border-indigo-100 bg-indigo-50 px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-indigo-700">
            <LockKeyhole size={14} aria-hidden="true" />
            A clearer start for every project
          </p>
          <p className="br-page-title mt-5 max-w-lg">
            Turn client requests into confident next steps.
          </p>
          <p className="mt-4 max-w-lg text-base leading-7 text-slate-600">
            Sign in to organize project requirements, review potential gaps,
            and keep your saved work in one private workspace.
          </p>
          <div className="br-card mt-8 p-5">
            <p className="br-card-title">
              Your workspace stays yours
            </p>
            <p className="mt-1 text-sm leading-6 text-slate-600">
              Your analyses and review decisions are available only to your
              signed-in account.
            </p>
          </div>
        </div>

        <div className="br-card br-card-raised mx-auto w-full max-w-md p-6 sm:p-8">
          <div>
            <p className="br-eyebrow">
              {isSignup ? "Create your account" : "Welcome back"}
            </p>
            <h1 className="br-section-title mt-2">
              {isSignup ? "Create your BriefReady account" : "Sign in to BriefReady"}
            </h1>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              {isSignup
                ? "Save and review your project analyses in a private workspace."
                : "Continue working on your saved project requirements."}
            </p>
          </div>

          {sessionExpired && (
            <p
              className="br-alert br-alert-warning mt-5"
              role="status"
            >
              Your session expired. Sign in again to continue.
            </p>
          )}

          <form
            noValidate
            onSubmit={handleSubmit}
            aria-busy={isSubmitting}
            aria-describedby={errorMessage ? "auth-error-message" : undefined}
            className="mt-6 space-y-4"
          >
            <div>
              <label
                htmlFor="auth-email"
                className="br-field-label"
              >
                Email address
              </label>
              <div className="relative mt-1.5">
                <Mail
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                  size={17}
                  aria-hidden="true"
                />
                <input
                  id="auth-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  maxLength={320}
                  required
                  value={email}
                  onChange={(event) => {
                    setEmail(event.currentTarget.value);
                    setErrorMessage("");
                    setInvalidField(null);
                  }}
                  disabled={isSubmitting}
                  aria-invalid={invalidField === "email"}
                  aria-describedby={
                    invalidField === "email" ? "auth-error-message" : undefined
                  }
                  className="br-input pl-10 pr-3"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="br-field-label"
              >
                Password
              </label>
              <div className="relative mt-1.5">
                <input
                  id="auth-password"
                  name="password"
                  type={isPasswordVisible ? "text" : "password"}
                  autoComplete={isSignup ? "new-password" : "current-password"}
                  minLength={12}
                  maxLength={128}
                  required
                  value={password}
                  onChange={(event) => {
                    setPassword(event.currentTarget.value);
                    setErrorMessage("");
                    setInvalidField(null);
                  }}
                  disabled={isSubmitting}
                  aria-invalid={invalidField === "password"}
                  aria-describedby={[
                    isSignup ? "auth-password-help" : null,
                    isSignup ? "auth-password-strength" : null,
                    invalidField === "password" ? "auth-error-message" : null,
                  ]
                    .filter((id): id is string => id !== null)
                    .join(" ") || undefined}
                  className="br-input pr-12"
                />
                <button
                  type="button"
                  className="br-btn br-btn-quiet br-password-toggle"
                  aria-label={
                    isPasswordVisible ? "Hide password" : "Show password"
                  }
                  aria-pressed={isPasswordVisible}
                  aria-controls="auth-password"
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
              {isSignup && (
                <>
                  <div className="mt-2 flex items-center gap-3">
                    <div
                      role="meter"
                      aria-label="Password strength estimate"
                      aria-valuemin={0}
                      aria-valuemax={3}
                      aria-valuenow={passwordStrength.score}
                      aria-valuetext={passwordStrength.label}
                      className="flex min-w-0 flex-1 gap-1"
                    >
                      {[1, 2, 3].map((level) => (
                        <span
                          key={level}
                          aria-hidden="true"
                          className={`h-1.5 flex-1 rounded-full ${
                            level <= passwordStrength.score
                              ? strengthColors[passwordStrength.score]
                              : strengthColors[0]
                          }`}
                        />
                      ))}
                    </div>
                    <span
                      aria-hidden="true"
                      className={`text-xs font-semibold ${strengthTextColors[passwordStrength.score]}`}
                    >
                      {passwordStrength.label}
                    </span>
                    <span
                      id="auth-password-strength"
                      role="status"
                      aria-live="polite"
                      className="sr-only"
                    >
                      Password strength: {passwordStrength.label}
                    </span>
                  </div>
                  <p
                    id="auth-password-help"
                    className="mt-1.5 text-xs leading-5 text-slate-500"
                  >
                    Use 12 to 128 characters; 16 or more is stronger. This
                    estimate considers length and obvious patterns. Avoid
                    common or reused passwords; we check new passwords against
                    known breaches.
                  </p>
                </>
              )}
            </div>

            {isSignup && (
              <div>
                <label
                  htmlFor="auth-confirm-password"
                  className="br-field-label"
                >
                  Confirm password
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="auth-confirm-password"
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
                      setInvalidField(null);
                    }}
                    disabled={isSubmitting}
                    aria-invalid={invalidField === "confirmPassword"}
                    aria-describedby={
                      invalidField === "confirmPassword"
                        ? "auth-error-message"
                        : undefined
                    }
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
                    aria-controls="auth-confirm-password"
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
            )}

            {errorMessage && (
              <p
                id="auth-error-message"
                className="br-alert br-alert-error"
                role="alert"
              >
                {errorMessage}
              </p>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="br-btn br-btn-primary br-btn-lg w-full"
            >
              {isSubmitting ? (
                <>
                  {isSignup ? "Creating account..." : "Signing in..."}
                  <LoaderCircle
                    className="animate-spin"
                    size={16}
                    aria-hidden="true"
                  />
                </>
              ) : (
                <>
                  {isSignup ? "Create account" : "Sign in"}
                  <ArrowRight size={16} aria-hidden="true" />
                </>
              )}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-slate-600">
            {isSignup ? "Already have an account?" : "New to BriefReady?"}{" "}
            <button
              type="button"
              onClick={() => onSwitchMode(isSignup ? "login" : "signup")}
              className="br-link font-semibold"
            >
              {isSignup ? "Log in" : "Create an account"}
            </button>
          </p>
        </div>
      </div>
    </section>
  );
}
