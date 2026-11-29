import { DOCUMENT } from '@angular/common';
import { PLATFORM_ID, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  TAB_BUSY_FRAME_MS,
  TabBusyIndicatorService,
  tryTabBusyFinishNotification
} from './tab-busy-indicator.service';

describe('TabBusyIndicatorService', () => {
  let service: TabBusyIndicatorService;
  let documentRef: Document;
  let iconLink: HTMLLinkElement;

  function setUp(platform: 'browser' | 'server' = 'browser') {
    documentRef = window.document;
    documentRef.querySelectorAll('link[rel="icon"]').forEach((el) => el.remove());
    iconLink = documentRef.createElement('link');
    iconLink.setAttribute('rel', 'icon');
    iconLink.setAttribute('type', 'image/x-icon');
    iconLink.setAttribute('href', 'favicon.ico');
    documentRef.head.appendChild(iconLink);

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
    documentRef?.querySelectorAll('link[rel="icon"]').forEach((el) => el.remove());
    TestBed.resetTestingModule();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('replaces the favicon href with a data URL while busy and restores on stop', () => {
    setUp();
    expect(iconLink.getAttribute('href')).toBe('favicon.ico');

    service.start();
    expect(service.isActive).toBe(true);
    const busyHref = iconLink.getAttribute('href');
    expect(busyHref).toMatch(/^data:image\/svg\+xml/);

    vi.advanceTimersByTime(TAB_BUSY_FRAME_MS);
    const nextHref = iconLink.getAttribute('href');
    expect(nextHref).toMatch(/^data:image\/svg\+xml/);
    expect(nextHref).not.toBe(busyHref);

    service.stop();
    expect(service.isActive).toBe(false);
    expect(iconLink.getAttribute('href')).toBe('favicon.ico');
    expect(iconLink.getAttribute('type')).toBe('image/x-icon');
  });

  it('is idempotent: second start does not stack timers; stop while idle is a no-op', () => {
    setUp();
    service.start();
    const hrefAfterFirst = iconLink.getAttribute('href');
    service.start();
    expect(iconLink.getAttribute('href')).toBe(hrefAfterFirst);

    service.stop();
    expect(iconLink.getAttribute('href')).toBe('favicon.ico');
    service.stop();
    expect(iconLink.getAttribute('href')).toBe('favicon.ico');
  });

  it('does nothing on the server platform', () => {
    setUp('server');
    service.start();
    expect(service.isActive).toBe(false);
    expect(iconLink.getAttribute('href')).toBe('favicon.ico');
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
