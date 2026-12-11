const resendEndpoint = "https://api.resend.com/emails";

export interface PasswordResetEmailService {
  readonly enabled: boolean;
  sendPasswordResetEmail(email: string, resetUrl: string): Promise<void>;
}

export interface PasswordResetEmailFailureDiagnostics {
  provider: "resend";
  category:
    | "provider_request_rejected"
    | "provider_auth_or_sender_restriction"
    | "provider_rate_limited"
    | "provider_server_error"
    | "provider_http_error"
    | "network_error"
    | "timeout";
  httpStatus?: number;
  requestId?: string;
}

export class PasswordResetEmailDeliveryError extends Error {
  constructor(readonly diagnostics: PasswordResetEmailFailureDiagnostics) {
    super("Password reset email delivery failed.");
    this.name = "PasswordResetEmailDeliveryError";
  }
}

function categoryForHttpStatus(
  status: number,
): PasswordResetEmailFailureDiagnostics["category"] {
  if (status === 400 || status === 422) {
    return "provider_request_rejected";
  }
  if (status === 401 || status === 403) {
    return "provider_auth_or_sender_restriction";
  }
  if (status === 429) {
    return "provider_rate_limited";
  }
  if (status >= 500) {
    return "provider_server_error";
  }
  return "provider_http_error";
}

function readProviderRequestId(response: Response): string | undefined {
  const requestId = response.headers.get("x-resend-id");
  return requestId && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(requestId)
    ? requestId
    : undefined;
}

export class ResendPasswordResetEmailService
  implements PasswordResetEmailService
{
  readonly enabled: boolean;

  constructor(
    private readonly apiKey: string | undefined,
    private readonly fromEmail: string | undefined,
    sendEnabled: boolean,
    private readonly fetchImpl: typeof fetch = globalThis.fetch,
  ) {
    this.enabled = Boolean(sendEnabled && apiKey && fromEmail);
  }

  async sendPasswordResetEmail(
    email: string,
    resetUrl: string,
  ): Promise<void> {
    if (!this.enabled || !this.apiKey || !this.fromEmail) {
      throw new Error("Password reset email delivery is not configured.");
    }

    let response: Response;
    try {
      response = await this.fetchImpl(resendEndpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: this.fromEmail,
          to: [email],
          subject: "Reset your BriefReady password",
          text: `Use this one-time link to reset your BriefReady password. It expires in 20 minutes:\n\n${resetUrl}\n\nIf you did not request this, you can ignore this email.`,
          html: `<p>Use this one-time link to reset your BriefReady password. It expires in 20 minutes.</p><p><a href="${resetUrl}">Reset your password</a></p><p>If you did not request this, you can ignore this email.</p>`,
        }),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(8_000),
      });
    } catch (error) {
      throw new PasswordResetEmailDeliveryError({
        provider: "resend",
        category:
          error instanceof Error && error.name === "TimeoutError"
            ? "timeout"
            : "network_error",
      });
    }

    if (!response.ok) {
      const requestId = readProviderRequestId(response);
      throw new PasswordResetEmailDeliveryError({
        provider: "resend",
        category: categoryForHttpStatus(response.status),
        httpStatus: response.status,
        ...(requestId ? { requestId } : {}),
      });
    }
  }
}
