import type { StagedSubmissionDto } from '@cultpodcasts/contracts';
import { subjectLabel } from './discovery-supervision/discovery-supervision';
import { STAGED_KIND_OPTIONS } from './staged-submission.util';
import type { StagedBulkItemOutcome, StagedListItem, StagedSupervisorPick, StagedSubmitterName } from './staged-submission.interface';

/**
 * Business rules of the pending-submissions page (website #757, RPP #1211 S14). Pure functions shared by the page,
 * the discovery outcome links and the specs.
 *
 * Who sees what (server rules, mirrored here so the UI never offers what the server would refuse):
 * - A Submitter (`submit`) lists, and discards, only their own items. They cannot Resume (commit needs `curate`).
 * - A Curator (`curate`) lists every item, Resumes (opens the Add dialog) and discards, except a `supervisorCreates`
 *   pick, which only a supervisor or admin discards.
 * - A SupervisedCurator (`curate:supervised`) lists and Resumes; their Add goes to supervisor review, never a commit.
 * - A Supervisor (`supervise` or `admin`) approves or returns an `AwaitingSupervisorReview` item. A SupervisedCurator
 *   is never a supervisor, even with `supervise`.
 * - "Add all high-confidence" is for full curators only (`curate`); `curate:supervised` is a 403.
 */

/** Scopes the list and single GET accept. The Worker takes any one, so ask for all the caller may hold. */
export const STAGED_READ_SCOPE = 'curate curate:supervised submit';
/** Scopes discard accepts: a curator any item, a Submitter their own. */
export const STAGED_DISCARD_SCOPE = 'curate curate:supervised submit';
/** Scopes approve and return accept. */
export const STAGED_APPROVE_SCOPE = 'supervise admin';
/** Scopes commit-high-confidence accepts: full curators only. */
export const STAGED_BULK_SCOPE = 'curate';
/** Scopes commit accepts: a curator, plus the supervisor scopes that add a supervised Discovery pick. */
export const STAGED_COMMIT_SCOPE = 'curate supervise admin';

export const CURATOR_ROLE = 'Curator';
export const SUPERVISED_CURATOR_ROLE = 'SupervisedCurator';
export const SUBMITTER_ROLE = 'Submitter';
export const SUPERVISOR_ROLE = 'Supervisor';
export const ADMIN_ROLE = 'Admin';

/** Items still waiting for somebody: the pending page lists these, never Committed or Discarded (kept 7 days for audit). */
const ACTIVE_STATES: ReadonlySet<string> = new Set(['Staged', 'AwaitingSupervisorReview', 'Committing']);

/** The roles the pending page admits. */
export const PENDING_PAGE_ROLES: readonly string[] = [
  CURATOR_ROLE,
  SUPERVISED_CURATOR_ROLE,
  SUBMITTER_ROLE,
  SUPERVISOR_ROLE,
  ADMIN_ROLE
];

export function canSeePendingPage(roles: readonly string[]): boolean {
  return PENDING_PAGE_ROLES.some(role => roles.includes(role));
}

/** A SupervisedCurator is never a supervisor (the server says the same), even when also granted `supervise`. */
export function isStagedSupervisor(roles: readonly string[]): boolean {
  return !roles.includes(SUPERVISED_CURATOR_ROLE) && (roles.includes(SUPERVISOR_ROLE) || roles.includes(ADMIN_ROLE));
}

/** Full curators commit: a SupervisedCurator's Add only sends the item to review. */
export function isFullCurator(roles: readonly string[]): boolean {
  return roles.includes(CURATOR_ROLE) && !roles.includes(SUPERVISED_CURATOR_ROLE);
}

/** The signed-out queue (Api#353) needs `curate`, which supervised curators hold too. */
export function canSeeSignedOutQueue(roles: readonly string[]): boolean {
  return roles.includes(CURATOR_ROLE) || roles.includes(SUPERVISED_CURATOR_ROLE);
}

/** True when a Submitter is the only staged-submission role the caller holds, so they see only their own items. */
export function isSubmitterOnly(roles: readonly string[]): boolean {
  return roles.includes(SUBMITTER_ROLE)
    && !roles.includes(CURATOR_ROLE)
    && !roles.includes(SUPERVISED_CURATOR_ROLE)
    && !isStagedSupervisor(roles);
}

/**
 * The Submitter line is for callers who read any subject's items: a curator, a supervised curator or a supervisor
 * (RPP #1867). A Submitter-only caller never sees it (the server omits `submittedBy` for them too).
 */
export function canSeeSubmitter(roles: readonly string[]): boolean {
  return roles.includes(CURATOR_ROLE)
    || roles.includes(SUPERVISED_CURATOR_ROLE)
    || roles.includes(SUPERVISOR_ROLE)
    || roles.includes(ADMIN_ROLE);
}

/** The submitter's display name, else their shortened id (website#977); "Unknown" when the item carries neither. */
export function submitterLabel(item: StagedSubmissionDto): string {
  const by = item.submittedBy as (StagedSubmissionDto['submittedBy'] & StagedSubmitterName) | null | undefined;
  const subject = by?.subject?.trim();
  return by?.displayName?.trim() || (subject ? subjectLabel(subject) : 'Unknown');
}

const PERMISSION_LABELS: Record<string, string> = {
  curate: 'Curator',
  'curate:supervised': 'Supervised curator',
  submit: 'Submitter'
};

/** The permission the item was submitted under as words; empty when absent, the raw value when unrecognised. */
export function submitterPermissionLabel(item: StagedSubmissionDto): string {
  const permission = item.submittedBy?.permission?.trim();
  return permission ? (PERMISSION_LABELS[permission] ?? permission) : '';
}

/** Only the items still waiting, newest first. Committed and Discarded items never show. */
export function activePendingItems<T extends StagedSubmissionDto>(items: readonly T[]): T[] {
  return items
    .filter(item => ACTIVE_STATES.has(item.state))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export interface PendingRowActions {
  /** Open the S13 Add dialog (a Curator or SupervisedCurator, on a Staged item). */
  resume: boolean;
  /**
   * Discard, with an optional reason (a Submitter's own item, or any item for a curator). A `supervisorCreates` pick is
   * discarded only by a supervisor or admin. Never while Committing.
   */
  discard: boolean;
  /** A supervisor on an AwaitingSupervisorReview item. */
  approve: boolean;
  /** A supervisor returns an AwaitingSupervisorReview item with a reason. */
  returnToSubmitter: boolean;
}

export function pendingRowActions(
  roles: readonly string[],
  item: Pick<StagedSubmissionDto, 'state'> & StagedSupervisorPick
): PendingRowActions {
  const none: PendingRowActions = { resume: false, discard: false, approve: false, returnToSubmitter: false };
  if (item.state !== 'Staged' && item.state !== 'AwaitingSupervisorReview') {
    return none;
  }
  const curates = roles.includes(CURATOR_ROLE) || roles.includes(SUPERVISED_CURATOR_ROLE);
  // A supervised Discovery pick (`supervisorCreates`) is discarded only by a supervisor or admin: anyone else gets 403.
  const mayDiscard = (curates || roles.includes(SUBMITTER_ROLE))
    && (!item.supervisorCreates || isStagedSupervisor(roles));
  if (item.state === 'Staged') {
    return { ...none, resume: curates, discard: mayDiscard };
  }
  const supervises = isStagedSupervisor(roles);
  return { ...none, discard: mayDiscard, approve: supervises, returnToSubmitter: supervises };
}

/** The permission a supervised curator's item carries: only a supervisor's approval commits it. */
const SUPERVISED_PERMISSION = 'curate:supervised';

/**
 * Why this user cannot add a Staged item, or null when they can (website #849, #953). Mirrors the server: a supervised
 * curator sends only their own item for review; a supervised Discovery pick (`supervisorCreates`) is added directly by
 * a supervisor or admin who also curates; any other supervised item is never added directly. The server still decides
 * which supervisors, and says so when it refuses. An item or user with no known subject says nothing.
 */
export function addBlockedReason(
  roles: readonly string[],
  item: Pick<StagedSubmissionDto, 'state' | 'submittedBy'> & StagedSupervisorPick,
  subject: string | null
): string | null {
  if (!pendingRowActions(roles, item).resume) {
    return item.state === 'Staged' && item.supervisorCreates && isStagedSupervisor(roles)
      ? 'You cannot add this: adding it needs the Curator role as well.'
      : null;
  }
  if (roles.includes(SUPERVISED_CURATOR_ROLE)) {
    const stagedBy = item.submittedBy?.subject;
    return stagedBy && subject && stagedBy !== subject
      ? 'You cannot add this: only the curator who staged it can send it for review.'
      : null;
  }
  if (item.supervisorCreates) {
    return isStagedSupervisor(roles)
      ? null
      : 'You cannot add this: a supervisor of the curator who staged it, or an admin, adds it.';
  }
  return item.submittedBy?.permission === SUPERVISED_PERMISSION
    ? 'You cannot add this: a supervised curator staged it. They send it for review and a supervisor adds it.'
    : null;
}

export type PendingConfidence = 'Low' | 'Medium' | 'High' | null;

export function guessConfidence(item: Pick<StagedSubmissionDto, 'guess'>): PendingConfidence {
  switch (item.guess?.confidence?.toLowerCase()) {
    case 'high':
      return 'High';
    case 'medium':
      return 'Medium';
    case 'low':
      return 'Low';
    default:
      return null;
  }
}

/** "News report · High", "No guess" when none is stored. */
export function guessLabel(item: Pick<StagedSubmissionDto, 'guess'>): string {
  const kind = STAGED_KIND_OPTIONS.find(option => option.kind === item.guess?.kind)?.label;
  const confidence = guessConfidence(item);
  if (!kind || !confidence) {
    return 'No guess';
  }
  return `${kind} · ${confidence}`;
}

export function sourceLabel(item: Pick<StagedSubmissionDto, 'source'>): string {
  return item.source?.toLowerCase() === 'discovery' ? 'Discovery' : 'Website';
}

const STATE_LABELS: Record<string, string> = {
  Staged: 'Pending',
  AwaitingSupervisorReview: 'Awaiting supervisor review',
  Committing: 'Being added'
};

export function stateLabel(state: string): string {
  return STATE_LABELS[state] ?? state;
}

const UK_DATE_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
});

/**
 * UK display of a UTC ISO-8601 instant (the wire carries `Z`; display is Europe/London, GMT or BST). Never read from
 * the browser's own zone, so the page and the specs agree. Unparseable input is shown as it came.
 */
export function ukDateTime(iso: string | null | undefined): string {
  if (!iso) {
    return '';
  }
  const instant = new Date(iso);
  if (Number.isNaN(instant.getTime())) {
    return iso;
  }
  return UK_DATE_TIME.format(instant).replace(',', '');
}

/**
 * Items the "Add all high-confidence" control would attempt: Staged Discovery items with a High-confidence guess.
 * The server also needs a settled kind and parent, so it may skip some of these and says why per item.
 * Medium and Low items are never counted: they stay listed for a normal Add.
 */
export function highConfidenceCandidates(items: readonly StagedSubmissionDto[]): StagedSubmissionDto[] {
  return items.filter(item =>
    item.state === 'Staged'
    && item.submittedBy?.permission !== SUPERVISED_PERMISSION
    && sourceLabel(item) === 'Discovery'
    && guessConfidence(item) === 'High');
}

/**
 * High-confidence supervised picks this user could add one at a time. The server's bulk command skips every supervised
 * item (RPP #2334), so they are not counted in it; the page says so.
 */
export function supervisedPicksLeftOutOfBulk(roles: readonly string[], items: readonly StagedListItem[]): number {
  if (!isFullCurator(roles) || !isStagedSupervisor(roles)) {
    return 0;
  }
  return items.filter(item =>
    item.state === 'Staged'
    && item.supervisorCreates === true
    && sourceLabel(item) === 'Discovery'
    && guessConfidence(item) === 'High').length;
}

/** The bulk control is offered to full curators only, and only while there is something it could add. */
export function canAddAllHighConfidence(roles: readonly string[], items: readonly StagedSubmissionDto[]): boolean {
  return isFullCurator(roles) && highConfidenceCandidates(items).length > 0;
}

export function addAllHighConfidenceQuestion(count: number): string {
  return `Add ${count} high-confidence discovery item${count === 1 ? '' : 's'} with the kind and parent already chosen? `
    + 'Medium and Low confidence items stay listed for a normal Add. This writes to the catalogue and cannot be undone here.';
}

export interface BulkOutcomeRow {
  id: string;
  status: 'Added' | 'Left staged' | 'Not added';
  /** Why a skipped or refused item was not added. */
  detail: string;
}

/** One row per item the server answered: added, left staged without an attempt, or attempted and not added. */
export function bulkOutcomeRows(outcomes: readonly StagedBulkItemOutcome[]): BulkOutcomeRow[] {
  return outcomes.map(outcome => ({
    id: outcome.stagedSubmissionId,
    status: outcome.committed ? 'Added' : outcome.skipped ? 'Left staged' : 'Not added',
    detail: (outcome.reason ?? '').trim() || (outcome.committed ? '' : (outcome.outcome ?? ''))
  }));
}

export function bulkSummary(outcomes: readonly StagedBulkItemOutcome[]): string {
  if (outcomes.length === 0) {
    return 'Nothing to add.';
  }
  const added = outcomes.filter(outcome => outcome.committed).length;
  const left = outcomes.filter(outcome => !outcome.committed && outcome.skipped).length;
  const refused = outcomes.length - added - left;
  const parts = [`${added} added`];
  if (left > 0) {
    parts.push(`${left} left staged`);
  }
  if (refused > 0) {
    parts.push(`${refused} not added`);
  }
  return `${parts.join(', ')}.`;
}

/**
 * The staged ids of the discovery submit results that became staged items (message `Staged`, RPP S9 / #1686). The server
 * only sets `stagedSubmissionId` on those, so its presence is the signal (an ingested item never carries one).
 */
export function stagedDiscoveryIds(
  results: readonly { stagedSubmissionId?: string | null }[] | null | undefined
): string[] {
  const ids = (results ?? [])
    .filter(result => !!result.stagedSubmissionId)
    .map(result => result.stagedSubmissionId as string);
  return [...new Set(ids)];
}

/** What the snackbar says after a discovery submit staged items: a single item can be resumed straight away. */
export function discoveryStagedMessage(count: number): { message: string; action: 'Resume' | 'Pending' } {
  return count === 1
    ? { message: 'Discovery sent. 1 item is staged for review.', action: 'Resume' }
    : { message: `Discovery sent. ${count} items are staged for review.`, action: 'Pending' };
}

const FAILED_VERBS = { approve: 'approved', return: 'returned', discard: 'discarded', add: 'added' } as const;

/** A dismissible error line for a failed list or command on the page, from the HTTP status. */
export function pendingErrorMessage(status: number, action: 'load' | 'approve' | 'return' | 'discard' | 'add'): string {
  if (status === 412) {
    return 'This item changed. The list has been reloaded: check it and try again.';
  }
  if (status === 404) {
    return action === 'load'
      ? ''
      : 'This item has expired or is no longer pending.';
  }
  if (status === 403) {
    return action === 'load'
      ? 'You do not have permission to read pending submissions.'
      : 'You do not have permission to do that.';
  }
  if (status === 409) {
    return 'This item is being added. Try again shortly.';
  }
  return action === 'load' ? 'The pending submissions could not be loaded.' : `The item could not be ${FAILED_VERBS[action]}. Try again.`;
}
