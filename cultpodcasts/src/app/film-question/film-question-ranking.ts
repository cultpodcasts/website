import { SearchResult } from '../search-result.interface';

/** A film search hit with how well it fits the episode (RedditPodcastPoster#2058). */
export interface RankedFilm {
  film: SearchResult;
  score: number;
  /** Nothing but incidental likeness: no shared title word and no close duration. */
  weak: boolean;
}

/** Everyday and topic words that say nothing about which film this is. */
const COMMON_WORDS = new Set((
  'a an and are as at be but by for from had has have he her his how i in into is it its my new not of on or our ' +
  'out she that the their them they this to up was we what when who why will with you your ' +
  'cult cults documentary episode film full inside movie part podcast story true'
).split(' '));

/** "hh:mm:ss" or "d.hh:mm:ss[.fraction]" in seconds; null when missing or zero. */
export function durationSeconds(duration: string | null | undefined): number | null {
  const match = /^(?:(\d+)\.)?(\d+):(\d\d):(\d\d)/.exec(duration ?? '');
  if (!match) {
    return null;
  }
  const [, days = '0', hours, minutes, seconds] = match;
  return ((+days * 24 + +hours) * 60 + +minutes) * 60 + +seconds || null;
}

function words(text: string | null | undefined): Set<string> {
  const found = (text ?? '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').match(/[\p{L}\p{N}]+/gu) ?? [];
  return new Set(found.filter(word => word.length > 1 && !COMMON_WORDS.has(word)));
}

const titleWords = (film: SearchResult) => words([film.episodeTitle, ...(film.alternativeTitles ?? [])].join(' '));
const year = (item: SearchResult) => new Date(item.release).getUTCFullYear();

/** Best first; equal scores keep the order the search returned. */
export function rankFilms(episode: SearchResult, films: readonly SearchResult[]): RankedFilm[] {
  const wanted = words(episode.episodeTitle);
  const described = films.map(film => ({ film, title: titleWords(film), text: words(film.episodeDescription) }));
  // A word that most results share does little to tell them apart.
  const rarity = new Map([...wanted].map(word =>
    [word, 1 / Math.max(1, described.filter(d => d.title.has(word) || d.text.has(word)).length)]));
  const length = durationSeconds(episode.duration);
  const subjects = new Set(episode.subjects ?? []);

  return described.map(({ film, title, text }) => {
    let score = 0;
    let titleShared = false;
    for (const word of wanted) {
      if (title.has(word)) {
        titleShared = true;
        score += 3 * rarity.get(word)!;
      } else if (text.has(word)) {
        score += rarity.get(word)!;
      }
    }
    const filmLength = durationSeconds(film.duration);
    let durationClose = false;
    if (length && filmLength) {
      const apart = Math.abs(length - filmLength) / Math.max(length, filmLength);
      durationClose = apart <= 0.15;
      score += apart <= 0.05 ? 3 : durationClose ? 1.5 : apart > 0.5 ? -1 : 0;
    }
    score += Math.min(2, (film.subjects ?? []).filter(s => !s.startsWith('_') && subjects.has(s)).length);
    // A recording cannot be of a film made after it was published.
    const gap = year(film) - year(episode);
    score += gap > 0 ? -1 : gap === 0 ? 0.5 : 0;
    return { film, score, weak: !titleShared && !durationClose };
  }).sort((a, b) => b.score - a.score);
}
