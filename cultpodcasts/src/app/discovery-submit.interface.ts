export interface DiscoverySubmit {
  documentIds: string[];
  resultIds: string[];
  /** Advisory suggestions; only a `curate:supervised` submit is held with them. */
  subjectSuggestions?: DiscoverySubjectSuggestionInput[];
  /** Result id to the existing film the curator picked for it (RPP #2058). */
  filmIds?: Record<string, string>;
}

export interface DiscoverySubjectSuggestionInput {
  resultId: string;
  subject: string;
  reason: string;
  matchedTerms: string[];
}
