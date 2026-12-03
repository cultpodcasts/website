import { isPlatformServer } from "@angular/common";
import { DestroyRef, inject, PendingTasks, PLATFORM_ID, signal, Signal } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { ActivatedRoute } from "@angular/router";
import { CatalogueHub } from "./catalogue-hub";
import { EpisodeService } from "./episode.service";
import { IPageDetails } from "./page-details.interface";
import { SeoService } from "./seo.service";

/**
 * Route slug + SEO for a /news/{name}, /news/{outlet}/{show} or /tv/{name} hub.
 * Server: title, description and og/twitter image from Api `/pagedetails/{hub}/{name}` (or
 * `/pagedetails/news/{outlet}/{show}` for a nested show hub, RPP #1652), the way podcast and episode pages use
 * page details; on any failure (e.g. 400 for an empty hub or a show the outlet does not have) the title is the
 * name (the show's name for a show hub).
 * Browser: the title only, as before (crawlers read the server render).
 * `slug` is the route's `:slug` (the outlet / TV show); `show` the route's `:show`, empty unless nested.
 * Call from an injection context; `start()` from ngOnInit.
 */
export function connectCatalogueHubSeo(hub: CatalogueHub): { slug: Signal<string>; show: Signal<string>; start(): void } {
  const route = inject(ActivatedRoute);
  const destroyRef = inject(DestroyRef);
  const seo = inject(SeoService);
  const episodes = inject(EpisodeService);
  const pendingTasks = inject(PendingTasks);
  const isServer = isPlatformServer(inject(PLATFORM_ID));
  const slug = signal("");
  const show = signal("");

  function start(): void {
    route.params.pipe(takeUntilDestroyed(destroyRef)).subscribe(params => {
      const name: string = params["slug"] ?? "";
      slug.set(name);
      const showName: string = params["show"] ?? "";
      show.set(showName);
      const fallback: IPageDetails = { title: showName || name };
      if (!isServer || !name) {
        seo.AddMetaTags(fallback);
        return;
      }
      // Zoneless SSR: PendingTasks blocks stability until hub OG meta is written.
      pendingTasks.run(async () => {
        let details: IPageDetails | undefined;
        try {
          details = await episodes.getHubPageDetailsViaApi(hub, name, showName || undefined);
        } catch (error) {
          console.error(JSON.stringify(error));
        }
        seo.AddMetaTags(details?.title ? details : fallback);
      });
    });
  }

  return { slug: slug.asReadonly(), show: show.asReadonly(), start };
}
