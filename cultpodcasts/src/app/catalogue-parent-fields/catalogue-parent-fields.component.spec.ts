import { provideZonelessChangeDetection, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ReplaySubject } from 'rxjs';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { CatalogueParentDto } from '../catalogue-parent.interface';
import { catalogueParentEditModel } from '../catalogue-parent-edit';
import { CatalogueParentEditor } from '../catalogue-parent-editor';
import { PODCAST_REGEXS_TAB_INDEX } from '../podcast-form.util';
import { RegexPresetsService } from '../regex-presets.service';
import { CatalogueParentFieldsComponent } from './catalogue-parent-fields.component';

describe('CatalogueParentFieldsComponent', () => {
  let roles: ReplaySubject<string[]>;

  beforeEach(() => {
    roles = new ReplaySubject<string[]>(1);
    roles.next(['Curator', 'Admin']);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: AuthServiceWrapper, useValue: { roles } }
      ]
    });
  });

  it('the include-title override moves to the regex tab', () => {
    const selected = signal(0);
    const editor = new CatalogueParentEditor(
      TestBed.inject(RegexPresetsService),
      () => 'Nightly',
      selected,
      () => undefined
    );
    const model = catalogueParentEditModel({
      id: 'show',
      name: 'Nightly',
      episodeIncludeTitleRegex: 'Intro',
      indexAllEpisodes: true
    } as CatalogueParentDto);
    const fixture: ComponentFixture<CatalogueParentFieldsComponent> = TestBed.createComponent(CatalogueParentFieldsComponent);
    fixture.componentRef.setInput('part', 'flags');
    fixture.componentRef.setInput('model', model);
    fixture.componentRef.setInput('editor', editor);
    fixture.detectChanges();

    const button = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find((item) => item.textContent?.includes('Overridden by Episode Include Title Regex'));
    expect(button).toBeTruthy();
    button!.click();

    expect(selected()).toBe(PODCAST_REGEXS_TAB_INDEX);
    expect(editor.highlightIncludeTitleRegex()).toBe(true);
  });

  describe('Index removed checkbox (RPP #1606)', () => {
    function renderFlags(overrides: Partial<CatalogueParentDto> = {}): {
      host: HTMLElement;
      model: ReturnType<typeof catalogueParentEditModel>;
      fixture: ReturnType<typeof TestBed.createComponent<CatalogueParentFieldsComponent>>;
    } {
      const model = catalogueParentEditModel({
        id: 'show',
        name: 'Nightly',
        removed: true,
        indexRemoved: true,
        ...overrides
      } as CatalogueParentDto);
      const fixture = TestBed.createComponent(CatalogueParentFieldsComponent);
      fixture.componentRef.setInput('part', 'flags');
      fixture.componentRef.setInput('model', model);
      fixture.detectChanges();
      return { host: fixture.nativeElement as HTMLElement, model, fixture };
    }

    function indexRemovedCheckbox(
      fixture: ReturnType<typeof TestBed.createComponent<CatalogueParentFieldsComponent>>
    ): { disabled: boolean } | null {
      const de = fixture.debugElement.query(By.css('mat-checkbox[name="indexRemoved"]'));
      return de ? (de.componentInstance as { disabled: boolean }) : null;
    }

    it('is shown enabled to an admin when the parent is Removed', () => {
      const { host, fixture } = renderFlags();

      expect(host.textContent).toContain('Index removed');
      expect(indexRemovedCheckbox(fixture)?.disabled).toBe(false);
    });

    it('stays visible but disabled when the parent is not Removed (Admin, no layout shift)', () => {
      const { host, fixture } = renderFlags({ removed: false, indexRemoved: false });

      expect(host.querySelector('.flags')).not.toBeNull();
      expect(host.textContent).toContain('Index removed');
      expect(indexRemovedCheckbox(fixture)?.disabled).toBe(true);
    });

    it('is hidden from a curator who is not an admin', () => {
      roles.next(['Curator']);

      const { host, fixture } = renderFlags();

      expect(host.querySelector('.flags')).not.toBeNull();
      expect(host.textContent).not.toContain('Index removed');
      expect(indexRemovedCheckbox(fixture)).toBeNull();
    });

    it('clears indexRemoved when Removed is unchecked', () => {
      const { model, fixture } = renderFlags();

      expect(model.indexRemoved).toBe(true);
      // Same path as template (ngModelChange)="onRemovedChange($event)".
      // Disabled-when-not-Removed is covered by the layout-stability fact above.
      fixture.componentInstance.onRemovedChange(false);

      expect(model.indexRemoved).toBe(false);
      expect(indexRemovedCheckbox(fixture)).not.toBeNull();
    });
  });
  describe('social fields (website#791)', () => {
    function renderSocial(overrides: Partial<CatalogueParentDto> = {}): {
      host: HTMLElement;
      model: ReturnType<typeof catalogueParentEditModel>;
      fixture: ComponentFixture<CatalogueParentFieldsComponent>;
    } {
      const model = catalogueParentEditModel({ id: 'outlet', name: 'The Star', ...overrides } as CatalogueParentDto);
      const fixture = TestBed.createComponent(CatalogueParentFieldsComponent);
      fixture.componentRef.setInput('part', 'social');
      fixture.componentRef.setInput('model', model);
      fixture.detectChanges();
      return { host: fixture.nativeElement as HTMLElement, model, fixture };
    }

    async function typeAndBlur(
      fixture: ComponentFixture<CatalogueParentFieldsComponent>,
      name: string,
      text: string
    ): Promise<HTMLInputElement> {
      const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
      input.value = text;
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new Event('blur'));
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      return input;
    }

    it('catalogue-parent form prefixes @ on blur for Twitter and Bluesky handles', async () => {
      const { model, fixture } = renderSocial();

      const twitter = await typeAndBlur(fixture, 'twitterHandle', 'sheffieldstar');
      const bluesky = await typeAndBlur(fixture, 'blueskyHandle', 'star.example.com');

      expect(model.twitterHandle).toBe('@sheffieldstar');
      expect(model.blueskyHandle).toBe('@star.example.com');
      expect(twitter.value).toBe('@sheffieldstar');
      expect(bluesky.value).toBe('@star.example.com');
    });

    it('catalogue-parent form shows an error on the Bluesky field for a bare no-dot name (with or without @) and none for a dotted handle', async () => {
      const { host, fixture } = renderSocial();
      const hint = () => host.querySelector('#bluesky-handle-error');

      await typeAndBlur(fixture, 'blueskyHandle', 'name');
      expect(hint()?.textContent).toContain('@name');
      expect(hint()?.getAttribute('role')).toBe('alert');

      await typeAndBlur(fixture, 'blueskyHandle', '@name');
      expect(hint()).not.toBeNull();

      await typeAndBlur(fixture, 'blueskyHandle', 'name.bsky.social');
      expect(hint()).toBeNull();
      expect(fixture.componentInstance.model().blueskyHandle).toBe('@name.bsky.social');

      await typeAndBlur(fixture, 'blueskyHandle', 'my.domain.com');
      expect(hint()).toBeNull();
    });

    it('catalogue-parent form leaves a valid @name unchanged on blur', async () => {
      const { model, fixture } = renderSocial();

      await typeAndBlur(fixture, 'twitterHandle', '@sheffieldstar');

      expect(model.twitterHandle).toBe('@sheffieldstar');
    });

    it('catalogue-parent form prefixes # on hash tags', async () => {
      const { model, fixture } = renderSocial();

      const input = await typeAndBlur(fixture, 'hashTag', 'sheffield news');

      expect(model.hashTag).toBe('#sheffield #news');
      expect(input.value).toBe('#sheffield #news');
    });

    it('catalogue-parent form shows an error for an invalid Twitter handle', async () => {
      const { host, fixture } = renderSocial();

      await typeAndBlur(fixture, 'twitterHandle', 'not-valid');

      expect(host.textContent).toContain('@not-valid is not a valid Twitter handle');
      expect(host.querySelector('#twitter-handle-error')?.getAttribute('role')).toBe('alert');
    });
  });
});
