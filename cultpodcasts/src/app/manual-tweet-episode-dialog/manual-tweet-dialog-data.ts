/** MAT_DIALOG_DATA for Manual Tweet (website#744). */
export type ManualTweetDialogData = {
  tweet: string;
  episodeId: string;
  podcastId?: string;
  /** When true, X credits are exhausted — show the console link (publish `tweetFailureReason: usage-capped`). */
  xBudgetExhausted?: boolean;
};

export const X_CONSOLE_URL = 'https://console.x.com';

export const X_BUDGET_EXHAUSTED_MESSAGE =
  'X budget exhausted — automated tweeting is paused. Top up credits at the X console';
