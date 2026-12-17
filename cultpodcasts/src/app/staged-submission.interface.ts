import type { StagedSubmissionDto } from '@cultpodcasts/contracts';

/**
 * Wire shapes of the staged-submission commands the Add dialog sends and reads (RPP #1211, Api #351 / #352).
 * The read model, `StagedSubmissionDto`, comes from `@cultpodcasts/contracts`. The commit request, the command
 * outcome and the submit acknowledgement are not `[ExportContract]` types in RPP yet, so they are written here
 * (RPP `StagedSubmissionCommitRequest` / `StagedSubmissionCommitOutcomeDto`, Worker `stagedSubmissionCommitRequestSchema`).
 */

/** The RPP `ContentKind` names the commit takes (`kind`), the same four values as `CataloguePlayableKind`. */
export type StagedContentKind = 'Episode' | 'TvShowEpisode' | 'Film' | 'NewsReport';

/** What a kind files under: a podcast, a TV show or a news organisation (a film has no parent). */
export type StagedParentKind = 'Podcast' | 'TvShow' | 'NewsOrganisation';

/** `POST /submit` with `X-Submit-Staging: 1` and staging on: a command acknowledgement, never the item (CQRS). */
export interface StagedSubmitAcknowledgement {
  staged: {
    id: string;
    kind: string;
    confidence: string;
  };
}

export type StagedCommitParent =
  | { mode: 'existing'; id: string }
  | { mode: 'new'; draft: { name: string } };

export type StagedLanguageDecision = 'add' | 'continue' | 'cancel';
export type StagedIdentityDecision = 'continue' | 'cancel';

export interface StagedCommitRequest {
  kind: StagedContentKind;
  /** Absent for a film (no parent). */
  parent?: StagedCommitParent;
  /** Only the fields the curator changed. */
  edits?: { title?: string; description?: string };
  languageDecision?: StagedLanguageDecision;
  identityDecision?: StagedIdentityDecision;
}

export type StagedUrlOutcomeName = 'Attached' | 'Conflict' | 'NotMatched' | 'Failed';

export interface StagedCommitUrlOutcome {
  url: string;
  outcome: StagedUrlOutcomeName;
  message?: string;
}

/** The commit command outcome: the outcome, the ids written and a refusal message, never the staged document. */
export interface StagedCommitOutcome {
  outcome: string;
  kind?: string;
  parentId?: string;
  childId?: string;
  parentCreated: boolean;
  message?: string;
  urls?: StagedCommitUrlOutcome[];
}

/** The submitted-for-review lifecycle states of the read model's `state` (RPP `StagedSubmissionState`). */
export type StagedSubmissionStateName = 'Staged' | 'AwaitingSupervisorReview' | 'Committing' | 'Committed' | 'Discarded';

/**
 * One row of `POST /staged-submissions/commit-high-confidence` ("Add all high-confidence", RPP #1686). A command
 * outcome per item, never the item: the page GETs the list again afterwards. Not an `[ExportContract]` type in RPP
 * (the controller returns an anonymous object), so it is written here from the Worker schema
 * `stagedSubmissionBulkItemSchema`.
 */
export interface StagedBulkItemOutcome {
  stagedSubmissionId: string;
  outcome?: string;
  committed: boolean;
  /** Left staged without an attempt (not High confidence, or the kind or parent is not settled). */
  skipped: boolean;
  reason?: string;
}

/** `POST /staged-submissions/{id}/approve` and `/return` answer the commit outcome shape (`Committed`, `Returned`, ...). */
export type StagedSupervisorOutcome = StagedCommitOutcome;

/**
 * Who staged an item (RPP #1867, Api #400): the opaque Auth0 subject and the permission it submitted under (`curate`,
 * `curate:supervised` or `submit`). The server sends it only to callers who read any subject's items (`curate`,
 * `curate:supervised`, `supervise`) and omits it for a submit-only caller, so it is always optional.
 */
export interface StagedSubmittedBy {
  subject: string;
  permission: string;
}

/**
 * `StagedSubmissionDto` plus `submittedBy`. PREREQUISITE: a `@cultpodcasts/contracts` older than the release carrying
 * `submittedBy` lacks it, so it is added here; once the bump lands this intersection is a no-op and can be dropped.
 */
export type StagedSubmissionRead = StagedSubmissionDto & { submittedBy?: StagedSubmittedBy | null };
