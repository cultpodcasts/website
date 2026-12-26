import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NO_ERRORS_SCHEMA, PLATFORM_ID, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { ODataService } from '../odata.service';
import { PlayerService } from '../player.service';
import { SearchDescriptionPipe } from '../search-description.pipe';
import { SearchEngine } from '../search-engine.enum';
import { SearchResult } from '../search-result.interface';
import { SiteService } from '../site.service';
import { HeroDescriptionComponent } from '../hero-description/hero-description.component';
import { PlayableDetailShellComponent } from './playable-detail-shell.component';

const shellDir = dirname(fileURLToPath(import.meta.url));
const shellSass = readFileSync(join(shellDir, 'playable-detail-shell.component.sass'), 'utf8').replaceAll(
  '\r\n',
  '\n',
);

describe('PlayableDetailShellComponent Sass contracts', () => {
  it('keeps the Firefox soft-wash on episode backdrop edges (no scaleX streak path)', () => {
    // Same fragile CSS as homepage hero-stage — item pages must lock it independently.
    expect(shellSass).toMatch(/@supports \(-moz-appearance: none\)[\s\S]*?transform: none/);
    expect(shellSass).toMatch(/@supports \(-moz-appearance: none\)[\s\S]*?blur\(36px\)/);
  });

  it("keeps main's edge smear technique (blurred edge sample + scaleX) and wide scrim untouched (#752)", () => {
    expect(shellSass).toMatch(/\.episode-backdrop__edge--left\n\s+left: 0\n\s+\.episode-backdrop__edge-strip\n[\s\S]*?transform: scaleX\(50\)/);
    expect(shellSass).toMatch(/\.episode-backdrop__edge--right\n\s+right: 0\n\s+\.episode-backdrop__edge-strip\n[\s\S]*?transform: scaleX\(50\)/);
    expect(shellSass).toMatch(/\.episode-backdrop__edge-sample\n[\s\S]*?blur\(1\.5px\)/);
    // No second smear implementation (compact-art soft wash).
    expect(shellSass).not.toMatch(/is-compact-art/);
    // Default (non-media-query) scrim is unchanged.
    const defaultScrim = shellSass.match(/\.episode-backdrop__scrim\n([\s\S]*?)(?=\n\.episode-backdrop__vignette)/);
    expect(defaultScrim?.[1] ?? '').toMatch(/linear-gradient\(85deg, rgba\(0, 0, 0, 0\.94\) 0%/);
  });

  it('switches to the wide billboard from 900px, desktop band restored at 1280 (#752)', () => {
    expect(shellSass).toMatch(/@media screen and \(min-width: 900px\)\n\s+\.episode-backdrop\.has-edge-extend[\s\S]*?\.episode-backdrop__scrim\n\s+background: linear-gradient\(90deg/);
    expect(shellSass).toMatch(/@media screen and \(min-width: 900px\)[\s\S]*?\.episode-hero\n[\s\S]*?width: fit-content/);
    expect([...shellSass.matchAll(/@media screen and \(min-width: 900px\)/g)]).toHaveLength(1);
    // The 900 block must follow the base `.episode-hero { width: 100% }` or
    // `fit-content` loses (same 0,1,0 specificity).
    const baseHero = shellSass.indexOf('.episode-hero\n    position: relative\n    z-index: 4');
    const wideHero = shellSass.indexOf('@media screen and (min-width: 900px)');
    expect(baseHero).toBeGreaterThanOrEqual(0);
    expect(wideHero).toBeGreaterThan(baseHero);
    expect(shellSass.indexOf('width: fit-content', wideHero)).toBeGreaterThan(wideHero);
    expect(shellSass).toMatch(/\.episode-billboard\n[\s\S]*?min-height: min\(56vh, 480px\)/);
    expect(shellSass).toMatch(/@media screen and \(min-width: 1280px\)\n\s+\.episode-billboard\n\s+min-height: min\(88vh, 720px\)/);
    expect(shellSass).not.toMatch(/1279\.98px/);
  });

  describe('narrow stacked band: smear widens short art, title moves up (#752)', () => {
    const stacked = shellSass.match(
      /@media screen and \(max-width: 899\.98px\)\n([\s\S]*?)(?=\n\.episode-toolbar\n)/,
    )?.[1] ?? '';

    it('caps the band at 16:9 and reserves it with the same ratio as the backdrop', () => {
      expect(stacked).toMatch(/--episode-band-aspect: max\(var\(--hero-art-aspect\), 1\.777\)/);
      expect(stacked).toMatch(/&::before[\s\S]*?aspect-ratio: var\(--episode-band-aspect\)/);
      expect(stacked).toMatch(/\.episode-backdrop\n[\s\S]*?aspect-ratio: var\(--episode-band-aspect\)/);
      // Band no longer follows the art's own (taller) aspect.
      expect(stacked).not.toMatch(/aspect-ratio: var\(--hero-art-aspect\)/);
    });

    it('lets the shared edge smear fill the sides (no width:0 / hide / cover-crop overrides)', () => {
      expect(stacked).not.toMatch(/__edge--left,/);
      expect(stacked).not.toMatch(/__edge\n\s+display:\s*none/);
      expect(stacked).not.toMatch(/__edge[^\n]*\n\s+width:\s*0/);
      expect(stacked).not.toMatch(/focus-slot/);
      expect(stacked).not.toMatch(/background-size:\s*cover/);
    });

    it('caps only boxy art by height and keeps the seam-only scrim over the smeared sides', () => {
      expect(stacked).toMatch(/&\.is-boxy-art\n\s+--episode-band-max-h: clamp\(200px,/);
      expect(stacked).toMatch(/max-height: var\(--episode-band-max-h, none\)/);
      expect(stacked).toMatch(
        /\.episode-backdrop__scrim\n\s+background: linear-gradient\(to top[^\n]*\n/,
      );
      const scrimLine = stacked.match(/\.episode-backdrop__scrim\n\s+(background:[^\n]*)/)?.[1] ?? '';
      expect(scrimLine).not.toMatch(/85deg|90deg/);
    });
  });

  function sassBlock(selector: string): string {
    const start = shellSass.indexOf(selector + '\n');
    expect(start).toBeGreaterThanOrEqual(0);
    const next = shellSass.indexOf('\n.episode-hero__', start + 1);
    return shellSass.slice(start, next === -1 ? undefined : next);
  }

  it('does not clamp the base episode hero description (Azure / missing-engine)', () => {
    const slice = sassBlock('.episode-hero__desc');
    expect(slice).not.toMatch(/line-clamp/);
    expect(slice).not.toMatch(/-webkit-box/);
    expect(slice).not.toMatch(/overflow:\s*hidden/);
  });

  it('keeps the billboard height locked and spills vertically on expand so the backdrop never resizes', () => {
    expect(shellSass).toMatch(/\.episode-billboard\n[\s\S]*?overflow:\s*hidden/);
    expect(shellSass).toMatch(/&\.is-desc-expanded\n\s+overflow-x:\s*clip\n\s+overflow-y:\s*visible/);
    expect(shellSass).not.toMatch(/&\.is-desc-expanded\n\s+height:\s*auto/);
    expect(shellSass).toMatch(/\.episode-hero\.is-desc-expanded::before\n\s+bottom:\s*8px\n\s+background:\s*#0b0b0b/);
  });

  it('#703: leaves the D1 clamp to app-hero-description (no six-line --d1 rule in the shell)', () => {
    expect(shellSass).not.toMatch(/\.episode-hero__desc--d1/);
    expect(shellSass).not.toMatch(/line-clamp:\s*6/);
  });
});

async function renderShell(playable: SearchResult, withDescription = false, platform: 'server' | 'browser' = 'server') {
  TestBed.resetTestingModule();
  await TestBed.configureTestingModule({
    imports: [PlayableDetailShellComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: PLATFORM_ID, useValue: platform },
      { provide: ActivatedRoute, useValue: { params: of({}), queryParams: of({}) } },
      { provide: AuthServiceWrapper, useValue: { roles: of([] as string[]) } },
      { provide: MatSnackBar, useValue: { open: () => undefined } },
      { provide: MatDialog, useValue: { open: () => undefined } },
      { provide: SiteService, useValue: { setQuery() {}, setPodcast() {}, setSubject() {} } },
      { provide: ODataService, useValue: { getEntities: () => of({ entities: [] }) } },
      { provide: PlayerService, useValue: { episode: () => undefined, mode: () => 'dock', play: () => undefined } }
    ]
  })
    .overrideComponent(PlayableDetailShellComponent, {
      set: { imports: withDescription ? [SearchDescriptionPipe, HeroDescriptionComponent] : [SearchDescriptionPipe], schemas: [NO_ERRORS_SCHEMA] }
    })
    .compileComponents();

  const fixture = TestBed.createComponent(PlayableDetailShellComponent);
  fixture.componentRef.setInput('playable', playable);
  fixture.componentRef.setInput('includeParentRail', false);
  fixture.detectChanges();
  await fixture.whenStable();
  return fixture;
}

describe('PlayableDetailShellComponent description clamp (#702 / #703)', () => {
  function playable(searchEngine?: SearchResult['searchEngine']): SearchResult {
    const result: SearchResult = {
      id: 'ep-1',
      episodeTitle: 'Faderhuset',
      episodeDescription: 'A short description.',
      podcastName: 'Cults',
      duration: '01:30:00',
      release: new Date('2026-11-19T00:00:00Z'),
      subjects: [],
    };
    if (searchEngine !== undefined) {
      result.searchEngine = searchEngine;
    }
    return result;
  }

  async function renderDesc(result: SearchResult) {
    const fixture = await renderShell(result, true);
    const host = (fixture.nativeElement as HTMLElement).querySelector('app-hero-description.episode-hero__desc');
    expect(host).not.toBeNull();
    return host as HTMLElement;
  }

  /** Non-D1 hits must render exactly as before #703: a plain paragraph, no component host, no extra bindings. */
  async function renderPlain(result: SearchResult) {
    const fixture = await renderShell(result, true);
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('app-hero-description')).toBeNull();
    const desc = root.querySelector('.episode-hero__desc') as HTMLElement;
    expect(desc).not.toBeNull();
    return { root, desc };
  }

  it('renders an Azure hit as the plain paragraph (no component, no expander, no extra attributes)', async () => {
    const { root, desc } = await renderPlain(playable(SearchEngine.Azure));
    expect(desc.tagName).toBe('P');
    expect(desc.textContent).toBe('A short description.');
    expect(desc.getAttributeNames().filter((n) => !n.startsWith('_ngcontent'))).toEqual(['class']);
    expect(desc.className).toBe('episode-hero__desc');
    expect(root.querySelector('button.hero-desc__toggle')).toBeNull();
    // The billboard and hero carry no expand state or inline locks for a non-D1 hit.
    const billboard = root.querySelector('.episode-billboard') as HTMLElement;
    const hero = root.querySelector('.episode-hero') as HTMLElement;
    expect(billboard.classList.contains('is-desc-expanded')).toBe(false);
    expect(billboard.hasAttribute('style')).toBe(false);
    expect(hero.classList.contains('is-desc-expanded')).toBe(false);
    expect(hero.hasAttribute('style')).toBe(false);
  });

  it('renders a missing-engine hit as the plain paragraph (older API deploys)', async () => {
    const { desc } = await renderPlain(playable());
    expect(desc.tagName).toBe('P');
    expect(desc.getAttributeNames().filter((n) => !n.startsWith('_ngcontent'))).toEqual(['class']);
  });

  it('keeps the 180-character Azure formatter on the plain paragraph', async () => {
    const long = { ...playable(SearchEngine.Azure), episodeDescription: 'word '.repeat(100) };
    const { desc } = await renderPlain(long);
    expect(desc.textContent!.length).toBeLessThanOrEqual(180);
  });

  it('clamps a D1 hit with the hero clamp (app-hero-description)', async () => {
    const host = await renderDesc(playable(SearchEngine.D1));
    expect(host.classList.contains('is-clamped')).toBe(true);
    expect(host.querySelector('.hero-desc__text')?.classList.contains('is-clamped')).toBe(true);
  });

  describe('HERO-DSC-005 hero top pin', () => {
    type Shell = { onDescExpandedChange(v: boolean): void; heroTopLockPx(): number | null; billboardLockPx(): number | null };
    afterEach(() => vi.restoreAllMocks());

    /** happy-dom applies no component Sass or layout: fake the billboard's CSS anchor and the boxes. */
    async function renderPinnable(alignItems: string) {
      const fixture = await renderShell(playable(SearchEngine.D1), true, 'browser');
      const root = fixture.nativeElement as HTMLElement;
      const billboard = root.querySelector('.episode-billboard') as HTMLElement;
      const hero = root.querySelector('.episode-hero') as HTMLElement;
      const real = window.getComputedStyle.bind(window);
      vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element, pseudo?: string | null) =>
        el === billboard
          ? ({ alignItems, paddingTop: '56px', borderTopWidth: '0px', paddingBottom: '0px', borderBottomWidth: '0px' } as CSSStyleDeclaration)
          : real(el, pseudo));
      vi.spyOn(billboard, 'getBoundingClientRect').mockReturnValue({ top: 100, bottom: 820, height: 720 } as DOMRect);
      vi.spyOn(hero, 'getBoundingClientRect').mockReturnValue({ top: 400, bottom: 980, height: 580 } as DOMRect);
      return { fixture, billboard, hero, shell: fixture.componentInstance as unknown as Shell };
    }

    it('expanding on the bottom-anchored billboard locks the billboard height and pins the hero at its collapsed top (flex-start + margin-top)', async () => {
      const { fixture, billboard, hero, shell } = await renderPinnable('flex-end');
      shell.onDescExpandedChange(true);
      await fixture.whenStable();
      // 400 - 100 (billboard top) - 56 (padding-top).
      expect(shell.heroTopLockPx()).toBe(244);
      expect(billboard.style.alignItems).toBe('flex-start');
      expect(hero.style.marginTop).toBe('244px');
      expect(shell.billboardLockPx()).toBe(720);
      expect(billboard.style.height).toBe('720px');

      shell.onDescExpandedChange(false);
      await fixture.whenStable();
      expect(shell.heroTopLockPx()).toBeNull();
      expect(shell.billboardLockPx()).toBeNull();
      expect(billboard.style.height).toBe('');
      expect(billboard.style.alignItems).toBe('');
      expect(hero.style.marginTop).toBe('');
    });

    it('stacked (top-anchored) billboards are never pinned', async () => {
      const { fixture, hero, shell } = await renderPinnable('stretch');
      shell.onDescExpandedChange(true);
      await fixture.whenStable();
      expect(shell.heroTopLockPx()).toBeNull();
      expect(hero.style.marginTop).toBe('');
    });

    it('a server render never pins', async () => {
      const fixture = await renderShell(playable(SearchEngine.D1), true);
      const shell = fixture.componentInstance as unknown as Shell;
      shell.onDescExpandedChange(true);
      expect(shell.heroTopLockPx()).toBeNull();
    });
  });

  it('#703: passes a D1 description through in full (no character cap, like the homepage), not the Azure 180', async () => {
    const long = 'word '.repeat(12_000).trim();
    expect(long.length).toBeGreaterThan(50_000);
    const result = { ...playable(SearchEngine.D1), episodeDescription: long };
    const host = await renderDesc(result);
    expect(host.querySelector('.hero-desc__text')?.textContent).toBe(long);
  });
});

describe('PlayableDetailShellComponent Also known as expander', () => {
  const titles = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven'];

  function film(id: string): SearchResult {
    return {
      id,
      episodeTitle: 'Faderhuset',
      episodeDescription: '',
      podcastName: '',
      duration: '01:30:00',
      release: new Date('2026-11-19T00:00:00Z'),
      subjects: [],
      contentKind: 'Film',
      alternativeTitles: titles
    } as SearchResult;
  }

  it('shows the first 5 titles, expands the rest with +N more, and starts collapsed again on another film', async () => {
    const fixture = await renderShell(film('film-a'));
    const root = fixture.nativeElement as HTMLElement;
    const aka = () => root.querySelector('#film-aka') as HTMLElement;
    const button = () => aka().querySelector('.episode-hero__aka-more') as HTMLButtonElement;

    expect(aka().textContent).toContain('One · Two · Three · Four · Five');
    expect(aka().textContent).not.toContain('Six');
    expect(button().textContent?.replace(/\s+/g, ' ').trim()).toBe('+2 more');
    expect(button().getAttribute('aria-expanded')).toBe('false');

    button().click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(aka().textContent).toContain('Six · Seven');
    expect(button().textContent?.replace(/\s+/g, ' ').trim()).toBe('Show less');
    expect(button().getAttribute('aria-expanded')).toBe('true');

    fixture.componentRef.setInput('playable', film('film-b'));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(aka().textContent).not.toContain('Six');
    expect(button().textContent?.replace(/\s+/g, ' ').trim()).toBe('+2 more');
    expect(button().getAttribute('aria-expanded')).toBe('false');
  });
});

describe('PlayableDetailShellComponent narrow band markup (#752)', () => {
  async function billboardClasses(aspect: number | undefined) {
    const fixture = await renderShell({
      id: 'ep-1',
      episodeTitle: 'In The News',
      episodeDescription: '',
      podcastName: 'In The News',
      duration: '00:30:00',
      release: new Date('2026-11-19T00:00:00Z'),
      subjects: [],
      contentKind: 'Episode'
    } as SearchResult);
    (fixture.componentInstance as unknown as { backdropAspect: { set(v: number | undefined): void } })
      .backdropAspect.set(aspect);
    fixture.detectChanges();
    await fixture.whenStable();
    return (fixture.nativeElement as HTMLElement).querySelector('.episode-billboard')!.classList;
  }

  it('flags square and 4:3 art as boxy so the stacked band is capped', async () => {
    expect((await billboardClasses(1)).contains('is-boxy-art')).toBe(true);
    expect((await billboardClasses(4 / 3)).contains('is-boxy-art')).toBe(true);
  });

  it('does not flag 16:9, wider art or art that has not loaded', async () => {
    expect((await billboardClasses(16 / 9)).contains('is-boxy-art')).toBe(false);
    expect((await billboardClasses(2.4)).contains('is-boxy-art')).toBe(false);
    expect((await billboardClasses(undefined)).contains('is-boxy-art')).toBe(false);
  });
});

describe('business rule: the item page hides a zero runtime (#862)', () => {
  const film = (duration: string): SearchResult => ({
    id: 'f-1', episodeTitle: 'Synthetic film', episodeDescription: '', podcastName: 'Synthetic film',
    duration, release: new Date('2026-11-19T00:00:00Z'), subjects: [], contentKind: 'Film',
  });

  it.each(['00:00:00', ''])('shows no runtime and no separator for "%s"', async (duration) => {
    const fixture = await renderShell(film(duration), false);
    const meta = (fixture.nativeElement as HTMLElement).querySelector('.hero-meta') as HTMLElement;
    expect(meta.textContent).not.toContain('0:00');
    expect(meta.querySelector('.hero-meta__dot')).toBeNull();
  });

  it('shows a known runtime', async () => {
    const fixture = await renderShell(film('01:30:00'), false);
    expect((fixture.nativeElement as HTMLElement).querySelector('.hero-meta')?.textContent).toContain('1:30:00');
  });
});
