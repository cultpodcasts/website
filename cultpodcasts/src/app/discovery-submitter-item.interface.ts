/**
 * What the submitting agent said about one result (RPP #2215). Advisory only: none of it is applied to an episode.
 * Present only on a held submission's detail.
 */
export interface DiscoverySubmitterItem {
    resultId: string;
    confidence?: 'keep' | 'borderline' | null;
    note?: string | null;
    languageCode?: string | null;
    languageNote?: string | null;
    nonCanonicalSubjects?: string[] | null;
    suggestedSearchTerms?: string[] | null;
    flaggedWrongSubjects?: { subject: string; reason?: string | null }[] | null;
}
