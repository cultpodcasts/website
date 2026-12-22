import {
  ELIMINATION_TERM_MAX_LENGTH,
  ELIMINATION_TERM_MIN_LENGTH,
  ELIMINATION_TERMS_LIMIT,
  eliminationTermAddBlocked,
  eliminationTermErrorMessage,
  normaliseEliminationTerm
} from './elimination-terms.util';

describe('elimination terms rules', () => {
  it('normalises a term by trimming and lower-casing, as the server stores it', () => {
    expect(normaliseEliminationTerm('  Bible STUDY ')).toBe('bible study');
  });

  it('allows a valid new term', () => {
    expect(eliminationTermAddBlocked('Bible Study', ['alpha'])).toBeNull();
  });

  it('blocks an empty or whitespace-only term with a reason', () => {
    expect(eliminationTermAddBlocked('   ', [])).toContain('Enter a term');
  });

  it(`blocks a term shorter than ${ELIMINATION_TERM_MIN_LENGTH} characters, counted after trimming`, () => {
    expect(eliminationTermAddBlocked(' ab ', [])).toContain(`at least ${ELIMINATION_TERM_MIN_LENGTH}`);
    expect(eliminationTermAddBlocked('abc', [])).toBeNull();
  });

  it(`blocks a term longer than ${ELIMINATION_TERM_MAX_LENGTH} characters`, () => {
    expect(eliminationTermAddBlocked('a'.repeat(ELIMINATION_TERM_MAX_LENGTH + 1), [])).toContain(`${ELIMINATION_TERM_MAX_LENGTH}`);
    expect(eliminationTermAddBlocked('a'.repeat(ELIMINATION_TERM_MAX_LENGTH), [])).toBeNull();
  });

  it('blocks a duplicate regardless of case or surrounding whitespace', () => {
    expect(eliminationTermAddBlocked('  ALPHA ', ['alpha'])).toContain('already in the list');
  });

  it('blocks dot segments, slashes and control characters the route cannot carry', () => {
    expect(eliminationTermAddBlocked('...', [])).toBeNull(); // three dots is a real term
    expect(eliminationTermAddBlocked('..', [])).not.toBeNull();
    expect(eliminationTermAddBlocked('a/b/c', [])).toContain('/');
    expect(eliminationTermAddBlocked('a\\b\\c', [])).toContain('\\');
    expect(eliminationTermAddBlocked('abc\u0007def', [])).toContain('control');
    expect(eliminationTermAddBlocked('abc\tdef', [])).toContain('control');
  });

  it(`blocks a new term once the list holds ${ELIMINATION_TERMS_LIMIT}, but still reports a duplicate first`, () => {
    const full = Array.from({ length: ELIMINATION_TERMS_LIMIT }, (_, i) => `term-${i}`);
    expect(eliminationTermAddBlocked('brand new', full)).toContain(`${ELIMINATION_TERMS_LIMIT}`);
    expect(eliminationTermAddBlocked('term-1', full)).toContain('already in the list');
  });

  it('explains stale (409), bad term (400), forbidden and generic failures', () => {
    expect(eliminationTermErrorMessage(409, 'add')).toContain('changed by someone else');
    expect(eliminationTermErrorMessage(400, 'add')).toContain('rejected');
    expect(eliminationTermErrorMessage(401, 'remove')).toContain('admin');
    expect(eliminationTermErrorMessage(403, 'remove')).toContain('admin');
    expect(eliminationTermErrorMessage(500, 'remove')).toContain('could not be removed');
    expect(eliminationTermErrorMessage(0, 'load')).toContain('could not be loaded');
  });
});
