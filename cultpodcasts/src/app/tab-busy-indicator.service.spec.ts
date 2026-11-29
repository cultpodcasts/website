import { DOCUMENT } from '@angular/common';
import { PLATFORM_ID, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  TAB_BUSY_ANGLE_STEP_HIDDEN,
  TAB_BUSY_ANGLE_STEP_VISIBLE,
  TAB_BUSY_FRAME_MS,
  TAB_BUSY_ICON_LINK_SELECTOR,
  TabBusyIndicatorService,
  tryTabBusyFinishNotification
} from './tab-busy-indicator.service';

function liveIconLink(doc: Document): HTMLLinkElement | null {
  return doc.querySelector<HTMLLinkElement>(TAB_BUSY_ICON_LINK_SELECTOR);
}

describe('TabBusyIndicatorService', () => {
  let service: TabBusyIndicatorService;
  let documentRef: Document;
  let canvasFrame = 0;

  function setUp(platform: 'browser' | 'server' = 'browser') {
    documentRef = window.document;
    documentRef.querySelectorAll(TAB_BUSY_ICON_LINK_SELECTOR).forEach((el) => el.remove());
    const iconLink = documentRef.createElement('link');
    iconLink.setAttribute('rel', 'icon');
    iconLink.setAttribute('type', 'image/x-icon');
    iconLink.setAttribute('href', 'favicon.ico');
    documentRef.head.appendChild(iconLink);

    // happy-dom often lacks Canvas 2D; stub so production path returns PNG data URLs that change per frame.
    canvasFrame = 0;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      clearRect: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 0,
      lineCap: ''
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(() => {
      canvasFrame += 1;
      return `data:image/png;base64,frame${canvasFrame}`;
    });

    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: PLATFORM_ID, useValue: platform },
        { provide: DOCUMENT, useValue: documentRef }
      ]
    });
    service = TestBed.inject(TabBusyIndicatorService);
  }

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    service?.stop();
    documentRef?.querySelectorAll(TAB_BUSY_ICON_LINK_SELECTOR).forEach((el) => el.remove());
    TestBed.resetTestingModule();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('installs a new PNG icon link each paint and restores idle on stop (Firefox link-replace)', () => {
    setUp();
    const idleBefore = liveIconLink(documentRef);
    expect(idleBefore?.getAttribute('href')).toBe('favicon.ico');

    service.start();
    expect(service.isActive).toBe(true);
    const busyLink = liveIconLink(documentRef);
    expect(busyLink).not.toBeNull();
    expect(busyLink).not.toBe(idleBefore);
    expect(idleBefore?.isConnected).toBe(false);
    const busyHref = busyLink!.getAttribute('href');
    expect(busyHref).toMatch(/^data:image\/png/);
    expect(busyLink!.getAttribute('type')).toBe('image/png');

    vi.advanceTimersByTime(TAB_BUSY_FRAME_MS);
    const nextLink = liveIconLink(documentRef);
    expect(nextLink).not.toBeNull();
    expect(nextLink).not.toBe(busyLink);
    expect(busyLink!.isConnected).toBe(false);
    const nextHref = nextLink!.getAttribute('href');
    expect(nextHref).toMatch(/^data:image\/png/);
    expect(nextHref).not.toBe(busyHref);

    service.stop();
    expect(service.isActive).toBe(false);
    const restored = liveIconLink(documentRef);
    expect(restored).not.toBeNull();
    expect(restored).not.toBe(nextLink);
    expect(restored!.getAttribute('href')).toMatch(/^https?:\/\//);
    expect(restored!.getAttribute('href')).toContain('favicon.ico');
    expect(restored!.getAttribute('type')).toBe('image/x-icon');
  });

  it('removes shortcut icon links so they cannot fight the busy favicon', () => {
    setUp();
    const shortcut = documentRef.createElement('link');
    shortcut.setAttribute('rel', 'shortcut icon');
    shortcut.setAttribute('href', 'old-shortcut.ico');
    documentRef.head.appendChild(shortcut);

    service.start();
    expect(documentRef.querySelectorAll(TAB_BUSY_ICON_LINK_SELECTOR).length).toBe(1);
    expect(liveIconLink(documentRef)!.getAttribute('href')).toMatch(/^data:image\/png/);
    expect(shortcut.isConnected).toBe(false);
  });

  it('refcounts nested start/stop; idle stop is a no-op', () => {
    setUp();
    service.start();
    const hrefAfterFirst = liveIconLink(documentRef)!.getAttribute('href');
    const linkAfterFirst = liveIconLink(documentRef);
    service.start();
    // Nested start does not restart the timer / re-capture idle icon.
    expect(liveIconLink(documentRef)).toBe(linkAfterFirst);
    expect(liveIconLink(documentRef)!.getAttribute('href')).toBe(hrefAfterFirst);
    expect(service.isActive).toBe(true);

    service.stop();
    expect(service.isActive).toBe(true);
    expect(liveIconLink(documentRef)!.getAttribute('href')).toMatch(/^data:image\/png/);

    service.stop();
    expect(service.isActive).toBe(false);
    expect(liveIconLink(documentRef)!.getAttribute('href')).toContain('favicon.ico');
    const afterStop = liveIconLink(documentRef);
    service.stop();
    expect(liveIconLink(documentRef)).toBe(afterStop);
    expect(liveIconLink(documentRef)!.getAttribute('href')).toContain('favicon.ico');
  });

  it('does nothing on the server platform', () => {
    setUp('server');
    const before = liveIconLink(documentRef);
    service.start();
    expect(service.isActive).toBe(false);
    expect(liveIconLink(documentRef)).toBe(before);
    expect(liveIconLink(documentRef)!.getAttribute('href')).toBe('favicon.ico');
  });

  it('advances the arc by a larger step while the document is hidden', () => {
    setUp();
    const arcSpy = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      clearRect: vi.fn(),
      beginPath: vi.fn(),
      arc: arcSpy,
      fill: vi.fn(),
      stroke: vi.fn(),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 0,
      lineCap: ''
    } as unknown as CanvasRenderingContext2D);

    Object.defineProperty(documentRef, 'hidden', { configurable: true, get: () => true });
    service.start();
    arcSpy.mockClear();
    vi.advanceTimersByTime(TAB_BUSY_FRAME_MS);
    // Disc fill + progress arc; the second arc call is the amber stroke.
    const progressCalls = arcSpy.mock.calls.filter((c) => c.length >= 5 && c[2] === 10);
    expect(progressCalls.length).toBeGreaterThanOrEqual(1);
    expect(progressCalls[0]![3]).toBeCloseTo(TAB_BUSY_ANGLE_STEP_HIDDEN, 5);

    Object.defineProperty(documentRef, 'hidden', { configurable: true, get: () => false });
    arcSpy.mockClear();
    vi.advanceTimersByTime(TAB_BUSY_FRAME_MS);
    const visibleProgress = arcSpy.mock.calls.filter((c) => c.length >= 5 && c[2] === 10);
    expect(visibleProgress.length).toBeGreaterThanOrEqual(1);
    expect(visibleProgress[0]![3]).toBeCloseTo(
      TAB_BUSY_ANGLE_STEP_HIDDEN + TAB_BUSY_ANGLE_STEP_VISIBLE,
      5
    );
  });

  it('stop({ notify: true }) constructs Notification with absolute icon when permission granted', () => {
    setUp();
    const notifyCtor = vi.fn();
    const previous = (globalThis as { Notification?: unknown }).Notification;
    Object.defineProperty(globalThis, 'Notification', {
      configurable: true,
      writable: true,
      value: Object.assign(notifyCtor, { permission: 'granted' as NotificationPermission })
    });

    try {
      service.start();
      service.stop({
        notify: true,
        title: 'URL submitted',
        body: 'Cult Podcasts finished submitting the URL.'
      });
      expect(notifyCtor).toHaveBeenCalledTimes(1);
      expect(notifyCtor).toHaveBeenCalledWith(
        'URL submitted',
        expect.objectContaining({
          body: 'Cult Podcasts finished submitting the URL.',
          icon: expect.stringMatching(/^https?:\/\//)
        })
      );
      const icon = (notifyCtor.mock.calls[0]![1] as { icon: string }).icon;
      expect(icon).toContain('favicon.ico');
    } finally {
      if (previous === undefined) {
        Reflect.deleteProperty(globalThis, 'Notification');
      } else {
        Object.defineProperty(globalThis, 'Notification', {
          configurable: true,
          writable: true,
          value: previous
        });
      }
    }
  });
});

describe('tryTabBusyFinishNotification', () => {
  it('constructs a Notification only when permission is already granted', () => {
    const ctor = vi.fn();
    expect(
      tryTabBusyFinishNotification({
        permission: 'denied',
        NotificationCtor: ctor as unknown as new (title: string, options?: object) => unknown,
        title: 'URL submitted',
        body: 'Done'
      })
    ).toBe(false);
    expect(ctor).not.toHaveBeenCalled();

    expect(
      tryTabBusyFinishNotification({
        permission: 'default',
        NotificationCtor: ctor as unknown as new (title: string, options?: object) => unknown,
        title: 'URL submitted'
      })
    ).toBe(false);
    expect(ctor).not.toHaveBeenCalled();

    expect(
      tryTabBusyFinishNotification({
        permission: 'granted',
        NotificationCtor: ctor as unknown as new (title: string, options?: object) => unknown,
        title: 'URL submitted',
        body: 'Cult Podcasts finished submitting the URL.',
        icon: 'favicon.ico'
      })
    ).toBe(true);
    expect(ctor).toHaveBeenCalledTimes(1);
    expect(ctor).toHaveBeenCalledWith(
      'URL submitted',
      expect.objectContaining({
        body: 'Cult Podcasts finished submitting the URL.',
        icon: 'favicon.ico'
      })
    );
  });

  it('returns false when Notification is unavailable', () => {
    expect(
      tryTabBusyFinishNotification({
        permission: 'granted',
        NotificationCtor: undefined,
        title: 'Done'
      })
    ).toBe(false);
  });

  it('swallows constructor errors so finish never blocks the UI', () => {
    const ctor = vi.fn(() => {
      throw new Error('notification blocked');
    });
    expect(
      tryTabBusyFinishNotification({
        permission: 'granted',
        NotificationCtor: ctor as unknown as new (title: string, options?: object) => unknown,
        title: 'Done'
      })
    ).toBe(false);
  });
});
