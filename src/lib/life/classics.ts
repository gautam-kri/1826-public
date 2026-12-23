/**
 * "The films people quote": a short list to start the watch list with, all of
 * them old enough to be easy to find. A film is one episode, a serial as many
 * as it has. Anything wrong, or seen already, is fixed in Settings.
 */

export type ClassicKind = "movie" | "series" | "animation";

export interface Classic {
  kind: ClassicKind;
  title: string;
  year: number;
  episodes: number;
}

const m = (title: string, year: number): Classic => ({ kind: "movie", title, year, episodes: 1 });
const s = (title: string, year: number, episodes: number): Classic => ({ kind: "series", title, year, episodes });
const a = (title: string, year: number, episodes = 1): Classic => ({ kind: "animation", title, year, episodes });

export const CLASSICS: Classic[] = [
  m("A Trip to the Moon", 1902),
  m("The Cabinet of Dr. Caligari", 1920),
  m("The Kid", 1921),
  m("Nosferatu", 1922),
  m("Safety Last!", 1923),
  m("Sherlock Jr.", 1924),
  m("The Gold Rush", 1925),
  m("Battleship Potemkin", 1925),
  m("The General", 1926),
  m("The Lodger", 1927),
  m("Metropolis", 1927),
  m("Sunrise", 1927),
  m("The Passion of Joan of Arc", 1928),
  m("The Circus", 1928),
  m("Man with a Movie Camera", 1929),
  s("Fantômas", 1913, 5),
  s("The Perils of Pauline", 1914, 20),
  s("Les Vampires", 1915, 10),
  s("Judex", 1916, 12),
  a("The Dull Sword", 1917),
  a("The Adventures of Prince Achmed", 1926),
];
