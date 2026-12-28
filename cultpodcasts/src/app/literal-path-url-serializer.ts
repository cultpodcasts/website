import { DefaultUrlSerializer, UrlTree } from "@angular/router";
import { routerSafePath } from "./attached-episode-redirect";

/**
 * #910: the site has no auxiliary outlets and no matrix parameters, so `(` `)` `;` in a path are part of a name.
 * Old links (a KV rename to a name holding brackets, a review page's `path`) carry them bare. The query string and
 * fragment are left as they are.
 */
export class LiteralPathUrlSerializer extends DefaultUrlSerializer {
  override parse(url: string): UrlTree {
    const end = url.search(/[?#]/);
    return super.parse(end < 0 ? routerSafePath(url) : routerSafePath(url.slice(0, end)) + url.slice(end));
  }
}
