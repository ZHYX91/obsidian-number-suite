import { outlineHeadingFormat, type NumberSuiteSettings } from "../config/settings";

type SettingsImpact = "appearance" | "chrome" | "editor" | "reading" | "tooltip" | "outline" | "map" | "currentNote";

const headingViews = ["editor", "reading", "outline", "map"] as const;
const headingAndNoteViews = [...headingViews, "currentNote"] as const;
const captionViews = ["editor", "reading", "tooltip"] as const;
const numberedCaptionViews = [...captionViews, "outline"] as const;

const settingImpacts: Readonly<Record<keyof NumberSuiteSettings, readonly SettingsImpact[]>> = {
  language: [...headingAndNoteViews, "chrome", "tooltip"],
  showVirtualNumbers: headingAndNoteViews,
  concealStoredNumbers: headingAndNoteViews,
  storedHeadingNumberStyleScope: headingViews,
  concealScope: headingViews,
  showCaptionNumbers: numberedCaptionViews,
  captionCountScope: numberedCaptionViews,
  captionSectionLevel: numberedCaptionViews,
  centerFigureCaptions: captionViews,
  centerTableCaptions: captionViews,
  centerEquationCaptions: captionViews,
  centerCodeCaptions: captionViews,
  figureCaptionPlacement: captionViews,
  tableCaptionPlacement: captionViews,
  equationCaptionPlacement: captionViews,
  codeCaptionPlacement: captionViews,
  showImageCaptionTooltips: captionViews,
  showCrossReferences: ["editor", "reading", "tooltip"],
  enhanceNativeWikiHeadingLinks: ["editor", "reading", "tooltip"],
  enhanceNativeOutline: ["outline"],
  showOutlineLevels: ["outline"],
  showOutlineNumbers: ["outline"],
  showOutlineExtendedHeadings: ["outline"],
  showOutlineCaptions: ["outline"],
  showNoteNumbers: ["editor", "reading", "tooltip"],
  noteDisplayMode: ["editor"],
  selectedSchemeId: headingAndNoteViews,
  customSchemes: headingAndNoteViews,
  disabledBuiltInSchemeIds: headingAndNoteViews,
  cleanupHistory: headingViews,
  missingLevelStrategy: [...headingViews, "tooltip"],
  writeMarkers: [],
  cleanupScope: [],
  removeMultiplePrefixes: [],
  normalizeManualOnRenumber: [],
  revealOnActiveLine: ["editor"],
  enableLivePreview: ["editor", "tooltip"],
  enableReadingView: ["reading", "tooltip"],
  enableSourceMode: ["editor", "tooltip"],
  allowHeadingLevelDragReparenting: ["map"],
  bodyHeadingNumberFormat: ["editor", "reading"],
  // The effective format below covers both an explicit choice and inheriting the body choice.
  outlineHeadingNumberFormat: [],
  referenceHeadingNumberFormat: ["editor", "reading"],
  virtualOpacity: ["appearance"],
  virtualGapEm: ["appearance"],
  excludedFolders: [],
  batchBackupLimitMb: [],
};

export function settingsImpact(
  previous: NumberSuiteSettings,
  next: NumberSuiteSettings,
): ReadonlySet<SettingsImpact> {
  const impacts = new Set<SettingsImpact>();
  for (const field of Object.keys(settingImpacts) as Array<keyof NumberSuiteSettings>) {
    const before = previous[field];
    const after = next[field];
    if (before === after || (Array.isArray(before) && JSON.stringify(before) === JSON.stringify(after))) continue;
    for (const impact of settingImpacts[field]) impacts.add(impact);
  }
  if (outlineHeadingFormat(previous) !== outlineHeadingFormat(next)) {
    impacts.add("outline");
    impacts.add("map");
  }
  return impacts;
}
