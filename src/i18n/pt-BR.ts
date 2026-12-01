// All user-facing UI text lives here. Components reference these keys only.
export const ptBR = {
  appName: "Peraí, Anota!",
  welcomeTagline: "Suas notas, só no seu computador.",
} as const;

export type MessageKey = keyof typeof ptBR;
