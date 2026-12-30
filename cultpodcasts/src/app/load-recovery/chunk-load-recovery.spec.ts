import { PlatformLocation, BrowserPlatformLocation } from '@angular/common';
import { DeferBlockState, TestBed } from '@angular/core/testing';
import { Component, PLATFORM_ID, provideZonelessChangeDetection } from '@angular/core';
import { ActivatedRoute, Router, provideRouter, withNavigationErrorHandler } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Subject, of } from 'rxjs';
import { SearchApiComponent } from '../search-api/search-api.component';
import { SearchComponent } from '../search/search.component';
import { SeoService } from '../seo.service';
import { SwUpdatePromptService } from '../sw-update-prompt.service';
import { CHUNK_RELOAD_KEY, isChunkLoadError } from './chunk-load-recovery.service';
import { LoadErrorComponent } from './load-error.component';
import { recoverFromNavigationError } from './recover-from-navigation-error';

@Component({ template: '' })
class BlankComponent { }

@Component({ selector: 'app-search-api', template: '' })
class BlankSearchComponent { }

describe('business rule: a part of the app that fails to load is recovered, not left as a dead end', () => {
  let applyUpdate: ReturnType<typeof vi.fn>;
  let fetchFile: ReturnType<typeof vi.fn>;
  let reloadedAt: string[];
  let whileRefreshing: () => void;
  const realFetch = window.fetch;
  const realUrl = location.href;
  afterEach(() => {
    window.fetch = realFetch;
    history.replaceState(null, '', realUrl);
  });
  let openDialogs: unknown[];
  let snackAction: Subject<void>;
  let snackOpen: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    sessionStorage.removeItem(CHUNK_RELOAD_KEY);
    reloadedAt = [];
    whileRefreshing = () => undefined;
    fetchFile = vi.fn().mockImplementation(async () => {
      whileRefreshing();
      return new Response('');
    });
    window.fetch = fetchFile as unknown as typeof fetch;
    applyUpdate = vi.fn().mockImplementation(async (beforeReload?: () => boolean) => {
      if (!beforeReload || beforeReload()) {
        reloadedAt.push(location.pathname);
      }
    });
    openDialogs = [];
    snackAction = new Subject<void>();
    snackOpen = vi.fn().mockReturnValue({ onAction: () => snackAction });
    const chunkFailure = () => Promise.reject(
      new TypeError(`Failed to fetch dynamically imported module: ${location.origin}/chunk-A.js`));
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([
          { path: 'lazy', loadComponent: chunkFailure },
          { path: '', component: BlankComponent }
        ], withNavigationErrorHandler(recoverFromNavigationError)),
        { provide: PLATFORM_ID, useValue: 'browser' },
        // The router must write to the same history as the service, as it does in a browser.
        { provide: PlatformLocation, useClass: BrowserPlatformLocation },
        { provide: SwUpdatePromptService, useValue: { applyUpdate } },
        { provide: MatDialog, useValue: { get openDialogs() { return openDialogs; } } },
        { provide: MatSnackBar, useValue: { open: snackOpen } }
      ]
    });
  });

  async function show(compact = false): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(LoadErrorComponent);
    fixture.componentRef.setInput('message', 'Failed to load search results.');
    fixture.componentRef.setInput('compact', compact);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('reloads by itself once, then shows the message with Reload instead of looping', async () => {
    const first = await show();
    await vi.waitFor(() => expect(applyUpdate).toHaveBeenCalledTimes(1));
    expect(first.querySelector('button')).toBeNull();

    const second = await show();
    await vi.waitFor(() => expect(applyUpdate).toHaveBeenCalledTimes(1));
    expect(second.querySelector('h2')!.textContent).toBe('Failed to load search results.');
    second.querySelector('button')!.click();
    await vi.waitFor(() => expect(applyUpdate).toHaveBeenCalledTimes(2));
  });

  it('is what the search page shows when its code fails to load', async () => {
    openDialogs = [{}];
    TestBed.overrideComponent(SearchComponent, { remove: { imports: [SearchApiComponent] }, add: { imports: [BlankSearchComponent] } });
    TestBed.overrideProvider(ActivatedRoute, { useValue: { params: of({ query: 'x' }) } });
    TestBed.overrideProvider(SeoService, { useValue: { AddMetaTags: vi.fn() } });
    await TestBed.compileComponents();
    const fixture = TestBed.createComponent(SearchComponent);
    const [block] = await fixture.getDeferBlocks();
    await block.render(DeferBlockState.Error);
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).querySelector('app-load-error h2')!.textContent)
      .toBe('Failed to load search results.');
  });

  it('does not reload over an open dialog', async () => {
    openDialogs = [{}];
    const page = await show();
    expect(applyUpdate).not.toHaveBeenCalled();
    expect(page.querySelector('button')!.textContent).toContain('Reload');
  });

  it('keeps the page when a dialog opens while the reload is being prepared', async () => {
    const script = document.createElement('link');
    script.rel = 'modulepreload';
    script.href = `${location.origin}/chunk-B.js`;
    document.head.appendChild(script);
    whileRefreshing = () => { openDialogs = [{}]; };
    const page = await show();
    await vi.waitFor(() => expect(page.querySelector('button')).not.toBeNull());
    expect(reloadedAt).toEqual([]);
    script.remove();
  });

  it('recognises a lazy part that did not arrive, in each browser\'s words', () => {
    for (const message of [
      'Failed to fetch dynamically imported module: https://x/chunk-A.js',
      'error loading dynamically imported module: https://x/chunk-A.js',
      'Importing a module script failed.',
      '\'text/html\' is not a valid JavaScript MIME type.'
    ]) {
      expect(isChunkLoadError(new TypeError(message)), message).toBe(true);
    }
    expect(isChunkLoadError(new TypeError('x is not a function'))).toBe(false);
  });

  it('offers only a small Reload button in a compact place', async () => {
    openDialogs = [{}];
    const page = await show(true);
    expect(page.querySelector('h2')).toBeNull();
    expect(page.querySelector('button')!.getAttribute('aria-label')).toContain('Reload');
  });

  it('reloads onto a lazy route that failed to load, and offers Reload after that', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/lazy').catch(() => undefined);
    await vi.waitFor(() => expect(applyUpdate).toHaveBeenCalledTimes(1));
    expect(reloadedAt).toEqual(['/lazy']);
    // The failed file is refetched past the browser cache before the reload: a plain reload would reuse it.
    expect(fetchFile).toHaveBeenCalledWith(`${location.origin}/chunk-A.js`, { cache: 'reload' });
    expect(snackOpen).not.toHaveBeenCalled();

    await router.navigateByUrl('/lazy').catch(() => undefined);
    await vi.waitFor(() => expect(applyUpdate).toHaveBeenCalledTimes(1));
    expect(snackOpen).toHaveBeenCalledWith('That page failed to load.', 'Reload');
    snackAction.next();
    await vi.waitFor(() => expect(applyUpdate).toHaveBeenCalledTimes(2));
  });
});
