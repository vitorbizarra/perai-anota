<div align="center">

<img src="src-tauri/icons/128x128.png" alt="" width="96" height="96">

# Peraí, Anota!

**A local-first notes and pages app for the desktop, in the spirit of Notion.**<br>
**Um app de notas e páginas para desktop, local-first, no espírito do Notion.**

[English](#english) · [Português](#português)

<img src="docs/screenshots/main-window.png" alt="Peraí, Anota! showing a page in the editor, with the page tree in the sidebar" width="900">

</div>

---

## English

Everything stays on your computer: no server, no account, no telemetry. Your notes live in a
single SQLite file that you can back up or move whenever you want.

### Features

- **Block editor**: headings, lists, to-dos, quotes, code with syntax highlighting, columns,
  tables with merged and colored cells, and more, with a `/` menu, Markdown shortcuts and
  undo/redo buttons. Select whole blocks as in Notion: drag a box around them, or press
  <kbd>Esc</kbd>. Each block has a menu to turn it into another type, duplicate, copy, cut or
  paste above and below.
- **Nested pages**: organize pages in a tree, drag them around the sidebar (or resize it), and
  create linked subpages with `/page`. Give each page an emoji or an image as icon, a cover,
  and a full-width layout if you like.
- **Start screen** with your recent pages and templates (meeting notes, to-do list, journal,
  reading list, project, weekly plan).
- **Calendar**: a month view of each workspace’s events, all-day or at a time, with a color
  and notes. Pick a day to see its agenda.
- **Workspaces**: keep separate sets of pages (work, personal…), each with its own emoji, image
  or colored initials. Star your favorites to keep them at the top.
- **Images, video and audio** stored locally, next to your notes.
- **Search** across every page with <kbd>Ctrl</kbd>+<kbd>K</kbd> (<kbd>⌘</kbd>+<kbd>K</kbd> on macOS).
- **Trash**: open a deleted page to read it, then restore it or delete it for good.
- **Export** a page or a whole workspace as Markdown, or a page as PDF, or copy a page as
  Markdown; **import** Markdown files or exported folders back as pages; **back up** the whole
  database in one click.
- **AI assistants (MCP)**: let Claude and other assistants read and write your pages.
- **Appearance**: light, dark or system, eleven palettes (Dracula, Nord, Catppuccin, Rosé Pine,
  Sakura…) or your own colors; serif or monospace page font, three text sizes and a compact
  layout.
- **Language and dates**: interface in English or Brazilian Portuguese (or following the
  system), with each date format and 24 or 12 hours of your choice.
- **A quick tour** of the app on first launch, which you can take again from Settings → About.

<p align="center">
  <img src="docs/screenshots/calendar.png" alt="The calendar: a month of events, the chosen day’s agenda and the upcoming events" width="900">
</p>
<p align="center">
  <img src="docs/screenshots/theme-settings.png" alt="Theme settings, with the light, dark and system modes and the palettes" width="440">
  <img src="docs/screenshots/text-settings.png" alt="Text settings, with a preview, the page font and the text size" width="440">
</p>
<p align="center">
  <img src="docs/screenshots/language-settings.png" alt="Language settings, with the app language and the format of each date" width="440">
  <img src="docs/screenshots/trashed-page.png" alt="A page opened from the trash, read-only, with Restore and Delete forever" width="440">
</p>

### Download

Installers for Windows, macOS (Apple Silicon and Intel) and Linux are on the
[Releases](https://github.com/vitorbizarra/perai-anota/releases) page.

The builds are not signed with paid certificates. On macOS, right-click the app and choose
**Open** the first time; on Windows, SmartScreen may ask you to confirm.

### Updates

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

### Images, video and audio

Add them with the `/` menu (Image, Video, Audio, File), or by pasting or dropping a file into a
page. Files are copied into a `media` folder next to `notes.db` and shown from there. Links to files
on the internet are not loaded: opening a page never makes the app go online.

When you remove a file and leave the page (until then, undo can bring it back), it leaves the
folder unless another page, or a page in the trash, still uses it. It waits in `media/.removed`
in case the block was cut to be pasted elsewhere, and is deleted when the app next starts or the
trash is emptied.

A backup writes `<name>.db` plus a `<name>-media` folder with the files its pages use. To restore
one, put both back as `notes.db` and `media`.

### Connecting AI assistants (MCP)

The app includes a [Model Context Protocol](https://modelcontextprotocol.io) server, so assistants
such as Claude can search, read, create and edit your pages ("note this down in Perai", "update my
book list") and your calendar ("what do I have this week?", "add the dentist on Friday at 3pm"). It runs locally over stdio, started by the assistant as:

```sh
perai-anota --mcp            # uses the app's notes.db
perai-anota --mcp --db PATH  # uses another database file
```

Open **Settings → Integrations** in the app for ready-to-paste setup for Claude Desktop, Claude
Code, Codex, Gemini CLI, VS Code (Copilot) and other apps that support local (stdio) MCP servers,
with the path of your installed executable. Apps that only connect to remote MCP servers by URL
(ChatGPT on the web, the Gemini app) cannot use it, since the server never leaves your computer.

<p align="center">
  <img src="docs/screenshots/integration-settings.png" alt="Integrations settings, with setup instructions for each AI assistant" width="720">
</p>

Tools: `list_workspaces`, `list_pages`, `search_pages`, `read_page`, `create_page`,
`append_to_page`, `update_page` and `move_page_to_trash` for pages; `list_events`, `create_event`,
`update_event` and `delete_event` for the calendar. Pages are exchanged as Markdown. The assistant
can never delete pages permanently (events have no trash), and the app refreshes itself when pages
or events change.

The app itself never sends your pages anywhere, but whatever the assistant reads or writes is
part of your conversation with it.

### Development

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

If an assistant is connected to the development build (`target/debug/perai-anota.exe --mcp`),
close it before rebuilding: Windows cannot replace an executable that is running.

### Releasing

1. Bump `version` in `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and `package.json`.
2. Write the release notes in `.github/release-notes/v0.2.0.md` (English, a `---` line, then
   Portuguese under `## Novidades`). They become the release body and what the app shows before
   updating, so fix them there, not in the draft; the workflow fails without the file.
3. Commit, then tag and push: `git tag v0.2.0 && git push origin v0.2.0`.
4. The release workflow builds the Windows, macOS (Apple Silicon and Intel) and Linux
   installers and the signed update files, and attaches them to a draft GitHub Release. Review it
   and publish: installed apps only see the new version once the release is published.

Updates are signed with the key in the `TAURI_SIGNING_PRIVATE_KEY` and
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD` repository secrets; its public half is the updater `pubkey`
in `src-tauri/tauri.conf.json`. Keep a copy of the key somewhere safe: without it, installed
apps can no longer update themselves. A local `npm run tauri build` needs those two variables
too, or skip the update files with
`npm run tauri build -- --config '{"bundle":{"createUpdaterArtifacts":false}}'`.

### License

[GPL-3.0](LICENSE). The app icon is the pear from
[Fluent Emoji](https://github.com/microsoft/fluentui-emoji), © Microsoft Corporation, under the
MIT license: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

---

## Português

Tudo fica no seu computador: sem servidor, sem conta, sem telemetria. Suas notas ficam num único
arquivo SQLite, que você pode copiar ou mover quando quiser.

### Funcionalidades

- **Editor de blocos**: títulos, listas, tarefas, citações, código com destaque de sintaxe,
  colunas, tabelas com células mescladas e coloridas, e mais, com menu `/`, atalhos de Markdown
  e botões de desfazer/refazer. Selecione blocos inteiros como no Notion: arraste uma caixa em
  volta deles ou aperte <kbd>Esc</kbd>. Cada bloco tem um menu para mudar o tipo, duplicar,
  copiar, recortar ou colar acima e abaixo.
- **Páginas aninhadas**: organize as páginas em árvore, arraste-as pela barra lateral (que também
  pode ser redimensionada) e crie subpáginas com link usando `/página`. Dê a cada página um
  emoji ou uma imagem de ícone, uma capa e, se quiser, largura total.
- **Tela inicial** com as páginas recentes e modelos (notas de reunião, lista de tarefas, diário,
  lista de leitura, projeto, planejamento semanal).
- **Calendário**: o mês com os eventos de cada workspace, de dia inteiro ou com horário, com cor
  e anotações. Escolha um dia para ver a agenda dele.
- **Workspaces**: conjuntos separados de páginas (trabalho, pessoal…), cada um com seu emoji,
  imagem ou iniciais coloridas. Marque os favoritos com a estrela para deixá-los no topo.
- **Imagens, vídeo e áudio** guardados localmente, junto das suas notas.
- **Busca** em todas as páginas com <kbd>Ctrl</kbd>+<kbd>K</kbd> (<kbd>⌘</kbd>+<kbd>K</kbd> no macOS).
- **Lixeira**: abra uma página excluída para lê-la e decida se quer restaurá-la ou excluí-la de
  vez.
- **Exporte** uma página ou um workspace inteiro em Markdown, ou uma página em PDF, ou copie uma
  página como Markdown; **importe** arquivos Markdown ou pastas exportadas de volta como páginas;
  faça **backup** do banco inteiro com um clique.
- **Assistentes de IA (MCP)**: deixe o Claude e outros assistentes lerem e escreverem nas suas
  páginas.
- **Aparência**: claro, escuro ou do sistema, onze paletas (Dracula, Nord, Catppuccin, Rosé Pine,
  Sakura…) ou as suas próprias cores; fonte serifada ou monoespaçada nas páginas, três tamanhos
  de texto e layout compacto.
- **Idioma e datas**: interface em português do Brasil ou inglês (ou seguindo o sistema), com o
  formato de cada data e 24 ou 12 horas à sua escolha.
- **Um tour rápido** pelo app na primeira vez que ele é aberto, que pode ser refeito em
  Configurações → Sobre.

<p align="center">
  <img src="docs/screenshots/calendar.png" alt="O calendário: o mês com os eventos, a agenda do dia escolhido e os próximos eventos" width="900">
</p>
<p align="center">
  <img src="docs/screenshots/theme-settings.png" alt="Configurações de tema, com os modos claro, escuro e do sistema e as paletas" width="440">
  <img src="docs/screenshots/text-settings.png" alt="Configurações de texto, com prévia, a fonte das páginas e o tamanho do texto" width="440">
</p>
<p align="center">
  <img src="docs/screenshots/language-settings.png" alt="Configurações de idioma, com o idioma do app e o formato de cada data" width="440">
  <img src="docs/screenshots/trashed-page.png" alt="Uma página aberta da lixeira, somente leitura, com Restaurar e Excluir permanentemente" width="440">
</p>

### Download

Os instaladores para Windows, macOS (Apple Silicon e Intel) e Linux estão na página de
[Releases](https://github.com/vitorbizarra/perai-anota/releases).

Os builds não são assinados com certificados pagos. No macOS, clique com o botão direito no app e
escolha **Abrir** na primeira vez; no Windows, o SmartScreen pode pedir confirmação.

### Atualizações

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

### Imagens, vídeo e áudio

Adicione pelo menu `/` (Imagem, Vídeo, Áudio, Arquivo), ou colando ou arrastando um arquivo para a
página. Os arquivos são copiados para uma pasta `media` ao lado do `notes.db` e exibidos de lá.
Links para arquivos na internet não são carregados: abrir uma página nunca faz o app acessar a rede.

Quando você remove um arquivo e sai da página (até lá, desfazer pode trazê-lo de volta), ele sai
da pasta, a menos que outra página, ou uma página na lixeira, ainda o use. Ele fica em
`media/.removed` caso o bloco tenha sido recortado para ser colado em outro lugar, e é apagado na
próxima abertura do app ou quando a lixeira é esvaziada.

O backup grava `<nome>.db` e uma pasta `<nome>-media` com os arquivos usados pelas páginas. Para
restaurar, coloque os dois de volta como `notes.db` e `media`.

### Conectando assistentes de IA (MCP)

O app inclui um servidor [Model Context Protocol](https://modelcontextprotocol.io), para que
assistentes como o Claude possam buscar, ler, criar e editar suas páginas ("anota isso no Perai",
"atualiza minha lista de livros") e seu calendário ("o que eu tenho essa semana?", "marca dentista
sexta às 15h"). Ele roda localmente via stdio, iniciado pelo assistente com:

```sh
perai-anota --mcp                # usa o notes.db do app
perai-anota --mcp --db CAMINHO   # usa outro arquivo de banco
```

Abra **Configurações → Integrações** no app para ver a configuração pronta para colar no Claude
Desktop, Claude Code, Codex, Gemini CLI, VS Code (Copilot) e outros apps compatíveis com servidores
MCP locais (stdio), já com o caminho do executável instalado. Apps que só se conectam a servidores
MCP remotos por URL (o ChatGPT na web, o app do Gemini) não conseguem usá-lo, já que o servidor
nunca sai do seu computador.

<p align="center">
  <img src="docs/screenshots/integration-settings.png" alt="Configurações de integrações, com as instruções para cada assistente de IA" width="720">
</p>

Ferramentas: `list_workspaces`, `list_pages`, `search_pages`, `read_page`, `create_page`,
`append_to_page`, `update_page` e `move_page_to_trash` para as páginas; `list_events`,
`create_event`, `update_event` e `delete_event` para o calendário. As páginas trafegam em Markdown.
O assistente nunca consegue excluir páginas permanentemente (eventos não têm lixeira), e o app se
atualiza sozinho quando páginas ou eventos mudam.

O app em si nunca envia suas páginas a lugar nenhum, mas o que o assistente lê ou escreve faz
parte da sua conversa com ele.

### Desenvolvimento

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

Se algum assistente estiver conectado ao build de desenvolvimento
(`target/debug/perai-anota.exe --mcp`), feche-o antes de recompilar: o Windows não consegue
substituir um executável em uso.

### Publicando uma versão

1. Atualize `version` em `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` e `package.json`.
2. Escreva as notas da versão em `.github/release-notes/v0.2.0.md` (inglês, uma linha `---` e
   depois o português sob `## Novidades`). Elas viram o texto do release e o que o app mostra
   antes de atualizar, então corrija-as ali, não no rascunho; sem o arquivo, o workflow falha.
3. Faça o commit, depois crie e envie a tag: `git tag v0.2.0 && git push origin v0.2.0`.
4. O workflow de release gera os instaladores para Windows, macOS (Apple Silicon e Intel) e Linux
   e os arquivos de atualização assinados, e os anexa a um rascunho de GitHub Release. Revise e
   publique: os apps instalados só enxergam a versão nova depois que o release é publicado.

As atualizações são assinadas com a chave dos secrets `TAURI_SIGNING_PRIVATE_KEY` e
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD` do repositório; a metade pública é o `pubkey` do updater em
`src-tauri/tauri.conf.json`. Guarde uma cópia da chave em lugar seguro: sem ela, os apps
instalados não conseguem mais se atualizar. Um `npm run tauri build` local também precisa dessas
duas variáveis, ou pule os arquivos de atualização com
`npm run tauri build -- --config '{"bundle":{"createUpdaterArtifacts":false}}'`.

### Licença

[GPL-3.0](LICENSE). O ícone do app é a pera do
[Fluent Emoji](https://github.com/microsoft/fluentui-emoji), © Microsoft Corporation, sob a
licença MIT: veja [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
