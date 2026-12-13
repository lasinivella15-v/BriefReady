import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { changePassword, AuthRequestError } from "../services/authService";

interface ChangePasswordDialogProps {
  onClose: () => void;
  onSuccess: () => void;
}

export default function ChangePasswordDialog({
  onClose,
  onSuccess,
}: ChangePasswordDialogProps) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => {
    dialogRef.current
      ?.querySelector<HTMLInputElement>("input")
      ?.focus();
  }, []);

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape" && !isSubmitting) {
      event.preventDefault();
      onClose();
      return;
    }

    if (event.key !== "Tab") {
      return;
    }

    const focusableElements = Array.from(
      dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled])',
      ) ?? [],
    );
    const first = focusableElements[0];
    const last = focusableElements[focusableElements.length - 1];
    if (!first || !last) {
      return;
    }
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage("");
    if (newPassword !== confirmPassword) {
      setErrorMessage("The new passwords don't match.");
      return;
    }

    setIsSubmitting(true);
    try {
      await changePassword({ currentPassword, newPassword });
      onSuccess();
      onClose();
    } catch (error) {
      setErrorMessage(
        error instanceof AuthRequestError
          ? error.message
          : "Your password couldn't be changed. Please try again.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return createPortal(
    <div
      className="br-password-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSubmitting) {
          onClose();
        }
      }}
    >
      <section
        ref={dialogRef}
        className="br-password-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="change-password-heading"
        aria-describedby="change-password-description"
        onKeyDown={handleKeyDown}
      >
        <div className="br-password-dialog-heading">
          <div>
            <h2 id="change-password-heading" className="br-card-title">
              Change password
            </h2>
            <p
              id="change-password-description"
              className="br-body-muted mt-2 text-sm"
            >
              Enter your current password and choose a new one.
            </p>
          </div>
          <button
            type="button"
            className="br-btn br-btn-quiet br-password-dialog-close"
            aria-label="Close change password dialog"
            onClick={onClose}
            disabled={isSubmitting}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <form className="mt-5 space-y-4" onSubmit={handleSubmit}>
          <div>
            <label htmlFor="current-password" className="br-field-label">
              Current password
            </label>
            <input
              id="current-password"
              name="currentPassword"
              type="password"
              className="br-input mt-1"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.currentTarget.value)}
              autoComplete="current-password"
              maxLength={128}
              required
            />
          </div>
          <div>
            <label htmlFor="new-password" className="br-field-label">
              New password
            </label>
            <input
              id="new-password"
              name="newPassword"
              type="password"
              className="br-input mt-1"
              value={newPassword}
              onChange={(event) => setNewPassword(event.currentTarget.value)}
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              required
              aria-describedby="new-password-hint"
            />
            <p id="new-password-hint" className="br-body-muted mt-1 text-xs">
              Use 12 to 128 characters.
            </p>
          </div>
          <div>
            <label htmlFor="confirm-new-password" className="br-field-label">
              Confirm new password
            </label>
            <input
              id="confirm-new-password"
              name="confirmNewPassword"
              type="password"
              className="br-input mt-1"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.currentTarget.value)}
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              required
            />
          </div>

          {errorMessage && (
            <p className="br-alert br-alert-error" role="alert">
              {errorMessage}
            </p>
          )}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              className="br-btn br-btn-secondary"
              onClick={onClose}
              disabled={isSubmitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="br-btn br-btn-primary"
              disabled={isSubmitting}
            >
              {isSubmitting ? "Updating password…" : "Update password"}
            </button>
          </div>
        </form>
      </section>
    </div>,
    document.body,
  );
}
