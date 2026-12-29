import { Routes } from '@angular/router';
import { PodcastComponent } from './podcast/podcast.component';
import { ContentComponent } from './content/content.component';
import { ContentNotFoundComponent } from './content/content-not-found.component';
import { PrivacyPolicyComponent } from './privacy-policy/privacy-policy.component';
import { TermsAndConditionsComponent } from './terms-and-conditions/terms-and-conditions.component';
import { LegalNoticesComponent } from './legal-notices/legal-notices.component';
import { DiscoveryComponent } from './discovery/discovery.component';
import { hasRoleGuard } from './has-role.guard';
import { isUserGuard } from './is-user.guard';
import { UnauthorisedComponent } from './unauthorised/unauthorised.component';
import { SearchComponent } from './search/search.component';
import { SubjectComponent } from './subject/subject.component';
import { EpisodesComponent } from './episodes/episodes.component';
import { OutgoingEpisodesComponent } from './outgoing-episodes/outgoing-episodes.component';
import { SplitOffsAwaitingApprovalComponent } from './split-offs-awaiting-approval/split-offs-awaiting-approval.component';
import { HomeComponent } from './home/home.component';
import { BookmarksComponent } from './bookmarks/bookmarks.component';
import { FilmPageComponent } from './film-page/film-page.component';
import { TvShowComponent } from './tv-show/tv-show.component';
import { TvShowEpisodeComponent } from './tv-show-episode/tv-show-episode.component';
import { NewsHubComponent } from './news-hub/news-hub.component';
import { NewsReportComponent } from './news-report/news-report.component';
import { redirectMovedKind } from './redirect-moved-kind.guard';
import { redirectFilmByName } from './film-by-name.guard';
import { newsDeskItemMatcher, newsShowHubMatcher } from './news-routes';
import { unsavedChangesGuard } from './x-post-order/x-post-order.guard';

export const routes: Routes = [
  { path: '', component: HomeComponent, title: "Cult Podcasts" },
  { path: 'search/:query', component: SearchComponent },
  { path: 'podcast/:podcastName', component: PodcastComponent, canActivate: [redirectMovedKind] },
  { path: 'podcast/:podcastName/:query', component: PodcastComponent, canActivate: [redirectMovedKind] },
  // A trailing slash on `/film/{name}/` can arrive here as an empty `query`, so the guard covers both shapes.
  { path: 'film/:slug/:query', component: FilmPageComponent, canActivate: [redirectFilmByName] },
  { path: 'film/:slug', component: FilmPageComponent, canActivate: [redirectFilmByName] },
  { path: 'tv/:slug/:query', component: TvShowEpisodeComponent },
  { path: 'tv/:slug', component: TvShowComponent },
  // Nested news routes (RPP #1652). `slug` is always the outlet (organisation). The two 2-segment shapes are
  // told apart by the second segment: an item id is a desk report, anything else is a show hub (news-routes.ts).
  { matcher: newsDeskItemMatcher, component: NewsReportComponent },
  { matcher: newsShowHubMatcher, component: NewsHubComponent },
  { path: 'news/:slug/:show/:query', component: NewsReportComponent },
  { path: 'news/:slug', component: NewsHubComponent },
  { path: 'subject/:subjectName', component: SubjectComponent },
  { path: 'subject/:subjectName/:query', component: SubjectComponent },
  {
    path: 'content',
    component: ContentComponent,
    children: [
      { path: 'privacy-policy', component: PrivacyPolicyComponent },
      { path: 'terms-and-conditions', component: TermsAndConditionsComponent },
      { path: 'legal-notices', component: LegalNoticesComponent },
      { path: '**', component: ContentNotFoundComponent },
    ],
  },
  { path: 'discovery', component: DiscoveryComponent, canActivate: [hasRoleGuard], data: { roles: ["Curator", "SupervisedCurator"] }, title: "Discovery" },
  { path: 'discovery-review', loadComponent: () => import('./discovery-supervision/discovery-submissions-list.component').then(m => m.DiscoverySubmissionsListComponent), canActivate: [hasRoleGuard], data: { roles: ["Supervisor", "Admin"], mode: 'review' }, title: "Discovery Review" },
  { path: 'discovery-review/:id', loadComponent: () => import('./discovery-supervision/discovery-submission-detail.component').then(m => m.DiscoverySubmissionDetailComponent), canActivate: [hasRoleGuard], data: { roles: ["Supervisor", "Admin"] }, title: "Review Discovery Submission" },
  { path: 'discovery-submissions', loadComponent: () => import('./discovery-supervision/discovery-submissions-list.component').then(m => m.DiscoverySubmissionsListComponent), canActivate: [hasRoleGuard], data: { roles: ["SupervisedCurator", "Supervisor", "Admin"], mode: 'mine' }, title: "My Discovery Submissions" },
  { path: 'discovery-submissions/:id', loadComponent: () => import('./discovery-supervision/discovery-submission-detail.component').then(m => m.DiscoverySubmissionDetailComponent), canActivate: [hasRoleGuard], data: { roles: ["SupervisedCurator", "Supervisor", "Admin"] }, title: "Discovery Submission" },
  { path: 'pending', loadComponent: () => import('./pending-submissions/pending-submissions.component').then(m => m.PendingSubmissionsComponent), canActivate: [hasRoleGuard], data: { roles: ["Curator", "SupervisedCurator", "Submitter", "Supervisor", "Admin"] }, title: "Pending submissions" },
  { path: 'elimination-terms', loadComponent: () => import('./elimination-terms/elimination-terms.component').then(m => m.EliminationTermsComponent), canActivate: [hasRoleGuard], data: { roles: ["Admin"] }, title: "Elimination terms" },
  { path: 'x-post-order', loadComponent: () => import('./x-post-order/x-post-order.component').then(m => m.XPostOrderComponent), canActivate: [hasRoleGuard], canDeactivate: [unsavedChangesGuard], data: { roles: ["Admin"] }, title: "X posting order" },
  { path: 'episodes/:episodeIds', component: EpisodesComponent, canActivate: [hasRoleGuard], data: { roles: ["Curator"] }, title: "Review Episodes" },
  { path: 'outgoingEpisodes', component: OutgoingEpisodesComponent, canActivate: [hasRoleGuard], data: { roles: ["Curator"] }, title: "Outgoing Episodes" },
  { path: 'split-offs', component: SplitOffsAwaitingApprovalComponent, canActivate: [hasRoleGuard], data: { roles: ["Curator"] }, title: "Split-offs awaiting approval" },
  { path: 'unauthorised', component: UnauthorisedComponent, title: "Unauthorised" },
  { path: 'bookmarks', component: BookmarksComponent, canActivate: [isUserGuard], title: 'My Bookmarks' }
];
