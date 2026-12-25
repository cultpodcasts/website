import { EpisodeIds } from "./episode-ids.interface";
import { EpisodeServiceMap } from "./service-catalog";

export interface HomepageEpisode {
  id: string;
  podcastName: string;
  episodeTitle: string;
  episodeDescription: string;
  release: Date;
  /** News reports only (RPP #2024): the release is a year; show the year, not the 1 January it is stored as. */
  releaseYearOnly?: boolean;
  duration: string;
  ids?: EpisodeIds;
  svc?: string;
  services?: EpisodeServiceMap;
  /** Leftover feed fields until R2 is republished with services/ids only. */
  spotify?: URL | string;
  apple?: URL | string;
  youtube?: URL | string;
  bbc?: URL | string;
  internetArchive?: URL | string;
  subjects: string[] | undefined;
  image: URL | undefined;
  /**
   * RPP #1500: a curator deliberately removed this episode's image. Show no art (no YouTube thumbnail
   * fallback). Absent on every other episode.
   */
  imageRemoved?: boolean;
  /** Non-English IETF tag when present; omitted/undefined means English. */
  language?: string;
  /**
   * `NewsReport`, `TvShowEpisode` or `Film`; absent (or `Episode`) for a podcast episode (RPP homepage
   * publisher). For the other kinds `podcastName` is the news outlet or TV show (a film's own name) and `id`
   * is the playable GUID: links go through cataloguePlayableLink / catalogueParentLink (short ids).
   */
  contentKind?: string | null;
  /** Owning playable kind for an Also-on-YouTube rail card (RPP #1411). */
  ownerContentKind?: string | null;
  /** Additional YouTube uploads as `{youTubeId}|{release}|{channelName}` tokens (RPP #1411). */
  youTubeAlternates?: string[] | null;
}
