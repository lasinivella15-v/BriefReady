import type { Request, Response } from "express";

export const sessionCookieName = "briefready_session";

const sessionTokenPattern = /^[a-f0-9]{64}$/;

export function readSessionToken(request: Request): string | null {
  const cookieHeader = request.headers.cookie;
  if (!cookieHeader) {
    return null;
  }

  let sessionToken: string | null = null;
  for (const cookie of cookieHeader.split(";")) {
    const separatorIndex = cookie.indexOf("=");
    if (separatorIndex < 0) {
      continue;
    }

    const name = cookie.slice(0, separatorIndex).trim();
    if (name !== sessionCookieName) {
      continue;
    }

    if (sessionToken !== null) {
      return null;
    }

    const value = cookie.slice(separatorIndex + 1).trim();
    if (!sessionTokenPattern.test(value)) {
      return null;
    }
    sessionToken = value;
  }

  return sessionToken;
}

function cookieSecurityAttributes(secure: boolean): string {
  return `Path=/; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

export function setSessionCookie(
  response: Response,
  sessionToken: string,
  secure: boolean,
): void {
  response.setHeader(
    "Set-Cookie",
    `${sessionCookieName}=${sessionToken}; ${cookieSecurityAttributes(secure)}; Max-Age=604800`,
  );
}

export function clearSessionCookie(response: Response, secure: boolean): void {
  response.setHeader(
    "Set-Cookie",
    `${sessionCookieName}=; ${cookieSecurityAttributes(secure)}; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`,
  );
}
