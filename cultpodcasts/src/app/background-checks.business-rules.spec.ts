import { HttpClient } from '@angular/common/http';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { provideRouter } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { AuthServiceWrapper } from './auth-service-wrapper.class';
import { DiscoveryBadgesService } from './discovery-badges.service';
import { DiscoveryIdentityHoldsService } from './discovery-identity-holds/discovery-identity-holds.service';
import { DiscoveryInfoService } from './discovery-info.service';
import { DiscoverySubmissionsService } from './discovery-supervision/discovery-submissions.service';
import { ToolbarComponent } from './toolbar/toolbar.component';

describe('Background checks only run while the tab is visible (website#918)', () => {
  let visibility: DocumentVisibilityState;
  let badges: ReturnType<typeof vi.fn>;
  let lists: ReturnType<typeof vi.fn>;
  let roles: BehaviorSubject<string[]>;
  let info: ReturnType<typeof vi.fn>;

  function show(state: DocumentVisibilityState): void {
    visibility = state;
    document.dispatchEvent(new Event('visibilitychange'));
  }

  const after = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  const counts = () => [badges.mock.calls.length, info.mock.calls.length];

  beforeEach(() => {
    vi.useFakeTimers();
    visibility = 'visible';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
    badges = vi.fn(() => of({}));
    lists = vi.fn(() => of([]));
    roles = new BehaviorSubject(['Admin', 'Curator']);
    info = vi.fn(() => of({ documentCount: 1, numberOfResults: 0 }));
    TestBed.configureTestingModule({
      imports: [ToolbarComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: MatDialog, useValue: {} },
        { provide: MatSnackBar, useValue: {} },
        {
          provide: AuthServiceWrapper,
          useValue: {
            roles,
            avatarUrl: () => null,
            authService: { getAccessTokenSilently: () => of('token') }
          }
        },
        { provide: HttpClient, useValue: { get: info } },
        { provide: DiscoveryBadgesService, useValue: { refresh: badges } },
        { provide: DiscoverySubmissionsService, useValue: { list: lists, pendingCount: () => 0 } },
        { provide: DiscoveryIdentityHoldsService, useValue: { list: lists, count: () => 0 } }
      ]
    });
  });

  afterEach(() => {
    delete (document as { visibilityState?: unknown }).visibilityState;
    vi.useRealTimers();
  });

  async function openToolbar(): Promise<void> {
    TestBed.inject(DiscoveryInfoService);
    TestBed.createComponent(ToolbarComponent).detectChanges();
    TestBed.tick();
    await after(0);
  }

  it('checks at once and then every minute while visible', async () => {
    await openToolbar();
    expect(counts()).toEqual([1, 1]);

    await after(60_000);
    expect(counts()).toEqual([2, 2]);
  });

  it('checks nothing while the tab is hidden', async () => {
    await openToolbar();
    show('hidden');

    await after(60 * 60_000);

    expect(counts()).toEqual([1, 1]);
  });

  it('checks once as soon as the tab is visible again, then every minute', async () => {
    await openToolbar();
    show('hidden');
    await after(10 * 60_000);

    show('visible');
    await after(0);
    expect(counts()).toEqual([2, 2]);

    await after(59_000);
    expect(counts()).toEqual([2, 2]);
    await after(1_000);
    expect(counts()).toEqual([3, 3]);
  });

  it('waits for a tab opened in the background to be looked at', async () => {
    visibility = 'hidden';
    await openToolbar();
    await after(5 * 60_000);
    expect(counts()).toEqual([0, 0]);

    show('visible');
    await after(0);
    expect(counts()).toEqual([1, 1]);
  });

  it.each([['Supervisor'], ['Curator'], ['SupervisedCurator']])('reads the counts for a %s', async role => {
    roles.next([role]);
    await openToolbar();

    expect(badges).toHaveBeenCalledTimes(1);
  });

  it('reads no counts for someone with neither badge, and never reads the lists (#919)', async () => {
    roles.next(['Submitter']);
    await openToolbar();
    await after(5 * 60_000);

    expect(badges).not.toHaveBeenCalled();
    expect(lists).not.toHaveBeenCalled();
  });
});
