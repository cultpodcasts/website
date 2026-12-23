export interface SubmitDiscoveryItemResult {
    discoveryItemId: string;
    message: string;
    episodeId: string | undefined;
    podcastId: string | undefined;
    /** Why the item failed (exception type and message). null on success. */
    error?: string | null;
    /** The staged submission this item became (message `Staged`, RPP #1686 / S9). Omitted when it was ingested. */
    stagedSubmissionId?: string | null;
}
