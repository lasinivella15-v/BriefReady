const resendEndpoint = "https://api.resend.com/emails";

export interface PasswordResetEmailService {
  readonly enabled: boolean;
  sendPasswordResetEmail(email: string, resetUrl: string): Promise<void>;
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
    } catch {
      throw new Error("Password reset email delivery failed.");
    }

    if (!response.ok) {
      throw new Error("Password reset email delivery failed.");
    }
  }
}
