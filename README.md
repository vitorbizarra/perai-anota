<div align="center">

<img src="src-tauri/icons/128x128.png" alt="" width="96" height="96">

# Peraí, Anota!

**A local-first notes, pages and calendar app for the desktop, in the spirit of Notion.**<br>
**Um app de notas, páginas e calendário para desktop, local-first, no espírito do Notion.**

[![Latest release](https://img.shields.io/github/v/release/vitorbizarra/perai-anota?label=release&color=7aab55)](https://github.com/vitorbizarra/perai-anota/releases/latest)
[![Platforms](https://img.shields.io/badge/platforms-Windows%20%C2%B7%20macOS%20%C2%B7%20Linux-555)](https://github.com/vitorbizarra/perai-anota/releases/latest)
[![License: GPL-3.0](https://img.shields.io/github/license/vitorbizarra/perai-anota?color=555)](LICENSE)

[**Download**](https://github.com/vitorbizarra/perai-anota/releases/latest) ·
[English](#english) · [Português](#português)

<br>

<table>
  <tr>
    <td><img src="docs/screenshots/01-inicio.png" alt="Peraí, Anota! start screen, with widgets for the clock, the month, recent pages, the agenda, open tasks and templates, and the page tree in the sidebar" width="100%"></td>
  </tr>
</table>

</div>

---

## English

Everything stays on your computer: no server, no account, no telemetry. Your notes and events
live in a single SQLite file that you can back up or move whenever you want.

- [Features](#features)
- [Download](#download)
- [Connecting AI assistants (MCP)](#connecting-ai-assistants-mcp)
- [More details](#more-details): updates, files, development, releasing
- [License](#license)

### Features

#### ✍️ Write

- **Block editor**: headings, lists, to-dos, quotes, code with syntax highlighting, columns, and
  tables with merged and colored cells and sorting by column, with a `/` menu, Markdown shortcuts and undo/redo.
- **For developers**: LaTeX formulas (`/formula`, in their own line or inside a sentence),
  Mermaid diagrams from a `mermaid` code block, and a **focus mode**
  (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd>) that leaves only the text. In Markdown they are
  `$...$`, `$$...$$` and a ```` ```mermaid ```` block.
- **Quizzes** to study with (`/quiz`): a question, alternatives with one right answer and an
  explanation, shown after a wrong answer and a click away after a right one. The question and the
  explanation can hold tables, code and formulas. In Markdown, and so through the MCP server, a
  quiz is a ```` ```quiz ```` block: the question, `- [ ]` and `- [x]` alternatives, and `>` lines
  for the explanation.
- **Work with blocks** as in Notion: drag a box around them or press <kbd>Esc</kbd> to select
  them, then turn them into another type, duplicate, copy, cut or paste above and below.
- **Find and replace** in a page with <kbd>Ctrl</kbd>+<kbd>F</kbd> and <kbd>Ctrl</kbd>+<kbd>H</kbd>,
  ignoring case and accents, and the word count and reading time at the end of each page.
- **Outline** floating at the right of pages with headings, as short lines that open into the
  list of headings on hover, and **link cards**:
  after pasting a web address, show it as a card with the page's title, description and picture,
  fetched once and kept locally.
- **Images, video, audio and files** stored locally, next to your notes.
- **Tabs** per workspace, restored when the app opens, with back and forward, pinned tabs and
  <kbd>Ctrl</kbd>+click to open a page in a new one.
- **Templates** to start from: meeting notes, to-do list, journal, reading list, project and
  weekly plan, or your own: save any page as a template from its menu.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/02-pagina-viagem.png" alt="A page with a cover, an emoji icon, labels and a table" width="100%"></td>
    <td width="50%"><img src="docs/screenshots/08-menu-barra.png" alt="The / menu, listing the blocks to insert" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>Pages with a cover, an icon and labels</sub></td>
    <td align="center"><sub>Every block one <code>/</code> away</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/09-codigo-e-tabela.png" alt="To-dos, a table and a code block with syntax highlighting" width="100%"></td>
    <td width="50%"><img src="docs/screenshots/07-projeto-trabalho.png" alt="A project page with subpages in the sidebar" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>To-dos, tables and highlighted code</sub></td>
    <td align="center"><sub>Subpages nested under a page</sub></td>
  </tr>
</table>

#### 🗂️ Organize

- **Nested pages** in a tree you can drag around, with linked subpages (`/page`), an emoji or
  image icon, a cover and a full-width layout.
- **Links between pages**: type <kbd>@</kbd> or <kbd>[[</kbd> and part of a title to link a page,
  or create it. Each page ends with the pages that mention it. `[[Title]]` in imported Markdown
  links to the page with that title, created when the link is clicked if there is none yet.
- **Labels**: colored badges under a page's title, also shown as dots in the sidebar. Filter the
  sidebar, the search or a start screen widget by label.
- **Workspaces** keep separate sets of pages and events (work, personal…), each with its own
  emoji, image or colored initials. Star your favorites to keep them at the top.
- **Search** every page with <kbd>Ctrl</kbd>+<kbd>K</kbd> (<kbd>⌘</kbd>+<kbd>K</kbd> on macOS).
- **Start screen** with your recent pages and the templates.
- **Trash**: open a deleted page to read it, then restore it or delete it for good. Deleted
  workspaces wait there too, with everything in them.
- **Quick notes from anywhere**: <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>N</kbd> (configurable) opens a
  small window whose note, in Markdown, goes to the end of your inbox page.
- **Runs in the background**: closing the window leaves the app in the system tray, so reminders
  and quick notes keep working, and it can start with the system.
- **Drop files on the sidebar** to make pages from them: Markdown files become pages, any other file
  a page that holds it.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/05-busca.png" alt="Search, with the matched words highlighted and label filters" width="100%"></td>
    <td width="50%"><img src="docs/screenshots/06-workspaces.png" alt="The workspace menu, with a favorite workspace at the top" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>Search every page, filtered by label</sub></td>
    <td align="center"><sub>Workspaces for work, personal life and more</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/17-widgets.png" alt="The start screen being customized: widgets to move, resize or remove" width="100%"></td>
    <td width="50%"><img src="docs/screenshots/18-galeria-widgets.png" alt="The widget gallery" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>Arrange the start screen as you like</sub></td>
    <td align="center"><sub>A gallery of widgets to choose from</sub></td>
  </tr>
</table>

#### 📅 Plan

- **Calendar** with a month of events, all day or at a time, over one day or several (a trip, a
  conference), each with a color and notes.
- **Agenda** of the chosen day beside the month, and the next upcoming events below it.
- **Pick several days** with <kbd>Ctrl</kbd>+click and a range with <kbd>Shift</kbd>+click,
  then create one event over the range, or the same event on each day.
- **Reminders**: a system notification some minutes before an event, while the app is open.
- **Make it yours** in Settings › Calendar: week numbers, weekends shaded, narrow or hidden, the
  day panel always shown, on click or hidden, optional days off dimmed or hidden, and the length,
  time, color and reminder new events start with.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/03-calendario.png" alt="The calendar: a month of events, the chosen day’s agenda and the upcoming events" width="100%"></td>
    <td width="50%"><img src="docs/screenshots/04-evento.png" alt="Editing an event: title, all day or at a time, start, end, reminder, color, repetition and notes" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>A month of events, with the day’s agenda and what comes next</sub></td>
    <td align="center"><sub>Events with a reminder, a color, repetition and notes</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/11-config-calendario.png" alt="Calendar settings: first day of the week, week numbers, weekends, the day panel and defaults for new events" width="100%"></td>
    <td width="50%"><img src="docs/screenshots/15-calendario-escuro.png" alt="The calendar with the Dracula palette" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>Calendar settings</sub></td>
    <td align="center"><sub>The calendar in a dark palette</sub></td>
  </tr>
</table>

#### 🤖 Ask your assistant

- **AI assistants (MCP)**: let Claude and other assistants search, read and write your pages and
  your calendar: "note this down in Perai", "what do I have this week?". See
  [Connecting AI assistants](#connecting-ai-assistants-mcp).

#### 🎨 Make it yours

- **Appearance**: light, dark or system, eleven palettes (Dracula, Nord, Catppuccin, Rosé Pine,
  Sakura…) or your own colors; serif or monospace page font, three text sizes and a compact
  layout.
- **Language and dates**: English or Brazilian Portuguese (or following the system), with each
  date format and 24 or 12 hours of your choice.
- **A quick tour** of the app on first launch, which you can take again from Settings →
  Help, along with the list of keyboard shortcuts.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/10-config-tema.png" alt="Theme settings, with the light, dark and system modes and the palettes" width="100%"></td>
    <td width="50%"><img src="docs/screenshots/13-config-paleta-dracula.png" alt="Theme settings with the Dracula palette chosen" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>Color modes and palettes</sub></td>
    <td align="center"><sub>The whole app follows the palette</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/14-inicio-escuro.png" alt="The start screen with the Dracula palette" width="100%"></td>
    <td width="50%"><img src="docs/screenshots/16-pagina-escuro.png" alt="A page with the Dracula palette" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>The start screen in Dracula</sub></td>
    <td align="center"><sub>A page in Dracula</sub></td>
  </tr>
</table>

#### 🔒 Keep your data

- **Local-first**: one SQLite file on your computer, and the app never goes online unless you let
  it check for updates or ask for a link card.
- **Private pages and workspaces**: encrypted with a password of yours (or Windows Hello, where
  it is set up), locked again after a while without use, and out of search while locked. AI
  assistants can never read them. **Secret fields** (`/secret`) keep a single value encrypted in
  any page, such as an API key. There is no password recovery: a forgotten password loses the
  private content.
- **Version history** of each page: earlier states are kept as you write (and before every edit by
  an AI assistant), compared line by line with the changed words marked, and restored in one
  click. Old versions thin out to one a day, then one a week.
- **Export** a page or a whole workspace as Markdown, a page as PDF, or copy a page as Markdown;
  **import** Markdown files or exported folders back as pages. Labels travel as front matter
  (`labels:`, and `tags:` from other apps on import).
- **Bring your notes from Notion or Obsidian**: import the zip of a Notion export (Markdown & CSV)
  or an Obsidian vault folder. Subpages, images and attachments come along, links between pages
  keep working, Notion databases become tables and Obsidian `#tags` become labels. A summary at
  the end lists anything that could not be found.
- **Back up** the whole database, with its files, in one click, or **automatically** every hour,
  day or week to a folder you choose (one synced by OneDrive or Google Drive puts the copy in the
  cloud), keeping only the newest copies.

### Download

Get the installer for your system from the
[latest release](https://github.com/vitorbizarra/perai-anota/releases/latest):

| System | Files |
| --- | --- |
| Windows | `.exe` installer or `.msi` |
| macOS | `.dmg` for Apple Silicon or Intel |
| Linux | `.AppImage`, `.deb` or `.rpm` |

The builds are not signed with paid certificates. On macOS, right-click the app and choose
**Open** the first time; on Windows, SmartScreen may ask you to confirm. From then on, the app can
update itself (see [Updates](#updates)).

### Connecting AI assistants (MCP)

The app includes a [Model Context Protocol](https://modelcontextprotocol.io) server, so assistants
such as Claude can search, read, create and edit your pages ("note this down in Perai", "update my
book list") and your calendar ("what do I have this week?", "add the dentist on Friday at 3pm").

For **Claude Desktop**, quit it completely, click **Connect** in **Settings → Integrations** and open
it again. The app adds only its own entry to Claude's settings file, and keeps a copy of the file as
it was next to it (`claude_desktop_config.perai-backup.json`). **Disconnect** takes the entry out.

**VS Code (Copilot)**, **Cursor** and **LM Studio** also connect with one click: the assistant opens
and asks you to confirm.

The same screen has ready-to-paste setup for Claude Code, Codex, Gemini CLI, the ChatGPT desktop app and
other apps that support local (stdio) MCP servers, with the path of your installed executable.

<table>
  <tr>
    <td><img src="docs/screenshots/12-config-integracoes-mcp.png" alt="Integrations settings, with the button that connects Claude Desktop" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>Claude Desktop in one click, and setup for the other assistants</sub></td>
  </tr>
</table>

The server runs locally over stdio, started by the assistant:

```sh
perai-anota --mcp            # uses the app's notes.db
perai-anota --mcp --db PATH  # uses another database file
```

| Tools | |
| --- | --- |
| Workspaces | `list_workspaces`, `create_workspace`, `update_workspace`, `move_workspace_to_trash` |
| Pages | `list_pages`, `search_pages`, `read_page`, `create_page`, `append_to_page`, `edit_page`, `update_page`, `move_page`, `move_page_to_trash` |
| Tasks | `list_open_tasks`, `toggle_task` |
| Calendar | `list_events`, `create_event`, `update_event`, `delete_event` |

Pages are exchanged as Markdown, and the assistant can read and set their labels and search by
label. The assistant can never delete pages or workspaces permanently (events have
no trash), and the app refreshes itself when pages or events change. Apps that only connect to
remote MCP servers by URL (ChatGPT on the web, the Gemini app) cannot use it, since the server
never leaves your computer.

The app itself never sends your pages anywhere, but whatever the assistant reads or writes is
part of your conversation with it.

### More details

<details>
<summary><strong>Updates</strong></summary>

<a id="updates"></a>

From version 0.1.3, the app can tell you when a new version is out and install it with one click.
It asks once, on first launch, whether it may check; change your mind anytime in
**Settings → About**. When allowed, it reads the `latest.json` file of the latest
[release](https://github.com/vitorbizarra/perai-anota/releases) when it opens and every 12 hours.
That is the only request it makes, and it sends none of your pages or data. With checks off, the
app never goes online by itself, and **Check now** in Settings → About still works.

Before installing, the app shows the release notes and copies the database to a `backups` folder
next to `notes.db` (the last three copies are kept), since a new version may update the database
in a way older versions cannot read. It updates with the same kind of package you installed from
(the Windows installer or MSI, the macOS app, the AppImage, .deb or .rpm); .deb and .rpm ask for an
administrator password. Updates are signed, and the app refuses any file that is not.

</details>

<details>
<summary><strong>Images, video and audio</strong></summary>

Add them with the `/` menu (Image, Video, Audio, File), or by pasting or dropping a file into a
page. Files are copied into a `media` folder next to `notes.db` and shown from there. Links to files
on the internet are not loaded: opening a page never makes the app go online.

When you remove a file and leave the page (until then, undo can bring it back), it leaves the
folder unless another page, or a page in the trash, still uses it. It waits in `media/.removed`
in case the block was cut to be pasted elsewhere, and is deleted when the app next starts or the
trash is emptied.

A backup writes `<name>.db` plus a `<name>-media` folder with the files its pages use. To restore
one, put both back as `notes.db` and `media`. Automatic backups are named
`perai-anota-auto-backup-<date>-<time>.db`; only those are deleted when the folder has more than
the copies to keep.

Private pages are encrypted with XChaCha20-Poly1305, by a random key that is itself encrypted with
one derived from your password (Argon2id). Titles, text, versions and the files only they use are
encrypted, and so are the events and start screen of a private workspace. Workspace names, icons,
covers, labels, dates and which page is inside which stay readable. Backups keep private content
encrypted, but one made before a page became private still has its text.

</details>

<details>
<summary><strong>Development</strong></summary>

Built with [Tauri 2](https://tauri.app), React, TypeScript, [BlockNote](https://www.blocknotejs.org)
and SQLite.

Prerequisites: [Node.js](https://nodejs.org) and the
[Tauri prerequisites](https://tauri.app/start/prerequisites/) (Rust and the platform toolchain).

```sh
npm install
npm run tauri dev
```

Checks:

```sh
npx tsc --noEmit
cd src-tauri && cargo clippy --all-targets -- -D warnings && cargo test
```

Development builds keep their data apart from the installed app, in an
`io.github.vitorbizarra.perai-anota.dev` folder, so trying a change never touches your real notes.
If an assistant is connected to the development build (`target/debug/perai-anota.exe --mcp`),
close it before rebuilding: Windows cannot replace an executable that is running.

</details>

<details>
<summary><strong>Releasing</strong></summary>

1. Bump `version` in `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and `package.json`.
2. Write the release notes in `.github/release-notes/vX.Y.Z.md` (English, a `---` line, then
   Portuguese under `## Novidades`). They become the release body and what the app shows before
   updating, so fix them there, not in the draft; the workflow fails without the file. Stick to
   `**bold**` group lines, `- ` items, `**bold**` and `` `code` `` (no HTML such as `<kbd>`): the
   installed version draws them, and older ones show anything else as plain text.
3. Commit, then tag and push: `git tag vX.Y.Z && git push origin vX.Y.Z`.
4. The release workflow builds the Windows, macOS (Apple Silicon and Intel) and Linux
   installers and the signed update files, and attaches them to a draft GitHub Release. Once all
   the builds are there it publishes the release, and installed apps start offering the update,
   so test before pushing the tag. When GitHub has no machine for a build, `retry-release.yml`
   runs that build again, up to 5 times; when a build really fails, the release stays a draft.

Updates are signed with the key in the `TAURI_SIGNING_PRIVATE_KEY` and
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD` repository secrets; its public half is the updater `pubkey`
in `src-tauri/tauri.conf.json`. Keep a copy of the key somewhere safe: without it, installed
apps can no longer update themselves. A local `npm run tauri build` needs those two variables
too, or skip the update files with
`npm run tauri build -- --config '{"bundle":{"createUpdaterArtifacts":false}}'`.

</details>

### License

[GPL-3.0](LICENSE). The app icon is the pear from
[Fluent Emoji](https://github.com/microsoft/fluentui-emoji), © Microsoft Corporation, under the
MIT license: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

---

## Português

Tudo fica no seu computador: sem servidor, sem conta, sem telemetria. Suas notas e eventos ficam
num único arquivo SQLite, que você pode copiar ou mover quando quiser.

- [Funcionalidades](#funcionalidades)
- [Download](#download-1)
- [Conectando assistentes de IA (MCP)](#conectando-assistentes-de-ia-mcp)
- [Mais detalhes](#mais-detalhes): atualizações, arquivos, desenvolvimento, publicação
- [Licença](#licença)

### Funcionalidades

#### ✍️ Escreva

- **Editor de blocos**: títulos, listas, tarefas, citações, código com destaque de sintaxe,
  colunas e tabelas com células mescladas e coloridas e ordenação por coluna, com menu `/`, atalhos de Markdown e
  desfazer/refazer.
- **Para devs**: fórmulas em LaTeX (`/fórmula`, em linha própria ou no meio da frase),
  diagramas Mermaid a partir de um bloco de código `mermaid` e um **modo foco**
  (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd>) que deixa só o texto. Em Markdown eles são
  `$...$`, `$$...$$` e um bloco ```` ```mermaid ````.
- **Quizzes** para estudar (`/quiz`): uma pergunta, alternativas com uma certa e uma explicação,
  que aparece depois de uma resposta errada e fica a um clique depois da certa. A pergunta e a
  explicação podem ter tabelas, código e fórmulas. Em Markdown, e portanto pelo servidor MCP, um
  quiz é um bloco ```` ```quiz ````: a pergunta, alternativas `- [ ]` e `- [x]` e linhas `>` com a
  explicação.
- **Trabalhe com blocos** como no Notion: arraste uma caixa em volta deles ou aperte
  <kbd>Esc</kbd> para selecioná-los, e mude o tipo, duplique, copie, recorte ou cole acima e abaixo.
- **Buscar e substituir** na página com <kbd>Ctrl</kbd>+<kbd>F</kbd> e <kbd>Ctrl</kbd>+<kbd>H</kbd>,
  sem diferenciar maiúsculas nem acentos, e a contagem de palavras e o tempo de leitura no fim de
  cada página.
- **Sumário** flutuando à direita das páginas com títulos, em tracinhos que abrem a lista de
  títulos ao passar o mouse, e **cartões de link**:
  depois de colar um endereço da web, mostre-o como cartão com título, descrição e imagem da
  página, buscados uma vez e guardados localmente.
- **Imagens, vídeo, áudio e arquivos** guardados localmente, junto das suas notas.
- **Modelos** para começar: notas de reunião, lista de tarefas, diário, lista de leitura, projeto
  e planejamento semanal, ou os seus: salve qualquer página como modelo pelo menu dela.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/02-pagina-viagem.png" alt="Uma página com capa, ícone de emoji, etiquetas e uma tabela" width="100%"></td>
    <td width="50%"><img src="docs/screenshots/08-menu-barra.png" alt="O menu /, com os blocos para inserir" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>Páginas com capa, ícone e etiquetas</sub></td>
    <td align="center"><sub>Todos os blocos a um <code>/</code> de distância</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/09-codigo-e-tabela.png" alt="Tarefas, uma tabela e um bloco de código com destaque de sintaxe" width="100%"></td>
    <td width="50%"><img src="docs/screenshots/07-projeto-trabalho.png" alt="Uma página de projeto com subpáginas na barra lateral" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>Tarefas, tabelas e código com destaque</sub></td>
    <td align="center"><sub>Subpáginas aninhadas numa página</sub></td>
  </tr>
</table>

#### 🗂️ Organize

- **Páginas aninhadas** numa árvore que você arrasta como quiser, com subpáginas com link
  (`/página`), ícone de emoji ou imagem, capa e largura total.
- **Links entre páginas**: digite <kbd>@</kbd> ou <kbd>[[</kbd> e parte de um título para criar o
  link, ou a página. Cada página termina com as páginas que a mencionam. `[[Título]]` no Markdown
  importado vira link para a página com esse título, criada ao clicar se ainda não existir.
- **Etiquetas**: badges coloridos embaixo do título da página, que também aparecem como
  bolinhas na barra lateral. Filtre a barra lateral, a busca ou um widget da tela inicial por
  etiqueta.
- **Workspaces** separam conjuntos de páginas e eventos (trabalho, pessoal…), cada um com seu
  emoji, imagem ou iniciais coloridas. Marque os favoritos com a estrela para deixá-los no topo.
- **Busca** em todas as páginas com <kbd>Ctrl</kbd>+<kbd>K</kbd> (<kbd>⌘</kbd>+<kbd>K</kbd> no macOS).
- **Tela inicial** com as páginas recentes e os modelos.
- **Lixeira**: abra uma página excluída para lê-la e decida se quer restaurá-la ou excluí-la de vez.
  Workspaces excluídos também esperam lá, com tudo o que têm.
- **Anotação rápida de qualquer lugar**: <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>N</kbd> (configurável)
  abre uma janelinha cuja nota, em Markdown, vai para o fim da sua página de entrada.
- **Roda em segundo plano**: fechar a janela deixa o app na bandeja do sistema, para os lembretes e
  a anotação rápida continuarem funcionando, e ele pode iniciar com o sistema.
- **Arraste arquivos para a barra lateral** para criar páginas com eles: arquivos Markdown viram
  páginas, qualquer outro arquivo uma página que o contém.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/05-busca.png" alt="A busca, com as palavras encontradas destacadas e filtros por etiqueta" width="100%"></td>
    <td width="50%"><img src="docs/screenshots/06-workspaces.png" alt="O menu de workspaces, com um workspace favorito no topo" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>Busque em todas as páginas, com filtro por etiqueta</sub></td>
    <td align="center"><sub>Workspaces para o trabalho, a vida pessoal e mais</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/17-widgets.png" alt="A tela inicial sendo personalizada: widgets para mover, redimensionar ou remover" width="100%"></td>
    <td width="50%"><img src="docs/screenshots/18-galeria-widgets.png" alt="A galeria de widgets" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>Monte a tela inicial do seu jeito</sub></td>
    <td align="center"><sub>Uma galeria de widgets para escolher</sub></td>
  </tr>
</table>

#### 📅 Planeje

- **Calendário** com o mês de eventos, de dia inteiro ou com horário, de um dia ou de vários (uma
  viagem, uma conferência), cada um com cor e anotações.
- **Agenda** do dia escolhido ao lado do mês, e os próximos eventos logo abaixo.
- **Escolha vários dias** com <kbd>Ctrl</kbd>+clique e um intervalo com <kbd>Shift</kbd>+clique,
  e crie um evento que cobre o intervalo, ou o mesmo evento em cada dia.
- **Lembretes**: uma notificação do sistema alguns minutos antes do evento, com o app aberto.
- **Do seu jeito** em Configurações › Calendário: números da semana, fins de semana destacados,
  estreitos ou escondidos, o painel do dia sempre visível, ao clicar ou escondido, pontos
  facultativos esmaecidos ou escondidos, e a duração, o horário, a cor e o lembrete dos eventos novos.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/03-calendario.png" alt="O calendário: o mês com os eventos, a agenda do dia escolhido e os próximos eventos" width="100%"></td>
    <td width="50%"><img src="docs/screenshots/04-evento.png" alt="Editando um evento: título, dia inteiro ou com horário, início, fim, lembrete, cor, repetição e anotações" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>O mês com os eventos, a agenda do dia e o que vem por aí</sub></td>
    <td align="center"><sub>Eventos com lembrete, cor, repetição e anotações</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/11-config-calendario.png" alt="Configurações do calendário: primeiro dia da semana, números da semana, fins de semana, painel do dia e padrões dos eventos novos" width="100%"></td>
    <td width="50%"><img src="docs/screenshots/15-calendario-escuro.png" alt="O calendário com a paleta Dracula" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>Configurações do calendário</sub></td>
    <td align="center"><sub>O calendário numa paleta escura</sub></td>
  </tr>
</table>

#### 🤖 Peça ao seu assistente

- **Assistentes de IA (MCP)**: deixe o Claude e outros assistentes buscarem, lerem e escreverem
  nas suas páginas e no seu calendário: "anota isso no Perai", "o que eu tenho essa semana?". Veja
  [Conectando assistentes de IA](#conectando-assistentes-de-ia-mcp).

#### 🎨 Do seu jeito

- **Aparência**: claro, escuro ou do sistema, onze paletas (Dracula, Nord, Catppuccin, Rosé Pine,
  Sakura…) ou as suas próprias cores; fonte serifada ou monoespaçada nas páginas, três tamanhos
  de texto e layout compacto.
- **Idioma e datas**: português do Brasil ou inglês (ou seguindo o sistema), com o formato de cada
  data e 24 ou 12 horas à sua escolha.
- **Um tour rápido** pelo app na primeira vez que ele é aberto, que pode ser refeito em
  Configurações → Ajuda, junto da lista de atalhos do teclado.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/10-config-tema.png" alt="Configurações de tema, com os modos claro, escuro e do sistema e as paletas" width="100%"></td>
    <td width="50%"><img src="docs/screenshots/13-config-paleta-dracula.png" alt="Configurações de tema com a paleta Dracula escolhida" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>Modos de cor e paletas</sub></td>
    <td align="center"><sub>O app inteiro segue a paleta</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/14-inicio-escuro.png" alt="A tela inicial com a paleta Dracula" width="100%"></td>
    <td width="50%"><img src="docs/screenshots/16-pagina-escuro.png" alt="Uma página com a paleta Dracula" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>A tela inicial em Dracula</sub></td>
    <td align="center"><sub>Uma página em Dracula</sub></td>
  </tr>
</table>

#### 🔒 Seus dados com você

- **Local-first**: um arquivo SQLite no seu computador, e o app nunca acessa a rede, a menos que
  você permita que ele procure atualizações ou peça um cartão de link.
- **Páginas e workspaces privados**: criptografados com uma senha sua (ou o Windows Hello, onde ele
  estiver configurado), trancados de novo depois de um tempo sem uso e fora da busca enquanto
  trancados. Assistentes de IA nunca conseguem lê-los. **Campos secretos** (`/segredo`) guardam um
  único valor criptografado em qualquer página, como uma chave de API. Não existe recuperação de
  senha: quem a esquece perde o conteúdo privado.
- **Histórico de versões** de cada página: estados anteriores são guardados enquanto você escreve
  (e antes de cada edição de um assistente de IA), comparados linha a linha com as palavras
  alteradas marcadas, e restaurados em um clique. As versões antigas rareiam para uma por dia,
  depois uma por semana.
- **Exporte** uma página ou um workspace inteiro em Markdown, uma página em PDF, ou copie uma
  página como Markdown; **importe** arquivos Markdown ou pastas exportadas de volta como páginas.
  As etiquetas vão no front matter (`labels:`, e na importação também `tags:` de outros apps).
- **Traga suas notas do Notion ou do Obsidian**: importe o zip de uma exportação do Notion
  (Markdown & CSV) ou a pasta de um cofre do Obsidian. Subpáginas, imagens e anexos vêm junto, os
  links entre as páginas continuam funcionando, as bases de dados do Notion viram tabelas e as
  `#tags` do Obsidian viram etiquetas. Um resumo no fim mostra o que não foi encontrado.
- **Backup** do banco inteiro, com os arquivos, em um clique, ou **automático** a cada hora, dia
  ou semana numa pasta que você escolher (uma pasta do OneDrive ou do Google Drive leva a cópia
  para a nuvem), guardando só as cópias mais recentes.

### Download

Baixe o instalador do seu sistema na
[versão mais recente](https://github.com/vitorbizarra/perai-anota/releases/latest):

| Sistema | Arquivos |
| --- | --- |
| Windows | instalador `.exe` ou `.msi` |
| macOS | `.dmg` para Apple Silicon ou Intel |
| Linux | `.AppImage`, `.deb` ou `.rpm` |

Os builds não são assinados com certificados pagos. No macOS, clique com o botão direito no app e
escolha **Abrir** na primeira vez; no Windows, o SmartScreen pode pedir confirmação. Daí em
diante, o app se atualiza sozinho (veja [Atualizações](#atualizações)).

### Conectando assistentes de IA (MCP)

O app inclui um servidor [Model Context Protocol](https://modelcontextprotocol.io), para que
assistentes como o Claude possam buscar, ler, criar e editar suas páginas ("anota isso no Perai",
"atualiza minha lista de livros") e seu calendário ("o que eu tenho essa semana?", "marca dentista
sexta às 15h").

Para o **Claude Desktop**, feche-o por completo, clique em **Conectar** em **Configurações →
Integrações** e abra-o de novo. O app acrescenta só a própria entrada ao arquivo de configuração do
Claude e guarda ao lado uma cópia de como ele estava (`claude_desktop_config.perai-backup.json`).
**Desconectar** retira a entrada.

O **VS Code (Copilot)**, o **Cursor** e o **LM Studio** também se conectam com um clique: o
assistente abre e pede a sua confirmação.

A mesma tela tem a configuração pronta para colar no Claude Code, Codex, Gemini CLI, no app do
ChatGPT para computador e em outros apps compatíveis com servidores MCP locais (stdio), já com o caminho do
executável instalado.

<table>
  <tr>
    <td><img src="docs/screenshots/12-config-integracoes-mcp.png" alt="Configurações de integrações, com o botão que conecta o Claude Desktop" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>O Claude Desktop em um clique, e a configuração dos outros assistentes</sub></td>
  </tr>
</table>

O servidor roda localmente via stdio, iniciado pelo assistente:

```sh
perai-anota --mcp                # usa o notes.db do app
perai-anota --mcp --db CAMINHO   # usa outro arquivo de banco
```

| Ferramentas | |
| --- | --- |
| Workspaces | `list_workspaces`, `create_workspace`, `update_workspace`, `move_workspace_to_trash` |
| Páginas | `list_pages`, `search_pages`, `read_page`, `create_page`, `append_to_page`, `edit_page`, `update_page`, `move_page`, `move_page_to_trash` |
| Tarefas | `list_open_tasks`, `toggle_task` |
| Calendário | `list_events`, `create_event`, `update_event`, `delete_event` |

As páginas trafegam em Markdown, e o assistente lê e define as etiquetas e busca por elas. O
assistente nunca consegue excluir páginas ou workspaces permanentemente
(eventos não têm lixeira), e o app se atualiza sozinho quando páginas ou eventos mudam. Apps que
só se conectam a servidores MCP remotos por URL (o ChatGPT na web, o app do Gemini) não conseguem
usá-lo, já que o servidor nunca sai do seu computador.

O app em si nunca envia suas páginas a lugar nenhum, mas o que o assistente lê ou escreve faz
parte da sua conversa com ele.

### Mais detalhes

<details>
<summary><strong>Atualizações</strong></summary>

<a id="atualizações"></a>

A partir da versão 0.1.3, o app avisa quando sai uma versão nova e a instala com um clique. Na
primeira abertura ele pergunta se pode procurar atualizações; dá para mudar isso quando quiser em
**Configurações → Sobre**. Se você permitir, ele lê o arquivo `latest.json` da última
[versão publicada](https://github.com/vitorbizarra/perai-anota/releases) ao abrir e a cada 12
horas. É a única requisição que ele faz, e nenhuma página ou dado seu é enviado. Com a verificação
desligada, o app nunca acessa a rede sozinho, e o botão **Procurar agora** em Configurações → Sobre
continua funcionando.

Antes de instalar, o app mostra as novidades da versão e copia o banco de dados para uma pasta
`backups` ao lado do `notes.db` (ficam as três cópias mais recentes), já que uma versão nova pode
atualizar o banco de um jeito que as antigas não leem. Ele atualiza com o mesmo tipo de pacote que
você instalou (o instalador ou o MSI no Windows, o app no macOS, o AppImage, .deb ou .rpm); .deb e
.rpm pedem a senha de administrador. As atualizações são assinadas, e o app recusa qualquer arquivo
que não seja.

</details>

<details>
<summary><strong>Imagens, vídeo e áudio</strong></summary>

Adicione pelo menu `/` (Imagem, Vídeo, Áudio, Arquivo), ou colando ou arrastando um arquivo para a
página. Os arquivos são copiados para uma pasta `media` ao lado do `notes.db` e exibidos de lá.
Links para arquivos na internet não são carregados: abrir uma página nunca faz o app acessar a rede.

Quando você remove um arquivo e sai da página (até lá, desfazer pode trazê-lo de volta), ele sai
da pasta, a menos que outra página, ou uma página na lixeira, ainda o use. Ele fica em
`media/.removed` caso o bloco tenha sido recortado para ser colado em outro lugar, e é apagado na
próxima abertura do app ou quando a lixeira é esvaziada.

O backup grava `<nome>.db` e uma pasta `<nome>-media` com os arquivos usados pelas páginas. Para
restaurar, coloque os dois de volta como `notes.db` e `media`. Os backups automáticos se chamam
`perai-anota-auto-backup-<data>-<hora>.db`; só eles são apagados quando a pasta passa do número de
cópias a guardar.

As páginas privadas são criptografadas com XChaCha20-Poly1305, por uma chave aleatória que é ela
mesma criptografada com outra derivada da sua senha (Argon2id). Títulos, texto, versões e os arquivos
que só elas usam ficam criptografados, assim como os eventos e a tela inicial de um workspace
privado. Nomes de workspaces, ícones, capas, etiquetas, datas e a posição das páginas continuam
legíveis. Os backups mantêm o conteúdo privado criptografado, mas um backup feito antes de a página
se tornar privada ainda tem o texto dela.

</details>

<details>
<summary><strong>Desenvolvimento</strong></summary>

Feito com [Tauri 2](https://tauri.app), React, TypeScript, [BlockNote](https://www.blocknotejs.org)
e SQLite.

Pré-requisitos: [Node.js](https://nodejs.org) e os
[pré-requisitos do Tauri](https://tauri.app/start/prerequisites/) (Rust e as ferramentas da
plataforma).

```sh
npm install
npm run tauri dev
```

Verificações:

```sh
npx tsc --noEmit
cd src-tauri && cargo clippy --all-targets -- -D warnings && cargo test
```

Os builds de desenvolvimento guardam os dados separados do app instalado, numa pasta
`io.github.vitorbizarra.perai-anota.dev`, então testar uma mudança nunca mexe nas suas notas de
verdade. Se algum assistente estiver conectado ao build de desenvolvimento
(`target/debug/perai-anota.exe --mcp`), feche-o antes de recompilar: o Windows não consegue
substituir um executável em uso.

</details>

<details>
<summary><strong>Publicando uma versão</strong></summary>

1. Atualize `version` em `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` e `package.json`.
2. Escreva as notas da versão em `.github/release-notes/vX.Y.Z.md` (inglês, uma linha `---` e
   depois o português sob `## Novidades`). Elas viram o texto do release e o que o app mostra
   antes de atualizar, então corrija-as ali, não no rascunho; sem o arquivo, o workflow falha. Use
   só linhas de grupo em `**negrito**`, itens com `- `, `**negrito**` e `` `código` `` (nada de HTML
   como `<kbd>`): quem desenha as notas é a versão instalada, e as antigas mostram o resto como texto.
3. Faça o commit, depois crie e envie a tag: `git tag vX.Y.Z && git push origin vX.Y.Z`.
4. O workflow de release gera os instaladores para Windows, macOS (Apple Silicon e Intel) e Linux
   e os arquivos de atualização assinados, e os anexa a um rascunho de GitHub Release. Quando
   todos os builds estão lá, ele publica o release e os apps instalados passam a oferecer a
   atualização, então teste antes de enviar a tag. Quando o GitHub não tem máquina para um build,
   o `retry-release.yml` o repete, até 5 vezes; quando um build falha de verdade, o release
   continua como rascunho.

As atualizações são assinadas com a chave dos secrets `TAURI_SIGNING_PRIVATE_KEY` e
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD` do repositório; a metade pública é o `pubkey` do updater em
`src-tauri/tauri.conf.json`. Guarde uma cópia da chave em lugar seguro: sem ela, os apps
instalados não conseguem mais se atualizar. Um `npm run tauri build` local também precisa dessas
duas variáveis, ou pule os arquivos de atualização com
`npm run tauri build -- --config '{"bundle":{"createUpdaterArtifacts":false}}'`.

</details>

### Licença

[GPL-3.0](LICENSE). O ícone do app é a pera do
[Fluent Emoji](https://github.com/microsoft/fluentui-emoji), © Microsoft Corporation, sob a
licença MIT: veja [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
