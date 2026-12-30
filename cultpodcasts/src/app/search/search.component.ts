import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { SeoService } from '../seo.service';
import { SearchApiComponent } from '../search-api/search-api.component';
import { SiteLoadingComponent } from '../site-loading/site-loading.component';
import { LoadErrorComponent } from '../load-recovery/load-error.component';

const queryParam: string = "query";

@Component({
  selector: 'app-search',
  templateUrl: './search.component.html',
  styleUrls: ['./search.component.sass'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LoadErrorComponent, SearchApiComponent, SiteLoadingComponent]
})
export class SearchComponent {
  private route = inject(ActivatedRoute);

  constructor(private seoService: SeoService) { }

  ngOnInit() {
    this.route.params.subscribe(params => {
      let presentableQuery: string = params[queryParam];
      if ((presentableQuery.startsWith("'") && presentableQuery.endsWith("'")) ||
        (presentableQuery.startsWith("\"") && presentableQuery.endsWith("\""))) {
        presentableQuery = presentableQuery.substring(1, presentableQuery.length - 1);
      }
      this.seoService.AddMetaTags({ title: `Search '${presentableQuery}'` });
    });
  }
}
