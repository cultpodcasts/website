export interface EpisodePublishResponse {
    posted?: boolean;
    tweeted?: boolean;
    blueskyPosted?: boolean;
    failedTweetContent?: string;
    /** When failedTweetContent is set: `usage-capped` means X credits are exhausted (website#744). */
    tweetFailureReason?: 'usage-capped' | string;
    /** Why nothing was published, on a refused 400 (e.g. awaiting approval, RPP #1484). */
    message?: string;
    podcastId: string;
}

export function isXBudgetExhausted(response: EpisodePublishResponse | undefined | null): boolean {
    return response?.tweetFailureReason === 'usage-capped';
}
