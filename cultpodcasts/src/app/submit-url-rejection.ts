import { HttpErrorResponse } from '@angular/common/http';
import type { SubmitUrlLookupResponse } from './submit-url-lookup.interface';

/** Dialog / snackbar copy when POST /submit fails without a rejected message. */
export const GENERIC_SUBMIT_URL_ERROR = 'Error sending Url to CultPodcasts.com';

/**
 * True when GET /submit/lookup (or a typed lookup body) refuses the URL.
 * Older Api omits `rejected` — treat missing as not rejected.
 */
export function isSubmitUrlLookupRejected(
  lookup: SubmitUrlLookupResponse | 'error' | null | undefined
): lookup is SubmitUrlLookupResponse & { rejected: true } {
  return !!lookup && lookup !== 'error' && lookup.rejected === true;
}

/** Server message for a rejected lookup, when present and non-blank. */
export function submitUrlLookupRejectionMessage(
  lookup: SubmitUrlLookupResponse | 'error' | null | undefined
): string | undefined {
  if (!isSubmitUrlLookupRejected(lookup)) {
    return undefined;
  }
  const message = lookup.message?.trim();
  return message || undefined;
}

/**
 * Message for a 400 POST /submit body with `rejected: true`.
 * Returns undefined for other statuses, missing `rejected`, or blank/absent `message`
 * (e.g. Netflix title hubs) so callers keep the generic submit error.
 */
export function submitUrlHttpRejectionMessage(error: unknown): string | undefined {
  if (!(error instanceof HttpErrorResponse) || error.status !== 400) {
    return undefined;
  }
  const raw = error.error;
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }
  const body = raw as { rejected?: unknown; message?: unknown };
  if (body.rejected !== true) {
    return undefined;
  }
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  return message || undefined;
}

function objectBody(error: HttpErrorResponse): Record<string, unknown> | undefined {
  const raw = error.error;
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : undefined;
}

function trimmedMessage(body: Record<string, unknown>): string {
  return typeof body['message'] === 'string' ? body['message'].trim() : '';
}

/**
 * Message for a POST /submit-url 409 `{ message, retryable: false, redirectKey, redirectTarget }` (RPP #1800):
 * a new organisation, TV show or film whose name is a live redirect source. A 409 whose body is a UUID array is
 * the ambiguous-podcast picker, never this. Undefined for any other 409 or when `message` is blank.
 */
export function submitUrlRedirectConflictMessage(error: unknown): string | undefined {
  if (!(error instanceof HttpErrorResponse) || error.status !== 409) {
    return undefined;
  }
  const body = objectBody(error);
  if (!body || typeof body['redirectKey'] !== 'string' || !body['redirectKey']) {
    return undefined;
  }
  return trimmedMessage(body) || undefined;
}

/**
 * Message for a POST /submit-url 503 `{ message, retryable: true }` (RPP #1800: the redirect store could not be read,
 * nothing was written). Makes clear the curator can submit again. Undefined for a 503 without the retryable body
 * (e.g. Azure's own), which keeps the generic error.
 */
export function submitUrlRetryableUnavailableMessage(error: unknown): string | undefined {
  if (!(error instanceof HttpErrorResponse) || error.status !== 503) {
    return undefined;
  }
  const body = objectBody(error);
  if (!body || body['retryable'] !== true) {
    return undefined;
  }
  const message = trimmedMessage(body);
  if (!message) {
    return undefined;
  }
  return /try again|retry/i.test(message) ? message : `${message} You can try again.`;
}

/**
 * Message for a staged POST /submit 409 `{ message }` with no id (RPP #1813): another submitter already staged this link
 * and a `submit`-only caller cannot read their item, so the only thing to say is that it is waiting. A redirect refusal
 * (it carries `redirectKey`) and the ambiguous-podcast picker (a UUID array body) are different 409s and never match.
 */
export function submitUrlAlreadyAwaitingReviewMessage(error: unknown): string | undefined {
  if (!(error instanceof HttpErrorResponse) || error.status !== 409) {
    return undefined;
  }
  const body = objectBody(error);
  if (!body || typeof body['redirectKey'] === 'string') {
    return undefined;
  }
  const message = trimmedMessage(body);
  return /already awaiting review/i.test(message) ? message : undefined;
}

/**
 * Display text for a failed submit: the server's 400 rejection, 409 redirect refusal or retryable 503 message,
 * else the generic fallback. Rendered as plain text by the dialog (interpolation, never innerHTML).
 */
export function submitUrlErrorDisplay(error: unknown): string {
  return (
    submitUrlHttpRejectionMessage(error) ??
    submitUrlRedirectConflictMessage(error) ??
    submitUrlAlreadyAwaitingReviewMessage(error) ??
    submitUrlRetryableUnavailableMessage(error) ??
    GENERIC_SUBMIT_URL_ERROR
  );
}
