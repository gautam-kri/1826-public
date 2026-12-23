import type { DeskTask } from "@/lib/engine/desk";
import { c, item, pad } from "@/lib/engine/item";

/**
 * The placement hunt: an hour a day from one queue in order (R-HN), the best
 * matches first. Every studio, posting and address here is invented (the
 * `.example` domains are reserved and go nowhere). Pure.
 */

/** The public list of open placements the plan checks. */
export const OPEN_LIST = "https://placements.example/maps";

interface Posting {
  firm: string;
  role: string;
  /** Where, and what it pays. */
  where: string;
  /** The last day to apply, when the posting gives one. */
  closes?: string;
  /** Why him: what the posting asks for that he has. */
  fit: string;
}

const urlOf = (firm: string) => `https://${firm.toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "")}.example/placements`;

const posting = (firm: string, role: string, where: string, fit: string, closes?: string): Posting & { url: string } => ({ firm, role, where, fit, closes, url: urlOf(firm) });

/** Best match first, five a session. The one that closes first is in the first five. */
export const POSTINGS: Array<Array<Posting & { url: string }>> = [
  [
    posting("Meridian & Quay", "Placement, General Mapping", "Port Vell", "the studio the whole plan is aimed at. Lead with the field atlas", "31 Jul"),
    posting("Tern Island Survey", "Junior Surveyor", "Tern Island", "wants someone who has levelled a real hill. Lead with the footpath survey"),
    posting("Halfpenny Maps", "Draughting Assistant", "Remote", "small walking maps in two colours, which is what the sprint's studies are"),
    posting("Blackthorn Atlas Co.", "Map Editor, Placement", "Lower Marsh", "asks for a page about a map you would change. You have written three"),
    posting("The Coastal Office", "Tides and Charts Trainee", "Saltmouth", "coasts and soundings: the league's hardest topic, and you did it twice", "20 Sep"),
  ],
  [
    posting("Fennel & Rook", "Illustrated Maps, Placement", "Remote", "they draw by hand and publish the drafts. Send the drafts"),
    posting("Northlight Cartography", "Terrain Assistant", "Upper Fell", "relief shading. Lead with the hill model"),
    posting("Bright Line Transit", "Network Diagrams", "Port Vell", "bus and tram diagrams: the generalising sheets are the match"),
    posting("Orchard Street Press", "Atlas Production", "Lower Marsh", "wants patience with an index. Say so plainly"),
    posting("Wayfinder Works", "Signs and Paths", "Remote", "maps on posts, for people who are lost. The footpath survey again"),
  ],
  [
    posting("Lodestar Charts", "Navigation Trainee", "Saltmouth", "bearings and tides, tested aloud. The mental maths is for this"),
    posting("Slow River Survey", "Field Assistant", "Upper Fell", "three weeks of wading. They ask for boots and good humour"),
    posting("Cobalt Globe Makers", "Gores and Finishing", "Port Vell", "the one place that will ask about projections on day one"),
    posting("Paper Mountain", "Relief Models", "Remote", "takes people who build things. Lead with the hill model"),
    posting("Greenway Trust", "Trail Mapping", "Tern Island", "a charity. The footpath survey is exactly their work"),
  ],
  [
    posting("Quill & Compass", "Lettering Assistant", "Lower Marsh", "names on maps. Send the lettering sheet"),
    posting("Second Edition", "Map Restoration", "Port Vell", "old maps redrawn. The two-maps sheets are the match"),
    posting("Ordinary Streets", "Neighbourhood Maps", "Remote", "maps made with the people who live there. Lead with the interviews"),
    posting("Windward Atlas", "Weather Maps, Placement", "Saltmouth", "isobars are contours. Say that in the first line"),
    posting("Hollow Hill Studio", "Caves and Tunnels", "Upper Fell", "maps of what nobody can see from above. A good story either way"),
  ],
];

const APPLY_HOW = `Twelve minutes each. Read the posting. Move the piece it cares about to the front of the portfolio and make its first line answer the posting's first requirement. Read it once, send it, log it: applied on, status, follow up on (a week from today).`;

/** One letter to a studio that has not posted anything. */
export const STUDIO_LETTER = `Write to the person who runs a studio of 5 to 50 people. Under 90 words, one link, one ask, and one sentence only somebody who used their map could write. Follow up once, after five working days.

> Hi [name], I walked the ridge path last week with your map in my pocket, and [one true thing it got right, or one it missed]. I draw walking maps and I am looking for a placement this winter. Could I do a small paid trial piece for you this month? My field atlas is here: [link].`;

const APPLICATIONS_SENT = { kind: "score" as const, target: { label: "Applications sent", unit: "sent" } };
const SENT = [{ counter: "applications", fromValue: true }];

function applySession(rows: Array<Posting & { url: string }>, n: number): DeskTask {
  const closing = rows.find((r) => r.closes === "31 Jul");
  return item(
    "",
    "career.placement",
    60,
    `Apply to five studios, ${n} of ${POSTINGS.length}${closing ? `: one closes on 31 July` : ""}`,
    `${rows.map((r, i) => `${i + 1}. ${r.firm}, ${r.role} (${r.where}${r.closes ? `, closes ${r.closes}` : ""}): ${r.fit}. ${r.url}`).join("\n")}\n\n${APPLY_HOW}`,
    [...rows.map((r) => `${r.firm}: ${r.role}`), "Log each one", "Enter how many you sent"],
    SENT,
    APPLICATIONS_SENT,
  );
}

const SESSIONS: DeskTask[] = [
  item("", "career.portfolio", 40, "The portfolio on one page: six pieces, best first", "One page that a tired person can read in half a minute. Six pieces, a line each: what it is for, what you measured, what you left out.", ["Choose six", "One line each", "Print it and read it at arm's length", "Export the PDF"], [c("portfolio_sheet")]),
  item("", "career.portfolio", 60, "The field atlas online, a clean copy anyone can open", "Someone hiring opens your link before your letter. The atlas, the drafts, and a paragraph on how it was made.", ["Scan the drafts", "One paragraph on how it was made", "Open the link on somebody else's phone"], [c("atlas_public")]),
  item("", "career.placement", 60, "Letters to three people who know your work", "The best lead you have. A portfolio passed on by someone inside gets read; most sent cold do not.", ["Three names", "Three short letters, one ask each", "Log them"], [c("studio_messages", 3)]),
  applySession(POSTINGS[0], 1),
  item("", "career.portfolio", 60, "The website rebuilt around the maps", "The first screen is a map, not a sentence about maps.", ["The atlas first", "Take out everything older than a year", "One way to write to you"], [c("website_rebuilt")]),
  applySession(POSTINGS[1], 2),
  item("", "career.placement", 60, "Four letters to studios that have not posted", STUDIO_LETTER, ["Four studios whose maps you have used", "One true sentence about each", "Send, and log"], [c("cold_emails", 4)]),
  applySession(POSTINGS[2], 3),
  item("", "career.placement", 60, "Walk through one piece, aloud, three times", "A studio's first interview is 'tell me about this one'. They stop you and ask why. Do this before anyone calls.", ["Pick the field atlas", "Five minutes, recorded", "Listen, then again, twice"], [c("mocks")]),
  applySession(POSTINGS[3], 4),
];

export const HUNT_QUEUE: DeskTask[] = SESSIONS.map((t, i) => ({ ...t, ref: `R-HN-${pad(i + 1)}` }));

/** When the queue is done. */
export function huntKeep(): DeskTask {
  return item(
    "HUNT",
    "career.placement",
    60,
    "Apply to four: today's newest postings, then the follow-ups",
    `The open list, newest first: ${OPEN_LIST}. A posting two days old beats one that has a thousand applicants.\n\n${APPLY_HOW}`,
    ["The newest on the list", "Four sent, each logged", "Follow-ups that are a week old", "Reply the same day to anyone who wrote", "Enter how many you sent"],
    SENT,
    APPLICATIONS_SENT,
  );
}

/** One posting that closes on the reset's first counted day: twenty minutes, on that day only. */
export function closesToday(): DeskTask {
  return item(
    "CLOSES",
    "career.placement",
    20,
    "Apply to Gull Rock Lighthouse Charts: it closes today",
    `${urlOf("Gull Rock Lighthouse Charts")}\n\nTen weeks on a rock, drawing the sea around it. The line-of-sight work is the match. If it wants a letter, three sentences.`,
    ["The new portfolio page first", "Apply on the studio's own page", "Log it"],
    [c("applications")],
    { track: "hunt", slot: "afternoon" },
  );
}

/** The two tasks of the written-out day that matter after it, by the refs they keep. */
export const LEFT_OVER_FROM = "2025-07-21";

/**
 * Not ticked by then, they are first in the hunt's line under the same refs,
 * and shorter.
 */
export const LEFT_OVER: DeskTask[] = [
  item(`BRIEF@${LEFT_OVER_FROM}`, "career.placement", 15, "Write the hunt's one-page brief", "What you want, what you can show, and which studios are first. The next sessions work from it.", ["What you want, in one sentence", "Three pieces to show", "The first five studios"]),
  item(`SCANS@${LEFT_OVER_FROM}`, "career.portfolio", 10, "Upload the field atlas scans: the portfolio links to them", "The files are ready. Put them up, open the page, and check that every sheet loads.", ["Upload the scans", "Open the page", "Every sheet loads"], [c("field_atlas_shipped")]),
];
