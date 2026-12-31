import { JsonUrlInterceptor } from './json-url.interceptor';

describe('business rule: free text in an API response stays text, even when it starts with a web address', () => {
  it('turns address fields into URL objects and leaves descriptions, names, titles and comments alone', () => {
    const text = 'https://example.com/support the show';
    const body = {
      results: [{
        showDescription: text, episodeDescription: text, episodeName: text, showName: text,
        imageUrl: 'https://example.com/a.jpg', urls: { youtube: 'https://example.com/watch' }
      }],
      reportComment: text,
      itemComments: [{ comment: text }],
      submissionNote: text
    };
    new JsonUrlInterceptor().convert(body);
    const result = body.results[0];
    expect([result.showDescription, result.episodeDescription, result.episodeName, result.showName,
      body.reportComment, body.itemComments[0].comment, body.submissionNote]).toEqual(Array(7).fill(text));
    expect(result.imageUrl).toBeInstanceOf(URL);
    expect(result.urls.youtube).toBeInstanceOf(URL);
  });

  it('leaves string-array titles alone, and still converts address fields inside arrays', () => {
    const address = 'https://example.com/x';
    const body = {
      alternativeTitles: [address],
      images: [address],
      results: [{ alternativeTitles: [address], urls: { youtube: address } }]
    };
    new JsonUrlInterceptor().convert(body);
    expect(body.alternativeTitles).toEqual([address]);
    expect(body.results[0].alternativeTitles).toEqual([address]);
    expect(body.images[0]).toBeInstanceOf(URL);
    expect(body.results[0].urls.youtube).toBeInstanceOf(URL);
  });
});
