import type { z } from "zod";
import type { ErrorCodeSchema } from "./contracts";
export class ApiError extends Error {
  constructor(
    readonly code: z.infer<typeof ErrorCodeSchema>,
    message: string,
    readonly status: number,
    readonly retryable = false,
  ) {
    super(message);
  }
}
export function blocked(message: string) {
  return new ApiError("INTEGRATION_BLOCKED", message, 503);
}
export function invalid(message: string) {
  return new ApiError("INVALID_INPUT", message, 400);
}
