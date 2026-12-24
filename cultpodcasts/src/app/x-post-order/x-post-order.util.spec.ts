import { moveBounds, moveEntry, postingOrder, rejectedIdFromMessage, sameOrder, xPostOrderErrorMessage } from './x-post-order.util';

const A = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
const B = '3f2504e0-4f89-41d3-9a0c-0305e82c3302';

describe('x-post-order util', () => {
  const item = (id: string, reason: 'Hero' | 'Release' = 'Release') => ({
    id, kind: 'Episode' as const, title: id, parentName: 'p', release: '2026-12-20T10:00:00Z', reason, fitsTodaysBudget: true
  });
  const queue = [item('h1', 'Hero'), item('h2', 'Hero'), item('a'), item('b'), item('c')];

  it('posting order puts heroes first, then saved items, then the rest in queue order', () => {
    expect(postingOrder(queue, []).map(x => x.id)).toEqual(['h1', 'h2', 'a', 'b', 'c']);
    expect(postingOrder(queue, ['C', 'h2', 'gone']).map(x => x.id)).toEqual(['h2', 'h1', 'c', 'a', 'b']);
  });

  it('heroes and the rest each move only within their own group', () => {
    expect(moveBounds(queue, 1)).toEqual({ first: 0, last: 1 });
    expect(moveBounds(queue, 2)).toEqual({ first: 2, last: 4 });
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
