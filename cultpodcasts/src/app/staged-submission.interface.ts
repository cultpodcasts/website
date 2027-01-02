import type { StagedSubmissionCommitOutcomeDto, StagedSubmissionDto } from '@cultpodcasts/contracts';

/**
 * Wire shapes of the staged-submission commands the Add dialog sends and reads (RPP #1211, Api #351 / #352).
 * The read model (`StagedSubmissionDto`, with `submittedBy`), the commit request and the command outcome
 * (`StagedSubmissionCommitRequest`, `StagedSubmissionCommitOutcomeDto`, `StagedSubmissionCommitUrlDto`) come from
 * `@cultpodcasts/contracts`. Only the narrow string unions the UI uses and the shapes that are not
 * `[ExportContract]` types in RPP yet (the submit acknowledgement, the bulk row) are written here.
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

export type StagedLanguageDecision = 'add' | 'continue' | 'cancel';
export type StagedIdentityDecision = 'continue' | 'cancel';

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
export type StagedSupervisorOutcome = StagedSubmissionCommitOutcomeDto;

/**
 * The submitter's notes and the curator's saved choices on a staged item (website#915, RPP #2253). Written here until
 * `@cultpodcasts/contracts` carries them on `StagedSubmissionDto`.
 */
export interface StagedSubmitterNotes {
  submissionNote?: string | null;
  confidence?: 'keep' | 'borderline' | null;
  note?: string | null;
  languageCode?: string | null;
  languageNote?: string | null;
  nonCanonicalSubjects?: string[] | null;
  suggestedSearchTerms?: string[] | null;
  flaggedWrongSubjects?: { subject: string; reason?: string | null }[] | null;
  subjectSuggestions?: { subject: string; reason?: string | null; matchedTerms?: string[] | null }[] | null;
}

/** The body of `PUT StagedSubmissions/{id}/choices`: it replaces the whole set, and `{}` clears it. */
export interface StagedSubmissionChoices {
  keepAsPodcast?: boolean;
  addSubjects?: string[];
  removeSubjects?: string[];
  searchTerms?: string[];
  language?: string;
}

/**
 * A supervised Discovery pick (RPP #2253): a supervisor or admin with `curate` adds it with an ordinary commit. In
 * `@cultpodcasts/contracts` from 0.4; the site is still on 0.3.
 */
export type StagedSupervisorPick = { supervisorCreates?: boolean | null };

/**
 * `submittedBy.displayName` (website#977, RPP #2351): the name set for a curator, absent when none is set. In
 * `@cultpodcasts/contracts` from 0.4; the site is still on 0.3.
 */
export type StagedSubmitterName = { displayName?: string | null };

export type StagedListItem = StagedSubmissionDto & StagedSupervisorPick;

export type StagedItemWithChoices = StagedListItem & {
  submitterNotes?: StagedSubmitterNotes | null;
  choices?: StagedSubmissionChoices | null;
};
