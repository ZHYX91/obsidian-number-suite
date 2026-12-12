---
doc_id: architecture
language: en
source_language: zh-CN
translation_of: architecture.zh-CN.md
translation_status: synced
status: stable
last_synced: 2026-12-10
---

# Number Suite — Architecture

[中文规范源](architecture.zh-CN.md)

<!-- section: authority -->
## Document authority

The Chinese document is the normative architecture source; this file is its synchronized English
translation.

<!-- section: system-shape -->
## System shape

```text
Markdown source
  -> context-aware ATX and frozen-semantic scanners
  -> template compiler + shared prefix analysis
  -> heading/caption numbering + per-kind note numbering + fail-closed reference resolution
  -> immutable transform plan OR non-writing display decoration plan
  -> Editor/Vault adapter OR Live Preview/Reading View adapter
```

The numbering core and plan layers remain pure. Obsidian, CodeMirror, DOM, Editor, and Vault exist
only in adapters. Virtual display and file operations cannot implement separate numbering rules.

<!-- section: core -->
## Core and configuration boundaries

`heading-parser.ts` returns native ATX H1-H6 plus exact H7-H9 extension headings and source offsets
while skipping frontmatter, fenced code, HTML/Obsidian comments, and blocks. Ten or more hashes are
not headings. `template-compiler.ts` compiles placeholders into an AST used for
rendering, validation, and template-prefix recognition. `number-parser.ts` supplies provenance,
style, rule, and confidence for plugin, template, and manual prefixes; `prefix-analysis.ts` is the
shared display/write entry point.

`markdown-containers.ts` uses the bundled, pure Lezer Markdown parser to classify list and
blockquote containers and root or nested code/HTML blocks from shared snapshot facts. One pass locates exact inline-code, inline-math and link URL/LinkTitle ranges; a second parses comment-projected blocks while retaining literal comments inside those ranges. Notes and explicit semantic markers in visible link text reuse the scanners' syntax as atomic inline nodes so unvalidated nested shortcut links cannot invalidate the outer link; these marker nodes are not masked. Only the complete Markdown parse owns link destinations and titles, without a separate line-based parenthesis guess. The same table row scanner bounds link metadata to one cell, including table paragraphs inside lists and blockquotes. Parser-recorded container-prefix offsets preserve physical positions; cross-cell or cross-row link-like text does not claim prose. The inline-math extension also provides stable-ID insertion boundaries, so dollar delimiters have one rule. The projection is linear
and retains physical source offsets, including CRLF and CR. Number Suite H7-H9 remain block
boundaries. Shared protection distinguishes top-level declarations from ordinary text: nested
headings, captions, and objects are excluded, while ordinary note and semantic references inside
containers remain available. A nested fence cannot change protection state outside its container.
Skipped literal lines may end an already-open inline comment, but never open a new comment or
contribute references of their own.

Root indented code follows the parser's actual CodeBlock boundaries, shared by note and semantic references; four spaces or a tab alone cannot mask a valid paragraph continuation. Root fences and HTML still pass through the shared state machine to preserve Obsidian comment rules and the actual opening boundary `fenceOpening` required by Code captions.

Each note Properties save attempt captures the original TFile and its current path, then checks Vault registration identity and path before Vault.process and inside its atomic text callback. The callback rechecks the actual YAML source and the previous plugin field values before writing. A syntax-only change can make a source unsafe to write, such as quoting a plugin key without changing its value. Saves use Obsidian's YAML parser and formatter and preserve the body exactly. Deletion, same-path replacement, a rename while waiting, or an unsafe source retains the unsaved draft and reports an error. A normal rename of the original object before a new attempt, or a valid pending save after switching or closing the control pane, remains supported.

`numbering-engine.ts` owns H1-H9 counters, first displayed numbers, independent note-wide and per-parent skip counts in source order,
counter resets, empty-template structural semantics, exclusions, and skipped-level strategy.
`frontmatter.ts` resolves the single `number-suite` directive list together with read-compatible
legacy fields. It keeps the starting number, note-wide skip count and per-parent skip count distinct, reports conflicts or invalid tokens,
and fails closed when an explicitly requested scheme is unavailable. `scheme-template-validation.ts` enforces template semantics
before a custom scheme can be saved.

`document-semantics.ts` is the pure scanner for the four fixed caption declarations and explicit
same-file `@` references. Caption keywords accept only the canonical-case `Figure:`, `Table:`,
`Equation:`, and `Code:` spellings. Figure/Table must retain non-empty visible title text after a
trailing block ID is removed, while Equation/Code may consist only of one valid block ID. The scanner
skips protected Markdown regions, creates no IDs, treats duplicate targets as ambiguous, and restarts
all four independent caption counters for each source document.
`semantic-display-plan.ts` combines those results with the heading display plan. Heading and complete
typed caption names share one candidate set, so exactly one target must remain. Reference labels use
the alias or target title and include a heading/caption number only when it is visible.

`note-semantics.ts` parses default/explicit footnotes and endnotes, numbers each kind separately in
first-reference order, and reuses numbers for repeated references.
It marks definition continuations indented by two spaces or a tab as protected containers so that
heading, caption, and semantic-reference scanners cannot consume note content. Missing, duplicate,
or canonically conflicting definitions do not enter the display plan.

`document-outline.ts` is a pure projection over the authenticated H1-H9 parser, caption scanner,
and heading display plan. It nests headings by source level, attaches captions to the deepest
preceding heading, removes only the final authored block-ID token from display labels, and emits
source lines for navigation. It neither reads the Vault nor writes Markdown.

`heading-map.ts` builds a heading-only projection on the same authenticated heading parser,
numbering options, and display plan. Captions never count as child headings, and skipped levels attach
to the nearest preceding shallower heading. The left-handle label prefers the virtual number that is
actually displayed, then a reliably recognized visible stored number within the current recognition
scope; the display layer falls back to Hn when neither is available. `heading-map-layout.ts` turns
only that projection plus the session collapse set into a deterministic left-to-right 2D layout and
structure edges; it does not read the Workspace or persist document state.

`heading-map-identity.ts` allocates document-session node IDs and reconciles source lines across
snapshots using unchanged runs and ordered unique-line anchors, including surrounding body text.
Equal-length replacement regions retain line identity for renames and level changes; ambiguous
insertions/deletions receive fresh IDs. IDs never derive from a visible number or title. The view
invalidates pending reads on source-pane changes and keeps saved collapse, temporary search state
and unconstrained canvas translation separate.

<!-- section: interop-api -->
## Consumer interoperability API

The complete source snapshot shares physical lines, code/math/link-metadata protection, note containers and table boundaries. Inline math retains exact ranges within its Markdown inline block; escaped, unmatched and whitespace-delimited dollars do not claim prose. Block equations become independent literal blocks before Markdown container/comment interpretation; minus signs, quote-like or comment-like text on the opening or body lines cannot change ownership after the closing delimiter. Equation interiors contribute no captions or references, while their external Equation carrier can bind captions of any semantic type. Legal table data rows with omitted boundary pipes belong to the table before caption interpretation. The shared table scan recognizes short native GFM delimiters and records caption-carrier eligibility separately; semantic protection uses every recognized table, while caption editing retains its existing minimum delimiter width. A snapshot-local title/typed-caption index retains unique and ambiguous targets; references and heading display results use indexed lookup, within the exact source revision.

Semantic parsing builds one line-to-unique-target-ID index for both reference creation and export; heading display results are also indexed by line. Consumers do not rescan the source or every block owner for each target. The index retains ambiguity from duplicate IDs and multiple IDs on one target, including a duplicate ID beside another unique ID. Existing standalone IDs follow the same zero-or-one-blank-line ownership rule in both consumers. Original case and reference source offsets remain unchanged.

The plugin exposes a read-only `number-suite.interop.v2` API. Given source Markdown and
sanitized note overrides, it returns a JSON-serializable consumer-neutral snapshot: UTF-16 source
ranges, heading and caption targets, resolved same-file references, and the effective enabled
display segments and counters. It exposes no Obsidian, CodeMirror, DOM, or private Number Suite
classes and performs no file write. The snapshot shares the parsers and numbering engine used by
the display plan, so consumers do not re-infer numbers. If a stored prefix must be concealed but a
consumer cannot express removal of that stored prefix, the affected heading is not presented as
losslessly materializable; the consumer must fail closed or use its own safe fallback.

A fully ignored note returns `disabled: true` with empty heading, caption, and reference arrays.
Every exported target range covers its complete physical source line in UTF-16, excluding the line
ending. `authoredText` excludes a trailing block-ID token and may therefore be empty for a legal
ID-only caption such as `Equation: ^energy`. `targetId` reports exactly one unambiguous authored ID,
whether inline or on the supported following standalone line; duplicate or multiple candidate IDs
fail closed to `null`, and references through a duplicated ID are omitted. Display literals retain Number Suite's
general template boundary, including percent characters and literals longer than 32 characters.
A narrower consumer format must validate that boundary in its own adapter. Caption visual
placement, alignment, pills, and tooltips never change these source facts.

Native GFM rows split on unescaped pipes before inline parsing, including pipes inside backticks; an ordinary closed code span does not select Structural Tables syntax. Structural rows (an adjacent `||` delimiter, multiple header rows, or merge markers) retain opaque closed code spans through `markdown-comments.ts` when their structural header width matches. Unmatched backticks do not hide later pipes, and backslashes inside structural code spans do not escape closing backticks. A structural delimiter permits only one internal, adjacent `||`; whitespace-only cells, edge dividers and repeated dividers do not establish table ownership.

<!-- section: display-adapters -->
## Display adapters

The plugin shares a bounded set of exact source revisions among the editor, Reading View, native Outline, heading map, and semantic export. Each revision prepares heading and section topology, inline protection, and semantic targets on demand. Heading calculations are reused only for equivalent effective numbering options. Outline and the heading map project titles and pills from the same display plan. The editor still checks headings against CodeMirror syntax and applies its own selection and composition rules. V2 export still uses whole-note caption ordinals.

## Native Outline and structure editing

The native Outline adapter watches only files shown in an enhanced Outline pane. The projection in `src/integration/native-outline-projection.ts` builds heading and caption rows from that file’s text. Closing the last pane bound to a note, deleting the file, or turning off enhancements releases its source.

The adapter tracks visible heading and caption text, source positions and frontmatter per bound file. A change inside an ordinary prose line can shift later positions without rebuilding numbering. After a line insertion, verified rows keep their labels while Obsidian updates its index. If cached heading positions cannot be matched to this note or its previous verified text, the pane shows Obsidian’s headings until the index catches up. Navigation checks the displayed row against the current file and can translate its position when the structure is unchanged. The plugin keeps the native row children available for restoration and reuses its decorations until the displayed values or the host DOM change.

Enable Obsidian's core Outline plugin first; Number Suite never enables it automatically and provides guidance when unavailable. The ribbon opens Current note directly. Open headings in Obsidian’s Outline. Current note has two tabs, Display & numbering and Edit note text. Existing shortcuts and saved workspaces continue to open the corresponding view.

General provides a default-on Enhance native Outline switch. Turning it off removes enhancements and the map entry while retaining preferences, without enabling core Outline. Its toolbar Display options menu has four shared persistent choices: heading numbers, heading levels when unnumbered, H7–H9, and captions. These affect Outline only; existing saved off values remain off. A filled badge shows the calculated number. A separate outlined badge can show a visible number already written in the heading. If neither is shown, you can display the heading level (H1–H9). Hover identifies its level. Caption leaves keep their type icon, localized ordinal and secondary title, without pills or expand arrows. Native navigation and effective body numbering remain unchanged.

H7–H9 dragging moves a complete section, including prose, captions and descendant headings, only among same-parent, same-level headings. An insertion marker identifies the destination. Changed source is rejected; one bounded editor transaction supports native Undo/Redo. Captions cannot move independently, and H1–H6 native operations stay available.

The native Outline toolbar and Current note header open a map bound to their own source note. The command follows the active note. Adjust structure moves whole sections through a matching editor and an unchanged source snapshot. A move within a parent preserves heading levels. Reparenting requires the separate, default-off preference; it shifts heading levels as a group, preserves the subtree, and supports native Undo/Redo. The operation retains stored numbers and link text.

`NumberSuiteHeadingMapView` is a separate main-workspace `ItemView` opened from native Outline or Current note
or command palette. It uses the same bound-pane source preference and exact source-line navigation,
rendering SVG structure edges in left-to-right or top-to-bottom layout. Pure helpers own structural
depth expansion and anchored viewport zoom math. A card's left handle shows its heading number or Hn
fallback; its right arrow shows the direct-child count when children exist; leaves show neither an arrow nor zero, and the control changes only session-local
branch collapse. The view supports whole-document/selected-subtree scopes, 1/2/3/all depth presets,
search traversal, empty-space panning, Ctrl/Cmd-wheel or two-finger pointer zoom, keyboard zoom/Fit,
and toolbar Fit. Search may temporarily reveal ancestors of matches without changing structural
counts. The map and its move planner derive parentage from the same ATX and Setext sections.
Only ATX headings appear as cards. Setext headings delimit the children of distinct parents even
when the map draws them at the same visible depth. The one-step move buttons require an adjacent
ATX heading with the same parent and level. Interior blocks keep their authored terminators. A move touching the end
of the file retains the full gap between the blocks and the file’s original trailing whitespace and line endings.

Each CodeMirror `EditorView` owns one `ViewPlugin` that confirms scanner candidates against the
syntax tree, distinguishes Live Preview from Source Mode, and uses `Decoration.widget` and
`Decoration.replace` for virtual display and concealment. Concealment is removed when selection
touches a heading. During IME composition, only the selected heading loses its decoration; unrelated
decorations remain visible. Each view caches its effective Properties. Invalid YAML or invalid
Number Suite directives fail closed for both display effects and file operations.

For extension levels 7-9, the syntax-tree adapter trusts only candidates authenticated by the same
protected-region scanner because CommonMark has no native H7-H9 node. Live Preview adds a line
style and conceals the marker outside active editing or composition; Source Mode keeps it visible.

The Reading View postprocessor reads the full source and creates one document numbering plan before
mapping `MarkdownSectionInformation` ranges. DOM changes occur only when source and rendered heading
counts and levels match exactly; concealment also validates exact leading text. Heading content is
never passed to `innerHTML`. An H7-H9 line must map to a standalone paragraph whose visible prefix
still contains the exact extension marker; otherwise the section fails closed.

Caption and reference widgets use the same CodeMirror lifecycle and full-source Reading View cache,
but never enter `TransformPlan` or a display-triggered Editor/Vault mutation path. `caption-objects.ts`
authenticates standalone images, Markdown tables, display equations, and fenced code blocks. Caption
type and carrier type are independent. A candidate graph accepts zero or one intervening blank line
and emits only one-to-one bindings; two blank lines and either-side ambiguity fail closed. Owned
object ranges may include following block IDs, while separate visual ranges stop at the rendered
carrier boundary. Image replacement text remains separate from filename suggestions.
Caption replacements render the whole authored line as one widget; a selection touching the line
removes that replacement so exact source is editable. A direct CodeMirror `StateField`, rather than
a view-plugin decoration callback, supplies every bound caption as a block widget above or below the
carrier visual range. Widget-internal padding owns the compact gap; source and object ranges remain
unchanged. Composition state never suppresses the whole semantic layer: selection filtering reveals
only the active caption or reference, and inactive pills remain. Unbound captions remain line widgets. Reference
decorations replace the complete visual source with a focusable pill and exact source-line target.
Reading View preserves the native Obsidian link element while storing its original text, ARIA, and
removed `@`; cleanup restores all of them. Embedded Markdown is keyed by `context.sourcePath`, so counters and targets never leak
between the embedding file and embedded source. Caption alignment and visual placement remain
independent from whether a virtual caption number is present. Reading View locates carriers by their
actual object kind and records stable comment anchors for display-only movement and cleanup. Code captions in separate native sections use reversible visual offsets only when the adjacent carrier section matches the exact planned source lines; native section order stays intact and both offsets are removed on cleanup. Image and caption tooltip metadata feeds one document-level
structured tooltip controller and is removed during cleanup.

Footnotes and endnotes also enter only the display decoration plan. CodeMirror replaces visible
reference and definition labels, but drops a replacement whenever the selection touches its source
range so the stored marker becomes editable. Note widgets return pointer events to CodeMirror.
Only definition replacements use a higher-priority decoration facet than native punctuation masks,
so the complete label survives extension removal and re-registration. Reference, heading and caption
decorations retain their existing precedence; mode and settings changes clear the definition set too.
Reading View preserves Obsidian's native footnote links and list structure and stays unchanged unless
source-plan and rendered-node counts match exactly. Cleanup restores original visible text, ARIA
labels, and list values on reprocessing, view changes, and plugin disable.

<!-- section: file-mutations -->
## File mutations

Current-note work creates an immutable `TransformPlan`, then revalidates file, the uniquely matching
editor view, and source at confirmation before applying one editor transaction. This remains true
when the action starts from a focused sidebar. Current-note, caption, and stable-reference actions pin the original registered TFile, editor binding, source mode, and exact text. Before any deferred write, every open Markdown pane at the same path must still refer to that file object and show the previewed source; an unreadable or divergent peer rejects the action. After a successful write, focus restoration also tolerates peers awaiting the host refresh from that exact original source. File-info callbacks, with or without an editor property, must resolve to a connected source-mode MarkdownView in the current workspace with the same file and editor objects. A retained editor reference alone is insufficient. Their menu and modal callbacks share a per-instance abort signal; unload closes those modals and rejects new editor or clipboard operations. Clipboard dispatch checks that signal again after the editor transaction, since synchronous host listeners can unload the plugin during that transaction. An already dispatched clipboard operation may settle, without a late notice or focus change. Batch previews use open editor buffers and require the on-disk revisions to match at confirmation. Let Obsidian finish saving edits before confirming. Batch work plans every
file, shows an aggregate preview, revalidates all sources, persists a bounded recovery snapshot,
then performs exact-content conditional replacements. Failure rolls back only files that still
contain plugin output. Concurrent edits are preserved and recovery remains available.

Caption context actions use a separate pure `CaptionInsertionPlan`. The scanner accepts only
standalone image syntax, a validated top-level Markdown table, a display equation, or a fenced code
block at the actual context-menu position (with cursor fallback), excludes inline/table-cell and
protected containers, and suppresses adjacent captions of every semantic type. A case-only adjacent keyword becomes
a bounded normalization plan; a legacy Figure below its image becomes a bounded relocation plan.
The modal collects and previews one
single-line title; confirmation revalidates the file path, entire editor source, and original target
before applying exactly one editor change.

`CaptionCarrierMenuBridge` observes Structural Tables' public owned-widget host and versioned source snapshot. Version `1` requires `data-structural-source-version`, `data-structural-source-from`, `data-structural-source-to`, `data-structural-source-path`, and `data-structural-source`. Offsets are UTF-16; the exclusive end omits the last line ending and any external block-ID line. The original table text must exactly equal the current editor slice, the path must match, and Number Suite must recognize a table with those exact visual bounds. An ordinal is never a write target. Legacy, incomplete, stale, unsupported, or unknown-version snapshots produce a disabled menu explanation with a Source-mode editing alternative. A valid table that already has a correctly placed caption needs no action. Both plugins remain independently installable; no provider runtime import is used.

The context-menu bridge keeps document capture and direct target bubble listeners so host or plugin propagation stops remain compatible. Each target belongs to a MarkdownView child component, released on removal or movement across views; same-view detach/reattach does not duplicate binding. Closing a popout releases its document child, observer and remaining targets. Plugin unload uses the same cleanup path.

Caption normalization and relocation preserve authored indentation, inline ID suffixes and supported following standalone IDs. The edit moves the complete caption identity, while retaining separate object IDs and original reference tokens. Relocation is unavailable for multiple standalone ID lines or comment-decorated ID lines that the current binding grammar cannot preserve. The final result must still bind the caption to the same object; a blank line already consumed before a standalone ID is not added again between the moved ID and object.
Both target discovery and plan construction reject relocation when anything other than whitespace
remains between the recognized object and caption ranges, including a second standalone object ID.

Stable-reference context actions use a separate pure `StableReferencePlan`. Target recognition is
limited to the heading or fixed caption at the actual context-menu position. An existing unique inline ID or
standalone ID within one following blank line produces no write. Ambiguous ownership refuses the action.
Otherwise the plan generates a collision-safe ID at the valid target
position (inline on captions, following line for headings), exact
before/after preview, and readable aliased `@[[#^id|title]]` link. Confirmation revalidates the file,
full source, target, and generated ID before one editor transaction; clipboard output follows the
explicit user action.

The Reading View DOM ownership maps, caption origins, reversible offsets, and cleanup are isolated in `reading-dom-lifecycle.ts`. The postprocessor still validates source bindings and consumes the shared semantic plan; cleanup never writes Markdown.

The batch command builds the preview and presents typed transaction outcomes. The Obsidian batch execution adapter owns file binding, recovery, Apply, Undo, and compensation. Batch settlement uses an App-owned queue keyed by `Symbol.for("number-suite.batch-settlement.v1")`, so a new plugin module cannot read or replace recovery until an earlier owner settles. Disposal checks precede forward file writes and run again inside `Vault.process`; dispatched writes finish, then exact compensation and recovery persistence settle under the same owner. Compensation bypasses the forward-lifecycle guard but retains identity and exact-content checks. A disposed owner emits no new notices.

Single-note commands and sidebar actions share one immutable transform-plan path and the sidebar preview renderer. The internal preview page holds its original TFile, editor and source snapshot independently of active-note changes. Apply revalidates the exact binding and source; stale previews remain visible with an error and must be rebuilt. Cancel or success returns to Current note. Batch previews retain their wide modal and reuse the same itemized preview component.

<!-- section: persistence -->
## Persistence

`data.json` stores schema-versioned settings only. Settings controls, the native Outline menu, and commands apply changes to the current settings draft through the same persistence path. The effect of each change determines which views refresh. Outline-only options refresh Outline, and the map reparenting option refreshes the map. A serialized save coordinator coalesces frequent
updates and exposes pending, failure, and retry state. Loads, saves and the final unload retry reserve their order immediately in an App-level queue keyed by plugin identity. A new instance waits for accepted old-instance saves and the final retry; a closed session rejects new settings and unknown schemas remain read-only. Actual host storage scheduling still requires separate acceptance. Batch snapshots are kept separately in `recovery.json` and `recovery.pending.json`. The first snapshot is written to `recovery.initial.json` in a schema-versioned envelope and verified before writing and verifying the normal slot. The complete initial copy is retained until normal-slot verification succeeds; this does not depend on an atomic adapter rename. Loading prefers valid normal slots and uses a complete initial copy only when neither normal slot is valid. An incomplete initial copy alone is replaceable because no note write has started; invalid normal slots without a complete fallback still block recovery. Complete unsupported initial envelopes remain read-only. Later writes use the inactive normal slot and verify its bytes. Clearing removes fallback copies before the authoritative record, so interrupted cleanup retains recoverable data. Old random staging files are neither loaded nor automatically deleted. Settings reset preserves all recovery paths. The App-owned settlement queue covers plugin reloads in that App; the adapter does not provide a cross-process compare-and-swap or storage durability guarantee. Plugin startup constructs a lazy recovery session
without reading recovery files. The first batch commit boundary or batch-undo request single-flights
that load before any recovery state is read or replaced. Templates retired by custom-scheme edits or
deletion enter cleanup history until explicitly cleared.

Markdown scanners share block protection and offset-preserving inline comment ranges. Caption
source content remains separate from the masked text used to detect references and block IDs.
Per-file note-save coordinators retain failed committed drafts across pane lifetimes. A semantic
three-way merge preserves independent edits and rejects divergent same-field changes unless the
user explicitly chooses their draft. Recovery loading selects the latest valid revision and also accepts legacy recovery files. An unreadable file blocks recovery until the adapter can read it.

<!-- section: release-boundary -->
## Build and release boundary

The build externalizes Obsidian and CodeMirror host modules and emits only `dist/main.js`,
`dist/manifest.json`, and `dist/styles.css`. Source gates, candidate contracts, and version contracts
do not replace isolated-vault host acceptance. Publication requires separate authorization and uses this repository's workflow.

<!-- section: change-rules -->
## Change rules

- `src/core` cannot import Obsidian, browser globals, or Node runtime modules.
- File writes consume only immutable plans that passed preview and stale-content validation.
- Broader cleanup recognition requires false-positive tests first.
- New settings need sanitization, cloning, persistence, and a UI contract.
- Interoperability schema changes require a version bump and host-neutral plain-data results.
- Changes to Chinese architecture, product, or UX sources synchronize English and pass docs checks.

Heading Map, the native Outline, caption tooltips, and batch preflight read the displayed Markdown in Reading view. Heading Map and native Outline moves check that the selected editor still belongs to a mounted editing pane for the original file, and that every open pane for that path displays the planned source. They then apply one bounded editor transaction.
