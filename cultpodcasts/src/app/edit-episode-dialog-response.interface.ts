import type { EpisodeUpdateResponse } from '@cultpodcasts/contracts';

export interface EditEpisodeDialogResponse {
    closed?: boolean;
    noChange?: boolean;
    updated?: boolean;
    /** The episode became a Film; the dialog has already navigated to the film page. */
    movedToFilm?: boolean;
    /** The episode became a film trailer (episode row deleted); the dialog has navigated to the film page. */
    attachedAsTrailer?: boolean;
    /** The episode became a TV show trailer / clip (episode row deleted); the dialog has navigated to the TV show page. */
    attachedAsTvShowTrailer?: boolean;
    /** The episode became a TV show episode (episode row deleted); the dialog has navigated to the TV episode page. */
    movedToTvShow?: boolean;
    /** The episode moved under another podcast; the dialog has navigated to its new page. */
    movedToPodcast?: boolean;
    response?: EpisodeUpdateResponse;
    podcastId?: string;
    /** After a submit that created the podcast (#856): what the follow-up podcast dialog needs. */
    isNewPodcast?: boolean;
    podcastName?: string;
    episodeLangUnset?: boolean;
    defaultSubjectFromEpisode?: string;
    forceBypassShortEpisodeChecking?: boolean;
}