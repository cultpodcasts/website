# Tab busy favicon indicator

When the UI shows an **indeterminate** progress state (spinner / progress bar), also signal it on the browser tab so a background tab still shows work in flight ([website#730](https://github.com/cultpodcasts/website/issues/730)).

**Firefox is a required target** (Jon’s main browser). Chromium-only favicon tricks are not enough.

## Service

`TabBusyIndicatorService` (`src/app/tab-busy-indicator.service.ts`, `providedIn: 'root'`):

| Method | Behaviour |
|--------|-----------|
| `start()` | Animate the tab favicon (PNG amber arc on a dark disc). Idempotent while already active. No-op on SSR. |
| `stop(options?)` | Restore the idle favicon. Idempotent while inactive. |
| `stop({ notify: true, title, body })` | After clearing the favicon, show a **Notification** only if `Notification.permission === 'granted'`. Never calls `requestPermission`. |

`isActive` is true while the animation is running.

### Single-consumer only (v1)

**v1 has no refcount.** Nested `start()` while already active is an intentional no-op; any `stop()` clears the global busy cue even if another surface still thinks it is busy. Today only the Submit URL Sending dialog opts in — that is fine. **Do not** wire additional spinners into this service until a follow-up adds refcounting (or a generation token). Opting in from two surfaces would make the first `stop()` wipe the tab cue while the other is still working.

### Firefox techniques (HARD)

1. **Link replace, not href mutate.** Changing `link.href` in place often does **not** refresh Firefox’s tab icon. Each paint and restore **removes** existing icon `<link>` elements and **appends a new** `<link rel="icon">`.
2. **PNG data URLs (canvas), not SVG.** SVG favicons are unreliable in Firefox for animated/busy cues. Busy frames are `data:image/png;base64,…` from a canvas draw.
3. **Clear all icon rels.** Match `link[rel~="icon"]` and `link[rel="shortcut icon"]` so stale shortcut/icon links cannot fight the busy (or restored) icon.

## Opt-in from another spinner

```ts
private readonly tabBusy = inject(TabBusyIndicatorService);

// when the in-page spinner / busy flag becomes true:
this.tabBusy.start();

// when busy ends (success, error, cancel, or dialog close):
this.tabBusy.stop();

// optional finish cue (only if the user already granted Notification permission):
this.tabBusy.stop({
  notify: true,
  title: 'Done',
  body: 'Short status for the background tab.'
});
```

Call `stop()` from destroy / dialog close as well, so a tear-down while still “sending” clears the favicon.

## Primary wiring

**Submit URL Sending dialog** (`SendPodcastComponent`):

- `beginBusy()` → `tabBusy.start()` (same moment as `isSending` / `mat-spinner`).
- Error, gate cancel, and `markSubmitError` → `endBusy()` → `tabBusy.stop()` (no notify).
- Successful submit → `endBusy({ title, body })` → `stop({ notify: true, … })`, then `close()`.
- `close()` / `ngOnDestroy` → `tabBusy.stop()` so success-or-dismiss always clears the cue.

## Notification permission (v1)

v1 **does not** prompt for Notification permission mid-submit (noisy; needs a settings surface). Finish notify is best-effort via `tryTabBusyFinishNotification`:

- Permission `granted` → show Notification on successful submit finish.
- `default` / `denied` / API missing → favicon clear only; no prompt.

A later PR can add an opt-in (e.g. profile / settings) that calls `Notification.requestPermission()` once; the service API already accepts `notify` without requiring that UX.

## Out of scope

- Determinate % progress in the favicon.
- Forcing OS toasts when permission is not granted.
- Multi-consumer refcounting (nested start/stop across surfaces) — see “Single-consumer only (v1)”.
