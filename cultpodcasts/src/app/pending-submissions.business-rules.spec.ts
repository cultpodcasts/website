import type { StagedSubmissionDto } from '@cultpodcasts/contracts';
import { isAuthClientOnlyPath } from './auth-client-only-path';
import {
  activePendingItems,
  addBlockedReason,
  supervisedPicksLeftOutOfBulk,
  addAllHighConfidenceQuestion,
  bulkOutcomeRows,
  bulkSummary,
  canAddAllHighConfidence,
  canSeePendingPage,
  canSeeSubmitter,
  discoveryStagedMessage,
  guessLabel,
  highConfidenceCandidates,
  isFullCurator,
  isStagedSupervisor,
  isSubmitterOnly,
  pendingErrorMessage,
  pendingRowActions,
  sourceLabel,
  stagedDiscoveryIds,
  stateLabel,
  submitterLabel,
  submitterPermissionLabel,
  ukDateTime
} from './pending-submissions.util';
import { stagedIds, submitUrlUrls } from './submit-url-contract';

/**
 * Business rules of the pending-submissions page (website #757, RPP #1211 S14). Each DisplayName-style test title
 * states the rule it pins; the server flag is off by default, so with it off the page only ever sees an empty list.
 */
function item(over: Partial<StagedSubmissionDto> = {}): StagedSubmissionDto {
  return {
    id: stagedIds.stagedId,
    state: 'Staged',
    source: 'Website',
    submittedUrl: submitUrlUrls.general,
    normalisedUrls: [submitUrlUrls.general],
    etag: '"etag-1"',
    createdAt: '2026-12-16T10:00:00Z',
    updatedAt: '2026-12-16T10:00:00Z',
    expiresAt: '2026-12-30T10:00:00Z',
    guess: { kind: 'Episode', confidence: 'Medium' },
    scraped: { title: 'Synthetic', services: {} },
    returns: [],
    ...over
  } as StagedSubmissionDto;
}

describe('pending page: who sees it', () => {
  it('admits every staged-submission role and nobody else', () => {
    for (const role of ['Curator', 'SupervisedCurator', 'Submitter', 'Supervisor', 'Admin']) {
      expect(canSeePendingPage([role]), role).toBe(true);
    }
    expect(canSeePendingPage([])).toBe(false);
    expect(canSeePendingPage(['Reader'])).toBe(false);
  });

  it('a Submitter who holds no other role sees only their own items (the page says so)', () => {
    expect(isSubmitterOnly(['Submitter'])).toBe(true);
    expect(isSubmitterOnly(['Submitter', 'Curator'])).toBe(false);
    expect(isSubmitterOnly(['Submitter', 'Supervisor'])).toBe(false);
  });

  it('a SupervisedCurator is never a supervisor, even with the Supervisor role (mirrors the server rule)', () => {
    expect(isStagedSupervisor(['Supervisor'])).toBe(true);
    expect(isStagedSupervisor(['Admin'])).toBe(true);
    expect(isStagedSupervisor(['SupervisedCurator', 'Supervisor'])).toBe(false);
    expect(isFullCurator(['Curator'])).toBe(true);
    expect(isFullCurator(['Curator', 'SupervisedCurator'])).toBe(false);
  });

  it('the page needs a sign-in, so logging out leaves it', () => {
    expect(isAuthClientOnlyPath('/pending')).toBe(true);
  });
});

describe('pending page: the list', () => {
  it('lists only items still waiting (Staged, AwaitingSupervisorReview, Committing), newest first; Committed and Discarded never show', () => {
    const older = item({ id: 'a', createdAt: '2026-12-10T10:00:00Z' });
    const newer = item({ id: 'b', createdAt: '2026-12-15T10:00:00Z', state: 'AwaitingSupervisorReview' });
    const committing = item({ id: 'c', createdAt: '2026-12-12T10:00:00Z', state: 'Committing' });
    const done = item({ id: 'd', state: 'Committed' });
    const gone = item({ id: 'e', state: 'Discarded' });
    expect(activePendingItems([done, older, gone, newer, committing]).map(x => x.id)).toEqual(['b', 'c', 'a']);
  });

  it('an empty list (the server flag is off, so the list answers 404 and the page treats it as empty) shows nothing', () => {
    expect(activePendingItems([])).toEqual([]);
    expect(pendingErrorMessage(404, 'load')).toBe('');
  });

  it('shows the guess as kind and confidence, and No guess when none is stored', () => {
    expect(guessLabel(item({ guess: { kind: 'NewsReport', confidence: 'High' } }))).toBe('News report · High');
    expect(guessLabel(item({ guess: { kind: 'Film', confidence: 'low' } }))).toBe('Film · Low');
    expect(guessLabel(item({ guess: null }))).toBe('No guess');
  });

  it('names the source Website or Discovery, and the states in plain words', () => {
    expect(sourceLabel(item({ source: 'Discovery' }))).toBe('Discovery');
    expect(sourceLabel(item({ source: 'Website' }))).toBe('Website');
    expect(stateLabel('Staged')).toBe('Pending');
    expect(stateLabel('AwaitingSupervisorReview')).toBe('Awaiting supervisor review');
  });

  it('shows created and expires in UK time (GMT in winter, BST in summer), whatever the browser zone', () => {
    expect(ukDateTime('2026-12-16T10:00:00Z')).toBe('16 Dec 2026 10:00');
    expect(ukDateTime('2026-07-01T10:00:00Z')).toBe('1 Jul 2026 11:00');
    expect(ukDateTime('2026-12-16T23:30:00Z')).toBe('16 Dec 2026 23:30');
    expect(ukDateTime('2026-06-30T23:30:00Z')).toBe('1 Jul 2026 00:30');
    expect(ukDateTime(undefined)).toBe('');
    expect(ukDateTime('not a date')).toBe('not a date');
  });
});

describe('pending page: row actions', () => {
  const staged = item();
  const awaiting = item({ state: 'AwaitingSupervisorReview' });

  it('a Curator can Resume and Discard a pending item, and cannot approve or return', () => {
    expect(pendingRowActions(['Curator'], staged)).toEqual({ resume: true, discard: true, approve: false, returnToSubmitter: false });
  });

  it('a SupervisedCurator can Resume (their Add goes to review) and Discard', () => {
    expect(pendingRowActions(['SupervisedCurator', 'Curator'], staged)).toMatchObject({ resume: true, discard: true, approve: false });
  });

  it('a Submitter can Discard their own item but never Resume (commit needs curate)', () => {
    expect(pendingRowActions(['Submitter'], staged)).toEqual({ resume: false, discard: true, approve: false, returnToSubmitter: false });
  });

  it('only a supervisor or admin can Discard a supervised pick (supervisorCreates)', () => {
    const pick = { ...staged, supervisorCreates: true };
    expect(pendingRowActions(['Curator'], pick).discard).toBe(false);
    expect(pendingRowActions(['Curator', 'Supervisor'], pick).discard).toBe(true);
  });

  it('a supervisor approves or returns an item awaiting review, and cannot Resume it', () => {
    expect(pendingRowActions(['Supervisor'], awaiting)).toEqual({ resume: false, discard: false, approve: true, returnToSubmitter: true });
    expect(pendingRowActions(['Admin', 'Curator'], awaiting)).toMatchObject({ approve: true, returnToSubmitter: true, discard: true, resume: false });
  });

  it('a SupervisedCurator cannot approve an item awaiting review, even with the Supervisor role', () => {
    expect(pendingRowActions(['SupervisedCurator', 'Supervisor'], awaiting)).toMatchObject({ approve: false, returnToSubmitter: false });
  });

  it('a Curator sees an item awaiting review as read-only apart from Discard', () => {
    expect(pendingRowActions(['Curator'], awaiting)).toEqual({ resume: false, discard: true, approve: false, returnToSubmitter: false });
  });

  it('an item being committed offers nothing', () => {
    expect(pendingRowActions(['Curator', 'Admin'], item({ state: 'Committing' }))).toEqual({
      resume: false, discard: false, approve: false, returnToSubmitter: false
    });
  });
});

describe('pending page: Add all high-confidence', () => {
  const high = item({ id: 'h1', source: 'Discovery', guess: { kind: 'Episode', confidence: 'High' } });
  const medium = item({ id: 'm1', source: 'Discovery', guess: { kind: 'Episode', confidence: 'Medium' } });
  const low = item({ id: 'l1', source: 'Discovery', guess: { kind: 'Episode', confidence: 'Low' } });
  const websiteHigh = item({ id: 'w1', source: 'Website', guess: { kind: 'Episode', confidence: 'High' } });
  const awaitingHigh = item({ id: 'a1', source: 'Discovery', state: 'AwaitingSupervisorReview', guess: { kind: 'Episode', confidence: 'High' } });

  it('counts only Staged Discovery items with a High guess; Medium, Low, Website and awaiting-review items are left for a normal Add', () => {
    expect(highConfidenceCandidates([high, medium, low, websiteHigh, awaitingHigh]).map(x => x.id)).toEqual(['h1']);
    // #849: nobody adds a supervised curator's item directly, so the bulk count leaves it out too.
    const supervised = { ...high, id: 's1', submittedBy: { subject: 'auth0|x', permission: 'curate:supervised' } };
    expect(highConfidenceCandidates([high, supervised]).map(x => x.id)).toEqual(['h1']);
  });

  it('is offered to full curators only, and only while something qualifies', () => {
    expect(canAddAllHighConfidence(['Curator'], [high])).toBe(true);
    expect(canAddAllHighConfidence(['Curator'], [medium, low])).toBe(false);
    expect(canAddAllHighConfidence(['SupervisedCurator', 'Curator'], [high])).toBe(false);
    expect(canAddAllHighConfidence(['Submitter'], [high])).toBe(false);
    expect(canAddAllHighConfidence(['Supervisor'], [high])).toBe(false);
  });

  it('asks before it runs, saying how many, that Medium and Low stay listed, and that it writes to the catalogue', () => {
    expect(addAllHighConfidenceQuestion(3)).toContain('Add 3 high-confidence discovery items');
    expect(addAllHighConfidenceQuestion(1)).toContain('Add 1 high-confidence discovery item ');
    expect(addAllHighConfidenceQuestion(3)).toContain('Medium and Low confidence items stay listed');
    expect(addAllHighConfidenceQuestion(3)).toContain('writes to the catalogue');
  });

  it('shows one outcome per item: added, left staged without an attempt, or attempted and not added', () => {
    const outcomes = [
      { stagedSubmissionId: 'a', outcome: 'Committed', committed: true, skipped: false },
      { stagedSubmissionId: 'b', committed: false, skipped: true, reason: 'The parent is not settled.' },
      { stagedSubmissionId: 'c', outcome: 'Rejected', committed: false, skipped: false, reason: 'PodcastOwnsOwner' },
      { stagedSubmissionId: 'd', outcome: 'Conflict', committed: false, skipped: false }
    ];
    expect(bulkOutcomeRows(outcomes)).toEqual([
      { id: 'a', status: 'Added', detail: '' },
      { id: 'b', status: 'Left staged', detail: 'The parent is not settled.' },
      { id: 'c', status: 'Not added', detail: 'PodcastOwnsOwner' },
      { id: 'd', status: 'Not added', detail: 'Conflict' }
    ]);
    expect(bulkSummary(outcomes)).toBe('1 added, 1 left staged, 2 not added.');
    expect(bulkSummary([])).toBe('Nothing to add.');
    expect(bulkSummary([outcomes[0]])).toBe('1 added.');
  });
});

describe('discovery outcomes that are Staged', () => {
  it('collects the staged ids of the results that became staged items, once each, and ignores ingested results', () => {
    expect(stagedDiscoveryIds([
      { stagedSubmissionId: 's1' },
      { stagedSubmissionId: null },
      {},
      { stagedSubmissionId: 's2' },
      { stagedSubmissionId: 's1' }
    ])).toEqual(['s1', 's2']);
    expect(stagedDiscoveryIds(undefined)).toEqual([]);
  });

  it('one staged item links straight to Resume, several link to the Pending page', () => {
    expect(discoveryStagedMessage(1)).toEqual({ message: 'Discovery sent. 1 item is staged for review.', action: 'Resume' });
    expect(discoveryStagedMessage(4)).toEqual({ message: 'Discovery sent. 4 items are staged for review.', action: 'Pending' });
  });
});

describe('pending page: refusals', () => {
  it('a stale item (412) says to check the reloaded list; an expired one (404) says it is gone; 403 says no permission', () => {
    expect(pendingErrorMessage(412, 'approve')).toContain('changed');
    expect(pendingErrorMessage(404, 'discard')).toBe('This item has expired or is no longer pending.');
    expect(pendingErrorMessage(403, 'return')).toBe('You do not have permission to do that.');
    expect(pendingErrorMessage(409, 'approve')).toContain('being added');
    expect(pendingErrorMessage(500, 'load')).toBe('The pending submissions could not be loaded.');
    expect(pendingErrorMessage(500, 'discard')).toBe('The item could not be discarded. Try again.');
    expect(pendingErrorMessage(500, 'return')).toBe('The item could not be returned. Try again.');
  });
});

describe('pending page: the Submitter line (RPP #1867, website #784)', () => {
  it('is shown to a curator, a supervised curator and a supervisor, never to a Submitter-only caller', () => {
    for (const role of ['Curator', 'SupervisedCurator', 'Supervisor', 'Admin']) {
      expect(canSeeSubmitter([role]), role).toBe(true);
    }
    expect(canSeeSubmitter(['Submitter'])).toBe(false);
    expect(canSeeSubmitter([])).toBe(false);
  });

  it('shows the shortened submitter id, and the permission it submitted under as words', () => {
    const submitted = item({ submittedBy: { subject: 'auth0|abc123', permission: 'curate:supervised' } });
    expect(submitterLabel(submitted)).toBe('Auth0 user …c123');
    expect(submitterPermissionLabel(submitted)).toBe('Supervised curator');
    expect(submitterPermissionLabel(item({ submittedBy: { subject: 's', permission: 'curate' } }))).toBe('Curator');
    expect(submitterPermissionLabel(item({ submittedBy: { subject: 's', permission: 'submit' } }))).toBe('Submitter');
    expect(submitterPermissionLabel(item({ submittedBy: { subject: 's', permission: 'other' } }))).toBe('other');
  });

  it('shows the display name set for a curator in place of the id, ignoring a blank one (website#977)', () => {
    const named = (displayName: string) =>
      item({ submittedBy: { subject: 'auth0|abc123', permission: 'curate', displayName } as StagedSubmissionDto['submittedBy'] });
    expect(submitterLabel(named(' Sam '))).toBe('Sam');
    expect(submitterLabel(named('  '))).toBe('Auth0 user …c123');
  });

  it('tolerates a missing submittedBy: the subject reads Unknown and there is no permission text', () => {
    expect(submitterLabel(item())).toBe('Unknown');
    expect(submitterPermissionLabel(item())).toBe('');
    expect(submitterLabel(item({ submittedBy: null }))).toBe('Unknown');
  });
});

describe('pending page: supervised Discovery picks, supervisorCreates (website #953)', () => {
  const pick = Object.assign(
    item({ source: 'Discovery', guess: { kind: 'Episode', confidence: 'High' }, submittedBy: { subject: 'auth0|supervised', permission: 'curate:supervised' } }),
    { supervisorCreates: true });

  it('a supervisor or admin who curates can add it', () => {
    expect(addBlockedReason(['Curator', 'Supervisor'], pick, 'auth0|me')).toBeNull();
    expect(addBlockedReason(['Curator', 'Admin'], pick, 'auth0|me')).toBeNull();
  });

  it('a curator who does not supervise is told a supervisor or admin adds it', () => {
    expect(addBlockedReason(['Curator'], pick, 'auth0|me')).toMatch(/supervisor .* admin/);
  });

  it('a supervisor without the Curator role is told it is needed', () => {
    expect(addBlockedReason(['Supervisor'], pick, 'auth0|me')).toMatch(/Curator role/);
  });

  it('another supervised curator cannot send it for review; the one who staged it can', () => {
    expect(addBlockedReason(['Curator', 'SupervisedCurator'], pick, 'auth0|other')).toMatch(/only the curator who staged it/);
    expect(addBlockedReason(['Curator', 'SupervisedCurator'], pick, 'auth0|supervised')).toBeNull();
  });

  it('a supervised item without supervisorCreates is still not added directly, even by a supervisor', () => {
    const review = { ...pick, supervisorCreates: false };
    expect(addBlockedReason(['Curator', 'Supervisor'], review, 'auth0|me')).toMatch(/send it for review/);
  });

  it('Add all high-confidence leaves supervised picks out (the server skips them), and says so only to who could add them', () => {
    expect(highConfidenceCandidates([pick])).toEqual([]);
    expect(supervisedPicksLeftOutOfBulk(['Curator', 'Admin'], [pick])).toBe(1);
    expect(supervisedPicksLeftOutOfBulk(['Curator'], [pick])).toBe(0);
  });
});
