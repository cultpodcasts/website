import {
  LanguageDisplayNamesFactory,
  SUPPLEMENTARY_LANGUAGE_NAMES,
  createLanguageLabeler,
  languageLabel
} from "./languages";

/**
 * Simulates a runtime with trimmed ICU data (as in Chromium / workerd): only
 * the listed locales have their own data; any other locale silently answers in
 * English, and codes missing from `known` come back as the code itself.
 */
function trimmedIcu(localesWithData: string[], known: Record<string, Record<string, string>>): LanguageDisplayNamesFactory {
  return locale => {
    const effective = localesWithData.includes(locale) ? locale : "en-US";
    const table = known[effective.split("-")[0]] ?? {};
    return {
      of: (code: string) => table[code] ?? code,
      resolvedOptions: () => ({ locale: effective })
    } as unknown as Intl.DisplayNames;
  };
}

const fakeRuntime = trimmedIcu(["en", "es", "xa"], {
  en: { xa: "Alphaish", xb: "Betaish", xc: "Gammaish" },
  es: { xa: "alfaés", xb: "betaés" },
  xa: { xa: "alphaland" }
});

describe("languages", () => {
  it("uses the runtime's names when it has data for both languages", () => {
    // Arrange
    const label = createLanguageLabeler(fakeRuntime, {});

    // Act
    const forEnglishViewer = label("xa", "en");
    const forSpanishViewer = label("xa", "es");

    // Assert
    expect(forEnglishViewer).toBe("Alphaish (Alphaland)");
    expect(forSpanishViewer).toBe("Alfaés (Alphaland)");
  });

  it("drops the native name when the runtime only falls back to English for it", () => {
    // Arrange
    const label = createLanguageLabeler(fakeRuntime, {});

    // Act
    const forSpanishViewer = label("xb", "es");

    // Assert
    expect(forSpanishViewer).toBe("Betaés");
  });

  it("fills a missing native name from the supplementary names", () => {
    // Arrange
    const label = createLanguageLabeler(fakeRuntime, { xb: { native: "Betalingo" } });

    // Act
    const forEnglishViewer = label("xb", "en");

    // Assert
    expect(forEnglishViewer).toBe("Betaish (Betalingo)");
  });

  it("names a language the runtime does not know from the supplementary names", () => {
    // Arrange
    const label = createLanguageLabeler(fakeRuntime, { xd: { english: "Deltaish", native: "Deltalingo" } });

    // Act
    const forSpanishViewer = label("xd", "es");

    // Assert
    expect(forSpanishViewer).toBe("Deltaish (Deltalingo)");
  });

  it("falls back to the raw code when neither the runtime nor the supplement can name it", () => {
    // Arrange
    const label = createLanguageLabeler(fakeRuntime, {});

    // Act
    const unknown = label("xz", "en");

    // Assert
    expect(unknown).toBe("xz");
  });

  it("returns the raw code when Intl is unavailable", () => {
    // Arrange
    const label = createLanguageLabeler(() => null, {});

    // Act
    const result = label("xa", "en");

    // Assert
    expect(result).toBe("xa");
  });

  it("asks the runtime once per locale and language", () => {
    // Arrange
    let created = 0;
    const counting: LanguageDisplayNamesFactory = locale => {
      created++;
      return fakeRuntime(locale);
    };
    const label = createLanguageLabeler(counting, {});

    // Act
    label("xa", "en");
    label("xa", "en");
    label("xa-YY", "en");

    // Assert
    expect(created).toBe(2);
  });

  it("gives the same labels from the supplementary names as a runtime with full language data", () => {
    // Arrange
    // Codes the full runtime has no own-locale data for are covered by their own spec below.
    const supplementedCodes = Object.keys(SUPPLEMENTARY_LANGUAGE_NAMES).filter(code =>
      new Intl.DisplayNames([code], { type: "language" }).resolvedOptions().locale.split("-")[0] === code);
    // Guard against the filter failing open: the CLDR-sourced codes must still be compared.
    expect(supplementedCodes).toEqual(expect.arrayContaining(["ki", "ti", "is", "mk", "nn", "si", "sq", "yi"]));
    const trimmedRealIntl: LanguageDisplayNamesFactory = locale => {
      const lacksLocaleData = supplementedCodes.includes(locale);
      const real = new Intl.DisplayNames([lacksLocaleData ? "en-US" : locale], { type: "language" });
      return {
        of: (code: string) => SUPPLEMENTARY_LANGUAGE_NAMES[code]?.english ? code : real.of(code),
        resolvedOptions: () => real.resolvedOptions()
      } as unknown as Intl.DisplayNames;
    };
    const trimmedLabel = createLanguageLabeler(trimmedRealIntl);

    // Act
    const trimmed = supplementedCodes.flatMap(code => [trimmedLabel(code, "en"), trimmedLabel(code, "es")]);
    const full = supplementedCodes.flatMap(code => [languageLabel(code, "en"), languageLabel(code, "es")]);

    // Assert
    expect(trimmed).toEqual(full);
  });

  it("shows the native name for languages with no own-locale CLDR data", () => {
    // Arrange
    const cases: [string, string][] = [
      ["ss", "Swati (siSwati)"],
      ["ts", "Tsonga (Xitsonga)"]
    ];

    const label = createLanguageLabeler(
      trimmedIcu(["en"], { en: { ss: "Swati", ts: "Tsonga" } }),
      SUPPLEMENTARY_LANGUAGE_NAMES
    );

    // Act
    const labels = cases.map(([code]) => label(code, "en"));

    // Assert
    expect(labels).toEqual(cases.map(([, expected]) => expected));
  });
  it("a trimmed-ICU runtime labels ss with the English name (Swati)", () => {
    // Arrange: the runtime's English data has no name for ss, so it answers with the bare code
    const label = createLanguageLabeler(trimmedIcu(["en"], { en: {} }), SUPPLEMENTARY_LANGUAGE_NAMES);

    // Act
    const result = label("ss", "en");

    // Assert
    expect(result).toBe("Swati (siSwati)");
  });

  it("a trimmed-ICU runtime labels ts with the English name (Tsonga)", () => {
    // Arrange
    const label = createLanguageLabeler(trimmedIcu(["en"], { en: {} }), SUPPLEMENTARY_LANGUAGE_NAMES);

    // Act
    const result = label("ts", "en");

    // Assert
    expect(result).toBe("Tsonga (Xitsonga)");
  });

  it("keeps the full-ICU label for ss and ts unchanged", () => {
    // Arrange / Act
    const labels = [languageLabel("ss", "en"), languageLabel("ts", "en")];

    // Assert
    expect(labels).toEqual(["Swati (siSwati)", "Tsonga (Xitsonga)"]);
  });

  it("keeps the label of an entry that already has an English name (ki) unchanged", () => {
    // Arrange
    const label = createLanguageLabeler(trimmedIcu(["en"], { en: {} }), SUPPLEMENTARY_LANGUAGE_NAMES);

    // Act
    const result = label("ki", "en");

    // Assert
    expect(result).toBe("Kikuyu (Gikuyu)");
  });
});
