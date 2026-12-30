import { svgIconLiterals } from './svg-icon-literals';

/** website#929: a white mark on a black or near-black tile vanishes into the dark page. */
const RINGED = ['apple-tv-plus', 'canal-plus', 'kanopy', 'hbo-max', 'abc-listen', 'fawesome'];

const RING = '<rect x="0.5" y="0.5" width="23" height="23" rx="4.9" fill="none" stroke="#fff" stroke-opacity="0.5" stroke-width="1"/>';

describe('Near-black service icon tiles', () => {
  it.each(RINGED)('%s has a thin light ring, drawn over the tile so the mark itself is unchanged', (name) => {
    const svg = new Map(svgIconLiterals).get(name);
    expect(svg?.endsWith(`${RING}</svg>`)).toBe(true);
  });

  it('leaves every other icon without the ring', () => {
    const ringed = svgIconLiterals.filter(([, svg]) => svg.includes(RING)).map(([name]) => name);
    expect(ringed.sort()).toEqual([...RINGED].sort());
  });
});
