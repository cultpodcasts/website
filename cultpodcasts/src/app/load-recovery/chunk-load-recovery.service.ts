import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { MatDialog } from '@angular/material/dialog';
import { SwUpdatePromptService } from '../sw-update-prompt.service';

export const CHUNK_RELOAD_KEY = 'chunk-reload-at';
/** At most one automatic reload in this window, so a part that stays broken cannot loop. */
export const CHUNK_RELOAD_MIN_GAP_MS = 5 * 60 * 1000;
/** Refreshing cached files never delays the reload longer than this. */
export const CHUNK_REFRESH_TIMEOUT_MS = 8000;

/** Script and style addresses, also inside an error message. */
const APP_FILE = /https?:\/\/[^\s"'?#]+\.(?:m?js|css)/g;

/** The messages Chromium, Safari, Firefox and bundlers give when a lazy part of the app cannot be fetched. */
const CHUNK_ERROR = /ChunkLoadError|Loading chunk [\w-]+ failed|dynamically imported module|Importing a module script failed|is not a valid JavaScript MIME type/i;

export function isChunkLoadError(error: unknown): boolean {
  return !!error && CHUNK_ERROR.test(`${(error as Error).name} ${(error as Error).message ?? error}`);
}

/**
 * A part of the app that is loaded on demand did not arrive (typically an open tab after a release). Reloading
 * picks up the current build. This reloads once by itself, never over an open dialog (the same rule as
 * {@link SwUpdatePromptService}) and not while offline; otherwise the caller offers a Reload action.
 */
@Injectable({ providedIn: 'root' })
export class ChunkLoadRecoveryService {
  private readonly document = inject(DOCUMENT);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly dialog = inject(MatDialog);
  private readonly swPrompt = inject(SwUpdatePromptService);

  /**
   * True when an automatic reload has been started. `url` is where to land (a route that failed to open).
   * `onHeld` runs instead of the reload when a dialog was opened while it was being prepared.
   */
  tryAutoReload(url?: string, error?: unknown, onHeld?: () => void): boolean {
    const view = isPlatformBrowser(this.platformId) ? this.document.defaultView : null;
    if (!view || view.navigator.onLine === false || this.dialog.openDialogs.length > 0) {
      return false;
    }
    try {
      const last = Number(view.sessionStorage.getItem(CHUNK_RELOAD_KEY));
      if (last && Date.now() - last < CHUNK_RELOAD_MIN_GAP_MS) {
        return false;
      }
      view.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
    } catch {
      // Without storage a loop could not be detected.
      return false;
    }
    void this.reload(url, error, () => {
      if (this.dialog.openDialogs.length === 0) {
        return true;
      }
      onHeld?.();
      return false;
    });
    return true;
  }

  /** Refetches the app's files, activates a waiting build if any, then reloads. */
  async reload(url?: string, error?: unknown, mayReload: () => boolean = () => true): Promise<void> {
    const view = this.document.defaultView;
    if (view) {
      await this.refreshCachedFiles(view, error);
    }
    await this.swPrompt.applyUpdate(() => {
      if (!mayReload()) {
        return false;
      }
      // Set last: the router puts the previous address back as soon as a failed navigation's handler returns.
      if (url) {
        view?.history.replaceState(null, '', url);
      }
      return true;
    });
  }

  /**
   * A script can sit in the browser's cache as something else (the app's HTML page, stored while the file was
   * absent) and a plain reload keeps using that copy. `cache: 'reload'` goes to the network and replaces it.
   */
  private async refreshCachedFiles(view: Window, error: unknown): Promise<void> {
    const asked = [
      ...view.performance.getEntriesByType('resource').map(entry => entry.name),
      ...Array.from(this.document.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"]'), link => link.href),
      ...(String((error as Error | undefined)?.message ?? '').match(APP_FILE) ?? [])
    ];
    const files = new Set(asked.filter(name =>
      name.startsWith(`${view.location.origin}/`) && /\.(?:m?js|css)$/.test(name)));
    const refreshed = Promise.all([...files].map(file =>
      view.fetch(file, { cache: 'reload' }).then(response => response.arrayBuffer()).catch(() => undefined)));
    await Promise.race([refreshed, new Promise(resolve => view.setTimeout(resolve, CHUNK_REFRESH_TIMEOUT_MS))]);
  }
}
