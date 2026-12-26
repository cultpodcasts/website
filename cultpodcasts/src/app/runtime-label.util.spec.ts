import { describe, expect, it } from 'vitest';
import { runtimeLabel } from './runtime-label.util';

describe('business rule: a zero or missing runtime is not shown (#862)', () => {
  it.each([undefined, null, '', '00:00:00', '0:00:00', '00:00:00.0000000', '0.00:00:00', '00:00:00.5'])(
    'shows nothing for %s',
    value => expect(runtimeLabel(value)).toBe(''),
  );

  it.each([
    ['01:30:00', '1:30:00'],
    ['00:06:30.1234567', '0:06:30'],
    ['00:00:45', '0:00:45'],
    ['10:00:00', '10:00:00'],
  ])('shows %s as %s', (value, shown) => expect(runtimeLabel(value)).toBe(shown));
});
