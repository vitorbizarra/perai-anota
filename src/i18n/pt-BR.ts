// All user-facing UI text lives here. Components reference these keys only.
export const ptBR = {
  appName: "Peraí, Anota!",

  untitledPage: "Sem título",
  newPage: "Nova página",
  titlePlaceholder: "Sem título",
  pagesHeading: "Páginas",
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
