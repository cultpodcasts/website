# Tab busy favicon indicator

When the UI shows an **indeterminate** progress state (spinner / progress bar) for a
submit / index / curator action, also signal it on the browser tab so a background tab
still shows work in flight ([website#730](https://github.com/cultpodcasts/website/issues/730)).

**Firefox is a required target** (Jon’s main browser). Chromium-only favicon tricks are not enough.

## Service

`TabBusyIndicatorService` (`src/app/tab-busy-indicator.service.ts`, `providedIn: 'root'`):

| Method | Behaviour |
|--------|-----------|
| `start()` | Nest a busy hold; the first hold starts the favicon animation (PNG amber arc on a dark disc). No-op on SSR. |
| `stop(options?)` | Release one hold. When the last hold clears, restore the idle favicon. |
| `stop({ notify: true, title, body })` | After the last hold clears, show a **Notification** only if `Notification.permission === 'granted'`. Never calls `requestPermission`. |

`isActive` is true while any hold is open (`depth > 0`).

### Refcounting

Nested `start()` / `stop()` pairs are supported. The first `stop()` does **not** clear the
tab cue while another surface still holds it. Prefer `bindTabBusy(signal)` so each surface
owns one hold tied to its busy flag.

Page-browse loaders (`app-site-loading` on search / homepage / podcast lists) are **out of
scope** — they flash on every navigation. Wire action dialogs and long curator work instead.

### Firefox techniques (HARD)

1. **Link replace, not href mutate.** Changing `link.href` in place often does **not** refresh Firefox’s tab icon. Each paint and restore **removes** existing icon `<link>` elements and **appends a new** `<link rel="icon">`.
2. **PNG data URLs (canvas), not SVG.** SVG favicons are unreliable in Firefox for animated/busy cues. Busy frames are `data:image/png;base64,…` from a canvas draw.
3. **Clear all icon rels.** Match `link[rel~="icon"]` and `link[rel="shortcut icon"]` so stale shortcut/icon links cannot fight the busy (or restored) icon.

## Opt-in from another spinner

```ts
import { bindTabBusy } from '../bind-tab-busy';

readonly isSending = signal(false);

constructor() {
  bindTabBusy(this.isSending);
}
```

Or manually:

```ts
private readonly tabBusy = inject(TabBusyIndicatorService);

this.tabBusy.start();
this.tabBusy.stop();

this.tabBusy.stop({
  notify: true,
  title: 'Done',
  body: 'Short status for the background tab.'
});
```

Call `stop()` / clear the bound signal on destroy / dialog close so tear-down while still
“sending” releases the hold.

## Wired surfaces (#730)

Action / curator indeterminate busy (not browse `isLoading`):

| Surface | Busy signal |
|---------|-------------|
| Submit URL Sending (`SendPodcastComponent`) | `isSending` via local `holdingTabBusy` (same guard as `bindTabBusy`; finish notify on success) |
| Discovery submit (`DiscoverySubmitComponent`) | `isSending` |
| Discovery supervision detail | `isLoading \|\| busy \|\| polling \|\| applying` |
| Index dialog / backlog preview count | `isSending` / `isCounting` |
| Other `*Send` / save / move / attach / delete / rename dialogs | `isSending` |

## Notification permission (v1)

v1 **does not** prompt for Notification permission mid-submit (noisy; needs a settings surface). Finish notify is best-effort via `tryTabBusyFinishNotification`:

- Permission `granted` → show Notification on successful submit finish (Submit URL).
- `default` / `denied` / API missing → favicon clear only; no prompt.

A later PR can add an opt-in (e.g. profile / settings) that calls `Notification.requestPermission()` once; the service API already accepts `notify` without requiring that UX.

## Out of scope

- Determinate % progress in the favicon.
- Forcing OS toasts when permission is not granted.
- Browse/search/homepage `app-site-loading` tab cues.
