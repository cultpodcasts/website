import { FormControl } from "@angular/forms";

/**
 * Angular FormControl VM for add/edit podcast. Stays hand-written (FormControl wrappers are not
 * Azure wire DTOs). Wire PATCH shape is `PodcastChangeRequest` in `@cultpodcasts/contracts`
 * once RPP #1612 publishes contracts 0.2 (`bbcSoundsBrandPid` included).
 */
export interface EditPodcastForm {
    spotifyId: FormControl<string>;
    appleId: FormControl<number | null | undefined>;
    bbcSoundsBrandPid: FormControl<string>;
    defaultSubject: FormControl<string | null | undefined>;
    releaseAuthority: FormControl<string>;
    primaryPostService: FormControl<string>;
    youTubePublicationDelay: FormControl<string>;
    twitterHandle: FormControl<string>;
    blueskyHandle: FormControl<string>;
    removed: FormControl<boolean>;
    indexRemoved: FormControl<boolean>;
    indexAllEpisodes: FormControl<boolean>;
    bypassShortEpisodeChecking: FormControl<boolean>;
    alwaysPromoteAsHero: FormControl<boolean>;
    carriesFilms: FormControl<boolean>;
    skipEnrichingFromYouTube: FormControl<boolean>;
    titleRegex: FormControl<string>;
    descriptionRegex: FormControl<string>;
    episodeMatchRegex: FormControl<string>;
    episodeIncludeTitleRegex: FormControl<string>;
    ignoreAllEpisodes: FormControl<boolean>;
    youTubeChannelId: FormControl<string>;
    youTubePlaylistId: FormControl<string>;
    ignoredAssociatedSubjects: FormControl<string[]>;
    ignoredSubjects: FormControl<string[]>;
    lang: FormControl<string | null>;
    knownTerms: FormControl<string[]>;
    minimumDuration: FormControl<string | null | undefined>;
    enrichmentHashTags: FormControl<string[] | null | undefined>;
    hashTag: FormControl<string | null | undefined>;
}
