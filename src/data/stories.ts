import type { Locale } from "./routes";

type Story = {
  title: string;
  paragraphs: string[];
};

// Add only stories and details that the recipient has approved for publication.
export const stories: Record<Locale, Story[]> = {
  de: [],
  en: [],
  fr: [],
  it: [],
};
