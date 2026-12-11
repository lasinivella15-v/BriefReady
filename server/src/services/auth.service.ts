import { createHash, randomBytes, randomUUID } from "node:crypto";
import argon2 from "argon2";
import {
  createCompromisedPasswordChecker,
  type CompromisedPasswordChecker,
} from "./compromised-password.service.js";
import {
  PasswordResetEmailDeliveryError,
  type PasswordResetEmailService,
} from "./password-reset-email.service.js";
import { isCommonOrEasilyGuessedPassword } from "./password-policy.js";
import { AuthRepository } from "../repositories/auth.repository.js";
import type { AuthenticatedUser } from "../types/auth.types.js";
import { ApiError } from "../utils/api-error.js";

const sessionLifetimeMs = 7 * 24 * 60 * 60 * 1_000;
const passwordResetTokenLifetimeMs = 20 * 60 * 1_000;
const passwordResetEmailDelivery = "Password reset email delivery failed.";
const argon2idOptions = {
  type: argon2.argon2id,
  memoryCost: 65_536,
  timeCost: 3,
  parallelism: 1,
} as const;

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(passwordHash: string, password: string): Promise<boolean>;
}

export interface AuthServiceOptions {
  passwordHasher?: PasswordHasher;
  compromisedPasswordChecker?: CompromisedPasswordChecker;
  passwordResetEmailService?: PasswordResetEmailService;
  clientOrigin?: string;
  createPasswordResetToken?: () => string;
  createSessionToken?: () => string;
  now?: () => Date;
}

export interface AuthSessionResult {
  user: AuthenticatedUser;
  sessionToken: string;
}

const argon2idHasher: PasswordHasher = {
  hash: (password) => argon2.hash(password, argon2idOptions),
  verify: (passwordHash, password) => argon2.verify(passwordHash, password),
};

const disabledPasswordResetEmailService: PasswordResetEmailService = {
  enabled: false,
  async sendPasswordResetEmail() {
    throw new Error("Password reset email delivery is not configured.");
  },
};

function hashSessionToken(sessionToken: string): string {
  return createHash("sha256").update(sessionToken).digest("hex");
}

function hashPasswordResetToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export class AuthService {
  private readonly passwordHasher: PasswordHasher;
  private readonly compromisedPasswordChecker: CompromisedPasswordChecker;
  private readonly passwordResetEmailService: PasswordResetEmailService;
  private readonly clientOrigin: string;
  private readonly createPasswordResetToken: () => string;
  private readonly createSessionToken: () => string;
  private readonly now: () => Date;

  constructor(
    private readonly authRepository: AuthRepository,
    options: AuthServiceOptions = {},
  ) {
    this.passwordHasher = options.passwordHasher ?? argon2idHasher;
    this.compromisedPasswordChecker =
      options.compromisedPasswordChecker ??
      createCompromisedPasswordChecker();
    this.passwordResetEmailService =
      options.passwordResetEmailService ?? disabledPasswordResetEmailService;
    this.clientOrigin = options.clientOrigin ?? "http://localhost:5173";
    this.createPasswordResetToken =
      options.createPasswordResetToken ??
      (() => randomBytes(32).toString("hex"));
    this.createSessionToken =
      options.createSessionToken ??
      (() => randomBytes(32).toString("hex"));
    this.now = options.now ?? (() => new Date());
  }

  async signup(
    email: string,
    password: string,
    previousSessionToken?: string,
  ): Promise<AuthSessionResult> {
    await this.assertPasswordAllowed(password);

    const passwordHash = await this.passwordHasher.hash(password);
    const createdAt = this.now().toISOString();
    const user = this.authRepository.createUser(
      randomUUID(),
      email,
      passwordHash,
      createdAt,
    );

    if (!user) {
      throw new ApiError(
        409,
        "EMAIL_ALREADY_REGISTERED",
        "An account with this email already exists. Try logging in.",
      );
    }

    return this.createSession(user, previousSessionToken);
  }

  async requestPasswordReset(email: string): Promise<void> {
    if (!this.passwordResetEmailService.enabled) {
      return;
    }

    const user = this.authRepository.getUserByEmail(email);
    if (!user) {
      return;
    }

    const token = this.createPasswordResetToken();
    if (!/^[a-f0-9]{64}$/.test(token)) {
      throw new Error("Password reset token generator returned an invalid token.");
    }
    const tokenHash = hashPasswordResetToken(token);
    const createdAt = this.now();
    const expiresAt = new Date(
      createdAt.getTime() + passwordResetTokenLifetimeMs,
    ).toISOString();
    this.authRepository.createPasswordResetToken(
      user.id,
      tokenHash,
      createdAt.toISOString(),
      expiresAt,
    );

    const resetUrl = new URL("/reset-password", this.clientOrigin);
    resetUrl.hash = token;
    void this.deliverPasswordResetEmail(
      user.email,
      resetUrl.toString(),
      tokenHash,
    );
  }

  private async deliverPasswordResetEmail(
    email: string,
    resetUrl: string,
    tokenHash: string,
  ): Promise<void> {
    try {
      await this.passwordResetEmailService.sendPasswordResetEmail(
        email,
        resetUrl,
      );
    } catch (error) {
      const diagnostics =
        error instanceof PasswordResetEmailDeliveryError
          ? error.diagnostics
          : { provider: "unknown", category: "unknown_failure" };
      console.error(passwordResetEmailDelivery, diagnostics);
      try {
        this.authRepository.deleteUnusedPasswordResetToken(tokenHash);
      } catch {
        console.error("Could not invalidate an undelivered password reset token.");
      }
    }
  }

  async resetPassword(token: string, password: string): Promise<void> {
    const tokenHash = hashPasswordResetToken(token);
    const now = this.now().toISOString();
    if (!this.authRepository.hasUsablePasswordResetToken(tokenHash, now)) {
      throw this.invalidPasswordResetTokenError();
    }

    await this.assertPasswordAllowed(password);
    const passwordHash = await this.passwordHasher.hash(password);
    const updated = this.authRepository.resetPasswordAndRevokeSessions(
      tokenHash,
      passwordHash,
      this.now().toISOString(),
    );
    if (!updated) {
      throw this.invalidPasswordResetTokenError();
    }
  }

  private async assertPasswordAllowed(password: string): Promise<void> {
    if (isCommonOrEasilyGuessedPassword(password)) {
      throw new ApiError(
        400,
        "WEAK_PASSWORD",
        "Choose a less common password that is harder to guess.",
      );
    }

    let compromised: boolean;
    try {
      compromised =
        await this.compromisedPasswordChecker.isCompromised(password);
    } catch {
      throw new ApiError(
        503,
        "PASSWORD_CHECK_UNAVAILABLE",
        "We couldn't verify this password's safety right now. Please try again later.",
      );
    }
    if (compromised) {
      throw new ApiError(
        400,
        "COMPROMISED_PASSWORD",
        "This password appears in known data breaches. Please choose a different password.",
      );
    }
  }

  async login(
    email: string,
    password: string,
    previousSessionToken?: string,
  ): Promise<AuthSessionResult> {
    const storedUser = this.authRepository.getUserByEmail(email);
    if (!storedUser) {
      await this.passwordHasher.hash(password);
      throw this.invalidCredentialsError();
    }

    const passwordMatches = await this.passwordHasher.verify(
      storedUser.passwordHash,
      password,
    );
    if (!passwordMatches) {
      throw this.invalidCredentialsError();
    }

    if (
      argon2.needsRehash(storedUser.passwordHash, {
        memoryCost: argon2idOptions.memoryCost,
        timeCost: argon2idOptions.timeCost,
        parallelism: argon2idOptions.parallelism,
      })
    ) {
      const upgradedHash = await this.passwordHasher.hash(password);
      this.authRepository.updatePasswordHash(
        storedUser.id,
        storedUser.passwordHash,
        upgradedHash,
        this.now().toISOString(),
      );
    }

    const user = {
      id: storedUser.id,
      email: storedUser.email,
      createdAt: storedUser.createdAt,
    };
    return this.createSession(user, previousSessionToken);
  }

  authenticate(sessionToken: string): AuthenticatedUser | null {
    return this.authRepository.getActiveSessionUser(
      hashSessionToken(sessionToken),
      this.now().toISOString(),
    );
  }

  revokeSession(sessionToken: string): void {
    this.authRepository.revokeSession(
      hashSessionToken(sessionToken),
      this.now().toISOString(),
    );
  }

  private async createSession(
    user: AuthenticatedUser,
    previousSessionToken?: string,
  ): Promise<AuthSessionResult> {
    const sessionToken = this.createSessionToken();
    if (!/^[a-f0-9]{64}$/.test(sessionToken)) {
      throw new Error("Session token generator returned an invalid token.");
    }

    const createdAt = this.now();
    const expiresAt = new Date(
      createdAt.getTime() + sessionLifetimeMs,
    ).toISOString();
    const previousSessionTokenHash =
      previousSessionToken && /^[a-f0-9]{64}$/.test(previousSessionToken)
        ? hashSessionToken(previousSessionToken)
        : undefined;
    this.authRepository.createSessionAndRevokePrevious(
      hashSessionToken(sessionToken),
      user.id,
      createdAt.toISOString(),
      expiresAt,
      previousSessionTokenHash,
    );

    return { user, sessionToken };
  }

  private invalidCredentialsError(): ApiError {
    return new ApiError(
      401,
      "INVALID_CREDENTIALS",
      "Email or password is incorrect.",
    );
  }

  private invalidPasswordResetTokenError(): ApiError {
    return new ApiError(
      400,
      "INVALID_PASSWORD_RESET_TOKEN",
      "This password reset link is invalid or expired. Request a new link.",
    );
  }
}
