import type { PartialBlock } from "@blocknote/core";

import { getLanguage, locale, type MessageKey } from "../i18n";

/** A page to start from: its icon, title and content, in the UI language. */
export interface PageTemplate {
  id: string;
  icon: string;
  label: MessageKey;
  description: MessageKey;
  /** Title and blocks of the new page, built when the template is used. */
  build: () => { title: string; blocks: PartialBlock[] };
}

// --- Block helpers --------------------------------------------------------------

const text = (value: string) => [{ type: "text" as const, text: value, styles: {} }];
const bold = (value: string) => [{ type: "text" as const, text: value, styles: { bold: true } }];

const h2 = (value: string): PartialBlock => ({ type: "heading", props: { level: 2 }, content: text(value) });
const h3 = (value: string): PartialBlock => ({ type: "heading", props: { level: 3 }, content: text(value) });
const p = (value = ""): PartialBlock => ({ type: "paragraph", content: text(value) });
const label = (name: string, value = ""): PartialBlock => ({
  type: "paragraph",
  content: [...bold(`${name}: `), ...text(value)],
});
const bullet = (value = ""): PartialBlock => ({ type: "bulletListItem", content: text(value) });
const todo = (value = ""): PartialBlock => ({ type: "checkListItem", content: text(value) });
const quote = (value: string): PartialBlock => ({ type: "quote", content: text(value) });
const divider: PartialBlock = { type: "divider" };
const table = (rows: string[][]): PartialBlock => ({
  type: "table",
  content: { type: "tableContent", rows: rows.map((row) => ({ cells: row.map((cell) => text(cell)) })) },
});

function today(): string {
  return new Date().toLocaleDateString(locale(), { day: "numeric", month: "long", year: "numeric" });
}

/** Picks the Portuguese or English version of a template's text. */
function pick<T>(pt: T, en: T): T {
  return getLanguage() === "pt-BR" ? pt : en;
}

// --- Templates --------------------------------------------------------------------

export const PAGE_TEMPLATES: PageTemplate[] = [
  {
    id: "meeting",
    icon: "📋",
    label: "templateMeeting",
    description: "templateMeetingDescription",
    build: () =>
      pick(
        {
          title: `Reunião – ${today()}`,
          blocks: [
            label("Data", today()),
            label("Participantes"),
            h2("Pauta"),
            bullet(),
            h2("Anotações"),
            p(),
            h2("Decisões"),
            bullet(),
            h2("Próximos passos"),
            todo("Tarefa — responsável"),
          ],
        },
        {
          title: `Meeting – ${today()}`,
          blocks: [
            label("Date", today()),
            label("Attendees"),
            h2("Agenda"),
            bullet(),
            h2("Notes"),
            p(),
            h2("Decisions"),
            bullet(),
            h2("Next steps"),
            todo("Task — owner"),
          ],
        },
      ),
  },
  {
    id: "todo",
    icon: "✅",
    label: "templateTodo",
    description: "templateTodoDescription",
    build: () =>
      pick(
        {
          title: "Tarefas",
          blocks: [h2("Hoje"), todo(), h2("Esta semana"), todo(), h2("Depois"), todo(), h2("Feito"), p()],
        },
        {
          title: "To-do",
          blocks: [h2("Today"), todo(), h2("This week"), todo(), h2("Later"), todo(), h2("Done"), p()],
        },
      ),
  },
  {
    id: "journal",
    icon: "📔",
    label: "templateJournal",
    description: "templateJournalDescription",
    build: () =>
      pick(
        {
          title: today(),
          blocks: [
            h2("Como estou"),
            p(),
            h2("O que aconteceu hoje"),
            p(),
            h2("Sou grato por"),
            bullet(),
            h2("Amanhã eu quero"),
            todo(),
          ],
        },
        {
          title: today(),
          blocks: [
            h2("How I feel"),
            p(),
            h2("What happened today"),
            p(),
            h2("I'm grateful for"),
            bullet(),
            h2("Tomorrow I want to"),
            todo(),
          ],
        },
      ),
  },
  {
    id: "reading",
    icon: "📚",
    label: "templateReading",
    description: "templateReadingDescription",
    build: () =>
      pick(
        {
          title: "Lista de leitura",
          blocks: [
            table([
              ["Título", "Autor", "Status", "Nota"],
              ["", "", "Quero ler", ""],
              ["", "", "Lendo", ""],
              ["", "", "Lido", ""],
            ]),
            h2("Citações favoritas"),
            quote("…"),
          ],
        },
        {
          title: "Reading list",
          blocks: [
            table([
              ["Title", "Author", "Status", "Rating"],
              ["", "", "Want to read", ""],
              ["", "", "Reading", ""],
              ["", "", "Read", ""],
            ]),
            h2("Favorite quotes"),
            quote("…"),
          ],
        },
      ),
  },
  {
    id: "project",
    icon: "🚀",
    label: "templateProject",
    description: "templateProjectDescription",
    build: () =>
      pick(
        {
          title: "Novo projeto",
          blocks: [
            label("Status", "Planejando"),
            label("Prazo"),
            h2("Objetivo"),
            p("O que este projeto quer alcançar e por quê."),
            h2("Escopo"),
            bullet("Inclui:"),
            bullet("Não inclui:"),
            h2("Tarefas"),
            todo(),
            h2("Marcos"),
            table([
              ["Marco", "Data", "Feito"],
              ["", "", ""],
            ]),
            divider,
            h2("Links e referências"),
            bullet(),
          ],
        },
        {
          title: "New project",
          blocks: [
            label("Status", "Planning"),
            label("Deadline"),
            h2("Goal"),
            p("What this project wants to achieve, and why."),
            h2("Scope"),
            bullet("In:"),
            bullet("Out:"),
            h2("Tasks"),
            todo(),
            h2("Milestones"),
            table([
              ["Milestone", "Date", "Done"],
              ["", "", ""],
            ]),
            divider,
            h2("Links and references"),
            bullet(),
          ],
        },
      ),
  },
  {
    id: "week",
    icon: "🗓️",
    label: "templateWeek",
    description: "templateWeekDescription",
    build: () => {
      const days = pick(
        ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Fim de semana"],
        ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Weekend"],
      );
      return pick(
        {
          title: `Semana de ${today()}`,
          blocks: [h2("Prioridades"), todo(), todo(), todo(), ...days.flatMap((day) => [h3(day), todo()])],
        },
        {
          title: `Week of ${today()}`,
          blocks: [h2("Priorities"), todo(), todo(), todo(), ...days.flatMap((day) => [h3(day), todo()])],
        },
      );
    },
  },
];
