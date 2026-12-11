export interface AuthenticatedUser {
  id: string;
  email: string;
  createdAt: string;
}

export interface AuthenticatedRequestContext {
  user: AuthenticatedUser;
}

export interface StoredUser extends AuthenticatedUser {
  passwordHash: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthenticatedRequestContext;
    }
  }
}
