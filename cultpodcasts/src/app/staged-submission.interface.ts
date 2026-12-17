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
