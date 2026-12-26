import { SearchResult } from '../search-result.interface';
import { durationSeconds, rankFilms } from './film-question-ranking';

const hit = (id: string, over: Partial<SearchResult> = {}): SearchResult => ({
  id,
  podcastName: '',
  episodeTitle: id,
  episodeDescription: '',
  release: new Date('2020-01-01'),
  duration: '00:00:00',
  ...over
});

const episode = hit('episode', {
  episodeTitle: 'Our Father: The Manic Cult Leader',
  duration: '01:00:00',
  release: new Date('2026-05-01'),
  subjects: ['Scientology']
});

describe('film question ranking', () => {
  it('reads plain and day-part durations; zero or missing is unknown', () => {
    expect(durationSeconds('01:02:03')).toBe(3723);
    expect(durationSeconds('1.00:00:00.5000000')).toBe(86400);
    expect(durationSeconds('00:00:00')).toBeNull();
    expect(durationSeconds(undefined)).toBeNull();
  });

  it('puts the film with a close duration and a shared distinctive title word first', () => {
    const ranked = rankFilms(episode, [
      hit('other', { episodeTitle: 'A Cult Story', duration: '00:20:00' }),
      hit('manic', { episodeTitle: 'Manic', duration: '00:59:00' })
    ]);
    expect(ranked.map(r => r.film.id)).toEqual(['manic', 'other']);
    expect(ranked[0].weak).toBe(false);
    expect(ranked[1].weak).toBe(true);
  });

  it('counts a word found in most results for less than a word found in one', () => {
    const ranked = rankFilms(episode, [
      hit('a', { episodeTitle: 'Leader' }),
      hit('b', { episodeTitle: 'Leader Two' }),
      hit('c', { episodeTitle: 'Leader Three' }),
      hit('d', { episodeTitle: 'Manic' })
    ]);
    expect(ranked[0].film.id).toBe('d');
  });

  it('does not count everyday words such as "the"', () => {
    const [only] = rankFilms(episode, [hit('x', { episodeTitle: 'The Our' })]);
    expect(only.score).toBe(0);
    expect(only.weak).toBe(true);
  });

  it('counts shared subjects and marks a film made after the episode down', () => {
    const ranked = rankFilms(episode, [
      hit('later', { subjects: ['Scientology'], release: new Date('2028-01-01') }),
      hit('earlier', { subjects: ['Scientology'] })
    ]);
    expect(ranked.map(r => r.film.id)).toEqual(['earlier', 'later']);
  });

  it('matches an alternative title and keeps the search order for equal scores', () => {
    const ranked = rankFilms(episode, [
      hit('first'),
      hit('second'),
      hit('aka', { episodeTitle: 'Untitled', alternativeTitles: ['Manic'] })
    ]);
    expect(ranked.map(r => r.film.id)).toEqual(['aka', 'first', 'second']);
  });
});
