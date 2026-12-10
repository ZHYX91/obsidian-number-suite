# Changelog

All notable changes to Number Suite are documented here.

## 0.11.0 - 2026-12-10

- Navigate heading-map search results with Previous and Next. Matching cards have dashed borders, and screen readers announce which heading is selected. Tap the zoom percentage to bring the selection back to 100% at the center of the map.
- Use the toolbar to move the selected section up or down. Search for a destination in Move section, see why a position is unavailable, and preview the new heading level before applying.
- Keep heading-map controls reachable in narrow or short panes. A short pane scrolls the toolbar and keeps the map and move feedback visible. Keyboard focus pans to the focused control, including when zoomed in. Share heading analysis across views and refresh only the views affected by a settings change.
- Use a dedicated execution path for batch writes, Undo, and recovery. A conflicting edit is preserved so you can resolve it and retry Undo. If a failed batch cannot confirm that it restored a note, the recovery record remains available.
- Keep optional same-note Wiki heading numbers visible when a literal `!` or `@` before the link is escaped. Continue treating unescaped embeds and stable references separately.

[Compare 0.10.3 and 0.11.0](https://github.com/ZHYX91/obsidian-number-suite/compare/0.10.3...0.11.0)

## 0.10.3 - 2026-12-07

- Confirm the editor's actual content before reporting numbering, caption insertion, block-reference creation or section moves as successful. Refused or changed host transactions keep their actual content and do not copy references to missing blocks.
- Simplify the settings implementation behind the existing seven tabs.

[Compare 0.10.2 and 0.10.3](https://github.com/ZHYX91/obsidian-number-suite/compare/0.10.2...0.10.3)

## 0.10.2 - 2026-12-05

- Keep section moves in Heading Map and native Outline tied to the editor and source used for the move. Refuse to overwrite a different draft and keep the full section together in one undoable edit.
- Recheck Number Suite Properties against the latest note text inside the save. Keep unrelated Properties and the note body, and let users review a conflicting value before applying their draft.
- Keep modified tab shortcuts available to Obsidian in Current note, and keep switches readable next to long descriptions in narrow settings.
- Keep heading-link numbering working in older mobile WebViews. Match installation steps to the labels used by each supported interface language.

[Compare 0.10.1 and 0.10.2](https://github.com/ZHYX91/obsidian-number-suite/compare/0.10.1...0.10.2)

## 0.10.1

- Check all affected notes again before completing a batch or clearing its undo record. Keep concurrent edits and retain recovery when a rollback cannot fully complete.
- Keep unresolved batch recovery available until you retry Undo or save a recovery copy and clear the active record. Changes in notes the batch never wrote no longer block retrying its recorded writes.
- Detect quoted or repeated Number Suite Properties at the YAML root, including flow mappings and escaped keys. Leave nested Properties and merge-derived values alone.
- Keep folder batches within their selected scope, apply current folder exclusions before writing, and show large preview summaries in pages.
- Keep numbering tied to the note visible in Reading View. Move H7–H9 sections only when the open panes for the note agree on its source. A successful move remains one undoable edit.
- Keep modified tab-navigation shortcuts with Obsidian and improve the first-use guides in all supported languages.

[Compare 0.10.0 and 0.10.1](https://github.com/ZHYX91/obsidian-number-suite/compare/0.10.0...0.10.1)

## 0.10.0 - 2026-11-27

- In the heading map, enable **Views → Allow drag-and-drop to change a heading’s parent**, then use **Adjust structure** to move a whole section under another heading or beside it. The setting defaults to off and same-parent reordering remains available.
- With the setting enabled, **Adjust structure** shows **Move section**. Use a keyboard or touch to select a destination and see the available positions before applying. Moving a section keeps its internal hierarchy, adjusts heading levels as needed, and preserves stored numbers and link text. Obsidian’s Undo and Redo cover the move.
- Settings tab-scroll arrows have 44 × 44 CSS pixel touch targets.
- The guides in all 12 languages explain how **Open current note controls** opens the sidebar from an active Markdown note when the ribbon is hidden.

[Compare 0.9.0 and 0.10.0](https://github.com/ZHYX91/obsidian-number-suite/compare/0.9.0...0.10.0)

## 0.9.0 - 2026-11-25

- Recognize stored heading numbers across levels for display. The first four Chinese official levels write compact prefixes and still read existing spaced headings. A trailing space in a custom template requires a separator in the note.
- Disabling a built-in scheme now excludes it from automatic outlining and concealment. Previously hidden built-in schemes start disabled. Enable a scheme again to restore recognition without changing note text.
- Keep external Markdown outlines and heading maps attached to the original open pane, including notes with mixed line endings.
- Improve heading map touch targets, search, keyboard navigation, and focus after reordering sections.
- Keep numbering previews open after a refused batch write. Preserve the review when changing cleanup scope and keep actions reachable in short sidebars, with no extra horizontal scrolling from the cleanup menu.
- Preserve Unicode separators in headings and captions, and keep HTML declarations and code examples out of numbering changes.
- Keep custom numbering scheme drafts independent and validate them inline before saving.
- Keep selected settings tabs visible, let translated controls wrap, and expose names and state for native settings controls.
- Align captions in right-to-left Reading View, make long image descriptions scrollable, and describe the exact caption operation in all twelve languages.

[Compare 0.8.0 and 0.9.0](https://github.com/ZHYX91/obsidian-number-suite/compare/0.8.0...0.9.0)

## 0.8.0

- Choose the full scheme or just the current level for virtual heading numbers in the note, Outline, and references. Outline can follow the note's setting. Written numbers and authored aliases keep their original text.
- Count figures, tables, equations, and code captions across the entire note or restart each count at a selected heading level. References display the target caption's number.
- Keep native Outline badges stable during ordinary typing, update source positions after edits, and keep navigation bound to the correct note and pane.
- Protect intervening disk edits before batch writes and undo, keep valid recovery records, and support folder exclusion paths with commas.
- Recheck Markdown heading boundaries before moving sections. Preserve excluded sections, ambiguous caption objects, and duplicate block IDs during previewed writes.
- Drag sibling sections by touch in the heading mind map's Adjust structure mode.

## 0.7.1

- Display calculated virtual heading numbers even when a written prefix remains visible.
- Set which visible stored heading numbers get an outline. Scheme matches and plugin-marked numbers get a solid outline, and common handwritten numbers can get a dashed outline.
- Hide recognized stored heading numbers in the current note using the global recognition scope or a per-note choice.
- Respect Setext section boundaries when moving headings. Keep native Outline enhancements active in notes with Setext headings or inline comments.
- Use theme-accented help cards in Settings and Current note.

## 0.7.0

- Enhance the native Outline with independent default-on heading-number, H7–H9 and caption controls. Caption leaves use localized labels and type icons; headings share effective document numbering.
- Replace the plugin-owned Document outline and sidebar tabs with direct Current note controls. Keep legacy command and workspace compatibility, and move file-bound mind-map entries to native Outline and Current note.
- Move complete H7–H9 sections among same-parent, same-level headings by desktop or touch drag with bounded, stale-checked editor transactions and native undo/redo. Mind-map structure editing also offers accessible move controls.
- Make explicit references navigate on the first click, with F2 and mobile long-press source editing. Add optional, default-off same-note Wiki heading numbers in Live Preview and Reading View while preserving native links and aliases.
- Preview every heading scheme from first counters with localized heading labels and compact number pills.
- Group Current note controls by display and text editing, keep single-note previews bound to their original note, and use lightweight, keyboard-accessible help disclosures.
- Choose the batch scope and operation together. Review the selected folder, how many notes were checked and how many will change, or go back and adjust the selection before writing.
- Skip whole sections using independent note-wide and per-parent counts. H2–H9 rules can skip the opening sections under each parent as well as the opening sections in the note. Overlap skips a section once. Current note labels the applicable fields and can remove the whole level rule.
- Restore Live Preview note-definition labels after disabling and re-enabling the plugin, while preserving marker editing and original source.
- Keep valid Markdown link destinations and multiline titles out of note numbering, cross-reference display and semantic export while preserving visible link text and malformed-link prose.
- Localize current-note Properties diagnostic details in all 12 interface languages while preserving configuration keys and entered values.

## 0.6.5 - 2026-11-09

- Localize the Arabic guide examples, align Chinese caption terminology, and honor explicit Chinese script selection.
- Recognize DocWen's non-breaking and ideographic separators after a marked heading number, including when removing or renumbering it.

- Match native GFM column boundaries for unescaped pipes inside code spans while preserving Structural Tables code-cell syntax, preventing both phantom captions and hidden real captions.

- Reuse an existing heading or caption block ID across one blank line when copying a cross-reference, preserving authored case and refusing ambiguous ownership without creating another ID.
- Keep data rows of native GFM tables with one- or two-hyphen delimiter cells out of caption numbering and semantic export without expanding caption-menu support.
- Exclude inline math from note numbering and cross-reference display/export while preserving surrounding prose, and share its syntax boundaries with stable-ID insertion checks.

## 0.6.4 - 2026-11-02

- Update the development-only minimatch dependencies to 11.0.4 with reviewed legacy lint-call adaptations and installed-caller regression checks.

- Report complete, partial, and unconfirmed batch rollback outcomes with affected files; confirm files left unchanged by a rejected write, retain recovery records and surface persistence failures without claiming a successful restore.
- Stop a write or renumber plan before changing a file when any Roman numeral would fall outside 1–3999, including later increments and referenced parent counters.
- Point the Word export help to DocWen’s current Settings → Parse Markdown page in all twelve interface languages.

## 0.6.3 - 2026-11-01

- Preserve pipe-free GFM table body rows during caption insertion while ending the table before following numbered lists and indented code.
- Release tooltip listeners and accessibility state immediately when a popout window closes, including repeated reopen cycles.
- Exclude real root indented code from footnote numbering while retaining semantic references in indented paragraph continuations.
- Reuse per-snapshot target and display indexes during semantic export, preserving duplicate-ID ambiguity and source offsets.
- Recheck original note registration and path before deferred Properties changes, keeping stale drafts without modifying a replacement note.

## 0.6.1 - 2026-10-25

- Bind batch previews to the original files before reading, and preserve those bindings when changing cleanup scope or confirming. Renamed or replacement files require a fresh preview, even when their text is unchanged.
- Stop heading writes and renumbering when a counter exceeds the safe integer range, with a clear preview warning. Display and references omit unavailable numbers; cleanup remains available.

## 0.6.0 - 2026-10-25

- Group write-preview changes and warnings by file, with counts, independent expansion and pagination, and highlights limited to changed numbering text.
- Explain display choices and file operations in the Current note tab; retain local number-field drafts until Enter or focus leaves the field.
- Stop new batch and Undo writes after unload while allowing already dispatched writes and safe compensation to settle; retain recovery information when concurrent edits prevent restoration.
- Bind current-note transforms, caption insertion, and stable-reference actions to the original file, exact source, editor, and live editable pane; reject stale previews, replacement files, detached panes, and retained file-info references without a current owner.
- Cancel old command, menu, caption, and modal callbacks when the plugin unloads, and recheck the source owner immediately before copying an existing stable reference.
- Preserve an already accepted clipboard operation while suppressing obsolete completion or failure notices after unload.
- Clarify preview, numbering, note-Property, recovery, and caption guidance across all twelve user-guide languages, and identify browser-fixture illustrations separately from host captures.

## 0.5.9 - 2026-10-24

- Stop table caption targets at independent Markdown headings so relocation cannot cross a section boundary.
- Offer a new stable-reference ID only outside multiline inline syntax and when the resulting source binds it to the original target.
- Reject invalid heading-level override paths and preserve them when an unrelated note control is changed.
- Allow confirmed number and marker cleanup when the missing-parent strategy skips new numbering.
- Match Reading View references to source occurrences without changing escaped ordinary links.
- Keep lists inside note bodies out of footnote and endnote definition numbering.
- Recognize references and notes between escaped literal backticks while preserving real code spans.

- Place Figure, Table and Equation captions across certified native Reading View sections, including scrollable table wrappers.
- Refuse new caption IDs inside multiline math expressions.
- Clarify caption and extended-heading guidance in the translated documentation.
- Update development test dependencies to address security advisories.

## 0.5.8 - 2026-10-23

- Recognize code caption objects immediately after frontmatter or another fenced code block.
- Keep code in footnote and endnote continuations out of caption targets and writes.
- Place code captions across Reading View sections only when the carrier's exact source lines match, and restore their source order on cleanup.
- Align the Simplified Chinese guide's General tab label with the interface.

## 0.5.7 - 2026-10-20

- Keep current-note controls readable in narrow sidebars when a numbering scheme has a long name.
- Follow Obsidian's cursor preference for references, settings controls and heading-map panning instead of forcing browser hand cursors.
- Preserve additional object block IDs by refusing caption relocation across source outside the recognized object and caption ranges.
- Preserve caption block IDs and reference ownership when moving or normalizing captions.
- Restore the originating editor focus after confirming a caption so keyboard undo works immediately.
- Verify Structural Tables source snapshots before offering caption writes, with a clear Source-mode fallback for unavailable targets.
- Expand all localized user guides and add consistent guide and issue links in General settings.
- Keep headings, captions, and code examples inside list and blockquote containers out of document numbering while preserving ordinary references in their text.
- Keep numbering the rest of the note after a multiline comment crosses a list-contained code example.

## 0.5.6 - 2026-10-18

- Add ten UI translations alongside English and Simplified Chinese, with scoped Arabic right-to-left layouts and live heading-map translation.
- Offer optional Traditional Chinese, Japanese, Korean, and Arabic-Indic numbering schemes without changing schemes when the interface language changes.
- Preserve Arabic-Indic years, decimal values, measurements, and dates during cleanup, renumbering, and concealment.

## 0.5.5 - 2026-10-09

- Explain display-only numbering, stored heading numbers, and optional DocWen Word export in the README and settings.
- Report the heading level and cause of an invalid custom scheme template; cover rejected saves and successful correction through DOM interactions.

## 0.5.4 - 2026-10-08

- Recognize footnotes, endnotes, and semantic references after an even number of backslashes; odd runs still escape the marker.
- Expand the independent interoperability corpus to cover zero through four backslashes without changing protected-region behavior.

## 0.5.3 - 2026-10-07

- Keep native Reading View fold arrows before virtual heading numerals so the controls do not overlap.
- Make heading numeral badges more compact and align them with the first title line in Reading View and Live Preview.
- Map virtual heading replacements through inline comments and apply the same source Properties validation in editing and reading views.
- Reject stale reference copies and ignore protected block-ID examples when checking existing targets.
- Preserve the leading one in non-leading Chinese numeral groups.
- Patch development dependencies affected by Moment and source-map-js security advisories.
- Add a reusable syntax interoperability corpus and a heading-fold layout regression scenario.

## 0.5.2 - 2026-10-03

- Refresh command and ribbon labels immediately when the interface language changes.
- Align caption recognition across display and interop, preserving standalone captions and treating malformed declarations as ordinary text.
- Clarify bilingual usage and settings guidance.

## 0.5.1 - 2026-10-01

### Fixed

- Preserve virtual numbering and stored-number concealment in off-screen Reading View sections of long notes.
- Refresh unchanged downstream counters in Reading View after an earlier heading is edited, including across split panes.
- Clean up detached reading sections, reference listeners and queued caption layout callbacks when the plugin is disabled.

### Changed

- Update development dependencies and patch compatible transitive dependency security advisories.

## 0.5.0 - 2026-09-24

### Added

- Expand the Heading Map to 1, 2, 3, or all depths; switch between horizontal and vertical layouts.
- Traverse counted search results with Enter and Shift+Enter, control zoom with +, - and 0, and pinch to zoom on touch screens.

### Fixed

- Keep batch previews read-only by reading live target buffers without saving editors, and reject divergent panes.
- Apply appearance settings in new pop-out windows and make image and caption tooltips keyboard accessible.
- Load batch recovery only when Apply or Undo needs it; retry failed reads without losing or replacing an existing snapshot.
- Keep outline collapse state tied to heading identity when source lines move.

## 0.4.1 - 2026-09-23

### Added

- Connect heading cards to a virtual document root with the file name, file icon and top-level
  heading count, including notes without headings. Keep same-name H1 headings separate.
- Start with two structural heading depths at readable size; add expansion symbols, a document
  breadcrumb and a 100% zoom reset. Keyboard traversal follows document order.

### Fixed

- Preserve the host-owned view header when opening the heading mind map, so the toolbar and cards
  render instead of leaving an empty tab.
- Let long outline rows grow with wrapped text and share the available width between numbers and
  titles; reduce indentation in narrow sidebars so deep headings remain readable.
- Keep a visible ancestor in place when clearing search hides the selected map result again.
- Wait for a visible viewport before positioning a newly opened file, including empty notes.
- Keep mobile canvas drags from opening the host sidebar while preserving card taps.
- Show the beginning of long card titles with an ellipsis instead of clipping their centered text.

## 0.4.0 - 2026-09-23

### Added

- Add a read-only 2D heading mind map with numbered left handles, direct-child-count expansion
  handles, document/subtree scopes, search, source navigation, panning, zooming, and Fit.

### Fixed

- Revalidate editor buffers before, inside and after guarded batch writes and restores; preserve
  conflicting edits and retain recovery when a write or rollback cannot be confirmed safely.

## 0.3.3 - 2026-09-20

### Fixed

- Share Markdown protection across headings, captions, references and notes, including closing-tag
  HTML blocks, custom HTML after completed blocks and mixed inline comments.
- Preserve authored code and links in caption titles and valid references outside comments.
- Bind delayed outline updates to their source file and refresh current-note controls on pane changes.
- Retain failed note-setting drafts across switches, detect same-field conflicts before retrying,
  and offer explicit conflict resolution or discard and reload.
- Fall back to valid durable recovery data when a pending snapshot has an invalid structure.
- Apply note and editor-mode policy to image tooltips and refresh them when settings change.

### Changed

- Commit numeric note overrides on blur or Enter, with visible inline validation.
- Fold per-level controls and retain warning-only files in previews without writing them.
- Allow all preview changes and warnings to be expanded, with localized warning explanations.

## 0.3.2 - 2026-09-12

### Fixed

- Keep YAML block scalar contents out of headings, captions, notes and references, and preserve
  source offsets for LF, CRLF and CR line endings.
- Retain rapid Current note edits during asynchronous saves, with a visible save state and retry.
- Keep preview dialogs open and disable controls until applying changes finishes.
- Keep outline and reading reference navigation in the originating pane when a note is open twice.
- Use nested list semantics for outline buttons and retain keyboard focus after expansion.

### Changed

- Reuse semantic source snapshots across editor selections, caption decorations and image tooltips.
- Upgrade release tooling with bounded read retries and verified draft recovery.

## 0.3.1 - 2026-09-03

### Added

- Added a compact, Obsidian-friendly `number-suite` text-list Property contract for per-note
  heading display, stored-prefix concealment, numbering schemes, H1-H9 first numbers, and H1-H9
  skipped-heading counts.
- Added independent H1-H9 skip-first controls. Skipped non-empty headings do not consume counters,
  while exclusions keep their existing subtree semantics.
- Added preview-time recognition scope controls for cleanup and renumber actions without persisting
  a transient cleanup choice into note Properties.

### Changed

- Current-note controls now distinguish global values, note overrides, and effective values, and an
  explicit edit of legacy Number Suite Properties migrates only those fields to the canonical list.
- Stored-prefix concealment now uses one global plugin-marked or template-recognized scope for notes
  that do not override the behavior.

### Fixed

- Protected settings that use a newer data schema from being overwritten, and kept serialized save
  failures visible with an explicit retry path.

## 0.3.0 - 2026-08-30

### Added

- Added the explicit Number Suite/DocWen H7-H9 source extension across parsing, nine-level
  counters and templates, Properties starts, transformations, Live Preview, Reading View, and
  stable-ID reference export.
- Added the strict read-only `number-suite.interop.v2` consumer contract with H1-H9 display
  segments and exactly nine counter values.
- Added a persistent right sidebar with Document outline and Current note tabs. The outline nests
  H1-H9 headings and fixed captions, supports collapse and source-line navigation, and shares the
  effective Number Suite display plan.
- Added previewed editor context actions for placing Figure, Table, Equation, and Code captions
  above standalone objects, using the actual right-click target, including case-only keyword repair,
  legacy below-image Figure migration, and stale-source checks.
- Added fail-closed Table-caption menu interoperability for Structural Tables-owned Live Preview
  widgets, including ordinary-table takeover and consecutive structural header rows.
- Added one **Copy cross-reference** context action for headings and captions. It reuses an existing
  block ID or previews one bounded valid-position ID insertion before copying a readable stable link.
- Added per-type display-only caption placement and a default-on structured image/Figure hover card
  with replacement-text deduplication and size/filename suppression.

### Changed

- Existing six-template custom schemes migrate with H7-H9 empty so upgrading does not introduce
  new numbering into old notes.
- The ribbon icon now opens the sidebar; current-note Markdown actions keep their separate preview
  and stale-source checks.
- Heading virtual numbers, whole captions, and explicit same-file references now use a related pill
  system with filled target treatments and interactive outlined reference treatments.
- Same-file references no longer require a visible target number. Unique full caption names such as
  `@[[#Figure: Architecture]]` resolve without a block ID; ambiguous heading/caption names fail closed.
- Caption and cross-reference settings now include visual source-to-result examples and explain
  manual readable links, stable right-click links, ambiguity, ID creation boundaries, visual
  placement, and image hover behavior.
- Figure, Table, Equation, and Code caption semantics can bind to any supported standalone carrier
  above or below them across zero or one blank line. Local ambiguity stays unbound instead of being
  guessed from a wider document-wide matching.
- Attached captions remain visible and aligned with their carrier in Live Preview and Reading View,
  including safe zero-gap image paragraphs that Obsidian renders as one shared block.
- Touch and IME editing reveal source only for the active heading, caption, or reference while
  unrelated virtual numbers and pills remain visible.

## 0.2.0 - 2026-08-28

### Added

- Support Number Suite on Android Obsidian, including coarse-pointer and narrow-screen settings,
  mobile Live Preview heading syntax, and IME-safe display decorations.

### Changed

- Keep current-candidate Android execution evidence outside the public plugin repository while the
  public release gate verifies the portable mobile-support contract.

## 0.1.0 - 2026-08-25

### Added

- Display-only or stored numbering for Markdown headings.
- Independent numbering for captions, footnotes, endnotes, and same-file references.
- Per-type caption centering, with Figure and Equation centered by default.
- Distinct footnote and endnote labels, editable Live Preview numbers, and an original-marker mode.
- Built-in and custom numbering schemes with exact-title exclusions.
- Per-note Property overrides with in-app guidance, previewed file changes, stale-content checks, and guarded batch recovery.
- Strict heading, number, and template validation with deterministic handling of malformed or unsafe input.
- Native-style settings navigation with clear active states and task-focused usage guides.
- English and Simplified Chinese interfaces.

This is the first release of the independent `number-suite` plugin. It does not migrate
settings, Properties, or data from other plugin identifiers.
