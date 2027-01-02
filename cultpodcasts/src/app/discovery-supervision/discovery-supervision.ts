import { HttpErrorResponse } from '@angular/common/http';
import { banFailureMessage } from '../discovery-ban';
import { DiscoveryPodcast, DiscoveryResult } from '../discovery-result.interface';
import {
  DiscoverySubmissionDetail,
  DiscoverySubmissionItemComment,
  DiscoverySubmissionItemOutcome,
  DiscoverySubmissionStatus
} from './discovery-supervision.models';

/** UI role (ID token) for users who review supervised discovery submissions. */
export const SUPERVISOR_ROLE = 'Supervisor';
/** UI role (ID token) for curators whose discovery submits are held for review. */
export const SUPERVISED_CURATOR_ROLE = 'SupervisedCurator';
export const ADMIN_ROLE = 'Admin';
export const CURATOR_ROLE = 'Curator';

/** Access-token scopes for the discovery-submissions read routes (Worker accepts any one). */
export const DISCOVERY_SUBMISSIONS_SCOPE = 'curate:supervised supervise admin';
/** Access-token scopes for supervisor commands (review / apply / retry / release). */
export const DISCOVERY_SUPERVISE_SCOPE = 'supervise admin';
/**
 * Discovery submit: request `curate:supervised` alongside `curate` so a supervised
 * user's token always carries it (scope-claim checks), and their submit is held.
 */
export const DISCOVERY_SUBMIT_SCOPE = 'curate curate:supervised';

export function isSupervisorRole(roles: readonly string[]): boolean {
  return roles.includes(SUPERVISOR_ROLE) || roles.includes(ADMIN_ROLE);
}

/** Discovery page: full curators and supervised curators (curate / curate:supervised). */
export function canCurateDiscovery(roles: readonly string[]): boolean {
  return roles.includes(CURATOR_ROLE) || roles.includes(SUPERVISED_CURATOR_ROLE);
}

export function canSeeSubmissions(roles: readonly string[]): boolean {
  return isSupervisorRole(roles) || roles.includes(SUPERVISED_CURATOR_ROLE);
}

const statusLabels: Record<DiscoverySubmissionStatus, string> = {
  Pending: 'Awaiting review',
  Applying: 'In progress',
  Applied: 'Applied',
  PartiallyApplied: 'Partially applied',
  ApplyFailed: 'Apply failed',
  Released: 'Released'
};

export function submissionStatusLabel(status: DiscoverySubmissionStatus): string {
  return statusLabels[status] ?? status;
}

/** How a result relates to the submitter's (AI's) picks and the final set. */
export type PickState = 'kept' | 'added' | 'removed' | 'none';

export function pickState(resultId: string, submitterIds: readonly string[], finalIds: readonly string[]): PickState {
  const ai = submitterIds.includes(resultId);
  const fin = finalIds.includes(resultId);
  if (ai && fin) return 'kept';
  if (fin) return 'added';
  if (ai) return 'removed';
  return 'none';
}

export const pickStateLabels: Record<PickState, string> = {
  kept: 'Submitter picked · kept',
  added: 'Added by supervisor',
  removed: 'Submitter picked · removed by supervisor',
  none: 'Not picked'
};

export function pickDiff(submitterIds: readonly string[], finalIds: readonly string[]): { added: string[]; removed: string[] } {
  return {
    added: finalIds.filter(id => !submitterIds.includes(id)),
    removed: submitterIds.filter(id => !finalIds.includes(id))
  };
}

/** The supervisor's working set: saved review set, else the submitter's picks. */
export function initialFinalIds(detail: DiscoverySubmissionDetail): string[] {
  return [...(detail.supervisorAcceptedResultIds ?? detail.submitterAcceptedResultIds)];
}

export function commentsToMap(comments: readonly DiscoverySubmissionItemComment[] | null | undefined): Record<string, string> {
  const map: Record<string, string> = {};
  for (const c of comments ?? []) {
    map[c.resultId] = c.comment;
  }
  return map;
}

/** Non-blank item comments, trimmed, in stable order. */
export function mapToComments(map: Readonly<Record<string, string>>): DiscoverySubmissionItemComment[] {
  return Object.entries(map)
    .map(([resultId, comment]) => ({ resultId, comment: comment.trim() }))
    .filter(c => c.comment.length > 0);
}

export function outcomeFor(
  outcomes: readonly DiscoverySubmissionItemOutcome[] | null | undefined,
  resultId: string
): DiscoverySubmissionItemOutcome | undefined {
  return outcomes?.find(o => o.resultId === resultId);
}

export function failedOutcomes(outcomes: readonly DiscoverySubmissionItemOutcome[] | null | undefined): DiscoverySubmissionItemOutcome[] {
  return (outcomes ?? []).filter(o => o.state === 'Failed');
}

const providerLabels: Record<string, string> = {
  'auth0': 'Auth0 user',
  'google-oauth2': 'Google user',
  'github': 'GitHub user',
  'windowslive': 'Microsoft user',
  'apple': 'Apple user'
};

/**
 * Friendly label for an Auth0 subject (the API returns only subjects): 'you' for the signed-in user,
 * otherwise provider + last four characters, e.g. 'Google user …1962'. Full subject belongs in a tooltip.
 */
/** A submitter by the display name set for them (website#977); without one, the shortened id. */
export function submitterName(
  subject: string | null | undefined,
  displayName: string | null | undefined,
  currentSubject?: string | null
): string {
  return displayName?.trim() || subjectLabel(subject, currentSubject);
}

export function subjectLabel(subject: string | null | undefined, currentSubject?: string | null): string {
  if (!subject) return 'unknown';
  if (currentSubject && subject === currentSubject) return 'you';
  const bar = subject.indexOf('|');
  if (bar < 0) return subject.length > 16 ? `…${subject.slice(-4)}` : subject;
  const provider = subject.slice(0, bar);
  const id = subject.slice(bar + 1);
  return `${providerLabels[provider] ?? provider} …${id.slice(-4)}`;
}

export type ItemChipTone = 'success' | 'added' | 'removed' | 'error' | 'neutral';

/** Ingest messages of a submit that added an episode (#859). */
const createdMessages: ReadonlySet<string> = new Set(['CreatedEpisode', 'CreatedPodcastAndEpisode', 'EnrichedPodcastAndCreatedEpisode']);

/** What a submit that added no episode did instead. */
const notCreatedLabels: Readonly<Record<string, string>> = {
  EpisodeAlreadyExists: 'Already existed',
  EnrichedEpisode: 'Episode updated',
  EnrichedPodcast: 'Podcast updated',
  EnrichedPodcastAndEpisode: 'Podcast and episode updated',
  Staged: 'Staged for review',
  IdentityHoldOpen: 'Held: choose a podcast',
  IdentityDecisionRequired: 'Held: choose a podcast',
  LanguageDecisionRequired: 'Held: choose a language',
  Recovered: 'In catalogue'
};

/** Records written before RPP#2128 hold these as Succeeded although nothing was added. */
const notAddedReasons: Readonly<Record<string, string>> = {
  NoUrls: 'no Spotify, Apple or YouTube link',
  DifferentPodcasts: 'the links belong to different owners'
};

/** One compact status chip per result card, combining pick and ingest outcome. Null = no chip (not picked, nothing happened). */
export function itemChip(pick: PickState, outcome: DiscoverySubmissionItemOutcome | null | undefined): { text: string; tone: ItemChipTone } | null {
  if (outcome?.state === 'Failed') {
    return { text: `Failed: ${outcome.error ?? outcome.message ?? 'unknown error'}`, tone: 'error' };
  }
  const succeeded = outcome?.state === 'Succeeded' ? outcome.message ?? '' : undefined;
  if (pick !== 'removed' && succeeded !== undefined && notAddedReasons[succeeded]) {
    return { text: `Not added: ${notAddedReasons[succeeded]}`, tone: 'error' };
  }
  const created = succeeded !== undefined && createdMessages.has(succeeded);
  const result = succeeded !== undefined
    ? created ? 'Created' : notCreatedLabels[succeeded] ?? 'Submitted'
    : outcome?.state === 'Abandoned' ? 'Abandoned' : undefined;
  const suffix = result ? ` · ${result}` : '';
  switch (pick) {
    case 'kept': return { text: `Kept${suffix}`, tone: created ? 'success' : 'neutral' };
    case 'added': return { text: `Added by supervisor${suffix}`, tone: 'added' };
    case 'removed': return { text: 'Removed', tone: 'removed' };
    default: return result ? { text: result, tone: 'neutral' } : null;
  }
}

/** Distinct episode ids of Succeeded item outcomes, in outcome order. */
export function succeededEpisodeIds(outcomes: readonly DiscoverySubmissionItemOutcome[] | null | undefined): string[] {
  const ids: string[] = [];
  for (const o of outcomes ?? []) {
    if (o.state === 'Succeeded' && o.episodeId && !ids.includes(o.episodeId)) {
      ids.push(o.episodeId);
    }
  }
  return ids;
}

/** Route commands for the episode edit page for the given ids (same shape as normal discovery submit). */
export function episodesReviewRoute(episodeIds: readonly string[]): string[] {
  return ['/episodes', JSON.stringify(episodeIds)];
}

/** Supervisor may edit the review / apply only while Pending. */
export function canEditReview(detail: DiscoverySubmissionDetail): boolean {
  return detail.canReview && detail.status === 'Pending';
}

/** Retry / abandon applies to submissions with failed items. */
export function canRetry(detail: DiscoverySubmissionDetail): boolean {
  return detail.canReview
    && (detail.status === 'PartiallyApplied' || detail.status === 'ApplyFailed')
    && failedOutcomes(detail.itemOutcomes).length > 0;
}

/** Release (unlock reports, ingest nothing) is only possible before anything was ingested. */
export function canRelease(detail: DiscoverySubmissionDetail): boolean {
  const anySucceeded = (detail.itemOutcomes ?? []).some(o => o.state === 'Succeeded');
  return detail.canReview
    && (detail.status === 'Pending' || detail.status === 'ApplyFailed')
    && !anySucceeded;
}

/** Statuses an admin may set via Change state (Jon: never Applying). */
export const ADMIN_SETTABLE_STATUSES: readonly DiscoverySubmissionStatus[] = ['Pending', 'Applied', 'ApplyFailed', 'PartiallyApplied', 'Released'];

const historyActionLabels: Record<string, string> = {
  ApplyInterrupted: 'Apply interrupted (unfinished items can be retried)',
  ApplyQueueFailed: 'Apply could not be queued',
  SubjectSuggestionRemoved: 'Subject suggestion removed',
  // Legacy: written while the outputs reviewed flag existed (21 Nov, RPP #1415); the flag is gone but old entries stay readable.
  OutputsReviewed: 'Episodes marked reviewed'
};

/** History line text; StateChanged shows `from → to` and the reason. */
export function historyText(h: { action: string; fromStatus?: string | null; toStatus?: string | null; reason?: string | null }): string {
  if (h.action === 'StateChanged') {
    const change = `State changed ${h.fromStatus ?? '?'} → ${h.toStatus ?? '?'}`;
    return h.reason ? `${change}: ${h.reason}` : change;
  }
  return historyActionLabels[h.action] ?? h.action;
}

/**
 * Apply / retry run in a background worker (RPP #1415): POST answers 202 `Applying` and the page polls GET.
 * Delays start at 2 s and back off to 15 s.
 */
export const APPLY_POLL_FIRST_MS = 2_000;
export const APPLY_POLL_CAP_MS = 15_000;
/** Stop polling after this long; the page says to check back later (the work carries on). */
export const APPLY_POLL_BUDGET_MS = 60 * 60_000;
/** After this long in Applying the page says it is taking longer than usual. */
export const APPLY_SLOW_AFTER_MS = 15 * 60_000;

export function applyPollDelayMs(attempt: number): number {
  return Math.min(APPLY_POLL_CAP_MS, Math.round(APPLY_POLL_FIRST_MS * Math.pow(1.5, Math.max(0, attempt))));
}

/**
 * The request may still have reached the server: no response (network / CORS / navigation), a timeout,
 * a client abort or an edge gateway error. The page re-reads the submission instead of showing the error.
 */
export function isApplyTransportError(error: unknown): boolean {
  return error instanceof HttpErrorResponse && [0, 408, 499, 502, 503, 504, 524].includes(error.status);
}

/** True when the submission has been Applying for longer than {@link APPLY_SLOW_AFTER_MS}. */
export function applyIsSlow(detail: Pick<DiscoverySubmissionDetail, 'status' | 'inProgressSince'>, now: number): boolean {
  if (detail.status !== 'Applying' || !detail.inProgressSince) {
    return false;
  }
  return now - new Date(detail.inProgressSince).getTime() > APPLY_SLOW_AFTER_MS;
}

/** One episode an apply created or matched, listed with an edit link as an optional visual check (RPP #1415). */
export interface AppliedOutput {
  resultId: string;
  episodeId: string;
  podcastId?: string | null;
  /** Ingest outcome, e.g. Created / Enriched. */
  message?: string | null;
}

/** Succeeded outcomes with an episode, one per episode, in outcome order. */
export function appliedOutputs(outcomes: readonly DiscoverySubmissionItemOutcome[] | null | undefined): AppliedOutput[] {
  const out: AppliedOutput[] = [];
  for (const o of outcomes ?? []) {
    if (o.state === 'Succeeded' && o.episodeId && !out.some(x => x.episodeId === o.episodeId)) {
      out.push({ resultId: o.resultId, episodeId: o.episodeId, podcastId: o.podcastId, message: o.message });
    }
  }
  return out;
}

export function inProgressLabel(op: string | null | undefined): string {
  switch (op) {
    case 'Apply': return 'Applying';
    case 'Retry': return 'Retrying failed items';
    case 'Release': return 'Releasing';
  }
  return 'In progress';
}

/** Message for a failed subject-suggestion removal; a 409 means the submission is no longer reviewable. */
export function describeSuggestionRemovalError(error: unknown): string {
  if (error instanceof HttpErrorResponse && error.status === 409) {
    return 'The suggestion was not removed: this submission can no longer be changed (it has been applied, is applying or was released).';
  }
  return `Could not remove the suggestion. ${describeSubmissionError(error)}`;
}

/** Message for a refused "Remove podcast" command; the Worker's error body is JSON read as text. */
export function describePodcastRemovalError(error: unknown): string {
  const status = error instanceof HttpErrorResponse ? error.status : 0;
  if (status === 401 || status === 403) {
    return 'The podcast was not removed: removing a podcast needs the curate permission.';
  }
  const reason = banFailureMessage(error);
  if (status === 404) {
    return 'The podcast was not removed: this result is no longer in an open report. Reload the page.';
  }
  if (status === 409) {
    return `The podcast was not removed. ${reason}`;
  }
  return reason;
}

/** The submission read does not fill in podcast ids, so an empty id falls back to the name. */
function podcastKey(podcast: DiscoveryPodcast): string {
  return podcast.id && podcast.id !== EMPTY_ID ? podcast.id : podcast.name;
}

const EMPTY_ID = '00000000-0000-0000-0000-000000000000';

/**
 * The podcast a "Remove podcast" on one card removed: what its card shows as removed now and did not before
 * (or everything it shows as removed, when the podcast already was).
 */
export function removedPodcasts(
  before: DiscoveryResult | undefined,
  after: DiscoveryResult | undefined
): { keys: Set<string>; names: string[] } {
  const hidden = (result: DiscoveryResult | undefined) => result?.matchingPodcasts?.filter(p => p.visible === false) ?? [];
  const known = new Set(hidden(before).map(podcastKey));
  const now = hidden(after);
  const fresh = now.filter(p => !known.has(podcastKey(p)));
  const removed = fresh.length ? fresh : now;
  return { keys: new Set(removed.map(podcastKey)), names: removed.map(p => p.name) };
}

export function showsRemovedPodcast(result: DiscoveryResult, keys: ReadonlySet<string>): boolean {
  return !!result.matchingPodcasts?.some(p => p.visible === false && keys.has(podcastKey(p)));
}

/**
 * Item error texts of an outcome 409 (a selected film already holds a different link, RPP #1909 / #1920):
 * `results` on POST /discovery-curation, `outcome.results` on submission apply / retry. Empty for every other body
 * (the unavailable-reports 409 is `{ message, documentIds }`). Read from the results rather than the `conflict`
 * discriminator so an API without it is still explained.
 */
function outcomeItemErrors(body: unknown): string[] {
  const shape = body as { results?: unknown; outcome?: { results?: unknown } | null } | null;
  const results = shape?.results ?? shape?.outcome?.results;
  if (!Array.isArray(results)) {
    return [];
  }
  const errors = (results as ({ error?: unknown } | null)[])
    .map(x => x?.error)
    .filter((x): x is string => typeof x === 'string' && !!x);
  return [...new Set(errors)];
}

/** Human message for a failed discovery / submission HTTP call. */
export function describeSubmissionError(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    const body = error.error as { message?: string; resultIds?: string[] | null; documentIds?: string[] | null } | null;
    const message = typeof body?.message === 'string' && body.message ? body.message : undefined;
    switch (error.status) {
      case 400: {
        const ids = body?.resultIds ?? [];
        const suffix = ids.length ? ` (${ids.length} unknown result id(s))` : '';
        return `${message ?? 'The request was rejected'}${suffix}.`;
      }
      case 403:
        return 'You do not have permission to do this.';
      case 404:
        return 'Not found. It may have been removed.';
      case 409: {
        const itemErrors = outcomeItemErrors(error.error);
        if (itemErrors.length) {
          return `${itemErrors.join(' ')} Nothing was attached.`;
        }
        const docs = body?.documentIds ?? [];
        const suffix = docs.length ? ` ${docs.length} report(s) are already awaiting review or processed.` : '';
        return `${message ?? 'Someone else changed this first. Reload and try again.'}${suffix}`;
      }
    }
    return message ?? `Request failed (${error.status || 'network error'}).`;
  }
  return 'Request failed.';
}
