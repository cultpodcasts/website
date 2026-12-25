import {
  externalIdFromUrl,
  imdbIdFromText,
  isFilmExternalIdPaste,
  parseFilmExternalId,
  tmdbIdFromText
} from './film-external-id.util';

describe('parseFilmExternalId', () => {
  it.each([
    'tt7580972',
    ' TT7580972 ',
    'https://www.imdb.com/title/tt7580972/',
    'https://www.imdb.com/title/tt7580972',
    'https://imdb.com/title/tt7580972/',
    'https://m.imdb.com/title/tt7580972/',
    'www.imdb.com/title/tt7580972/',
    'https://www.imdb.com/de/title/tt7580972/',
    'https://www.imdb.com/pt-br/title/tt7580972/?ref_=nv_sr_1',
    'https://www.imdb.com/title/tt7580972/?ref_=fn_al_tt_1#top'
  ])('reads %s as the IMDb title id', text => {
    expect(parseFilmExternalId(text)).toEqual({ imdbId: 'tt7580972' });
  });

  it.each([
    '12345',
    'https://www.themoviedb.org/movie/12345',
    'https://www.themoviedb.org/movie/12345-synthetic-film',
    'https://themoviedb.org/movie/12345-synthetic-film/?language=de',
    'http://www.themoviedb.org/movie/12345/cast',
    'themoviedb.org/movie/12345'
  ])('reads %s as the TMDB movie id', text => {
    expect(parseFilmExternalId(text)).toEqual({ tmdbId: 12345 });
  });

  it.each([
    'https://www.themoviedb.org/tv/12345-synthetic-show',
    'https://www.imdb.com/name/nm0000001/',
    'https://www.imdb.com/list/ls000000001/',
    'https://example.com/title/tt7580972/',
    'https://imdb.com.example.com/title/tt7580972/',
    'https://www.themoviedb.org/person/12345',
    'ftp://www.imdb.com/title/tt7580972/',
    'tt12',
    '99999999999',
    '0',
    'Synthetic Film',
    ''
  ])('refuses %s', text => {
    expect(parseFilmExternalId(text)).toBeNull();
    expect(isFilmExternalIdPaste(text)).toBe(false);
  });
});

describe('externalIdFromUrl', () => {
  it('reads only URLs of the field kind, never plain text', () => {
    expect(externalIdFromUrl('https://www.imdb.com/title/tt7580972/', 'imdb')).toBe('tt7580972');
    expect(externalIdFromUrl('https://www.themoviedb.org/movie/12-a', 'tmdbMovie')).toBe('12');
    expect(externalIdFromUrl('https://www.themoviedb.org/tv/34-b', 'tmdbTv')).toBe('34');
    expect(externalIdFromUrl('https://www.themoviedb.org/tv/34-b', 'tmdbMovie')).toBeNull();
    expect(externalIdFromUrl('https://www.themoviedb.org/movie/12', 'tmdbTv')).toBeNull();
    expect(externalIdFromUrl('https://www.themoviedb.org/tv/34/season/1/episode/2', 'tmdbTv')).toBeNull();
    expect(externalIdFromUrl('tt7580972', 'imdb')).toBeNull();
    expect(externalIdFromUrl('12', 'tmdbMovie')).toBeNull();
  });

  it('exposes the single-service readers', () => {
    expect(imdbIdFromText('https://www.imdb.com/title/tt7580972/')).toBe('tt7580972');
    expect(tmdbIdFromText('12', 'movie')).toBe('12');
  });
});
