import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** website #964: the footer is styled only by the global sheet, which does not block the first paint. */
describe('footer before its styles load', () => {
  const read = (path: string) => readFileSync(join(__dirname, path), 'utf8');
  const footer = read('app.component.html').match(/<footer[\s\S]*<\/footer>/)![0];

  const inline = read('../index.html').match(/<style>\.site-footer[^\n]*<\/style>/)?.[0] ?? '';

  it('is hidden, with the back-to-top arrow, by a rule in the document itself, which the global sheet undoes', () => {
    expect(inline).toContain('.site-footer, .back-to-top { visibility: hidden;');
    expect(read('../styles.scss')).toMatch(/footer\.site-footer,\s*a\.back-to-top \{\s*visibility: visible;\s*animation: none;/);
    expect(footer).toContain('class="site-footer"');
    expect(read('app.component.html')).toContain('class="back-to-top"');
  });

  it('shows them after a delay even if the sheet never loads, with no script', () => {
    const name = inline.match(/animation: ([\w-]+) 0s \d+s forwards/)?.[1];
    expect(name).toBeTruthy();
    expect(inline).toContain(`@keyframes ${name} { to { visibility: visible } }`);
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
