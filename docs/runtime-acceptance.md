# Runtime acceptance checklist

This is a non-authoritative execution checklist. The normative evidence rules are in the stable
[testing strategy](testing-strategy.md) and its [Chinese source](testing-strategy.zh-CN.md).

Automated checks are necessary but do not prove Obsidian runtime behavior. When host acceptance is selected, run the relevant scenarios in a disposable Vault using the exact
packaged candidate. Select affected real desktop and Android scenarios by risk. Confirmed serious
product defects block the affected release; missing host evidence is assessed and recorded by risk.
Record incomplete, skipped, or failed checks honestly. Never use a production Vault for these scenarios.

## Test setup

`acceptance/product-scenarios.json` is the executable scenario inventory. Heading map checks are
separate for startup, document root, search, empty files, zoom controls, desktop navigation,
Android pan, Android touch cancellation, edit-state retention and desktop pane origin. Select the
relevant checks for a change and record each outcome independently. Opening the map is sufficient
setup for later checks; repeat the two entry-point checks only in `heading-map-startup`.

Desktop wheel/keyboard and same-file pane checks apply only to desktop. Android pan and cancellation
apply only to the emulator. A normal drag release does not prove cancellation: record cancellation
as unverified when it cannot be generated. Keep untouched scenarios untested, and never turn a
scoped pass into a claim that every product scenario passed.

Run `npm run test:reading-layout` to check caption alignment in both directions and long tooltip navigation in headless Chrome. Set `CHROME_BIN` to a local Chromium executable if needed. This fixture also runs in pull request CI.

- [ ] Build with `npm ci && npm run check`.
- [ ] Copy only `dist/main.js`, `dist/manifest.json`, and `dist/styles.css` into `.obsidian/plugins/number-suite/`.
- [ ] Hash-verify the copied files.
- [ ] Ensure no other heading-number plugin or CSS counter snippet is active.
- [ ] Record Obsidian version, OS, theme, and plugin version.

## Highest-value loop

- [ ] In a fresh desktop Vault with the ribbon hidden, open a disposable Markdown note and run **Open current note controls** from the command palette. Confirm the Current note sidebar opens at **Display & numbering** and neither the note bytes nor global settings change. With no Markdown note active, confirm the command is not offered.
- [ ] Click the ribbon icon and confirm it directly opens Current note with Display & numbering selected on first open and the note and global settings unchanged. Reopen saved legacy sidebar state and run old command shortcuts to verify migration.
- [ ] Dock Current note at 285 × 540 CSS pixels and preview Remove with several changes. Reach every recognition setting, diff, Back, Cancel and Apply using the keyboard and pointer. Repeat Write at 285 × 430, then use a long localized target path and long property diagnostics. Keep the tabs and global settings reachable.
- [ ] Preview 501 changes or 201 warnings, reveal the next page, and read the first newly focused item in place. Modify the source and Apply. The explanation receives focus and stale Apply is disabled.
- [ ] Focus a display control, edit the same note’s Properties externally, and move focus out. Check that the pane picks up the change without reopening. Repeat with an invalid numeric draft, correct it and let its save finish. Verify a read failure can be retried and has different guidance from invalid YAML.
- [ ] In Current note, confirm it names the active note and shows global, current-note
  override, and effective values. The command Open current note controls must open this panel.
- [ ] Set virtual display and concealment independently through Follow global / On / Off; re-open the panel and verify persistence and effective display.
- [ ] Choose a built-in and a custom scheme from the panel without typing an ID; Follow global must delete the scheme property.
- [ ] Enable note ignore, then restore all to Follow global; verify all plugin Properties are removed and unrelated Properties remain byte-for-byte equivalent.
- [ ] In Live Preview, show virtual numbers for an unnumbered note and confirm the file hash and mtime do not change.
- [ ] Switch to Reading View and confirm numbering continues correctly across rendered sections.
- [ ] Write numbers to the current note, inspect the preview, apply, then undo and redo once.
- [ ] Conceal the stored numbers, move the cursor into each heading, select across a prefix, copy, and use a Chinese IME.
- [ ] Enable virtual numbers and concealment together; each recognized stored prefix must be replaced by exactly one virtual number in Live Preview and Reading View.
- [ ] Reload and disable the plugin; confirm source text remains accessible and Reading View DOM decoration disappears.

## Number Suite outline

- [ ] Use a narrow sidebar with a long title and H1-H9 numbering. Wrapped rows must grow without
  overlapping later rows, and deep-level titles must retain usable width. Resize and navigate them.
- [ ] Build one note containing H1-H9 plus Figure, Table, Equation, and Code captions before and
  within sections. Confirm nesting follows source heading levels and captions attach to the deepest
  preceding heading.
- [ ] Confirm displayed heading numbers match Live Preview, concealed stored prefixes are not
  duplicated, caption numbering follows its setting, and trailing authored block IDs do not appear
  in labels.
- [ ] Collapse and expand nested sections using pointer and keyboard. Confirm the selected state,
  focus ring, indentation, toggle position, row height, and label alignment remain consistent.
- [ ] Select every heading level and caption; confirm navigation reaches the exact source line in an
  existing editor or opens the note there without modifying Markdown.
- [ ] Edit headings and captions, switch notes and panes, save externally, and change per-note/global
  settings. Confirm the outline refreshes without stale entries or cross-file state.
- [ ] Open the same note in two editor panes. A Markdown-changing action from Current note must fail
  closed with a clear notice; closing one pane must restore the previewed action path.

## Heading mind map

- [ ] The file root shows its basename and file icon. A root with top-level headings also shows
  their count and an expand/collapse handle. Test an initial H2, skipped levels, same-name H1
  and `Heading map empty.md`. The empty graph has one root card that navigates to the source file
  top and preserves the Markdown.
- [ ] Initial overview shows two structural heading depths at 100%, with deeper branches collapsed.
  Root collapse, search reveal and clearing, subtree scope and the file breadcrumb preserve state.
  Exercise the 1/2/3/all depth presets. Fit can zoom out; clicking the percentage restores 100%.
  Rename the file and verify its label.
- [ ] Open, close, and reopen the map through both entry points. Confirm the host header, file
  label, search, scope, depth, direction and zoom controls, cards and edges all render before testing
  interactions. Switch left-to-right/top-to-bottom layout and verify document order is unchanged.
- [ ] Open `Heading map.md` through the outline button and command palette. Check H1-H9,
  effective/hidden numbers, direct-child counts, skipped levels and caption exclusion.
- [ ] Rename a selected, collapsed subtree root and insert an earlier duplicate heading. Check
  selection, scope, collapse and viewport remain attached to the original source section.
- [ ] Switch rapidly between same-file editor panes while typing. Map refresh and source-line
  navigation must follow the originating pane, without a delayed old-buffer overwrite.
- [ ] Zoom at each canvas boundary and with a tree smaller than the viewport; the pointer anchor
  must stay fixed. Use ordinary/Shift wheel, blank-canvas drag, Ctrl/Cmd-wheel, +, -, 0, zoom buttons
  and Fit. Collapse and expand a large branch without moving the clicked parent under the pointer.
- [ ] On desktop, hover settings tabs, scheme summaries and same-file references, then drag the
  blank map canvas. These controls follow Obsidian's cursor preference before, during and after
  panning; text fields retain their text cursor. Check both the default and pointer preference.
- [ ] Search inside a collapsed branch. Verify the handle describes its visible state, toggle it,
  use Enter and Shift+Enter to traverse multiple matches, then clear search and check the original
  saved collapse intent is restored.
- [ ] Tab through number handles, card bodies and branch handles; off-screen focus must become
  visible. Enter and double-click must navigate to the exact source line.
- [ ] On Android, check portrait toolbar wrapping, one-finger pan/cancellation without opening either
  host sidebar, two-finger pinch around the moving midpoint, branch taps, navigation and zoom buttons.
- [ ] Hash the fixture before/after map-only operations; no Markdown writes are allowed.

## Captions and same-file references

For attachment-gap checks, use a square-corner `square-edge.svg` (or another image with an explicit
visible border) and keep the pairs unambiguous. The two blank lines between pairs below are part of
the fixture:

````md
Figure: Sample image

![[square-edge.svg|Alternate image]]


Table: Sample table

| A | B |
| --- | --- |
| 1 | 2 |


Equation: Energy

$$
E=mc^2
$$


Code: Example

```js
const value = 1;
```
````

- [ ] Verify `Figure:`, `Table:`, `Equation:`, and `Code:` each start at 1 and increment independently; `Listing:` remains unchanged.
- [ ] Verify captions without IDs are numbered and captions with inline or immediately following user-authored block IDs receive the same behavior.
- [ ] Confirm Live Preview and Reading View show whole-caption filled pills and `Figure 1:`-style labels while display-only use leaves Markdown bytes, mtime, and IDs unchanged; long captions must wrap.
- [ ] Bind every caption type to every standalone carrier type. Confirm `Figure:` can label a Markdown table containing multiple images, the caption counter follows Figure, and the carrier remains a table. Repeat with zero and one blank line above a table; below a native Markdown table, require one blank line because even a pipe-free caption-looking line remains a GFM body row. Confirm the ordinary menu inserts above that complete table without moving the body row. For other carriers repeat with zero and one blank line; two blank lines must leave a still-numbered/referenceable but unbound caption. Put valid carriers on both sides or captions on both sides and confirm binding and context actions fail closed.
- [ ] With caption numbering off, confirm Figure and Equation default to centered while Table and Code follow the theme; toggle all four independently in both Live Preview and Reading View.
- [ ] In editing mode, right-click a standalone wiki image and Markdown image without selecting it first. Confirm the dialog follows the actual pointer target, previews a non-empty `Figure:` line, and inserts it above the image in one undoable action; note embeds, inline images, and protected note continuations offer no Figure action.
- [ ] Right-click the header, delimiter, first row, and a later row of a top-level Markdown table. Confirm each offers the same `Table:` action and inserts the previewed title above the table.
- [ ] Right-click inside a standalone display equation and top-level backtick/tilde fenced code block. Confirm Equation and Code actions insert above the complete object. Inline math/code and image/math/code inside table cells must not receive an independent caption action; a cross-reference inside a cell must still render normally.
- [ ] Enable Structural Tables Live Preview ownership for an ordinary table and a structural table with consecutive header rows. Right-click rendered cells and confirm the same `Table:` action appears in the owned menu and inserts above the complete source table. Verify above/below caption block widgets coexist with the owned table with both plugin load orders; disable or remove either plugin and confirm the other continues normally.
- [ ] Put lowercase caption keywords next to each target and confirm the menu repairs the existing keyword instead of duplicating it. Put a legacy Figure immediately below its carrier and confirm the menu moves it above without changing the carrier or its object ID. An adjacent caption of any type suppresses a second action, and an editor change while the dialog is open cancels confirmation without writing.
- [ ] Open the caption dialog at 320 px and with enlarged interface text. Check that the entire field label, editable title, and both actions are visible in Arabic and Traditional Chinese. Tab to the input, change the title, verify the Markdown preview, then confirm.
- [ ] Confirm caption creation never creates a block ID.
- [ ] For each caption type, switch visual placement above/below in Live Preview and Reading View. Confirm every bound caption is anchored directly to the visible carrier DOM boundary with one compact theme-independent gap, including carriers followed by inline or standalone block IDs. Keep each caption-carrier pair isolated from the next pair by at least two blank lines or ordinary non-candidate content; a chain such as caption, carrier, caption, carrier with only zero/one blank line between every item is intentionally ambiguous and must remain unbound. A numbered caption pill alone does not prove that object binding succeeded. Measure Figure captions against the `img` element rectangle, Table captions against the inner `table`, Equation captions against `mjx-container[display="true"]` when present, and Code captions against an inner `pre` when present (otherwise the host's rendered code block). Do not treat transparent pixels or rounded corners inside an image as CSS spacing; use a square-corner image or an image with a visible edge when judging the gap from a screenshot. Markdown bytes/hash/mtime must remain unchanged. Enter the caption with pointer and keyboard; the pill must disappear and exact source must reappear at its authored location. Source Mode must show exact Markdown.
- [ ] Enable the default image/Figure hover setting. Hover both the image and its caption and confirm the same structured title/content appears. Check wiki replacement text, Markdown alt, equal caption/alt deduplication, size-only aliases, filename-only fallbacks, caption-only, replacement-only inline/cell images, right-click dismissal, and the disabled state.
- [ ] Verify `@[[#Heading]]`, `@[[#Figure: Caption]]`, `@[[#^block-id]]`, and alias forms render as keyboard-focusable outline pills and navigate to the exact target line. With numbering off, the pill remains and omits only the number.
- [ ] Create a heading named `Figure: Same` and a caption `Figure: Same`; confirm the title reference fails closed. Repeat for duplicate headings and duplicate captions. Remove all but one candidate and confirm it resolves.
- [ ] Right-click a heading and caption and choose the single **Copy cross-reference** item. Existing block IDs must be reused without a write; missing IDs must show an exact preview, insert one collision-safe ID at the valid location (caption line or following heading line) after confirmation, and copy a readable aliased link. A stale source must cancel both the write and copy.
- [ ] Verify ordinary `[[#...]]`, cross-file links, missing targets, and duplicate headings/IDs remain unchanged; later ambiguity must not auto-rewrite existing title references.
- [ ] Confirm virtual heading numerals use compact filled pills, captions use filled pills, and references use outlined interactive pills in light/dark themes without relying only on color.
- [ ] Embed a numbered note into another note and confirm each file keeps independent caption counters and reference targets.
- [ ] Compose with an IME, reload, disable the plugin, and switch views; all replaced `@` markers and source syntax must remain recoverable and unchanged.
- [ ] Round-trip all four caption semantics on all four carrier types through the exact current DocWen MD → DOCX → MD candidate, with/without inline and following caption/object IDs and with wiki/Markdown image alt/size variants. Confirm semantic label, counter, bookmark, and reference follow the caption keyword while native image/table/equation/code structure follows the carrier. In particular, a multi-image Markdown table labeled `Figure:` must remain a native table, use `SEQ Figure` rather than `SEQ Table`, place the Figure caption below the table in DOCX, and return canonical caption-above-table Markdown. Changing Number Suite visual placement must not alter the round-trip source hash; ambiguity and unsupported candidates must fail closed rather than silently convert.

## Footnotes and endnotes

- [ ] Verify `[^id]` and `[^footnote:id]` display as footnotes and `[^endnote:id]` displays as an endnote.
- [ ] Mix both kinds in one file and confirm footnotes display `1`, `2`, `3`, endnotes display `E1`, `E2`, `E3`, and repeated references reuse their first number.
- [ ] Verify missing definitions, duplicate definitions, and conflicts such as `[^same]` plus `[^footnote:same]` remain unchanged.
- [ ] Put headings, captions, and `@[[...]]` references in definition continuations indented by two spaces and by a tab; none may enter their document counters.
- [ ] Confirm Live Preview and Reading View preserve native footnote navigation and definition-list structure while changing only visible labels.
- [ ] In Live Preview, switch between formatted numbers and original markers; click and keyboard-navigate to each formatted reference and definition, then edit the revealed source marker.
- [ ] Reload, switch views, and disable the plugin; original visible labels must return and Markdown bytes, mtime, definitions, references, and IDs must remain unchanged.
- [ ] Use a third-party renderer or deliberately mismatched rendered fixture; source/render count mismatches must fail closed without partial decoration.

## Multi-pane and lifecycle

- [ ] Open different notes in two panes with different Properties view modes.
- [ ] Open a pop-out window and verify styling and independent view state.
- [ ] Exercise caption and stable-reference callbacks supplied through ordinary file-info when the host provides that shape, with and without its editor property. Close or detach the original pane, switch it to Reading View, or replace its editor before confirming; no new transaction, clipboard write, or focus restoration may occur. The same callback in a connected source-mode owner must still work.
- [ ] Unload the plugin from a synchronous listener during a stable-reference editor transaction. The accepted transaction remains applied, but no new clipboard write starts. Separately unload after a clipboard write has started; it may settle without a late notice.
- [ ] Edit a heading to another heading of the same character length; decorations must update.
- [ ] Toggle `heading.virtual` and `heading.hide-stored` through Current note and verify the single `number-suite` text list and both display states update.
- [ ] Follow the heading-number styles exercise under `current-note-controls` in the [product scenarios](../acceptance/product-scenarios.json).
- [ ] In a note with two H1 chapters, give each chapter two H2 sections with H3 subheadings. Use the H2-root scheme and set the H2 starting number to 4. Set **Sections to skip in the note** to 1. Check the note, Outline and write preview: only the first H2 in the first chapter and its subheadings lose their numbers. The next H2 is `4` and its first H3 is `4.1`.
- [ ] Set **Sections to skip per parent** to 1 as well. Check the same three views: the first H2 of each chapter and its subheadings have no number, and the second H2 of the first chapter still starts at `4`. Clear the note-wide count and confirm the per-parent result persists. Confirm the H1 card offers only a starting number and a note-wide count. Select **Remove rule** on H2 and confirm the card disappears and all H2 overrides are cleared while other levels retain theirs.
- [ ] Open an old-field note, make one explicit Current note change, and verify only legacy Number Suite fields migrate while unrelated Properties remain byte-semantically unchanged.
- [ ] Change recognition scope inside cleanup and renumber previews; verify the preview is rebuilt and no cleanup scope is written to note Properties.
- [ ] Scroll a note with at least 2,000 headings and record editing latency.

## Parser safety

- [ ] YAML, backtick/tilde code fences, HTML comments/blocks, Obsidian `%%` comments, blockquotes, lists, and Setext headings remain unchanged.
- [ ] `3.14`, `2.0`, `2026`, dates, and unit quantities remain visible and are not removed by high-confidence cleanup.
- [ ] Wiki links, aliases, bold text, inline code, Emoji, CRLF, trailing hashes, BOM, and final newline are preserved.
- [ ] Multi-prefix headings appear clearly in preview.
- [ ] Prefixes produced by an active custom scheme and an archived pre-edit/pre-delete revision are both found by template cleanup; unrelated manual numbering remains unchanged.

## Source markers

Source markers are disabled by default. Before enabling them for a release claim:

- [ ] Verify Outline and Search display.
- [ ] Copy heading text and inspect it in an external editor.
- [ ] Copy a heading link, reload Obsidian, and navigate it.
- [ ] Test Unicode normalization and a formatter round-trip.
- [ ] Test malformed and one-sided markers; they must fail closed.
- [ ] Run the strip-marker command and verify visible numbers remain.

## Exact-title exclusions

- [ ] Add an exact exclusion to a copied custom scheme and verify the current-note match preview.
- [ ] Verify a heading-only exclusion does not consume a number and routes descendants through each skipped-level strategy.
- [ ] Verify a whole-section exclusion skips its descendants and numbering resumes at the surrounding level.
- [ ] Verify Live Preview, Reading View, write, renumber, current-note commands, and batch preview share the same exclusions.
- [ ] Verify a confirmed old prefix is removed from an excluded title while an ambiguous manual prefix is preserved with a warning.
- [ ] Verify inline formatting, similar-but-not-exact titles, code fences, YAML, comments, and duplicate rules fail safely.

## Batch recovery

- [ ] In a disposable folder create three Markdown notes containing `# Alpha`, `#` and plain text respectively. Choose the Hierarchical scheme. Open the batch tool, verify no scope or operation is preselected, select the folder and Write, then preview. Expect its path, the write operation, 3 notes checked, 1 note to edit, 1 change and 1 warning. Inspect the empty-heading warning.
- [ ] Go Back and verify both selections persist. Select Remove markers and preview the same folder. Verify zero notes to edit, disabled Apply and working Back. Return to Write and apply. Undo the batch and compare all three notes with the originals. At narrow width check the path wraps, the controls fit and keyboard users can select, preview and return.

- [ ] Run `batch-preview-identity-and-overflow` with its checked-in fixtures. Replace a previewed file with identical text at the same path, including after cleanup-scope replanning; the entire stale batch must write nothing. Verify a fresh preview and restore still work, and overflowing heading counters produce no repeated labels or writable write/renumber plan.
- [ ] Use a temporary folder with at least ten notes and preview write, remove, and renumber.
- [ ] Change one file after preview; the entire batch must cancel.
- [ ] Apply a batch, then restore it; every file must be byte-identical to its original.
- [ ] Independently edit one applied file; restore must cancel without changing any file.
- [ ] Simulate a mid-batch error and confirm completed files roll back or remain recoverable from the pending snapshot.
- [ ] Edit an already-written file while a later batch write fails; rollback must preserve that edit and retain recovery.
- [ ] Excluded folders are not read into the preview and are not modified.
- [ ] `data.json` contains settings only. Recovery data uses `recovery.json` and `recovery.pending.json`. Failed setting writes remain visibly retryable.

## Themes and platform

- [ ] Test the default theme and at least one third-party theme.
- [ ] Test Windows desktop and one additional desktop platform before claiming cross-platform support.
- [ ] Test every platform claimed by the candidate. Android physical devices and iOS are outside
  the release acceptance scope.

## Android baseline

- [ ] Use an isolated Android 15 / API 35 emulator Vault and hash-verify the installed candidate.
- [ ] Open Current note from the ribbon, close and reopen it, change an override, and confirm effective-value persistence without changing unrelated Properties or exposing obsolete tabs.
- [ ] In native Outline, navigate H1-H9 and all four caption types, collapse and expand sections,
  and verify row and collapse controls have at least 44-pixel touch height with no clipping or
  horizontal drift at phone width.
- [ ] In Live Preview, verify virtual numbers, stored-number concealment, cursor reveal, selection,
  copy, and Chinese IME composition. While editing, confirm only the active heading, caption, or
  reference reveals source and unrelated virtual decorations remain visible. Switch to Reading View
  and confirm the same numbering model.
- [ ] Preview and apply a current-note write, then undo and redo once. Run cleanup and confirm the
  original Markdown is restored without changing unrelated content.
- [ ] At the default desktop settings width, select German and open General. Check that the full reset button label stays inside its button and the panel does not scroll horizontally. Repeat with enlarged interface text.
- [ ] Open all seven settings tabs at phone width, change one setting, reload the plugin, and confirm
  persistence without clipped controls or hover-only actions.
- [ ] Background and foreground Obsidian, switch notes, disable and re-enable the plugin, and confirm
  there is no stale decoration, plugin error, crash, or ANR.
- [ ] Record Android physical devices and iOS as `out-of-scope`; the current Android emulator is the
  complete mobile acceptance surface.

## Acceptance record

Record only acceptance that was actually performed. Keep run-specific evidence outside the source
repository. Identify the plugin commit and artifact SHA-256, Obsidian version, operating system,
isolated Vault type, theme, cases performed, results, limitations, and date. Record automated checks
separately: CI alone does not prove real-host or Android emulator behavior. Do not include private
Vault content or imply that an older candidate's results verify newer code.

## Regional languages and numbering

Run `regional-language-and-rtl` for changes to translations, scoped direction or regional schemes.
Use `Regional numbers.md` to keep authored years, decimal values, quantities and dates visible and
unchanged during cleanup and concealment. Check live map state across English/Arabic switching,
seven settings tabs, mixed-direction input and independent persistence of language and scheme.
Desktop and Android results are separate; report unavailable interactions as unverified.

## Current safety regressions

Run the `caption-container-write-safety` scenario with `Caption and container safety.md` in the exact candidate. Keep desktop, Android and companion-plugin observations separate. Follow the executable steps and expected results in `acceptance/product-scenarios.json`; preserve full-note baselines and actual undo/redo observations.

## Parser and reference boundary regressions

Select these scenario IDs from `acceptance/product-scenarios.json`. Their setup, steps and expected
results are the repeatable contract; the files below are copied from `acceptance/fixtures` into a
temporary Vault before use. Record desktop and Android emulator outcomes independently, including
unverified interactions. Preserve complete source baselines and compare them after display-only
checks, cancellation, refusal and each single editor undo.

| Scenario ID | Fixture notes | Scope |
| --- | --- | --- |
| `parser-caption-write-boundaries` | `Boundary table.md`, `Boundary caption syntax.md` | A pipe-containing heading terminates a table; stable caption IDs cannot split multiline syntax. Closed syntax and a valid adjacent table remain writable. |
| `properties-orphan-cleanup` | `Boundary invalid Properties.md`, `Boundary valid Properties.md`, `Boundary orphan cleanup.md` | Invalid H10/unknown-level directives fail closed; H1/H9 still work. Confirmed prefix cleanup and marker stripping work with missing parents while ambiguous prefixes stay intact. |
| `semantic-reference-note-boundaries` | `Boundary reference labels.md`, `Boundary ambiguous references.md`, `Boundary nested notes.md` | Aliased/unaliased title and block targets, escaped/entity/HTML links, escaped backticks and mixed notes with nested lists preserve source ownership and native restoration. |
| `reading-caption-section-placement` | `Boundary section placement.md` | Investigate Figure, Table and Equation placement independently across actual native Reading View sections, with Live Preview controls. |
| `caption-multiline-math-investigation` | `Boundary caption math.md` | Establish whether the native host renders multiline inline math, then inspect stable-ID safety with closed-math and plain-caption controls. |

`Boundary orphan cleanup.md` intentionally contains three literal U+2060 WORD JOINER characters:
two surrounding the owned `2` on the first H2 and one before the one-sided marker's `2` on the last
H2. Preserve those bytes. Select Hierarchical, missing-parent Skip and plugin-owned cleanup for
this scenario; do not generate new markers as a substitute for the checked-in input. Keep pasted
cross-reference links in a separate scratch note so that a paste cannot consume the undo intended
to verify a plugin write.

For placement, report each carrier, view, selected side and native section relationship separately.
A caption pill alone does not establish binding, and a same-section pass does not establish
cross-section placement. For inline math, record actual native rendering before classifying a
preview or write; unsupported multiline math is an unverified boundary, not an assumed defect.
Neither investigation is a completed acceptance result until the exact candidate runs in the host.

## Native Outline migration and guarded structure edits

- [ ] With core Outline disabled, verify helpful enablement guidance and no automatic enablement. With it enabled, verify the General master switch, four shared Display options and persisted explicit false values after reload.
- [ ] Compare effective numbers with the body across built-in/custom schemes, exclusions and per-note settings. Confirm heading number pills, localized caption type icons/ordinals, secondary titles and non-expandable caption leaves in source order; filtering and collapse must not renumber entries.
- [ ] Verify native filtering, collapse, current-location following, multiple Outline panes and pinned files. Confirm no Markdown or shared metadata cache changes from display alone.
- [ ] On Windows and Android, drag an H7, H8 and H9 section before/after a same-parent, same-level peer. Verify visible insertion targets, complete prose/caption/descendant movement, Undo and Redo, and rejection after an intervening source edit. Capture actual touch-drag evidence on Android; up/down buttons alone do not accept dragging.
- [ ] Reject cross-parent, different-level and independent caption moves. Verify native H1–H6 operations remain available with synthetic entries visible.
- [ ] Open mind maps from two pinned Outline panes, Current note and commands, checking the correct source file and focus changes. In explicit structure mode verify dragging and up/down buttons share the same stale checks and undo path.
- [ ] In Live Preview and Reading View, verify ordinary Wiki heading enhancement is off by default; enable it and check same-file bare and file-qualified targets, aliases and native click/context actions. Cross-file, block, embed and ordinary Markdown links must remain native.
- [ ] Single-click explicit references to navigate; use F2 on desktop and the source-edit action on Android. Disable/unload/reload and upgrade legacy workspace/settings state, checking source access, removed obsolete UI and absence of duplicate decorations.
