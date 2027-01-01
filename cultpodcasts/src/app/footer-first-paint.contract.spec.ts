import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** website #964: the footer is styled only by the global sheet, which does not block the first paint. */
describe('footer before its styles load', () => {
  const read = (path: string) => readFileSync(join(__dirname, path), 'utf8');
  const footer = read('app.component.html').match(/<footer[\s\S]*<\/footer>/)![0];

  it('is hidden by a rule in the document itself, which the global sheet undoes', () => {
    expect(read('../index.html')).toMatch(/<style>\.site-footer \{ visibility: hidden \}<\/style>/);
    expect(read('../styles.scss')).toMatch(/footer\.site-footer \{\s*visibility: visible;/);
    expect(footer).toContain('class="site-footer"');
  });

  it('gives every icon image an intrinsic size, so it cannot fill the screen', () => {
    const images = footer.match(/<img[^>]*>/g) ?? [];
    expect(images.length).toBeGreaterThan(0);
    for (const image of images) {
      expect(image).toContain('width="16"');
      expect(image).toContain('height="16"');
    }
  });
});
