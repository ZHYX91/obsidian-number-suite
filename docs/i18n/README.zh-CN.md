# Number Suite

[English](../../README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md) · [Русский](README.ru.md) · [Tiếng Việt](README.vi.md) · [العربية](README.ar.md)

打开**显示虚拟序号**即可在界面给标题编号，而不改写标题正文。Number Suite 还能为题注、引用、脚注和尾注显示编号。要把计算出的标题序号写入 Markdown，请另行执行**写入序号**或**重新编号**，查看预览并确认。已经写在笔记里的标题序号也可以只隐藏、不删除。所有操作都在本地完成。

<!-- section: requirements-and-compatibility -->
## 要求与兼容性

- Obsidian `1.12.7` 或更高版本。
- 支持桌面版和 Android 版 Obsidian。
- 当前未验证 iOS 行为。

<!-- section: installation -->
## 安装

### 第三方插件市场

在 Obsidian 中打开**设置 → 第三方插件 → 浏览**，搜索 **Number Suite**，安装并启用。
如果当前目录中尚未显示，请按下文手动安装。

### 手动安装

从 [GitHub Releases](https://github.com/ZHYX91/obsidian-number-suite/releases) 下载版本 ZIP，解压后把 `number-suite` 文件夹放进 `.obsidian/plugins/`。也可以将同一版本的 `main.js`、`manifest.json` 和 `styles.css` 放进 `.obsidian/plugins/number-suite/`。重新加载 Obsidian 并启用插件，不要混用不同版本的文件。

**手动升级：** 在现有插件文件夹中，仅用同一版本的 `main.js`、`manifest.json` 和 `styles.css` 替换对应文件。保留 `data.json`，以保留设置。如有 `recovery.json`、`recovery.pending.json` 或 `recovery.initial.json`，也请保留；这些文件保存批处理的撤销／恢复数据，升级时不要覆盖或删除。

<!-- section: usage -->
## 使用方法

打开一篇含有二级标题（如 `## 结果`）的 Markdown 笔记。在**设置 → Number Suite → 标题编号**开启**显示虚拟序号**，切到实时预览或阅读视图即可看到序号。

要把序号写进文件，请在编辑模式打开笔记，从命令面板运行**打开当前笔记控制面板**，切到**修改正文**并选择**向当前笔记写入标题序号**。检查预览里的笔记和改动，再决定是否应用。修改标题文字可能影响已有的标题链接。

| 源文件状态 | 期望结果 | 操作 | 是否改写标题正文 |
|---|---|---|---|
| 没有实体序号 | 只在 Obsidian 中显示 | 开启虚拟序号 | 否 |
| 没有实体序号 | 保存计算序号 | 写入标题序号 | 是 |
| 已有实体序号 | 只在界面隐藏 | 开启隐藏 | 否 |
| 已有实体序号 | 替换为计算显示序号 | 同时开启虚拟序号和隐藏 | 否 |
| 已有实体序号 | 从文件移除 | 清理标题序号 | 是 |

单篇笔记的显示选项会保存到笔记属性中。如果打开写入预览后又编辑了笔记，请重新预览。

预览按文件折叠，并在文件名旁显示变更与警告数量。展开文件后可继续加载，查看全部结果。停用插件后，正在保存的笔记可能仍会保存完成。如果你又编辑了这篇笔记，导致插件无法撤销刚才的改动，请保留插件目录中已有的 `recovery.json`、`recovery.pending.json` 和 `recovery.initial.json`，检查笔记后再尝试撤销。

全局的「已有序号识别范围」决定哪些标题序号可以隐藏。可选仅隐藏带 Number Suite 来源标记的序号、
隐藏匹配已知方案的序号（默认），或也隐藏常见手写编号。每篇笔记可以单独设定是否隐藏。

要在大纲中跳转到标题和题注，请启用 Obsidian 核心插件**大纲**。在大纲工具栏的**显示选项**中可选择要显示的标签。

从命令面板选择**打开标题思维导图**即可浏览笔记。要调整章节顺序，先开启**调整结构**。要把整节移到另一标题下面，先在**显示与外观 → 允许更换标题的父章节**打开开关（默认关闭），再拖到目标标题中央，或选择**移动章节**指定位置。移动会修改 Markdown，可以撤销。

### H7-H9 扩展标题

行首精确写七、八或九个 `#` 可以让 Number Suite 编号和导航更深层的标题。这不是 Obsidian 原生标题语法；需要跨插件稳定引用时，应使用明确的区块 ID。

### 题注与对应对象

在对象附近独立写一行 `Figure:`、`Table:`、`Equation:` 或 `Code:`。显示编号和视觉位置调整不会重写笔记；明确创建或移动题注则可能写入 Markdown。无法唯一匹配对象时，题注保持未绑定，不会猜测。

### 同文件交叉引用

使用 `@[[#标题]]` 或 `@[[#Figure: Architecture]]` 显示同一笔记的引用。**复制交叉引用**会复用已有区块 ID，必要时在预览确认后才新增 ID；普通 Wiki 标题链接编号默认关闭，可选择在实时预览和阅读视图为同文件 `[[#标题]]` 与 `[[笔记#标题]]` 增加编号，保留别名及原生交互。跨文件、块、嵌入和普通 Markdown 链接不增强。单击显式引用跳转，F2 或移动端源码编辑入口可编辑原文。

### 脚注与尾注

`[^id]`／`[^footnote:id]` 和 `[^endnote:id]` 分别计数；只显示编号不会修改原始定义。

完整语法、对象绑定歧义、区块 ID 及编辑器行为，请查阅[编号、题注与交叉引用进阶指南](../advanced.zh-CN.md)。

<!-- section: screenshots -->
## 界面截图

### 不修改笔记，也能显示编号

同时查看虚拟标题序号、题注编号、同文件引用、脚注和尾注，不修改 Markdown 源文件。

![Number Suite 纯显示标题、题注、引用、脚注和尾注编号](../assets/number-suite-document-numbers-en.png)

### 批量修改前先查看预览

展开文件可以看到哪些编号会改变，以及需要留意的警告。图中用示例笔记演示批量预览。

![Number Suite 标题序号写入预览](../assets/number-suite-write-preview-en.png)

<!-- section: features -->
## 功能

- 显示、隐藏标题序号，或将序号写进笔记。写入、清理或重新编号前，可以预览当前笔记、文件夹或全库的改动。
- 选择内置编号方案，也可以自定义方案，或为一篇笔记单独指定方案和起始编号。
- 在原生大纲中跳转到标题和题注，或用思维导图浏览章节。
- 为图片、表格、公式、代码、脚注和尾注编号；在同一篇笔记中引用标题或题注。

<!-- section: settings -->
## 设置

在 **设置 → Number Suite → 常规** 中，可以打开 **使用指南** 或 **报告问题**。

设置分为七个选项卡：常规、标题编号、题注、链接与引用、脚注与尾注、写入与清理、显示与外观。批量操作的选项在**写入与清理**中。

**导出 Word 文档：** 本插件的题注、交叉引用、七至九级标题和带类型的尾注使用了部分 Markdown 扩展语法。Windows/Linux 桌面端可使用 [DocWen Assistant](https://github.com/ZHYX91/obsidian-docwen-assistant/blob/main/docs/i18n/README.zh-CN.md) 搭配另行安装的本机 DocWen 导出，并在 **DocWen → 设置 → 解析 Markdown**中开启所需的**输入扩展**。Word 导出编号遵循 DocWen 本次转换的设置，不一定与 Obsidian 中显示的序号相同。

### 序号方案

选中编号方案，只会更新启用了虚拟序号的界面显示，**不会把序号写进 Markdown**。要真正修改笔记，还得另外执行“写入序号”或“重新编号”，检查预览并确认。

除了原有的层级编号、中国公文编号和法律条文编号，现在还可以选择繁体中文、日文、韩文、阿拉伯—印度数字等章、节样式。这些是**可自行选用的排版习惯示例，不代表每个国家或场景的强制标准**。插件可以根据界面语言提示适合的方案，但不会替你切换；改变界面语言也不会改变当前编号方案。

### 清理与来源标记

清理预览先采用已保存的默认范围，并允许为本次操作选择来源标记、已知模板或更宽的常见
人工序号范围。默认会保留有歧义的小数、版本号、年份、日期和单位数量前缀。

可选的 U+2060 来源标记可精确标识插件写入的序号。它属于实验功能且默认关闭，因为不可见
字符可能影响互操作、复制文本和标题链接。专用命令可以移除标记而保留可见序号。

### 按笔记 Properties 覆盖

“当前笔记”的虚拟编号、已写入编号显示与方案分别继承或覆盖，并自动显示状态。在“起始与跳过”中按需添加级别规则。“移除规则”清除本级的起始编号和所有跳过设置。标题栏更多菜单可以停用本笔记并保留配置，也可全部恢复全局。写入与清理从“修改正文”启动预览。未修改的笔记不会得到插件 Properties。
将控制项改回“跟随全局”会删除对应属性；“全部恢复”会移除全部 Number Suite 覆盖，
并保留无关 Properties。

模板语法、笔记属性写法和跳过章节的例子见[进阶编号指南](../advanced.zh-CN.md)。

<!-- section: limitations -->
## 限制

- 一个 Markdown 文件只有一套最终生效的序号方案，不支持章节局部切换方案。
- 题注计数和语义引用解析也以单个 Markdown 文件为作用域。嵌入文件使用自己的源码和计数；
  不识别跨文件语义引用。
- 使用 DocWen 转换时，题注类型和被标注对象可以不同：例如，`Figure:` 可以描述一张表格，
  但 Word 中仍会保留表格结构。具体转换结果受 DocWen 选项影响，分享前请检查生成的文档。
- 脚注和尾注采用彼此独立的文件级计数器。注释锚点、导航、布局和定义渲染仍由 Obsidian
  管理；插件只改变经过校验的可见标签。
- 处理顶层 ATX H1-H6，以及 Number Suite/DocWen 的 H7-H9 扩展标题。Setext 标题、块引用、
  列表、注释、frontmatter、围栏代码和 HTML 块都不是编号目标；Obsidian 原生标题索引仍以
  宿主自身支持的语法为准。
- 列表和引用块里的标题、题注不参与整篇编号。其中普通正文的脚注和交叉引用仍可使用，
  围栏代码示例保持原样。
- 不支持 Canvas、Backlinks、Search Results 或 PDF 导出集成；原生大纲增强属于支持范围。
- Source Mode 装饰默认关闭，使实体 Markdown 始终直接可见。
- 阅读视图隐藏只改变可见文本，不改变标题 DOM `id`；锚点仍跟随实体标题。
- 如果第三方渲染器改变标题数量或层级，阅读视图会对该区块失败关闭。

<!-- section: privacy-and-security -->
## 隐私与安全

Number Suite 完全在本地运行，不包含联网、遥测、分析、广告、远程字体或远程资源。虚拟
显示和视觉隐藏路径不会调用文件写入 API。

打开批处理工具时，Number Suite 会枚举 Vault 的文件夹树和 Markdown 文件列表，以筛选
用户选择的范围、排除已配置的文件夹，并在写入前生成精确预览。

当前笔记的标题变换使用一次编辑器事务；按笔记设置另外保存到 Properties。批处理会预览全部目标、重新校验精确内容、保存有界恢复
数据，并避免覆盖并发编辑。这些检查会阻止插件应用已经过期的预览。一次修改多篇笔记时，请保留平时使用的备份。

请通过 [GitHub Security Advisories](../../SECURITY.md) 报告安全或数据丢失问题，不要附带
私有 Vault 内容。

<!-- section: development -->
## 开发

使用 Node.js `24.19.0` 和 npm `11.17.0`。

```bash
npm ci
npm run check
```

项目文档：

- [产品需求](../product-requirements.zh-CN.md)
- [UX 规格](../ux-spec.zh-CN.md)
- [架构](../architecture.zh-CN.md)
- [测试策略](../testing-strategy.zh-CN.md)

项目链接：

- [贡献指南](../../CONTRIBUTING.md)
- [安全策略](../../SECURITY.md)
- [变更记录](../../CHANGELOG.md)

<!-- section: support -->
## 支持

- [Q&A](https://github.com/ZHYX91/obsidian-number-suite/discussions/categories/q-a)：使用和配置问题。
- [Ideas](https://github.com/ZHYX91/obsidian-number-suite/discussions/categories/ideas)：尚待讨论的功能与工作流想法。
- [Show and tell](https://github.com/ZHYX91/obsidian-number-suite/discussions/categories/show-and-tell)：技巧、工作流和参考实现。

请通过 [GitHub Issues](https://github.com/ZHYX91/obsidian-number-suite/issues/new/choose) 报告可复现问题
或提出功能建议。请提供插件和 Obsidian 版本、操作系统、最小化的合成 Markdown、所选方案及
精确操作。不要附带私有 Vault 内容。

<!-- section: license -->
## 许可证

[MIT](../../LICENSE)
