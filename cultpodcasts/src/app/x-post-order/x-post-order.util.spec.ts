import { moveEntry, rejectedIdFromMessage, sameOrder, xPostOrderAddBlocked, xPostOrderErrorMessage, X_POST_ORDER_LIMIT } from './x-post-order.util';

const A = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
const B = '3f2504e0-4f89-41d3-9a0c-0305e82c3302';

describe('x-post-order util', () => {
  it('blocks an empty, malformed or duplicate id', () => {
    expect(xPostOrderAddBlocked('', 'Episode', [])).toContain('Enter');
    expect(xPostOrderAddBlocked('nope', 'Episode', [])).toContain('GUID');
    expect(xPostOrderAddBlocked(A.toUpperCase(), 'Episode', [{ id: A, kind: 'Episode' }])).toContain('already');
    expect(xPostOrderAddBlocked(A, 'Episode', [])).toBeNull();
  });

  it('blocks adding past the server limit', () => {
    const full = Array.from({ length: X_POST_ORDER_LIMIT }, (_, i) => ({ id: `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`, kind: 'Episode' as const }));
    expect(xPostOrderAddBlocked(A, 'Film', full)).toContain('full');
  });

  it('moves an entry without mutating and clamps the target', () => {
    const items = ['a', 'b', 'c'];
    expect(moveEntry(items, 0, 2)).toEqual(['b', 'c', 'a']);
    expect(moveEntry(items, 2, -5)).toEqual(['c', 'a', 'b']);
    expect(moveEntry(items, 9, 0)).toEqual(['a', 'b', 'c']);
    expect(items).toEqual(['a', 'b', 'c']);
  });

  it('compares order and kind, ignoring id case', () => {
    expect(sameOrder([{ id: A, kind: 'Film' }], [{ id: A.toUpperCase(), kind: 'Film' }])).toBe(true);
    expect(sameOrder([{ id: A, kind: 'Film' }], [{ id: A, kind: 'Episode' }])).toBe(false);
    expect(sameOrder([{ id: A, kind: 'Film' }, { id: B, kind: 'Film' }], [{ id: B, kind: 'Film' }, { id: A, kind: 'Film' }])).toBe(false);
  });

  it('reads the rejected id from the server message', () => {
    expect(rejectedIdFromMessage(`Item '${A.toUpperCase()}' is not eligible for an X post.`)).toBe(A);
    expect(rejectedIdFromMessage(`Item '${A}' is a Film, not a Episode.`)).toBe(A);
    expect(rejectedIdFromMessage('items must hold at most 100 entries.')).toBeNull();
    expect(rejectedIdFromMessage(null)).toBeNull();
  });

  it('words each failure', () => {
    expect(xPostOrderErrorMessage(400, 'save', 'Item x.')).toContain('Item x. Nothing was saved');
    expect(xPostOrderErrorMessage(403, 'load')).toContain('admin');
    expect(xPostOrderErrorMessage(401, 'save')).toContain('admin');
    expect(xPostOrderErrorMessage(0, 'load')).toContain('could not be loaded');
    expect(xPostOrderErrorMessage(500, 'save')).toContain('could not be saved');
  });
});
