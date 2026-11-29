import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject } from '@angular/core';

/** Interval between favicon animation frames while tab busy is active. */
export const TAB_BUSY_FRAME_MS = 100;

export interface TabBusyStopOptions {
  /**
   * When true, show a Notification **only if** `Notification.permission === 'granted'`.
   * Never calls `requestPermission` — v1 has no settings surface for prompting.
   */
  notify?: boolean;
  /** Notification title when `notify` is true and permission is already granted. */
  title?: string;
  /** Notification body when `notify` is true and permission is already granted. */
  body?: string;
}

/** Constructor shape used by {@link tryTabBusyFinishNotification} (browser `Notification`). */
export type TabBusyNotificationCtor = new (
  title: string,
  options?: { body?: string; icon?: string }
) => unknown;

/**
 * Best-effort finish Notification. Returns true only when a notification was constructed.
 * Never calls `requestPermission` — permission must already be `granted`.
 */
export function tryTabBusyFinishNotification(args: {
  permission: NotificationPermission | undefined;
  NotificationCtor: TabBusyNotificationCtor | undefined;
  title: string;
  body?: string;
  icon?: string;
}): boolean {
  if (!args.NotificationCtor || args.permission !== 'granted') {
    return false;
  }
  try {
    new args.NotificationCtor(args.title, {
      body: args.body,
      icon: args.icon
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Signals indeterminate in-page progress on the browser tab via an animated favicon.
 *
 * Opt in from any spinner / busy surface:
 * ```ts
 * private readonly tabBusy = inject(TabBusyIndicatorService);
 * // when spinner shows:
 * this.tabBusy.start();
 * // when spinner hides (success, error, or dismiss):
 * this.tabBusy.stop(); // or stop({ notify: true, title: '…' }) if finish cue wanted
 * ```
 *
 * Nested `start()` while already active is a no-op; `stop()` while inactive is a no-op.
 * Safe on SSR (no-op). See `docs/tab-busy-indicator.md`.
 */
@Injectable({ providedIn: 'root' })
export class TabBusyIndicatorService {
  private readonly document = inject(DOCUMENT);
  private readonly platformId = inject(PLATFORM_ID);

  private active = false;
  private idleHref: string | null = null;
  private idleType: string | null = null;
  /** Browser `number` or Node `Timeout` depending on the timer host. */
  private frameTimer: ReturnType<typeof setInterval> | null = null;
  private angle = 0;
  private iconLink: HTMLLinkElement | null = null;

  /** True while the busy favicon animation is running (browser only). */
  get isActive(): boolean {
    return this.active;
  }

  /** Begin the busy favicon. Idempotent while already active. */
  start(): void {
    if (!isPlatformBrowser(this.platformId) || this.active) {
      return;
    }
    this.active = true;
    this.iconLink = this.resolveIconLink();
    if (this.iconLink) {
      this.idleHref = this.iconLink.getAttribute('href');
      this.idleType = this.iconLink.getAttribute('type');
    }
    this.angle = 0;
    this.paintFrame();
    this.frameTimer = setInterval(() => {
      this.angle = (this.angle + 0.35) % (Math.PI * 2);
      this.paintFrame();
    }, TAB_BUSY_FRAME_MS);
  }

  /**
   * Clear the busy favicon (restore idle icon). Idempotent while inactive.
   * Optional finish Notification only when permission is already `granted`.
   */
  stop(options?: TabBusyStopOptions): void {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }
    const wasActive = this.active;
    if (this.active) {
      this.active = false;
      if (this.frameTimer != null) {
        clearInterval(this.frameTimer);
        this.frameTimer = null;
      }
      this.restoreIdleIcon();
    }
    if (wasActive && options?.notify) {
      this.maybeNotify(options.title, options.body);
    }
  }

  private resolveIconLink(): HTMLLinkElement | null {
    const existing = this.document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (existing) {
      return existing;
    }
    const created = this.document.createElement('link');
    created.setAttribute('rel', 'icon');
    created.setAttribute('type', 'image/png');
    this.document.head?.appendChild(created);
    return created;
  }

  private paintFrame(): void {
    const link = this.iconLink ?? this.resolveIconLink();
    if (!link) {
      return;
    }
    this.iconLink = link;
    const dataUrl = this.renderBusyIcon(this.angle);
    link.setAttribute('type', 'image/svg+xml');
    link.setAttribute('href', dataUrl);
  }

  private restoreIdleIcon(): void {
    const link = this.iconLink;
    if (!link) {
      return;
    }
    if (this.idleHref != null) {
      link.setAttribute('href', this.idleHref);
    } else {
      link.setAttribute('href', 'favicon.ico');
    }
    if (this.idleType != null) {
      link.setAttribute('type', this.idleType);
    } else {
      link.setAttribute('type', 'image/x-icon');
    }
    this.iconLink = null;
    this.idleHref = null;
    this.idleType = null;
  }

  /**
   * SVG favicon: dark disc + amber arc (indeterminate progress cue).
   * SVG data URLs avoid Canvas (unavailable in some test DOMs / older webviews).
   */
  private renderBusyIcon(angle: number): string {
    const deg = ((angle * 180) / Math.PI).toFixed(1);
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">` +
      `<circle cx="16" cy="16" r="15" fill="#1a1a1a"/>` +
      `<path d="M16 6 A10 10 0 1 1 6 16" fill="none" stroke="#e8a317" stroke-width="3" ` +
      `stroke-linecap="round" transform="rotate(${deg} 16 16)"/>` +
      `</svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
  }

  private maybeNotify(title?: string, body?: string): void {
    const ctor =
      typeof Notification !== 'undefined'
        ? (Notification as unknown as TabBusyNotificationCtor & {
            permission: NotificationPermission;
          })
        : undefined;
    tryTabBusyFinishNotification({
      permission: ctor?.permission,
      NotificationCtor: ctor,
      title: title?.trim() || 'Cult Podcasts',
      body: body?.trim() || undefined,
      icon: this.idleHref ?? 'favicon.ico'
    });
  }
}
