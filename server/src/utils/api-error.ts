import type {
  ApiErrorDetail,
  ApiErrorDiagnostic,
} from "../types/api.types.js";

export class ApiError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: ApiErrorDetail[],
    public readonly diagnostic?: ApiErrorDiagnostic,
    public readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}
