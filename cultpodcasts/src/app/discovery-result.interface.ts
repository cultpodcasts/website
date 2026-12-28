import { DiscoveryResultUrls } from "./discovery-result-urls.interface";
import { SubjectMatch } from "./subject-match.interface";
import { DiscoverySubmitterItem } from "./discovery-submitter-item.interface";

/**
 * An advisory subject the submitting agent suggested for a result (RPP #1984 / #1995). Read-only apart from removal;
 * never merged into `subjects` or the subject matcher. Only present on GET /discovery-submissions/{id}.
 */
export interface DiscoverySubjectSuggestion {
    id: string;
    subject: string;
    reason: string;
    matchedTerms: string[];
}

export interface DiscoveryResult {
    id: string;
    urls: DiscoveryResultUrls;
    episodeName: string | undefined;
    showName: string | undefined;
    episodeDescription: string | undefined;
    showDescription: string | undefined;
    released: Date;
    duration: string | undefined;
    subjects: string[];
    /** Why each subject matched. null = not recorded (older results); [] = recorded, no evidence. */
    subjectMatches?: SubjectMatch[] | null;
    /** Advisory suggestions from a supervised submit; omitted when none. Shown even when `subjects` is empty. */
    subjectSuggestions?: DiscoverySubjectSuggestion[] | null;
    /** The submitter's notes on this result (RPP #2215); only on GET /discovery-submissions/{id}, omitted when none. */
    submitter?: DiscoverySubmitterItem | null;
    youTubeViews: number | undefined;
    youTubeChannelMembers: number | undefined;
    containsSyntheticMedia: boolean | null | undefined;
    guests: string[] | undefined;
    imageUrl: URL | undefined;
    enrichedTimeFromApple: boolean;
    enrichedUrlFromSpotify: boolean;
    youTubeChannelId?: string | null;
    spotifyId?: string | null;
    appleId?: number | null;
    matchingPodcasts: DiscoveryPodcast[] | null;
    acceptProbability: number | null;
    autoHidden: boolean;
    isFocused: boolean | undefined;
}

export interface DiscoveryPodcast {
    id?: string;
    name: string;
    visible: boolean;
    visibleEpisodes: number;
    kind?: string | null;
    defaultSubject?: string | null;
    language?: string | null;
}