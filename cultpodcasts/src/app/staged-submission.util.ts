import { CataloguePlayableKind } from './catalogue-playable-kind.enum';
import type { SubmitUrlOriginSuccessResponse } from './submit-url-origin-success-response.interface';
import type {
  StagedSubmissionCommitOutcomeDto,
  StagedSubmissionCommitRequest,
  StagedSubmissionDto,
  StagedSubmissionOwnerDto
} from '@cultpodcasts/contracts';
import { SUBMIT_STAGING_HEADER } from './submit-url-contract';
import type {
  StagedContentKind,
  StagedIdentityDecision,
  StagedLanguageDecision,
  StagedParentKind,
  StagedSubmitAcknowledgement
} from './staged-submission.interface';

/**
 * Business rules of the staged Add dialog (website #756, RPP #1211). Pure functions: the dialog, the launcher and
 * the specs share them. Jon's hard rules (RPP #1687): a parent created by steering never gets index-all-episodes
 * (the server forces it off, so there is no control and no field), YouTube steering claims the channel only, a
 * Spotify or Apple link with an unknown owner preselects Podcast episode, and Low confidence preselects Podcast
 * episode with a visible Low chip.
 */

export interface StagedKindOption {
  kind: StagedContentKind;
  label: string;
}

/** The kind picker, in the order the issue lists them. */
export const STAGED_KIND_OPTIONS: readonly StagedKindOption[] = [
  { kind: 'Film', label: 'Film' },
  { kind: 'TvShowEpisode', label: 'TV episode' },
  { kind: 'NewsReport', label: 'News report' },
  { kind: 'Episode', label: 'Podcast episode' }
];

export type StagedConfidence = 'Low' | 'Medium' | 'High';

export interface StagedKindPreselection {
  kind: StagedContentKind;
  confidence: StagedConfidence;
  /** A visible Low chip beside the picker (Jon, Q7). */
  showLowChip: boolean;
  reasons: string[];
}

const KINDS = new Set<string>(STAGED_KIND_OPTIONS.map(option => option.kind));

function stagedKind(value: string | null | undefined): StagedContentKind | null {
  return value != null && KINDS.has(value) ? (value as StagedContentKind) : null;
}

function stagedConfidence(value: string | null | undefined): StagedConfidence {
  switch (value?.toLowerCase()) {
    case 'high':
      return 'High';
    case 'medium':
      return 'Medium';
    default:
      return 'Low';
  }
}

function hasPlatformOwnerIds(owner: StagedSubmissionOwnerDto | null | undefined): boolean {
  return !!owner && (!!owner.spotifyShowId || owner.applePodcastId != null || !!owner.youTubeChannelId);
}

/** Spotify and Apple links are podcast-platform links: an unknown owner there is a podcast, not a desk or a show. */
function isSpotifyOrApple(item: StagedSubmissionDto): boolean {
  const service = item.service?.toLowerCase();
  return service === 'spotify' || service === 'apple';
}

/**
 * The kind the picker starts on. The guess, unless it is Low confidence (or missing): Podcast episode with a Low
 * chip. A Spotify or Apple link with an unknown owner is Podcast episode whatever the guess says.
 */
export function kindPreselection(item: StagedSubmissionDto): StagedKindPreselection {
  const confidence = stagedConfidence(item.guess?.confidence);
  const guessed = stagedKind(item.guess?.kind);
  const reasons = (item.guess?.reasons ?? []).filter((reason): reason is string => !!reason);
  if (confidence === 'Low' || guessed === null) {
    return { kind: 'Episode', confidence: 'Low', showLowChip: true, reasons };
  }
  if (isSpotifyOrApple(item) && hasPlatformOwnerIds(item.owner)) {
    return { kind: 'Episode', confidence, showLowChip: false, reasons };
  }
  return { kind: guessed, confidence, showLowChip: false, reasons };
}

/** What a kind files under; a film has no parent. */
export function parentKindOf(kind: StagedContentKind): StagedParentKind | null {
  switch (kind) {
    case 'Episode':
      return 'Podcast';
    case 'TvShowEpisode':
      return 'TvShow';
    case 'NewsReport':
      return 'NewsOrganisation';
    default:
      return null;
  }
}

export type StagedParentMode = 'existing' | 'new' | 'none';

export interface StagedParentChoice {
  mode: StagedParentMode;
  existingId: string | null;
  existingName?: string | null;
  newName: string;
}

function proposedMatches(item: StagedSubmissionDto, kind: StagedContentKind): boolean {
  const proposed = item.proposedParent;
  if (!proposed || proposed.mode.toLowerCase() !== 'existing' || !proposed.id) {
    return false;
  }
  return proposedForKind(proposed.kind, kind);
}

function proposedForKind(proposedKind: string, kind: StagedContentKind): boolean {
  const wanted = parentKindOf(kind);
  // A news report files under a news organisation or one of its shows.
  return wanted !== null && (proposedKind === wanted || (wanted === 'NewsOrganisation' && proposedKind === 'NewsShow'));
}

/** The parent the dialog starts on for a kind: the proposed existing one, else a new one with the name prefilled. */
export function initialParentChoice(item: StagedSubmissionDto, kind: StagedContentKind): StagedParentChoice {
  if (parentKindOf(kind) === null) {
    return { mode: 'none', existingId: null, newName: '' };
  }
  const draftName = item.proposedParent?.draft?.name?.trim();
  const newName = draftName || item.owner?.title?.trim() || item.scraped.showName?.trim() || '';
  if (proposedMatches(item, kind)) {
    return {
      mode: 'existing',
      existingId: item.proposedParent!.id!,
      existingName: item.proposedParent!.name ?? null,
      newName
    };
  }
  // Several parents have the name: the curator picks one rather than creating another (#959).
  const proposed = item.proposedParent;
  if (proposed?.mode.toLowerCase() === 'ambiguous' && proposedForKind(proposed.kind, kind)) {
    return { mode: 'existing', existingId: null, newName };
  }
  return { mode: 'new', existingId: null, newName };
}

/** The read-only owner id line of a platform link with an unknown owner (R2a: ids come from the server). */
export function ownerIdLine(owner: StagedSubmissionOwnerDto | null | undefined): string | null {
  if (!owner) {
    return null;
  }
  if (owner.youTubeChannelId) {
    return `YouTube channel ${owner.youTubeChannelId}`;
  }
  if (owner.spotifyShowId) {
    return `Spotify show ${owner.spotifyShowId}`;
  }
  if (owner.applePodcastId != null) {
    return `Apple podcast ${owner.applePodcastId}`;
  }
  return null;
}

export interface StagedSteering {
  /** The unknown owner can be claimed by a new news organisation or TV show made in this dialog (R2). */
  canSteer: boolean;
  /** Always false: a parent created here never indexes all episodes and takes no include-title regex. */
  showIndexAll: false;
  autoIndexingNote: string | null;
  /** What the new parent claims: the YouTube channel only (no playlist), or the Spotify / Apple show. */
  claim: 'channel' | 'show' | null;
  claimNote: string | null;
  ownerIdLine: string | null;
}

/** R2 steering rules for the chosen kind and parent mode. */
export function parentSteering(
  item: StagedSubmissionDto,
  kind: StagedContentKind,
  mode: StagedParentMode
): StagedSteering {
  const line = ownerIdLine(item.owner);
  const steerable = (kind === 'NewsReport' || kind === 'TvShowEpisode') && line !== null;
  const creating = mode === 'new';
  const claim: StagedSteering['claim'] = !steerable || !creating
    ? null
    : item.owner?.youTubeChannelId
      ? 'channel'
      : 'show';
  return {
    canSteer: steerable,
    showIndexAll: false,
    autoIndexingNote: creating
      ? 'Auto-indexing stays off for a new parent. Turn it on later from its Edit dialog.'
      : null,
    claim,
    claimNote: claim === 'channel'
      ? 'Claims the YouTube channel only (no playlist).'
      : claim === 'show'
        ? 'Claims the show by its id.'
        : null,
    ownerIdLine: steerable ? line : null
  };
}

export interface StagedAddInput {
  item: StagedSubmissionDto;
  kind: StagedContentKind;
  parent: StagedParentChoice;
  title: string;
  description: string;
  languageDecision?: StagedLanguageDecision;
  identityDecision?: StagedIdentityDecision;
}

/** The commit body: the kind, the parent, only the edited fields and the gate answers. */
export function buildStagedCommitRequest(input: StagedAddInput): StagedSubmissionCommitRequest {
  const request: StagedSubmissionCommitRequest = { kind: input.kind };
  if (parentKindOf(input.kind) !== null) {
    if (input.parent.mode === 'existing' && input.parent.existingId) {
      request.parent = { mode: 'existing', id: input.parent.existingId };
    } else if (input.parent.mode === 'new') {
      request.parent = { mode: 'new', draft: { name: input.parent.newName.trim() } };
    }
  }
  const edits: { title?: string; description?: string } = {};
  const title = input.title.trim();
  if (title !== (input.item.scraped.title ?? '').trim()) {
    edits.title = title;
  }
  const description = input.description.trim();
  if (description !== (input.item.scraped.description ?? '').trim()) {
    edits.description = description;
  }
  if (Object.keys(edits).length > 0) {
    request.edits = edits;
  }
  if (input.languageDecision) {
    request.languageDecision = input.languageDecision;
  }
  if (input.identityDecision) {
    request.identityDecision = input.identityDecision;
  }
  return request;
}

export function hasLanguageHold(item: StagedSubmissionDto): boolean {
  return !!item.scraped.language?.hold;
}

export function hasIdentityHold(item: StagedSubmissionDto): boolean {
  return (item.scraped.identity?.candidates?.length ?? 0) > 0;
}

/** Why Add cannot be pressed yet, or null when it can. */
export function addBlockedReason(
  item: StagedSubmissionDto,
  state: {
    kind: StagedContentKind;
    parent: StagedParentChoice;
    title: string;
    languageDecision?: StagedLanguageDecision;
    identityDecision?: StagedIdentityDecision;
  }
): string | null {
  if (!state.title.trim()) {
    return 'A title is required.';
  }
  if (parentKindOf(state.kind) !== null) {
    if (state.parent.mode === 'new' && !state.parent.newName.trim()) {
      return 'Name the new parent.';
    }
    if (state.parent.mode === 'existing' && !state.parent.existingId) {
      return 'Choose the parent.';
    }
  }
  if (hasLanguageHold(item) && !state.languageDecision) {
    return 'Answer the language prompt.';
  }
  if (hasIdentityHold(item) && !state.identityDecision) {
    return 'Answer the identity prompt.';
  }
  return null;
}

/**
 * The only extra request header a staged submit sends; the Worker forwards it only when it is exactly `1`. An admin or
 * full curator sends none, so their submit adds at once (#958). A supervised curator or a Submitter opts in, though the
 * server stages them whatever the header says (RPP #1864). Roles not yet known send none: the server decides.
 */
export function stagedSubmitHeaders(roles: readonly string[]): Record<string, string> {
  const staged = roles.includes('SupervisedCurator')
    || (roles.includes('Submitter') && !roles.includes('Curator') && !roles.includes('Admin'));
  return staged ? { [SUBMIT_STAGING_HEADER]: '1' } : {};
}

/** True for the `{ staged: { id, kind, confidence } }` acknowledgement, never for the pre-staging success body. */
export function isStagedAcknowledgement(body: unknown): body is StagedSubmitAcknowledgement {
  if (!body || typeof body !== 'object') {
    return false;
  }
  const staged = (body as Record<string, unknown>)['staged'];
  if (!staged || typeof staged !== 'object') {
    return false;
  }
  const id = (staged as Record<string, unknown>)['id'];
  return typeof id === 'string' && id.length > 0;
}

export interface ClaimedOwnerRefusal {
  /** A podcast holds the owner (use Move to TV show), or another news organisation / TV show does. */
  heldBy: 'podcast' | 'parent';
}

/**
 * The commit refusal for an owner that is already claimed (RPP R2b): the committer answers a refusal whose message
 * names `PodcastOwnsOwner` or `ParentOwnsOwner`. The outcome carries no claimant id.
 */
export function claimedOwnerRefusal(
  status: number,
  outcome: StagedSubmissionCommitOutcomeDto | null | undefined
): ClaimedOwnerRefusal | null {
  if (status !== 409 && status !== 422) {
    return null;
  }
  const message = outcome?.message ?? '';
  if (message.includes('PodcastOwnsOwner')) {
    return { heldBy: 'podcast' };
  }
  if (message.includes('ParentOwnsOwner')) {
    return { heldBy: 'parent' };
  }
  return null;
}

/** A curator-readable line for a refused commit. */
export function stagedCommitRefusalMessage(status: number, body: unknown): string {
  const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
  // Some refusals are written `Message`, others `message`.
  const reason = record?.['Message'] ?? record?.['message'];
  const message = typeof reason === 'string' ? reason.trim() : '';
  if (status === 412) {
    return 'This item changed while the dialog was open. Close it and resume to reload.';
  }
  if (status === 404) {
    return 'This item has expired or is no longer pending.';
  }
  if (status === 428) {
    return 'The item could not be confirmed. Close it and resume to reload.';
  }
  if (message) {
    return message;
  }
  return 'The item could not be added. Try again.';
}

/** Close keeps the item pending (14-day expiry): the snackbar words. */
export function pendingSavedMessage(): { message: string; action: string } {
  return { message: 'Saved as pending', action: 'Resume' };
}

/** The snackbar line after a commit (a command outcome, not the item). */
export function committedMessage(outcome: StagedSubmissionCommitOutcomeDto | undefined, kindLabel: string): string {
  if (outcome?.outcome === 'AwaitingSupervisorReview') {
    return 'Sent for supervisor review.';
  }
  const skipped = (outcome?.urls ?? []).filter(url => url.outcome !== 'Attached').length;
  const added = outcome?.outcome === 'AlreadyCommitted' ? `${kindLabel} was already added.` : `${kindLabel} added.`;
  return skipped > 0
    ? `${added} ${skipped} other link${skipped === 1 ? ' was' : 's were'} not attached.`
    : added;
}

/**
 * A staged Add's outcome as a direct submit's success response, so the snackbar offers the same Review and Edit (#965).
 * Null when nothing was added or the ids to open it are missing.
 */
export function committedSubmitResponse(
  outcome: StagedSubmissionCommitOutcomeDto | undefined
): SubmitUrlOriginSuccessResponse | null {
  const kind = stagedKind(outcome?.kind);
  if (!outcome?.childId || !kind || (outcome.outcome !== 'Committed' && outcome.outcome !== 'AlreadyCommitted')) {
    return null;
  }
  const episode = outcome.outcome === 'Committed' ? 'Created' : 'EpisodeAlreadyExists';
  const podcast = outcome.parentCreated ? 'Created' : 'Enriched';
  if (kind !== 'Episode') {
    return { episode, podcast, contentKind: kind as CataloguePlayableKind, playableId: outcome.childId };
  }
  return outcome.parentId
    ? { episode, podcast, contentKind: CataloguePlayableKind.Episode, podcastId: outcome.parentId, episodeId: outcome.childId }
    : null;
}

/** What a Submitter or SupervisedCurator sees after a staged submit: the link waits for a curator. */
export const SUBMITTED_FOR_REVIEW_MESSAGE = 'Submitted for review.';
