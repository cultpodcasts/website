import type { StagedSubmitAcknowledgement } from "./staged-submission.interface";
import { SubmitUrlOriginResponse } from "./submit-url-origin-response.interface"

export interface SubmitDialogResponse {
    submitted: boolean,
    originResponse: SubmitUrlOriginResponse | undefined,
    /** The server staged the link instead of writing it (RPP #1211): the Add dialog or a review message follows. */
    staged?: StagedSubmitAcknowledgement
}
