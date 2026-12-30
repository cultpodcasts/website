import { describe, expect, it } from 'vitest';
import { ssrRedirectResponse } from './ssr-redirect';

describe('ssrRedirectResponse', () => {
  const request = new URL('https://example.test/film/One%20Off/Zshortid');

  it('answers the requested status with the absolute Location and no Cache-Control when the render set none', () => {
    const response = ssrRedirectResponse('/film/One%20Off', request, 301, null);
    expect(response.status).toBe(301);
    expect(response.headers.get('Location')).toBe('https://example.test/film/One%20Off');
    expect(response.headers.get('Cache-Control')).toBeNull();
    expect(response.body).toBeNull();
  });

  it('carries the short Cache-Control the render asked for (an attached-episode 301 may be undone)', () => {
    expect(ssrRedirectResponse('/film/One%20Off', request, 301, 'public, max-age=300').headers.get('Cache-Control'))
      .toBe('public, max-age=300');
  });

  it("copies the request's query onto a Location without one, as the render never sees it (website #922)", () => {
    const response = ssrRedirectResponse('/film/One%20Off', new URL('?utm_source=x&n=1', request), 301, null);
    expect(response.headers.get('Location')).toBe('https://example.test/film/One%20Off?utm_source=x&n=1');
  });

  it("keeps a Location's own query and does not add the request's a second time", () => {
    const response = ssrRedirectResponse('/podcast/Show/abc?utm_source=x', new URL('?utm_source=x', request), 301, null);
    expect(response.headers.get('Location')).toBe('https://example.test/podcast/Show/abc?utm_source=x');
  });
});
