import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { ApiError } from './api-client';

/**
 * Shows an API error on the form: field issues (Zod or `fieldError()` on the API) next to
 * their fields, anything else as one form-level message. Returns that message, or null.
 */
export function applyServerErrors<T extends FieldValues>(
  err: unknown,
  setError: UseFormSetError<T>,
): string | null {
  if (err instanceof ApiError && err.issues.length) {
    for (const issue of err.issues) setError(issue.path as Path<T>, { message: issue.message });
    return null;
  }
  return err instanceof Error ? err.message : 'Could not save';
}
