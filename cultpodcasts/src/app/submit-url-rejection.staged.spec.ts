import { HttpErrorResponse } from '@angular/common/http';
import { GENERIC_SUBMIT_URL_ERROR, submitUrlAlreadyAwaitingReviewMessage, submitUrlErrorDisplay } from './submit-url-rejection';
import { stagedConflictMessage } from './submit-url-contract';

function conflict(body: unknown) {
  return new HttpErrorResponse({ status: 409, statusText: 'Conflict', error: body });
}

describe('duplicate staged link (RPP #1813)', () => {
  it('a Submitter whose link another submitter already staged is told it is already awaiting review, not the generic error', () => {
    expect(submitUrlErrorDisplay(conflict(stagedConflictMessage))).toBe('This link is already awaiting review.');
  });

  it('only that 409 matches: a redirect refusal, a UUID-array picker body and other statuses keep their own messages', () => {
    expect(submitUrlAlreadyAwaitingReviewMessage(conflict({ message: 'Already awaiting review', redirectKey: 'k' }))).toBeUndefined();
    expect(submitUrlAlreadyAwaitingReviewMessage(conflict(['a', 'b']))).toBeUndefined();
    expect(submitUrlAlreadyAwaitingReviewMessage(conflict({ message: 'Something else' }))).toBeUndefined();
    expect(submitUrlAlreadyAwaitingReviewMessage(new HttpErrorResponse({ status: 400, error: stagedConflictMessage }))).toBeUndefined();
    expect(submitUrlErrorDisplay(conflict({ message: 'Something else' }))).toBe(GENERIC_SUBMIT_URL_ERROR);
  });
});
