import { svgIconLiterals } from './svg-icon-literals';
import { serviceDescriptor } from './service-catalog';

/** Kanopy service icon: the K of the official wordmark (tools/icon-sources/kanopy-wordmark-white.svg) in white on black. */
describe('Kanopy service icon', () => {
  it('is generated as a black tile with the white K path, centred, and no <style> or <text>', () => {
    const svg = new Map(svgIconLiterals).get('kanopy');
    expect(svg).toBeTruthy();
    expect(svg).toContain('viewBox="0 0 24 24"');
    expect(svg).toContain('<rect width="24" height="24" rx="5.4" fill="#000"/>');
    expect(svg).not.toContain('<style');
    expect(svg).not.toContain('<text');
    expect(svg!.match(/<path fill="#fff" /g)).toHaveLength(1);
    const m = svg!.match(/matrix\(([\d.]+) 0 0 ([\d.]+) ([\d.]+) ([\d.]+)\)" d="M85\.22,238\.68/);
    expect(m).toBeTruthy();
    const [scale, , tx, ty] = m!.slice(1).map(Number);
    // The K's bbox is 256.62 x 354.28.
    expect(Math.abs(tx + 128.31 * scale - 12)).toBeLessThan(0.05);
    expect(Math.abs(ty + 177.14 * scale - 12)).toBeLessThan(0.05);
    expect(serviceDescriptor('kanopy').icon).toBe('kanopy');
  });
});
