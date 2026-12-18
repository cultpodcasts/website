import { provideZonelessChangeDetection, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormArray } from '@angular/forms';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { of } from 'rxjs';
import { AuthServiceWrapper } from './auth-service-wrapper.class';
import { CatalogueParentEditModel, catalogueParentEditModel, newsOrganisationEditModel } from './catalogue-parent-edit';
import { CatalogueParentEditor } from './catalogue-parent-editor';
import { NewsOrganisationEditFormComponent } from './edit-news-organisation-dialog/news-organisation-edit-form.component';
import { TvShowEditFormComponent } from './edit-tv-show-dialog/tv-show-edit-form.component';
import { TrailerEditGroup } from './playable-edit-form.util';
import { ensureAtPrefix, ensureHashPrefix } from './podcast-form.util';
import { RegexPresetsService } from './regex-presets.service';

function editor(): CatalogueParentEditor {
  return new CatalogueParentEditor(new RegexPresetsService(), () => 'Desk', signal(0), (_model: CatalogueParentEditModel) => undefined);
}

const providers = [
  provideZonelessChangeDetection(),
  { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
  { provide: AuthServiceWrapper, useValue: { roles: of([]) } }
];

function metaTabClass(fixture: ComponentFixture<unknown>): string {
  const tab = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('[role="tab"]'))
    .find((t) => (t.textContent ?? '').trim() === 'Meta');
  expect(tab).toBeTruthy();
  return tab!.className;
}

describe('catalogue parent edit forms: Meta tab highlight', () => {
  describe('NewsOrganisationEditFormComponent', () => {
    async function render(highlightDefaultLanguage: boolean): Promise<ComponentFixture<NewsOrganisationEditFormComponent>> {
      TestBed.resetTestingModule();
      await TestBed.configureTestingModule({
        imports: [NewsOrganisationEditFormComponent],
        providers
      }).compileComponents();
      const fixture = TestBed.createComponent(NewsOrganisationEditFormComponent);
      fixture.componentRef.setInput('model', newsOrganisationEditModel({ id: 'n', name: 'Desk' } as never));
      fixture.componentRef.setInput('editor', editor());
      fixture.componentRef.setInput('label', 'News Outlet');
      fixture.componentRef.setInput('highlightDefaultLanguage', highlightDefaultLanguage);
      fixture.detectChanges();
      return fixture;
    }

    it('puts subjects-tab-highlight on the Meta tab when highlightDefaultLanguage is true', async () => {
      expect(metaTabClass(await render(true))).toContain('subjects-tab-highlight');
    });

    it('leaves the Meta tab unhighlighted by default', async () => {
      expect(metaTabClass(await render(false))).not.toContain('subjects-tab-highlight');
    });
  });

  describe('TvShowEditFormComponent', () => {
    async function render(highlightDefaultLanguage: boolean): Promise<ComponentFixture<TvShowEditFormComponent>> {
      TestBed.resetTestingModule();
      await TestBed.configureTestingModule({
        imports: [TvShowEditFormComponent],
        providers
      }).compileComponents();
      const fixture = TestBed.createComponent(TvShowEditFormComponent);
      fixture.componentRef.setInput('model', catalogueParentEditModel({ id: 't', name: 'Nightly' } as never));
      fixture.componentRef.setInput('editor', editor());
      fixture.componentRef.setInput('label', 'TV Show');
      fixture.componentRef.setInput('trailers', new FormArray<TrailerEditGroup>([]));
      fixture.componentRef.setInput('highlightDefaultLanguage', highlightDefaultLanguage);
      fixture.detectChanges();
      return fixture;
    }

    it('puts subjects-tab-highlight on the Meta tab when highlightDefaultLanguage is true', async () => {
      expect(metaTabClass(await render(true))).toContain('subjects-tab-highlight');
    });

    it('leaves the Meta tab unhighlighted by default', async () => {
      expect(metaTabClass(await render(false))).not.toContain('subjects-tab-highlight');
    });
  });
});

describe('catalogue parent social normalisation parity (website#791)', () => {
  async function renderNews(): Promise<ComponentFixture<unknown>> {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({ imports: [NewsOrganisationEditFormComponent], providers }).compileComponents();
    const fixture = TestBed.createComponent(NewsOrganisationEditFormComponent);
    fixture.componentRef.setInput('model', newsOrganisationEditModel({ id: 'n', name: 'Desk' } as never));
    fixture.componentRef.setInput('editor', editor());
    fixture.componentRef.setInput('label', 'News Outlet');
    fixture.detectChanges();
    return fixture;
  }

  async function renderTv(): Promise<ComponentFixture<unknown>> {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({ imports: [TvShowEditFormComponent], providers }).compileComponents();
    const fixture = TestBed.createComponent(TvShowEditFormComponent);
    fixture.componentRef.setInput('model', catalogueParentEditModel({ id: 't', name: 'Nightly' } as never));
    fixture.componentRef.setInput('editor', editor());
    fixture.componentRef.setInput('label', 'TV Show');
    fixture.componentRef.setInput('trailers', new FormArray<TrailerEditGroup>([]));
    fixture.detectChanges();
    return fixture;
  }

  async function blurSocial(fixture: ComponentFixture<unknown>, name: string, text: string): Promise<string> {
    const host = fixture.nativeElement as HTMLElement;
    const tab = Array.from(host.querySelectorAll<HTMLElement>('[role="tab"]')).find((t) => (t.textContent ?? '').trim() === 'Social');
    tab!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const input = host.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    await fixture.whenStable();
    return input.value;
  }

  for (const [kind, render] of [['news organisation', renderNews], ['TV show', renderTv]] as const) {
    it(`TV show and news organisation dialogs share the same social normalisation as the podcast dialog (${kind})`, async () => {
      const twitter = await blurSocial(await render(), 'twitterHandle', 'sheffieldstar other');
      const hash = await blurSocial(await render(), 'hashTag', 'sheffield');

      expect(twitter).toBe(ensureAtPrefix('sheffieldstar other'));
      expect(twitter).toBe('@sheffieldstar @other');
      expect(hash).toBe(ensureHashPrefix('sheffield'));
    });
  }
});
