import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject } from '@angular/core';

/** Interval between favicon animation frames while tab busy is active. */
export const TAB_BUSY_FRAME_MS = 100;

/** Matches `rel=icon`, `rel="shortcut icon"`, and other space-separated icon rels. */
export const TAB_BUSY_ICON_LINK_SELECTOR = 'link[rel~="icon"], link[rel="shortcut icon"]';

/** Angle step while the tab is visible (~10 Hz × 0.35 rad). */
export const TAB_BUSY_ANGLE_STEP_VISIBLE = 0.35;

/**
 * Angle step while the tab is hidden. Browsers clamp `setInterval` when backgrounded;
 * a larger step keeps the arc visibly moving on each throttled tick.
 */
export const TAB_BUSY_ANGLE_STEP_HIDDEN = Math.PI / 4;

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
 * **Firefox (required target):** mutating `link.href` in place often does not refresh the
 * tab icon. Each paint/restore removes existing icon `<link>`s and appends a **new**
 * `<link rel="icon">`. Busy frames are **PNG data URLs** from canvas — SVG favicons are
 * unreliable in Firefox for animated cues.
 *
 * Opt in from any spinner / busy surface (prefer `bindTabBusy`):
 * ```ts
 * bindTabBusy(this.isSending);
 * // or manually:
 * this.tabBusy.start();
 * this.tabBusy.stop(); // or stop({ notify: true, title: '…' })
 * ```
 *
 * **Refcounted:** nested `start()` / `stop()` pairs keep the favicon busy until the last
 * hold releases. Safe on SSR (no-op). See `docs/tab-busy-indicator.md`.
 */
@Injectable({ providedIn: 'root' })
export class TabBusyIndicatorService {
  private readonly document = inject(DOCUMENT);
  private readonly platformId = inject(PLATFORM_ID);

  /** Nested hold count; animation runs while `> 0`. */
  private depth = 0;
  private idleHref: string | null = null;
  private idleType: string | null = null;
  /** Browser `number` or Node `Timeout` depending on the timer host. */
  private frameTimer: ReturnType<typeof setInterval> | null = null;
  private angle = 0;
  /** Lazily created and reused across paints to avoid canvas/GC churn. */
  private canvas: HTMLCanvasElement | null = null;
  private canvasCtx: CanvasRenderingContext2D | null = null;

  /** True while the busy favicon animation is running (browser only). */
  get isActive(): boolean {
    return this.depth > 0;
  }

  /** Begin (or nest) a busy hold. First hold starts the favicon animation. */
  start(): void {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }
    this.depth += 1;
    if (this.depth > 1) {
      return;
    }
    const existing = this.document.querySelector<HTMLLinkElement>(TAB_BUSY_ICON_LINK_SELECTOR);
    // Absolute URL: Notifications resolve relative icons against the document URL, not <base>.
    this.idleHref = new URL(
      existing?.getAttribute('href') ?? 'favicon.ico',
      this.document.baseURI
    ).href;
    this.idleType = existing?.getAttribute('type') ?? 'image/x-icon';
    this.angle = 0;
    this.paintFrame();
    this.frameTimer = setInterval(() => {
      const step = this.document.hidden ? TAB_BUSY_ANGLE_STEP_HIDDEN : TAB_BUSY_ANGLE_STEP_VISIBLE;
      this.angle = (this.angle + step) % (Math.PI * 2);
      this.paintFrame();
    }, TAB_BUSY_FRAME_MS);
  }

  /**
   * Release one busy hold. When the last hold clears, restore the idle favicon.
   * Optional finish Notification only when going idle and permission is already `granted`.
   * Idempotent while already idle.
   */
  stop(options?: TabBusyStopOptions): void {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }
    if (this.depth === 0) {
      return;
    }
    this.depth -= 1;
    if (this.depth > 0) {
      return;
    }
    const notifyIcon = this.idleHref ?? this.absoluteIdleFallback();
    if (this.frameTimer != null) {
      clearInterval(this.frameTimer);
      this.frameTimer = null;
    }
    this.restoreIdleIcon();
    if (options?.notify) {
      this.maybeNotify(options.title, options.body, notifyIcon);
    }
  }

  private absoluteIdleFallback(): string {
    return new URL('favicon.ico', this.document.baseURI).href;
  }

  /** Remove every icon link so stale `rel=icon` / shortcut icons cannot fight the busy cue. */
  private removeAllIconLinks(): void {
    this.document.querySelectorAll(TAB_BUSY_ICON_LINK_SELECTOR).forEach((el) => el.remove());
  }

  /**
   * Firefox: replace (remove + append) rather than mutate href — in-place changes often
   * do not refresh the tab icon.
   */
  private installIconLink(href: string, type: string): HTMLLinkElement {
    this.removeAllIconLinks();
    const link = this.document.createElement('link');
    link.setAttribute('rel', 'icon');
    link.setAttribute('type', type);
    link.setAttribute('href', href);
    this.document.head?.appendChild(link);
    return link;
  }

  private paintFrame(): void {
    const dataUrl = this.renderBusyPng(this.angle);
    this.installIconLink(dataUrl, 'image/png');
  }

  private restoreIdleIcon(): void {
    this.installIconLink(this.idleHref ?? this.absoluteIdleFallback(), this.idleType ?? 'image/x-icon');
    this.idleHref = null;
    this.idleType = null;
  }

  /**
   * Canvas PNG favicon: dark disc + amber arc (indeterminate progress cue).
   * PNG is required for Firefox; SVG data-URL favicons are unreliable there.
   * Reuses one canvas + 2D context for the lifetime of the service.
   */
  private renderBusyPng(angle: number): string {
    const size = 32;
    if (!this.canvas) {
      this.canvas = this.document.createElement('canvas');
      this.canvas.width = size;
      this.canvas.height = size;
      this.canvasCtx = this.canvas.getContext('2d');
    }
    const canvas = this.canvas;
    const ctx = this.canvasCtx;
    if (!ctx) {
      // Extremely defensive — should not happen in real browsers; keep a stable PNG-shaped URL.
      return `data:image/png;base64,${this.pngFallbackBase64(angle)}`;
    }
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#1a1a1a';
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#e8a317';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, 10, angle, angle + Math.PI * 1.25);
    ctx.stroke();
    return canvas.toDataURL('image/png');
  }

  /**
   * Tiny distinct PNG payloads when Canvas 2D is missing (test DOMs).
   * Not a full image encoder — only ensures href is `data:image/png` and changes per frame.
   */
  private pngFallbackBase64(angle: number): string {
    const n = Math.floor((angle * 1000) % 256);
    // 1×1 PNG with varying blue byte so frames differ.
    const bytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
      0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41, 0x54, 0x08, 0xd7, 0x63, 0xf8, n, 0xff, 0x00,
      0x00, 0x01, 0x01, 0x00, 0x01, 0x00, 0x18, 0xdd, 0x8d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45,
      0x4e, 0x44, 0xae, 0x42, 0x60, 0x82
    ]);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]!);
    }
    return btoa(binary);
  }

  private maybeNotify(title: string | undefined, body: string | undefined, icon: string): void {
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
      icon
    });
  }
}
