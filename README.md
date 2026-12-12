# Number Suite

[English](https://github.com/ZHYX91/obsidian-number-suite/blob/main/README.md) · [简体中文](https://github.com/ZHYX91/obsidian-number-suite/blob/main/docs/i18n/README.zh-CN.md) · [繁體中文](https://github.com/ZHYX91/obsidian-number-suite/blob/main/docs/i18n/README.zh-TW.md) · [日本語](https://github.com/ZHYX91/obsidian-number-suite/blob/main/docs/i18n/README.ja.md) · [한국어](https://github.com/ZHYX91/obsidian-number-suite/blob/main/docs/i18n/README.ko.md) · [Deutsch](https://github.com/ZHYX91/obsidian-number-suite/blob/main/docs/i18n/README.de.md) · [Français](https://github.com/ZHYX91/obsidian-number-suite/blob/main/docs/i18n/README.fr.md) · [Español](https://github.com/ZHYX91/obsidian-number-suite/blob/main/docs/i18n/README.es.md) · [Português (Brasil)](https://github.com/ZHYX91/obsidian-number-suite/blob/main/docs/i18n/README.pt-BR.md) · [Русский](https://github.com/ZHYX91/obsidian-number-suite/blob/main/docs/i18n/README.ru.md) · [Tiếng Việt](https://github.com/ZHYX91/obsidian-number-suite/blob/main/docs/i18n/README.vi.md) · [العربية](https://github.com/ZHYX91/obsidian-number-suite/blob/main/docs/i18n/README.ar.md)

Turn on **Show virtual numbers** to display heading numbers without rewriting heading text. Number Suite can also display numbers for captions, references, footnotes, and endnotes. To put heading numbers into Markdown, run **Write numbers** or **Renumber** separately, review the preview, and confirm. You can also hide numbers already written in a note without deleting them. Everything runs locally.

<!-- section: requirements-and-compatibility -->
## Requirements and compatibility

- Obsidian `1.12.7` or later.
- Desktop and Android Obsidian.
- iOS behavior is not currently verified.

<!-- section: installation -->
## Installation

### Community Plugins

Open **Settings → Community plugins → Browse**, search for **Number Suite**, install it, and enable
it. If it is not available in your catalog, use the manual installation below.

### Manual installation

Download the versioned ZIP from [GitHub Releases](https://github.com/ZHYX91/obsidian-number-suite/releases), extract it, and place the `number-suite` folder inside `.obsidian/plugins/`. You can also place `main.js`, `manifest.json`, and `styles.css` from the same release in `.obsidian/plugins/number-suite/`. Reload Obsidian and enable the plugin. Do not mix files from different versions.

**Manual upgrades:** Replace only `main.js`, `manifest.json`, and `styles.css` in the existing plugin folder with files from the same release. Keep `data.json` to preserve your settings. Also keep any existing `recovery.json`, `recovery.pending.json`, and `recovery.initial.json` files: they store batch undo/recovery data. Do not overwrite or delete them during an upgrade.

<!-- section: usage -->
## Usage

Open a Markdown note with a heading such as `## Results`. In **Settings → Number Suite → Heading numbering**, turn on **Show virtual numbers**. Open Live Preview or Reading View to see the result.

To save the numbers in the file, open the note in editing mode and run **Open current note controls**. In **Edit note text**, choose **Write numbers to current note**, check the note and proposed changes, then apply. Changing heading text can break existing links to that heading.

| Source state | Desired result | Action | Rewrites heading text |
|---|---|---|---|
| No stored number | Show a number only in Obsidian | Enable virtual numbers | No |
| No stored number | Save calculated numbers | Write heading numbers | Yes |
| Stored number | Hide it visually | Enable concealment | No |
| Stored number | Replace it with a calculated display number | Enable virtual numbers and concealment | No |
| Stored number | Remove it from the file | Remove heading numbers | Yes |

Per-note display choices are saved in Properties. When a note changes after you open a write preview, open a fresh preview before applying.

Previews group changes and warnings by file, with counts beside each filename. Expand a file and use its load-more button to inspect all results. Disabling the plugin stops further batch changes. A note that was already saving may finish. If you edited it before Number Suite could undo that change, keep the plugin’s recovery files (`recovery.json`, `recovery.pending.json`, and `recovery.initial.json`, if present) and check the note before trying Undo again.

The global stored-number recognition setting controls which heading prefixes can be hidden.
It offers three options: Number Suite markers only, numbers matching known schemes (the default),
or also common handwritten numbers. Each note can override whether to hide stored numbers.

Enable Obsidian’s core **Outline** plugin to navigate headings and captions there. In its toolbar, use **Display options** to choose which labels to show.

Run **Open heading mind map** to browse the note. To reorder sections, turn on **Adjust structure**. To move a whole section under a different heading, first enable **Display & appearance → Allow changing a heading’s parent** (off by default). Drop it on the new parent or select **Move section** to choose a destination. This changes the Markdown and supports Undo.

### Extended H7–H9 headings

Exact runs of seven, eight, or nine opening `#` characters extend the levels that Number Suite can number and navigate. These levels are not native Obsidian headings; use stable block IDs for links that must also work outside the plugin.

### Captions and objects

Write a standalone `Figure:`, `Table:`, `Equation:`, or `Code:` caption beside its object. Displaying its number or moving a bound caption visually does not rewrite the note; explicitly creating or relocating a caption does. Ambiguous object bindings remain unbound rather than guessed.

### Same-file cross references

Use `@[[#Heading]]` or `@[[#Figure: Architecture]]` for a display-only reference within the current note. **Copy cross-reference** can reuse a stable block ID or offer one carefully previewed write before creating it. Ordinary Wiki heading numbering is separately opt-in and off by default. When enabled, same-file `[[#Heading]]` and `[[Note#Heading]]` links gain inert number labels in Live Preview and Reading View while keeping aliases and native interactions. Cross-file, block, embed and ordinary Markdown links are excluded. Single-click explicit references to navigate; use F2 or the mobile source-edit action to edit their source.

### Footnotes and endnotes

`[^id]` / `[^footnote:id]` and `[^endnote:id]` have separate display counters. Display-only numbering does not rewrite their definitions.

For exact syntax, object-placement ambiguity, IDs and editor behavior, read the [advanced numbering, captions and references guide](https://github.com/ZHYX91/obsidian-number-suite/blob/main/docs/advanced.md).

<!-- section: screenshots -->
## Screenshots

### See numbering without changing a note

See virtual heading numbers, caption numbers, same-file references, footnotes, and endnotes together
without changing the stored Markdown.

![Number Suite display-only heading, caption, reference, footnote, and endnote numbers](https://raw.githubusercontent.com/ZHYX91/obsidian-number-suite/main/docs/assets/number-suite-document-numbers-en.png)

### Preview a batch before writing to Markdown

Expand a file to see which numbers will change and check its warnings. This example shows the batch preview with sample notes.

![Number Suite preview of heading number writes](https://raw.githubusercontent.com/ZHYX91/obsidian-number-suite/main/docs/assets/number-suite-write-preview-en.png)

<!-- section: features -->
## Features

- Show, hide, or write heading numbers. Preview any write, cleanup, or renumbering before applying it to a note, folder, or vault.
- Choose a numbering scheme, make your own, or override the scheme and starting number for one note.
- Navigate headings and captions in the native Outline or browse headings in a mind map.
- Number figures, tables, equations, code listings, footnotes, and endnotes. Link to headings and captions in the same note.

<!-- section: settings -->
## Settings

Open **Settings → Number Suite → General** for the **User guide** and **Report an issue** links.

The seven settings tabs are General, Heading numbering, Captions, Links & references, Footnotes & endnotes, Write and cleanup, and Display & appearance. Open **Write and cleanup** to change batch options.

**Exporting to Word:** Number Suite uses optional Markdown extensions for captions, references, H7–H9 headings, and typed endnotes. [DocWen Assistant](https://github.com/ZHYX91/obsidian-docwen-assistant) can export through a separately installed local DocWen application on Windows/Linux desktop. Enable the needed **input** extensions in **DocWen → Settings → Parse Markdown**; Word-export numbering follows DocWen's selected conversion options, not necessarily the numbers visible in Obsidian.

### Numbering schemes

The selected scheme controls both virtual display and any later file operation, but **selecting a scheme does not write to the note**. The display updates immediately only where virtual numbering is enabled. Writing or renumbering still requires a separate command, preview, and confirmation.

Alongside the existing hierarchical, Chinese-official and legal schemes, there are optional Traditional Chinese, Japanese, Korean and Arabic-Indic chapter/section styles. These are **examples of writing conventions, not national standards for every document**. The plugin may suggest a scheme based on interface language, but never silently selects it, and changing interface language never changes your scheme. You can choose any scheme regardless of interface language.

### Cleanup and source markers

The cleanup preview starts from the saved default scope and lets you choose source markers, known
templates, or the broader common-manual-number scope for that operation. Ambiguous decimals,
versions, years, dates, and measurement-like prefixes are preserved by default.

Optional U+2060 source markers make plugin-written numbers exact to identify. They are experimental
and disabled by default because invisible characters can affect interoperability, copied text, and
heading links. A dedicated command removes markers while retaining visible numbers.

### Per-note Properties

Current note offers independent inheritance for virtual numbers, stored-number visibility and scheme, with an automatic status. Under **Starts & skips**, add a rule for the heading level you want to change. **Remove rule** clears every field for that level. The header menu can disable the note while retaining overrides. **Edit note text** contains write and cleanup actions with previews. Untouched notes receive no
plugin Properties. Returning a control to **Follow global** deletes that property; **Restore all**
removes every Number Suite override and preserves unrelated Properties.

For custom template syntax, YAML examples, and skip rules, see [Advanced numbering rules](https://github.com/ZHYX91/obsidian-number-suite/blob/main/docs/advanced.md).

<!-- section: limitations -->
## Limitations

- One Markdown file has one effective numbering scheme; section-local scheme switching is not
  supported.
- Caption counters and semantic-reference resolution are also scoped to one Markdown file. Embedded
  files use their own source and counters; cross-file semantic references are not recognized.
- When using DocWen, caption labels and the object they describe remain distinct: for example,
  a `Figure:` caption can describe a table while the table remains a table in Word. The resulting
  document depends on the selected conversion options and should be reviewed before sharing.
- Footnote and endnote counters are independent and file-scoped. Obsidian still owns note anchors,
  navigation, layout, and definition rendering; the plugin changes only validated visible labels.
- Top-level ATX H1-H6 plus Number Suite/DocWen H7-H9 extension headings are handled. Setext
  headings, blockquotes, lists, comments, frontmatter, fenced code, and HTML blocks are not
  numbering targets. Native Obsidian heading indexes remain limited to their own supported syntax.
- Headings and captions inside lists or blockquotes do not enter document numbering. Ordinary
  footnote and cross-reference links in their text still work; fenced code examples stay unchanged.
- Canvas, Backlinks, Search Results, and PDF export integration are not
  supported. Number Suite enhances native Outline for H1-H9 and captions.
- Source Mode decorations are disabled by default so stored Markdown remains directly visible.
- Reading View concealment changes visible text, not the heading DOM `id`; anchors still follow the
  stored heading.
- If a third-party renderer changes heading count or levels, Reading View fails closed for that
  section.

<!-- section: privacy-and-security -->
## Privacy and security

Number Suite runs locally and contains no networking, telemetry, analytics, advertisements,
remote fonts, or remote assets. Virtual display and concealment never call file-write APIs.

Opening a batch tool enumerates the Vault's folder tree and Markdown file list so Number Suite can
filter the chosen scope, exclude configured folders, and produce an exact preview before writing.

Current-note heading transforms use one editor transaction. Per-note settings are saved separately in Properties. Batch operations preview all targets, revalidate
their exact content, persist bounded recovery data, and avoid overwriting concurrent edits. These
safeguards stop the plugin from applying an outdated preview. Keep your usual backups when making changes across many notes.

Report security or data-loss concerns through [GitHub Security Advisories](https://github.com/ZHYX91/obsidian-number-suite/blob/main/SECURITY.md) without
including private vault content.

<!-- section: development -->
## Development

Use Node.js `24.19.0` and npm `11.17.0`.

```bash
npm ci
npm run check
```

Project documents:

- [Product requirements](https://github.com/ZHYX91/obsidian-number-suite/blob/main/docs/product-requirements.md)
- [UX specification](https://github.com/ZHYX91/obsidian-number-suite/blob/main/docs/ux-spec.md)
- [Architecture](https://github.com/ZHYX91/obsidian-number-suite/blob/main/docs/architecture.md)
- [Testing strategy](https://github.com/ZHYX91/obsidian-number-suite/blob/main/docs/testing-strategy.md)

Project links:

- [Contributing guide](https://github.com/ZHYX91/obsidian-number-suite/blob/main/CONTRIBUTING.md)
- [Security policy](https://github.com/ZHYX91/obsidian-number-suite/blob/main/SECURITY.md)
- [Changelog](https://github.com/ZHYX91/obsidian-number-suite/blob/main/CHANGELOG.md)

<!-- section: support -->
## Support

- [Q&A](https://github.com/ZHYX91/obsidian-number-suite/discussions/categories/q-a): Usage and configuration questions.
- [Ideas](https://github.com/ZHYX91/obsidian-number-suite/discussions/categories/ideas): Early feature and workflow ideas.
- [Show and tell](https://github.com/ZHYX91/obsidian-number-suite/discussions/categories/show-and-tell): Tips, workflows, and reference implementations.

Use [GitHub Issues](https://github.com/ZHYX91/obsidian-number-suite/issues/new/choose) for reproducible bugs
and feature requests. Include plugin and Obsidian versions, operating system, minimal synthetic
Markdown, the selected scheme, and the exact action taken. Do not attach private vault content.

<!-- section: license -->
## License

[MIT](https://github.com/ZHYX91/obsidian-number-suite/blob/main/LICENSE)
