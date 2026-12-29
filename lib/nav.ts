// The app's map: five sections, and every screen lives in exactly one of them. The tab bar, the
// section tabs, the Play page and the guide all read this, so names and places can't drift apart.

export type NavPage = { href: string; label: string; sub: string; emoji: string };
export type SectionId = "home" | "play" | "games" | "league" | "players";
export type Section = {
  id: SectionId;
  label: string;
  href: string;
  /** What you come here to do, in one line. */
  sub: string;
  pages: NavPage[];
};

export const SECTIONS: Section[] = [
  { id: "home", label: "Home", href: "/", sub: "What's happening now", pages: [] },
  {
    id: "play",
    label: "Play",
    href: "/play",
    sub: "Pick teams and start a game",
    pages: [
      { href: "/play", label: "Start", sub: "Start a game or join a live one", emoji: "🏀" },
      { href: "/builder", label: "Team builder", sub: "Split whoever showed up into fair teams", emoji: "⚖️" },
      { href: "/tournaments", label: "Tournaments", sub: "King of the Court, round robin and knockout", emoji: "👑" },
      { href: "/around-the-world", label: "Shooting", sub: "Around the World shooting contest", emoji: "🌍" },
    ],
  },
  {
    id: "games",
    label: "Games",
    href: "/games",
    sub: "Results and recaps",
    pages: [
      { href: "/games", label: "Results", sub: "Every game, with its box score", emoji: "📋" },
      { href: "/digest", label: "Weekly recap", sub: "The week in one message for the group chat", emoji: "📰" },
      { href: "/cards", label: "Title cards", sub: "Stat leaders of the week, month and year", emoji: "🎴" },
    ],
  },
  {
    id: "league",
    label: "League",
    href: "/rankings",
    sub: "Who's on top",
    pages: [
      { href: "/rankings", label: "Rankings", sub: "Players by rating or any stat", emoji: "📈" },
      { href: "/standings", label: "Standings", sub: "Players by win rate", emoji: "📊" },
      { href: "/mvp", label: "Awards", sub: "MVPs, champions and honors", emoji: "🏆" },
      { href: "/records", label: "Records", sub: "Best games, streaks and clutch shots", emoji: "🏅" },
    ],
  },
  {
    id: "players",
    label: "Players",
    href: "/players",
    sub: "Profiles and match-ups",
    pages: [
      { href: "/players", label: "Roster", sub: "Everyone in the league", emoji: "👥" },
      { href: "/compare", label: "Compare", sub: "Two players, head to head", emoji: "⚔️" },
      { href: "/chemistry", label: "Duos & rivals", sub: "Who wins together, who keeps meeting", emoji: "🤝" },
      { href: "/skill-tree", label: "Playstyles", sub: "Each player's style and how to level up", emoji: "🌳" },
    ],
  },
];

const within = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

/** The section a path belongs to, including detail pages. Null for pages outside the tabs (your page, admin, guide). */
export function sectionFor(path: string): Section | null {
  if (path === "/") return SECTIONS[0];
  const id: SectionId | null = within(path, "/games/new") ? "play" : null;
  return (
    SECTIONS.find((s) => (id ? s.id === id : s.pages.some((p) => within(path, p.href)))) ?? null
  );
}
