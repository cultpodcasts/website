# Streaming icon sources

Prefer **official storefront SVG**. Raster PNG is a last resort when the live
app icon is a photographic / 3D mark with no usable colourful SVG (Disney+
aurora, D+ glossy D, video-host favicon, ITVX apple-touch).

Do not hotlink CDNs at runtime (SSR + CORS). Check files into `icon-sources/`,
then `npm run generate:svg-icons`. Do not hand-edit `svg-icon-literals.ts`.

`npm run test:all` runs `generate:svg-icons --check` first so a stale
`svg-icon-literals.ts` fails CI and pre-push.

```mermaid
flowchart LR
  sources["icon-sources and src/assets"] --> generate["npm run generate:svg-icons"]
  generate --> literals["src/app/svg-icon-literals.ts"]
  literals --> check["npm run assert:svg-icons"]
  check --> tests["ng test and Playwright"]
```

## Official SVG tiles

| File | Source |
| --- | --- |
| `channel4-favicon.svg` | `https://www.channel4.com/favicon.svg` (class-based fill inlined) |
| `vimeo-iris.svg` | Vimeo `iris_icon_v_64.svg` on the live apple-touch charcoal |
| `play-suisse-icon.svg` | Play Suisse `ps-icon-with-srg.svg` chevron + plus on the live red tile |
| `hbo-max-logo.svg` | HBO Max brand portal 1-color stacked logo (`HBO_Max_Vert_W_RGB.svg`) |
| `abc-iview-logo.svg` | `ABCIviewLogo` masthead SVG on `https://iview.abc.net.au/`, as served. `abcIviewIcon()` lays the lissajous (paths 7–8) over the `iview` wordmark (paths 0–6) in white on the `#2FB7B6` teal of the live apple-touch icon (`/images/touchicon.png`), using the named `ABC_IVIEW_LAYOUT` transforms |
| `cbc-gem-logo.svg` | Header logo SVG (`<a aria-label="Home">`, viewBox `0 0 292 72`) on `https://gem.cbc.ca/`, as served. `cbcGemIcon()` draws the gem (path 0) in white, centred at 58.8% of the tile, on the `#E60505` red of the live app icon (`/android-chrome-512x512.png`), using `CBC_GEM_LAYOUT` |
| `abc-iview-logo.svg` (again) | `abcListenIcon()` draws the ABC symbol only (paths 7–8), white on a near-black tile, for ABC listen (`ABC_LISTEN_LAYOUT`) |
| `kanopy-wordmark-white.svg` | Official Kanopy white wordmark, as downloaded. `kanopyIcon()` draws only the K (path 0) in white, 15.5 px tall, on a black tile (`KANOPY_LAYOUT`): the whole wordmark is unreadable at tile size |

Sources whose viewBox is already `0 0 24 24` (HBO Max) are clipped in a `<g>`;
other viewBoxes keep a nested `<svg>` so slice mapping stays correct.

Refresh Channel 4 / Vimeo / Play Suisse / ABC iview / CBC Gem by re-downloading the
storefront SVG, keeping geometry, then regenerating. ABC iview: copy the
`<svg data-component="ABCIviewLogo">` element from the iview home page; if its
path order or bounds change, update `ABC_IVIEW_LAYOUT` (its comment gives the
formula). Do not go back to a `<text>` wordmark on black, which rendered as
unreadable "iview" text. CBC Gem: copy the `viewBox="0 0 292 72"` header `<svg>`
from the Gem home page; if the gem path's bounds change, update `CBC_GEM_LAYOUT`.
Do not go back to the placeholder `GEM` `<text>` tile.

## Official PNG (no colourful SVG)

| File | Source |
| --- | --- |
| `disney-plus-app-icon.png` | Live bamgrid / apple-touch, resized to 96×96 |
| `dplus-app-icon.png` | Live apple-touch, resized to 96×96 |
| `bc-app-icon.png` | Official 128 favicon, resized to 96×96 (filename omits the host) |
| `itvx-app-icon.png` | Live App Store / apple-touch tile, 96×96 |
| `tubi-app-icon.png` | Live apple-touch app icon, resized to 96×96 |

Disney+ `mask-icon` SVG is a monochrome aurora outline — do not use it for the
episode-link tile. Max publishes no favicon.svg; the episode tile uses the
brand-portal 1-color SVG instead (primary iridescent logos are pixel-based per
their guidelines).


## Official identity-service tiles (IMDb, TMDB, TheTVDB)

These are not streaming services. They use the same 24x24 rounded episode-link tile so the
buttons can sit at the end of the provider row.

| File | Source |
| --- | --- |
| `imdb-logo-2016.svg` | Official IMDb 2016 wordmark (yellow `#f6c700` badge with black letters). Geometry inlined (no `xlink:href`) so the tile can embed it. Letterboxed on the same yellow. |
| `tmdb-blue-square-full.svg` | Official TMDB "Primary full (blue)" SVG from [Logos & Attribution](https://www.themoviedb.org/about/logos-attribution) (`blue_square_2`). Letterboxed on official primary dark blue `#0d253f`. |
| `tvdb-attribution-logo1.png` | Listed TheTVDB brand logo (`https://www.thetvdb.com/images/attribution/logo1.png`, shown on `#1b2626` on [API Information / Brand Logos](https://www.thetvdb.com/api-information)). Letterboxed, otherwise unmodified, on that official dark swatch. The apple-touch icon is not a listed brand logo and is not used. |
## Simple Icons paths

`paths.json` holds SVG path `d` attributes from [Simple Icons](https://simple-icons.org)
for marks that are already official vector glyphs (Netflix N, Paramount+
mountain). Only keep SI paths that `boxedIcon(...)` still references.

**Max / HBO Max:** do **not** re-add Simple Icons `max`. That glyph is a black
self-boxed rounded square — it disappears on dark episode-link chrome. Product
mark is the official 1-color stacked logo SVG from the brand portal.

## Hand-drawn SVG (matches live apple-touch geometry)

Prime Video (blue + `prime` / `video` + smile), TVNZ+ gradient plus, Play RTS
(`RTS` on `#AF001E`), and Fawesome triangles live in
`generate-svg-icon-literals.mjs`.

Tiles with a white mark on black or near-black get a thin light ring so they stay visible on the dark page (`RINGED_TILES` in `../generate-svg-icon-literals.mjs`, website#929). Add a new dark tile to that set.
