// All user-facing UI text lives here. Components reference these keys only.
export const ptBR = {
  appName: "Peraí, Anota!",

  untitledPage: "Sem título",
  newPage: "Nova página",
  titlePlaceholder: "Sem título",
  pagesHeading: "Páginas",
  search: "Buscar",
  searchTitle: "Buscar páginas",
  searchPlaceholder: "Buscar páginas…",
  searchNoResults: "Nenhuma página encontrada.",
  addSubpage: "Adicionar subpágina",
  rename: "Renomear",
  delete: "Excluir",
  expand: "Expandir",
  collapse: "Recolher",
  confirmDelete: "Excluir “{title}” e todas as suas subpáginas? Esta ação não pode ser desfeita.",
  noPageSelected: "Selecione ou crie uma página.",
  loadingPage: "Carregando…",

  errorPageNotFound: "A página não foi encontrada.",
  errorParentNotFound: "A página de destino não foi encontrada.",
  errorInvalidMove: "Não é possível mover uma página para dentro dela mesma.",
  errorInvalidContent: "O conteúdo da página é inválido.",
  errorUnsupportedVersion:
    "Este banco de dados foi criado por uma versão mais nova do app.",
  errorDatabase: "Ocorreu um erro no banco de dados.",
  errorUnknown: "Ocorreu um erro inesperado.",
  errorSaveFailed: "Não foi possível salvar as alterações.",
  dismiss: "Fechar",
  confirmCloseUnsaved:
    "Algumas alterações não puderam ser salvas. Fechar mesmo assim e perdê-las?",
} as const;

export type MessageKey = keyof typeof ptBR;
