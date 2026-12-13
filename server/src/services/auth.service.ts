import { createHash, randomBytes, randomUUID } from "node:crypto";
import argon2 from "argon2";
import {
  createCompromisedPasswordChecker,
  type CompromisedPasswordChecker,
} from "./compromised-password.service.js";
import { isCommonOrEasilyGuessedPassword } from "./password-policy.js";
import { AuthRepository } from "../repositories/auth.repository.js";
import type { AuthenticatedUser } from "../types/auth.types.js";
import { ApiError } from "../utils/api-error.js";

const sessionLifetimeMs = 7 * 24 * 60 * 60 * 1_000;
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

function hashSessionToken(sessionToken: string): string {
  return createHash("sha256").update(sessionToken).digest("hex");
}

export class AuthService {
  private readonly passwordHasher: PasswordHasher;
  private readonly compromisedPasswordChecker: CompromisedPasswordChecker;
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

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
  ): Promise<AuthSessionResult> {
    const storedUser = this.authRepository.getStoredUserById(userId);
    if (!storedUser) {
      throw this.invalidCurrentPasswordError();
    }

    const currentPasswordMatches = await this.passwordHasher.verify(
      storedUser.passwordHash,
      currentPassword,
    );
    if (!currentPasswordMatches) {
      throw this.invalidCurrentPasswordError();
    }
    if (currentPassword === newPassword) {
      throw new ApiError(
        400,
        "PASSWORD_UNCHANGED",
        "Choose a new password that differs from your current password.",
      );
    }

    await this.assertPasswordAllowed(newPassword);
    const updatedPasswordHash = await this.passwordHasher.hash(newPassword);
    const now = this.now();
    const sessionToken = this.createValidatedSessionToken();
    const expiresAt = new Date(now.getTime() + sessionLifetimeMs).toISOString();
    const didUpdate = this.authRepository.updatePasswordAndRotateSessions(
      userId,
      storedUser.passwordHash,
      updatedPasswordHash,
      now.toISOString(),
      hashSessionToken(sessionToken),
      expiresAt,
    );

    if (!didUpdate) {
      throw new ApiError(
        409,
        "PASSWORD_CHANGE_CONFLICT",
        "Your password changed during this request. Please try again.",
      );
    }

    return {
      user: {
        id: storedUser.id,
        email: storedUser.email,
        createdAt: storedUser.createdAt,
      },
      sessionToken,
    };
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
    const sessionToken = this.createValidatedSessionToken();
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

  private createValidatedSessionToken(): string {
    const sessionToken = this.createSessionToken();
    if (!/^[a-f0-9]{64}$/.test(sessionToken)) {
      throw new Error("Session token generator returned an invalid token.");
    }

    return sessionToken;
  }

  private invalidCredentialsError(): ApiError {
    return new ApiError(
      401,
      "INVALID_CREDENTIALS",
      "Email or password is incorrect.",
    );
  }

  private invalidCurrentPasswordError(): ApiError {
    return new ApiError(
      401,
      "INVALID_CURRENT_PASSWORD",
      "Current password is incorrect.",
    );
  }
}
