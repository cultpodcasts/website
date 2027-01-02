import { HttpErrorResponse } from '@angular/common/http';
import {
  canEditReview, ADMIN_SETTABLE_STATUSES, historyText, inProgressLabel, canRelease, canRetry, canSeeSubmissions, describeSubmissionError, describeSuggestionRemovalError, initialFinalIds,
  isSupervisorRole, mapToComments, commentsToMap, pickDiff, pickState, submissionStatusLabel,
  applyPollDelayMs, isApplyTransportError, applyIsSlow, appliedOutputs, APPLY_POLL_CAP_MS, submitterName
} from './discovery-supervision';
import { DiscoverySubmissionDetail } from './discovery-supervision.models';

function detail(overrides: Partial<DiscoverySubmissionDetail> = {}): DiscoverySubmissionDetail {
  return {
    id: 's1', status: 'Pending', etag: 'e1', canReview: true, submitterSubject: 'ai', submittedAt: new Date('2026-10-11T10:00:00Z'),
    submitterAcceptedResultIds: ['a', 'b'], itemComments: [], reports: [], history: [], ...overrides
  };
}

describe('who submitted (website#977)', () => {
  it('is the display name when one is set, even for the reader themselves', () => {
    expect(submitterName('auth0|abc123', 'Sam', 'auth0|abc123')).toBe('Sam');
  });

  it('is the shortened id, or "you", when no name is set', () => {
    expect(submitterName('auth0|abc123', undefined)).toBe('Auth0 user …c123');
    expect(submitterName('auth0|abc123', null, 'auth0|abc123')).toBe('you');
  });
});

describe('queued apply helpers (RPP #1415)', () => {
  it('backs off from 2 s to a 15 s cap', () => {
    expect(applyPollDelayMs(0)).toBe(2000);
    expect(applyPollDelayMs(1)).toBe(3000);
    expect(applyPollDelayMs(50)).toBe(APPLY_POLL_CAP_MS);
  });

  it('treats dropped / timed-out / gateway responses as transport, not as a failed apply', () => {
    for (const status of [0, 408, 499, 502, 503, 504, 524]) {
      expect(isApplyTransportError(new HttpErrorResponse({ status }))).toBe(true);
    }
    for (const status of [400, 403, 404, 409, 500]) {
      expect(isApplyTransportError(new HttpErrorResponse({ status }))).toBe(false);
    }
    expect(isApplyTransportError(new Error('x'))).toBe(false);
  });

  it('calls an apply slow only after 15 minutes in Applying', () => {
    const now = Date.parse('2026-11-21T12:00:00Z');
    expect(applyIsSlow({ status: 'Applying', inProgressSince: new Date('2026-11-21T11:50:00Z') }, now)).toBe(false);
    expect(applyIsSlow({ status: 'Applying', inProgressSince: new Date('2026-11-21T11:40:00Z') }, now)).toBe(true);
    expect(applyIsSlow({ status: 'Applied', inProgressSince: new Date('2026-11-21T11:00:00Z') }, now)).toBe(false);
  });

  it('lists one output per succeeded episode', () => {
    const outcomes = [
      { resultId: 'a', state: 'Succeeded' as const, attempts: 1, episodeId: 'e1', message: 'Created' },
      { resultId: 'b', state: 'Succeeded' as const, attempts: 1, episodeId: 'e1' },
      { resultId: 'c', state: 'Failed' as const, attempts: 1 },
      { resultId: 'd', state: 'Succeeded' as const, attempts: 1, episodeId: 'e2', message: 'Enriched' }
    ];
    expect(appliedOutputs(outcomes).map(o => [o.resultId, o.episodeId])).toEqual([['a', 'e1'], ['d', 'e2']]);
  });

  it('labels the queued-apply history actions, including legacy OutputsReviewed entries', () => {
    expect(historyText({ action: 'OutputsReviewed' })).toBe('Episodes marked reviewed');
    expect(historyText({ action: 'ApplyInterrupted' })).toContain('retried');
  });
});

describe('discovery supervision helpers', () => {
  it('classifies each result against the submitter picks and the final set', () => {
    expect(pickState('a', ['a'], ['a'])).toBe('kept');
    expect(pickState('c', ['a'], ['a', 'c'])).toBe('added');
    expect(pickState('a', ['a'], [])).toBe('removed');
    expect(pickState('z', ['a'], ['a'])).toBe('none');
    expect(pickDiff(['a', 'b'], ['b', 'c'])).toEqual({ added: ['c'], removed: ['a'] });
  });

  it('starts the working set from the saved review, else the submitter picks', () => {
    expect(initialFinalIds(detail())).toEqual(['a', 'b']);
    expect(initialFinalIds(detail({ supervisorAcceptedResultIds: ['c'] }))).toEqual(['c']);
    expect(initialFinalIds(detail({ supervisorAcceptedResultIds: [] }))).toEqual([]);
  });

  it('round-trips item comments and drops blanks', () => {
    const map = commentsToMap([{ resultId: 'a', comment: 'missed guest' }]);
    expect(mapToComments({ ...map, b: '   ', c: ' wrong show ' })).toEqual([
      { resultId: 'a', comment: 'missed guest' },
      { resultId: 'c', comment: 'wrong show' }
    ]);
  });

  it('gates review, retry and release by status, canReview and outcomes', () => {
    expect(canEditReview(detail())).toBe(true);
    expect(canEditReview(detail({ canReview: false }))).toBe(false);
    expect(canEditReview(detail({ status: 'Applied' }))).toBe(false);

    const failed = { resultId: 'a', state: 'Failed' as const, attempts: 1, error: 'boom' };
    const ok = { resultId: 'b', state: 'Succeeded' as const, attempts: 1 };
    expect(canRetry(detail({ status: 'PartiallyApplied', itemOutcomes: [failed, ok] }))).toBe(true);
    expect(canRetry(detail({ status: 'PartiallyApplied', itemOutcomes: [ok] }))).toBe(false);
    expect(canRetry(detail({ status: 'PartiallyApplied', itemOutcomes: [failed], canReview: false }))).toBe(false);

    expect(canRelease(detail())).toBe(true);
    expect(canRelease(detail({ status: 'ApplyFailed', itemOutcomes: [failed] }))).toBe(true);
    expect(canRelease(detail({ status: 'PartiallyApplied', itemOutcomes: [failed, ok] }))).toBe(false);
    expect(canRelease(detail({ status: 'Released' }))).toBe(false);
  });

  it('maps roles to supervisor and submission access', () => {
    expect(isSupervisorRole(['Supervisor'])).toBe(true);
    expect(isSupervisorRole(['Admin'])).toBe(true);
    expect(isSupervisorRole(['Curator', 'SupervisedCurator'])).toBe(false);
    expect(canSeeSubmissions(['Curator', 'SupervisedCurator'])).toBe(true);
    expect(canSeeSubmissions(['Curator'])).toBe(false);
  });

  it('blocks every supervisor action while Applying ', () => {
    const applying = detail({ status: 'Applying', inProgressOperation: 'Apply', inProgressSince: new Date('2026-10-11T10:00:00Z'),
      itemOutcomes: [{ resultId: 'a', state: 'Failed', attempts: 1 }] });
    expect(canEditReview(applying)).toBe(false);
    expect(canRetry(applying)).toBe(false);
    expect(canRelease(applying)).toBe(false);
    expect(submissionStatusLabel('Applying')).toBe('In progress');
    expect(inProgressLabel('Retry')).toBe('Retrying failed items');
  });

  it('never offers Applying as an admin-settable status', () => {
    expect([...ADMIN_SETTABLE_STATUSES]).toEqual(['Pending', 'Applied', 'ApplyFailed', 'PartiallyApplied', 'Released']);
  });

  it('describes StateChanged history with from → to and the reason', () => {
    expect(historyText({ action: 'StateChanged', fromStatus: 'Applying', toStatus: 'Pending', reason: 'crashed' }))
      .toBe('State changed Applying → Pending: crashed');
    expect(historyText({ action: 'StateChanged', fromStatus: 'Applying', toStatus: 'Released', reason: null }))
      .toBe('State changed Applying → Released');
    expect(historyText({ action: 'Applied' })).toBe('Applied');
  });

  it('labels statuses', () => {
    expect(submissionStatusLabel('Pending')).toBe('Awaiting review');
    expect(submissionStatusLabel('PartiallyApplied')).toBe('Partially applied');
  });

  it('explains 409 and 400 submit failures', () => {
    expect(describeSubmissionError(new HttpErrorResponse({
      status: 409, error: { message: 'Reports not available', documentIds: ['d1', 'd2'] }
    }))).toBe('Reports not available 2 report(s) are already awaiting review or processed.');
    expect(describeSubmissionError(new HttpErrorResponse({
      status: 400, error: { message: 'Unknown result ids', resultIds: ['x'] }
    }))).toBe('Unknown result ids (1 unknown result id(s)).');
    expect(describeSubmissionError(new HttpErrorResponse({ status: 409, error: null })))
      .toBe('Someone else changed this first. Reload and try again.');
    expect(describeSubmissionError(new HttpErrorResponse({ status: 409, error: { message: 'Stale etag', documentIds: null } })))
      .toBe('Stale etag');
    expect(describeSubmissionError(new Error('x'))).toBe('Request failed.');
  });

  it('shows the item error text of a film-link 409 from POST discovery-curation', () => {
    expect(describeSubmissionError(new HttpErrorResponse({
      status: 409,
      error: {
        conflict: 'KindTargetConflict', message: 'KindTargetConflict: the film already holds a different link',
        errorsOccurred: true,
        results: [
          { discoveryItemId: 'a', message: 'KindTargetConflict', error: "Film 'A' already has a different spotify link (u1)." },
          { discoveryItemId: 'b', message: 'KindTargetConflict', error: "Film 'B' already has a different apple link (u2)." }
        ]
      }
    }))).toBe("Film 'A' already has a different spotify link (u1). Film 'B' already has a different apple link (u2). Nothing was attached.");
  });

  it('shows the item error text of an apply / retry 409, with or without the conflict discriminator', () => {
    expect(describeSubmissionError(new HttpErrorResponse({
      status: 409,
      error: {
        submissionId: 's', status: 'Conflict', message: 'A selected film already holds a different link. See the item errors.',
        outcome: { results: [{ discoveryItemId: 'a', message: 'KindTargetConflict', error: "Film 'A' already has a different spotify link (u1)." }] }
      }
    }))).toBe("Film 'A' already has a different spotify link (u1). Nothing was attached.");
  });

  it('keeps the command message for a 409 whose outcome has no item errors', () => {
    expect(describeSubmissionError(new HttpErrorResponse({
      status: 409, error: { message: 'Submission is no longer reviewable.', outcome: null }
    }))).toBe('Submission is no longer reviewable.');
  });
});

describe('succeededEpisodeIds / episodesReviewRoute', () => {
  it('collects distinct episode ids of succeeded outcomes only', async () => {
    const { succeededEpisodeIds, episodesReviewRoute } = await import('./discovery-supervision');
    expect(succeededEpisodeIds([
      { resultId: 'a', state: 'Succeeded', attempts: 1, episodeId: 'e1' },
      { resultId: 'b', state: 'Failed', attempts: 1, episodeId: 'e2' },
      { resultId: 'c', state: 'Succeeded', attempts: 1, episodeId: null },
      { resultId: 'd', state: 'Succeeded', attempts: 1, episodeId: 'e1' },
      { resultId: 'e', state: 'Abandoned', attempts: 1 }
    ] as never)).toEqual(['e1']);
    expect(succeededEpisodeIds(null)).toEqual([]);
    expect(episodesReviewRoute(['e1', 'e2'])).toEqual(['/episodes', '["e1","e2"]']);
  });
});

describe('menu visibility helpers', () => {
  it('shows Discovery to curators and supervised curators only', async () => {
    const { canCurateDiscovery } = await import('./discovery-supervision');
    expect(canCurateDiscovery(['Curator'])).toBe(true);
    expect(canCurateDiscovery(['SupervisedCurator'])).toBe(true);
    expect(canCurateDiscovery(['Supervisor'])).toBe(false);
    expect(canCurateDiscovery([])).toBe(false);
  });

  it('shows Discovery review to supervisors and admins only', async () => {
    const { isSupervisorRole } = await import('./discovery-supervision');
    expect(isSupervisorRole(['Supervisor'])).toBe(true);
    expect(isSupervisorRole(['Admin'])).toBe(true);
    expect(isSupervisorRole(['Curator', 'SupervisedCurator'])).toBe(false);
  });
});

describe('subjectLabel / itemChip', () => {
  it('labels subjects without exposing raw ids', async () => {
    const { subjectLabel } = await import('./discovery-supervision');
    expect(subjectLabel('google-oauth2|117468924423760161962', 'google-oauth2|117468924423760161962')).toBe('you');
    expect(subjectLabel('google-oauth2|117468924423760161962')).toBe('Google user …1962');
    expect(subjectLabel('auth0|6ac8a829530ac245fc494731')).toBe('Auth0 user …4731');
    expect(subjectLabel('custom|abcdef1234')).toBe('custom …1234');
    expect(subjectLabel(null)).toBe('unknown');
  });

  it('combines pick and outcome into one chip', async () => {
    const { itemChip } = await import('./discovery-supervision');
    expect(itemChip('kept', { resultId: 'a', state: 'Succeeded', attempts: 1, message: 'CreatedEpisode' })).toEqual({ text: 'Kept · Created', tone: 'success' });
    expect(itemChip('kept', undefined)).toEqual({ text: 'Kept', tone: 'neutral' });
    expect(itemChip('added', { resultId: 'a', state: 'Succeeded', attempts: 1, message: 'CreatedPodcastAndEpisode' })).toEqual({ text: 'Added by supervisor · Created', tone: 'added' });
    expect(itemChip('removed', undefined)).toEqual({ text: 'Removed', tone: 'removed' });
    expect(itemChip('kept', { resultId: 'a', state: 'Failed', attempts: 1, error: 'Timeout' })).toEqual({ text: 'Failed: Timeout', tone: 'error' });
    expect(itemChip('none', undefined)).toBeNull();
  });
});

describe('subject suggestion helpers (RPP #1984)', () => {
  it('labels the SubjectSuggestionRemoved history action', () => {
    expect(historyText({ action: 'SubjectSuggestionRemoved' })).toBe('Subject suggestion removed');
  });

  it('explains a 409 as the submission no longer being reviewable', () => {
    const msg = describeSuggestionRemovalError(new HttpErrorResponse({ status: 409, error: {} }));
    expect(msg).toContain('can no longer be changed');
  });

  it('falls back to the generic submission error otherwise', () => {
    expect(describeSuggestionRemovalError(new HttpErrorResponse({ status: 403 }))).toContain('You do not have permission');
  });
});

describe('business rule: a result shows Created only when something was created (#859)', () => {
  const chipFor = async (message: string | null, pick: 'kept' | 'added' | 'none' = 'kept') => {
    const { itemChip } = await import('./discovery-supervision');
    return itemChip(pick, { resultId: 'a', state: 'Succeeded', attempts: 1, message });
  };

  it.each(['CreatedEpisode', 'CreatedPodcastAndEpisode', 'EnrichedPodcastAndCreatedEpisode'])('shows Created for %s', async message => {
    expect(await chipFor(message)).toEqual({ text: 'Kept · Created', tone: 'success' });
  });

  it.each([
    ['EpisodeAlreadyExists', 'Kept · Already existed'],
    ['EnrichedEpisode', 'Kept · Episode updated'],
    ['EnrichedPodcast', 'Kept · Podcast updated'],
    ['EnrichedPodcastAndEpisode', 'Kept · Podcast and episode updated'],
    ['Staged', 'Kept · Staged for review'],
    ['IdentityHoldOpen', 'Kept · Held: choose a podcast'],
    ['IdentityDecisionRequired', 'Kept · Held: choose a podcast'],
    ['LanguageDecisionRequired', 'Kept · Held: choose a language'],
    ['Recovered', 'Kept · In catalogue'],
    [null, 'Kept · Submitted'],
  ])('does not show Created for %s', async (message, text) => {
    expect(await chipFor(message)).toEqual({ text, tone: 'neutral' });
  });

  it.each([
    ['NoUrls', 'Not added: no Spotify, Apple or YouTube link'],
    ['DifferentPodcasts', 'Not added: the links belong to different owners'],
  ])('shows an older %s record as not added', async (message, text) => {
    for (const pick of ['kept', 'added', 'none'] as const) {
      expect(await chipFor(message, pick)).toEqual({ text, tone: 'error' });
    }
  });

  it('labels an unpicked outcome by what happened', async () => {
    expect(await chipFor('EnrichedEpisode', 'none')).toEqual({ text: 'Episode updated', tone: 'neutral' });
  });
});
