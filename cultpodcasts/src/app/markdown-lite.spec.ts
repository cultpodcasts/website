import { markdownToHtml } from './markdown-lite';

describe('markdownToHtml (RPP #2214)', () => {
  it('turns bold, italic and headings into markup', () => {
    expect(markdownToHtml('A **bold** and __strong__ and *slanted* word.'))
      .toBe('A <strong>bold</strong> and <strong>strong</strong> and <em>slanted</em> word.');
    expect(markdownToHtml('## In this episode\nMore.')).toBe('<strong>In this episode</strong>\nMore.');
    expect(markdownToHtml('(**a**), **b**')).toBe('(<strong>a</strong>), <strong>b</strong>');
  });

  it('works inside existing HTML and across a link', () => {
    expect(markdownToHtml('<p>**Guest:** Ann</p>')).toBe('<p><strong>Guest:</strong> Ann</p>');
    expect(markdownToHtml('**see https://example.com/a_b**'))
      .toBe('<strong>see https://example.com/a_b</strong>');
  });

  it('links only http and https addresses', () => {
    expect(markdownToHtml('[our site](https://example.com/x)'))
      .toBe('<a href="https://example.com/x" target="_blank" rel="noopener noreferrer">our site</a>');
    expect(markdownToHtml('[bad](javascript:alert(1))')).toBe('[bad](javascript:alert(1))');
  });

  it('leaves asterisks and underscores that are not emphasis alone', () => {
    for (const text of [
      's**t and f**k', '2 * 3 * 4', '* first\n* second', 'the https://example.com/__init__.py file',
      '<a href="https://example.com/**x**">x</a>', 'snake_case_name', 'A *** break'
    ]) {
      expect(markdownToHtml(text), text).toBe(text);
    }
  });

  it('business rule: a description that is not a string is shown as its text, never thrown on', () => {
    // Seen in production: a description starting with a web address arrived as a URL object and broke the render pass.
    const address = new URL('https://example.com/support') as unknown as string;
    expect(markdownToHtml(address)).toBe('https://example.com/support');
  });

  it('passes missing text through', () => {
    expect(markdownToHtml(undefined)).toBeUndefined();
    expect(markdownToHtml('')).toBe('');
  });
});
