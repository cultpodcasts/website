import { FormControl } from "@angular/forms";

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
    indexAllEpisodes: FormControl<boolean>;
    bypassShortEpisodeChecking: FormControl<boolean>;
    alwaysPromoteAsHero: FormControl<boolean>;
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