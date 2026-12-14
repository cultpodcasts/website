import { HttpErrorResponse } from '@angular/common/http';
import {
  GENERIC_SUBMIT_URL_ERROR,
  isSubmitUrlLookupRejected,
  submitUrlErrorDisplay,
  submitUrlHttpRejectionMessage,
  submitUrlRedirectConflictMessage,
  submitUrlRetryableUnavailableMessage,
  submitUrlLookupRejectionMessage
} from './submit-url-rejection';

const bbcMessage =
  "BBC News pages can't be submitted. Submit the BBC iPlayer episode, or the video from the BBC News YouTube channel.";

describe('isSubmitUrlLookupRejected', () => {
  it('is false for null, error, and older bodies without rejected', () => {
    expect(isSubmitUrlLookupRejected(null)).toBe(false);
    expect(isSubmitUrlLookupRejected('error')).toBe(false);
    expect(isSubmitUrlLookupRejected({ known: false, kind: 'unrecognised' })).toBe(false);
    expect(isSubmitUrlLookupRejected({ known: false, kind: 'unrecognised', rejected: false })).toBe(false);
  });

  it('is true only when rejected is exactly true', () => {
    expect(
      isSubmitUrlLookupRejected({
        known: false,
        kind: 'unrecognised',
        rejected: true,
        message: bbcMessage
      })
    ).toBe(true);
  });
});

describe('submitUrlLookupRejectionMessage', () => {
  it('returns the trimmed server message for a rejected lookup', () => {
    expect(
      submitUrlLookupRejectionMessage({
        known: false,
        kind: 'unrecognised',
        rejected: true,
        message: `  ${bbcMessage}  `
      })
    ).toBe(bbcMessage);
  });

  it('returns undefined when not rejected or message is blank', () => {
    expect(submitUrlLookupRejectionMessage({ known: false, kind: 'unrecognised' })).toBeUndefined();
    expect(
      submitUrlLookupRejectionMessage({
        known: false,
        kind: 'unrecognised',
        rejected: true,
        message: '   '
      })
    ).toBeUndefined();
  });
});

describe('submitUrlHttpRejectionMessage / submitUrlErrorDisplay', () => {
  function err(status: number, body: unknown) {
    return new HttpErrorResponse({ status, error: body, url: 'https://api.example/submit' });
  }

  it('returns the BBC News message for a 400 rejected body', () => {
    const error = err(400, {
      contentKind: 'NewsReport',
      rejected: true,
      message: bbcMessage
    });
    expect(submitUrlHttpRejectionMessage(error)).toBe(bbcMessage);
    expect(submitUrlErrorDisplay(error)).toBe(bbcMessage);
  });

  it('falls back to the generic text when message is absent (e.g. Netflix hubs)', () => {
    const error = err(400, { rejected: true });
    expect(submitUrlHttpRejectionMessage(error)).toBeUndefined();
    expect(submitUrlErrorDisplay(error)).toBe(GENERIC_SUBMIT_URL_ERROR);
  });

  it('falls back when rejected is missing (older Api) or status is not 400', () => {
    expect(submitUrlHttpRejectionMessage(err(400, { message: bbcMessage }))).toBeUndefined();
    expect(submitUrlHttpRejectionMessage(err(500, { rejected: true, message: bbcMessage }))).toBeUndefined();
    expect(submitUrlErrorDisplay(err(500, { rejected: true, message: bbcMessage }))).toBe(
      GENERIC_SUBMIT_URL_ERROR
    );
    expect(submitUrlErrorDisplay(new Error('boom'))).toBe(GENERIC_SUBMIT_URL_ERROR);
  });
});

describe('submit-url redirect refusal (RPP #1800)', () => {
  function err(status: number, body: unknown) {
    return new HttpErrorResponse({ status, error: body, url: 'https://api.example/submit' });
  }
  const refusal = 'The name "Old Show" is a redirect to "New Show" and cannot be created.';

  it('shows the API message for a 409 whose object body carries redirectKey', () => {
    const error = err(409, { message: `  ${refusal} `, retryable: false, redirectKey: 'tv/old-show', redirectTarget: '/tv/new-show' });
    expect(submitUrlRedirectConflictMessage(error)).toBe(refusal);
    expect(submitUrlErrorDisplay(error)).toBe(refusal);
  });

  it('keeps a 409 UUID array (ambiguous-podcast picker) off the redirect message and generic', () => {
    const error = err(409, ['3f2b7e1a-0c4d-4b8e-9a51-2d6f7c8e9b10', '8a1c5d2e-7b3f-4e90-a6d4-1c2b3a4f5e60']);
    expect(submitUrlRedirectConflictMessage(error)).toBeUndefined();
    expect(submitUrlErrorDisplay(error)).toBe(GENERIC_SUBMIT_URL_ERROR);
  });

  it('keeps the generic error for a 409 object without redirectKey or without a message', () => {
    expect(submitUrlErrorDisplay(err(409, { message: refusal }))).toBe(GENERIC_SUBMIT_URL_ERROR);
    expect(submitUrlErrorDisplay(err(409, { redirectKey: 'tv/old-show', message: '  ' }))).toBe(GENERIC_SUBMIT_URL_ERROR);
  });

  it('contract (status 503, body retryable true, not via the Worker): shows the API message and says it can be retried', () => {
    const error = err(503, { message: 'The redirect store could not be read.', retryable: true });
    expect(submitUrlRetryableUnavailableMessage(error)).toBe('The redirect store could not be read. You can try again.');
    expect(submitUrlErrorDisplay(error)).toBe('The redirect store could not be read. You can try again.');
  });

  it('does not repeat retry wording the API message already carries', () => {
    expect(submitUrlErrorDisplay(err(503, { message: 'Please retry shortly.', retryable: true }))).toBe('Please retry shortly.');
  });

  it('contract (status 503 as delivered directly): keeps the generic error without a body or without retryable true', () => {
    expect(submitUrlErrorDisplay(err(503, null))).toBe(GENERIC_SUBMIT_URL_ERROR);
    expect(submitUrlErrorDisplay(err(503, 'Service Unavailable'))).toBe(GENERIC_SUBMIT_URL_ERROR);
    expect(submitUrlErrorDisplay(err(503, { message: 'x', retryable: false }))).toBe(GENERIC_SUBMIT_URL_ERROR);
  });

  it('keeps the generic error for an unrelated 500, even with a redirectKey or retryable body', () => {
    expect(submitUrlErrorDisplay(err(500, { message: refusal, redirectKey: 'k', retryable: true }))).toBe(GENERIC_SUBMIT_URL_ERROR);
  });
});
