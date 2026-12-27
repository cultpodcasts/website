import { classifySubmittablePodcastUrl, parseSubmittablePodcastUrl } from './podcast-url-matcher';
import { expandSvc, resolveServiceKey, serviceDescriptor } from './service-catalog';
import { svgIconLiterals } from './svg-icon-literals';

/** ABC listen episode links (website #892, RPP#2159). Synthetic URLs only. */
describe('ABC listen links', () => {
  const episode = 'https://www.abc.net.au/listen/programs/example-show/06-example-episode/100000000';

  it('accepts an episode page, with or without www, query or trailing slash', () => {
    for (const url of [episode, episode.replace('www.', ''), `${episode}/`, `${episode}?utm=x#t`]) {
      expect(classifySubmittablePodcastUrl(url), url).toBe('streaming');
    }
    expect(parseSubmittablePodcastUrl(episode)?.toString()).toBe(episode);
  });

  it('refuses what the server refuses: programme pages, other ABC pages and a non-numeric id', () => {
    for (const url of [
      'https://www.abc.net.au/listen/programs/example-show',
      'https://www.abc.net.au/listen/programs/example-show/example-episode',
      'https://www.abc.net.au/listen/programs/example-show/example-episode/abc',
      `${episode}/more`,
      'https://www.abc.net.au/news/2026-01-01/example/100000000',
      'https://example.abc.net.au/listen/programs/a/b/1'
    ]) {
      expect(classifySubmittablePodcastUrl(url), url).toBeUndefined();
    }
  });

  it('is shown as ABC listen, apart from ABC iview and other ABC pages', () => {
    expect(resolveServiceKey(new URL(episode))).toBe('abcListen');
    expect(resolveServiceKey(new URL('https://iview.abc.net.au/video/ZZ0000H000S00'))).toBe('abcIview');
    expect(resolveServiceKey(new URL('https://www.abc.net.au/news/example'))).not.toBe('abcListen');
    expect(serviceDescriptor('abcListen')).toEqual(
      { key: 'abcListen', displayName: 'ABC listen', icon: 'abc-listen', wideImage: false });
    expect(expandSvc(`abcListen:${episode}`)).toEqual([{ key: 'abcListen', url: new URL(episode) }]);
  });

  it('has the ABC symbol as its icon, without the iview wordmark', () => {
    const svg = new Map(svgIconLiterals).get('abc-listen')!;
    expect(svg).toContain('<rect width="24" height="24" rx="5.4" fill="#111"/>');
    expect(svg.match(/<path fill="#fff" /g)).toHaveLength(1);
    expect(svg).not.toContain('<text');
  });
});
