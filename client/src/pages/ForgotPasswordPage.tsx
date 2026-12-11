import { useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, LoaderCircle, Mail } from "lucide-react";
import { AuthRequestError, requestPasswordReset } from "../services/authService";
import {
  navigateTo,
  shouldHandleClientNavigation,
} from "../services/navigation";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setErrorMessage("");
    setIsSubmitting(true);
    try {
      await requestPasswordReset(email);
      setMessage(
        "If an account exists for that email, a password reset link will be sent.",
      );
    } catch (error) {
      setErrorMessage(
        error instanceof AuthRequestError
          ? error.message
          : "We couldn't request a password reset. Please try again.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section className="bg-transparent px-4 py-10 sm:px-6 sm:py-16">
      <div className="br-card br-card-raised mx-auto w-full max-w-md p-6 sm:p-8">
        <p className="br-eyebrow">Account recovery</p>
        <h1 className="br-section-title mt-2">Forgot your password?</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Enter your account email. If it is registered, we’ll send a secure
          reset link that expires after 20 minutes.
        </p>

        <form
          onSubmit={(event) => void handleSubmit(event)}
          aria-busy={isSubmitting}
          className="mt-6 space-y-4"
        >
          <div>
            <label htmlFor="reset-email" className="br-field-label">
              Email address
            </label>
            <div className="relative mt-1.5">
              <Mail
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                size={17}
                aria-hidden="true"
              />
              <input
                id="reset-email"
                name="email"
                type="email"
                autoComplete="email"
                maxLength={320}
                required
                value={email}
                onChange={(event) => {
                  setEmail(event.currentTarget.value);
                  setMessage("");
                  setErrorMessage("");
                }}
                disabled={isSubmitting}
                className="br-input pl-10 pr-3"
              />
            </div>
          </div>

          {message && (
            <p className="br-alert br-alert-success" role="status">
              {message}
            </p>
          )}
          {errorMessage && (
            <p className="br-alert br-alert-error" role="alert">
              {errorMessage}
            </p>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="br-btn br-btn-primary br-btn-lg w-full"
          >
            {isSubmitting ? "Sending request..." : "Send reset link"}
            {isSubmitting ? (
              <LoaderCircle className="animate-spin" size={16} aria-hidden="true" />
            ) : (
              <ArrowRight size={16} aria-hidden="true" />
            )}
          </button>
        </form>

        <a
          href="/login"
          onClick={(event) => {
            if (shouldHandleClientNavigation(event)) {
              event.preventDefault();
              navigateTo("/login");
            }
          }}
          className="br-link mt-6 inline-flex min-h-11 items-center gap-2 text-sm font-semibold"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          Back to sign in
        </a>
      </div>
    </section>
  );
}
