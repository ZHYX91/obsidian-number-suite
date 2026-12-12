# Number Suite

[English](../../README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md) · [Русский](README.ru.md) · [Tiếng Việt](README.vi.md) · [العربية](README.ar.md)

O Number Suite mostra números em títulos, legendas, referências, notas de rodapé e notas de fim no Obsidian. A exibição na tela não modifica o Markdown. Gravar os números no texto é uma operação separada.

Este é um **guia resumido** para tarefas comuns. Os detalhes sobre H7–H9, vínculo entre legendas e objetos, referências estáveis, notas de rodapé e notas finais ficam nos guias avançados em [inglês](../advanced.md) e [chinês simplificado](../advanced.zh-CN.md).

<!-- section: installation -->
## Instalação

Requer Obsidian 1.12.7 ou mais recente no computador ou Android. O funcionamento no iOS ainda não foi verificado.

1. Em Configurações → Plugins não oficiais → Procurar, procure Number Suite, instale e ative.
2. Para instalar manualmente, baixe o ZIP da versão em [GitHub Releases](https://github.com/ZHYX91/obsidian-number-suite/releases) e coloque a pasta extraída `number-suite` em `.obsidian/plugins/`. Você também pode copiar `main.js`, `manifest.json` e `styles.css` da mesma versão para `.obsidian/plugins/number-suite/`.
3. Recarregue o Obsidian e ative o plugin. Não misture arquivos de versões diferentes.

**Atualização manual:** Na pasta existente do plugin, substitua apenas `main.js`, `manifest.json` e `styles.css` por arquivos da mesma versão. Preserve `data.json` para manter suas configurações. Preserve também os arquivos `recovery.json`, `recovery.pending.json` e `recovery.initial.json`, se existirem: eles contêm dados para desfazer e recuperar operações em lote. Não os sobrescreva nem exclua durante a atualização.

<!-- section: quick-start -->
## Comece por aqui

Abra uma nota Markdown e execute **Abrir controles da nota atual** na paleta de comandos. O painel lateral da nota atual abre mesmo com a barra de ícones oculta.

1. Em **Configurações → Number Suite → Numeração de títulos**, ative **“Mostrar números virtuais”**.
2. Abra a pré-visualização ao vivo ou o modo de leitura. Os números aparecem ao lado dos títulos, mas o arquivo não muda.
3. Para salvar os números no Markdown, abra a nota no modo de edição. Na barra lateral, selecione “**Editar o texto**” e depois “**Gravar números na nota atual**”. Confira a prévia antes de aplicar.

As opções de cada nota são salvas em Properties; a exibição em si não reescreve títulos. A prévia agrupa alterações e avisos por arquivo e mostra suas quantidades. Expanda um arquivo e carregue mais resultados para conferir tudo. Desativar o plugin interrompe novas gravações de lotes ou de Desfazer; uma gravação já iniciada ainda pode terminar. Se não for possível reverter com segurança, mantenha os arquivos existentes `recovery.json`, `recovery.pending.json` e `recovery.initial.json` na pasta do plugin e confira as notas primeiro.

Use **Abrir mapa mental dos títulos** para navegar pela nota e **Ajustar estrutura** para reordenar seções. Para mover uma seção inteira para baixo de outro título, ative **Exibição e aparência → Permitir mudar o título pai** (desativado por padrão). Solte a seção no centro do título de destino ou escolha o destino em **Mover seção**. A alteração no Markdown pode ser desfeita.

<!-- section: captions -->
## Legendas e referências

Acima de uma imagem, tabela, equação isolada ou bloco de código, escreva uma linha com `Figure:`, `Table:`, `Equation:` ou `Code:`. Essas palavras-chave devem ficar em inglês. As legendas podem mostrar números. Para referências dentro da mesma nota, use `@[[#Título]]`. Use `@[[#^block-id]]` quando o ID do bloco pertencer a um título ou a uma legenda. Links para blocos de parágrafos comuns mantêm o comportamento padrão do Obsidian. Notas de rodapé `[^id]` e notas de fim `[^endnote:id]` têm contagens separadas.

Por padrão, as legendas são numeradas em toda a nota. Você pode reiniciar a contagem no nível de título desejado, por exemplo **Figure 1.2-1**.

```markdown
Figure: Architecture

![[architecture.png]]
```

Ao mover uma legenda ou corrigir as letras maiúsculas da palavra-chave, os IDs de bloco na mesma linha ou nas linhas seguintes permanecem com a legenda. As referências de bloco continuam apontando para ela.

A numeração dos links comuns para títulos da mesma nota (como `[[#Plan]]`) é ativada separadamente e vem desativada. “Copiar referência cruzada” reutiliza o ID de bloco existente. Se for preciso criar um ID, confira a prévia antes da gravação. `[^footnote:id]` segue a mesma numeração de rodapé que `[^id]`.

<!-- section: numbering -->
## Estilos e cuidado com os arquivos

Há estilos hierárquicos, exemplos para documentos oficiais e jurídicos chineses e formatos de chinês tradicional, japonês, coreano e algarismos arábico-índicos. Mudar o idioma não troca automaticamente o estilo. Escolher um estilo não grava nada no Markdown. Escrever, remover e renumerar títulos, criar legendas e acrescentar IDs de referência podem modificar arquivos. Confira a prévia e faça backup: links para títulos podem deixar de funcionar. Os níveis 7 a 9 são uma extensão.

Ao gravar os números, você pode incluir marcas invisíveis U+2060. Essa opção experimental vem desativada. A limpeza permite remover apenas as marcas e manter os números visíveis. “Restaurar tudo” remove as configurações do Number Suite específicas desta nota, que volta a usar as configurações globais. As outras propriedades são preservadas.

<!-- section: settings -->
## Onde ajustar as opções

Os ajustes de operações em lote ficam em **Gravar e limpar**, os de links em **Links e referências** e a aparência dos números em **Exibição e aparência**.

<!-- section: limitations -->
## Escopo e limitações

- Cada arquivo Markdown usa um único estilo de numeração. Legendas e referências também são resolvidas no mesmo arquivo.
- Títulos e legendas em listas, citações, exemplos de código, blocos HTML e frontmatter não entram na numeração. Notas e referências no texto comum de listas continuam disponíveis.
- Em Structural Tables, a ação de legenda exige conferir o arquivo, o texto e o intervalo exato. Um item desativado explica quando a versão é antiga ou a tabela não é compatível. Nesses casos, adicione ou edite a legenda no modo fonte.

<!-- section: privacy-and-support -->
## Privacidade e ajuda

O plugin funciona localmente, sem rede ou telemetria. A exibição de números não altera as notas. Confira a prévia antes de gravar, remover ou refazer números. Alterar o texto de um título pode afetar links existentes. Ao relatar um problema, inclua versões, passos e um exemplo pequeno de Markdown sem conteúdo privado.

[Guia completo em inglês](../../README.md) · [Relatar um problema](https://github.com/ZHYX91/obsidian-number-suite/issues/new/choose) · [Licença MIT](../../LICENSE)
