import { authenticationExpiredEvent } from "./authEvents";

const endpoint = "/api/v1/auth";

export interface AuthenticatedUser {
  id: string;
  email: string;
  createdAt: string;
}

export class AuthRequestError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status: number | null,
  ) {
    super(message);
    this.name = "AuthRequestError";
  }
}

type Credentials = {
  email: string;
  password: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isAuthenticatedUser(value: unknown): value is AuthenticatedUser {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.email === "string" &&
    typeof value.createdAt === "string"
  );
}

function getErrorCode(value: unknown): string | null {
  if (!isRecord(value) || !isRecord(value.error)) {
    return null;
  }
  return typeof value.error.code === "string" ? value.error.code : null;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function friendlyError(status: number, code: string | null): string {
  if (code === "EMAIL_ALREADY_REGISTERED") {
    return "An account with this email already exists. Try logging in.";
  }
  if (code === "WEAK_PASSWORD") {
    return "Choose a less common password that is harder to guess.";
  }
  if (code === "COMPROMISED_PASSWORD") {
    return "This password appears in known data breaches. Please choose a different password.";
  }
  if (code === "PASSWORD_CHECK_UNAVAILABLE") {
    return "We couldn't verify this password's safety right now. Please try again later.";
  }
  if (code === "INVALID_CREDENTIALS") {
    return "Email or password is incorrect.";
  }
  if (code === "INVALID_CURRENT_PASSWORD") {
    return "Current password is incorrect.";
  }
  if (code === "PASSWORD_UNCHANGED") {
    return "Choose a new password that differs from your current password.";
  }
  if (code === "PASSWORD_CHANGE_CONFLICT") {
    return "Your password changed during this request. Please try again.";
  }
  if (code === "INVALID_PASSWORD_CHANGE") {
    return "Use your current password and a new password between 12 and 128 characters.";
  }
  if (code === "VALIDATION_ERROR") {
    return "Please check your email and password, then try again.";
  }
  return status >= 500
    ? "BriefReady is having trouble right now. Please try again."
    : "We couldn't complete that request. Please check your details and try again.";
}

async function request(
  path: string,
  init?: RequestInit,
): Promise<{ response: Response; body: unknown }> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      credentials: "include",
    });
  } catch {
    throw new AuthRequestError(
      "Could not connect to BriefReady. Check your connection and try again.",
      "NETWORK_ERROR",
      null,
    );
  }

  const body = response.status === 204 ? null : await readJson(response);
  if (!response.ok) {
    throw new AuthRequestError(
      friendlyError(response.status, getErrorCode(body)),
      getErrorCode(body) ?? "API_ERROR",
      response.status,
    );
  }
  return { response, body };
}

function credentialRequest(credentials: Credentials): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: credentials.email.trim().toLowerCase(),
      password: credentials.password,
    }),
  };
}

function readUser(body: unknown, status: number): AuthenticatedUser {
  if (isRecord(body) && isAuthenticatedUser(body.user)) {
    return body.user;
  }
  throw new AuthRequestError(
    "BriefReady received an unexpected response. Please try again.",
    "INVALID_RESPONSE",
    status,
  );
}

export async function signup(
  credentials: Credentials,
): Promise<AuthenticatedUser> {
  const { response, body } = await request(
    `${endpoint}/signup`,
    credentialRequest(credentials),
  );
  return readUser(body, response.status);
}

export async function login(
  credentials: Credentials,
): Promise<AuthenticatedUser> {
  const { response, body } = await request(
    `${endpoint}/login`,
    credentialRequest(credentials),
  );
  return readUser(body, response.status);
}

export async function getCurrentUser(): Promise<AuthenticatedUser | null> {
  let response: Response;
  try {
    response = await fetch(`${endpoint}/me`, { credentials: "include" });
  } catch {
    throw new AuthRequestError(
      "Could not connect to BriefReady. Check your connection and try again.",
      "NETWORK_ERROR",
      null,
    );
  }

  if (response.status === 401) {
    return null;
  }
  const body = await readJson(response);
  if (!response.ok) {
    throw new AuthRequestError(
      friendlyError(response.status, getErrorCode(body)),
      getErrorCode(body) ?? "API_ERROR",
      response.status,
    );
  }
  return readUser(body, response.status);
}

export async function logout(): Promise<void> {
  await request(`${endpoint}/logout`, { method: "POST" });
}

export async function changePassword(credentials: {
  currentPassword: string;
  newPassword: string;
}): Promise<void> {
  await request(`${endpoint}/change-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(credentials),
  });
}

export function notifyAuthenticationExpired(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(authenticationExpiredEvent));
  }
}
