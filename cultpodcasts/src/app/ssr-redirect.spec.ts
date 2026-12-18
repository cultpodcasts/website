import { describe, expect, it } from 'vitest';
import { ssrRedirectResponse } from './ssr-redirect';

describe('ssrRedirectResponse', () => {
  const target = new URL('https://example.test/film/One%20Off/ZlPBit8bjwtDuXLpBJcL3nk?x=1');

  it('answers the requested status with the absolute Location and no Cache-Control when the render set none', () => {
    const response = ssrRedirectResponse(target, 301, null);
    expect(response.status).toBe(301);
    expect(response.headers.get('Location')).toBe(target.href);
    expect(response.headers.get('Cache-Control')).toBeNull();
    expect(response.body).toBeNull();
  });

  it('carries the short Cache-Control the render asked for (an attached-episode 301 may be undone)', () => {
    expect(ssrRedirectResponse(target, 301, 'public, max-age=300').headers.get('Cache-Control')).toBe('public, max-age=300');
  });
});
