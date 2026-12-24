export interface DiscoverySubmit {
  documentIds: string[];
  resultIds: string[];
  /** Advisory suggestions; only a `curate:supervised` submit is held with them. */
  subjectSuggestions?: DiscoverySubjectSuggestionInput[];
}

export interface DiscoverySubjectSuggestionInput {
  resultId: string;
  subject: string;
  reason: string;
  matchedTerms: string[];
}
