import { DiscoverySubmitOutcomeItem } from './discovery-submit-outcome.interface';

export interface SubmitDiscoveryState {
    hasErrors: boolean;
    erroredItems: string[];
    allErrored: boolean;
    endpointError: boolean;
    episodeIds?: string[] | undefined;
    /** Staged items the submit produced (message `Staged`, #757): each can be resumed in the Add dialog. */
    stagedSubmissionIds?: string[];
    /** Set when a supervised submit was held for review (202). Nothing was applied. */
    heldSubmissionId?: string;
    /** Human-readable reason for endpointError (409 / 400 / …). */
    errorMessage?: string;
    /**
     * Filled after a lost Save response: durable stamps from submit-outcome.
     * When set, the dialog shows submitted / errored / pending instead of a blank 500.
     */
    reconciledOutcomes?: DiscoverySubmitOutcomeItem[];
}
