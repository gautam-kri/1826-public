/**
 * The Mathematics of Maps: the plan's made-up course. The sprint takes it two
 * lectures at a time (desk.ts); the reset, one a day (ramp.ts).
 */

/** The 34 lectures, in order. */
export const LECTURES = [
  "what a map is for",
  "scale and distance",
  "the shape of the Earth",
  "latitude, longitude and grids",
  "why every flat map is wrong",
  "projections that keep angles",
  "projections that keep areas",
  "choosing a projection",
  "angles and bearings",
  "triangles across a valley",
  "networks of triangles",
  "levelling a hill",
  "contours",
  "slope and aspect",
  "a review of the first half",
  "drainage and watersheds",
  "lines of sight",
  "shading a hill",
  "coasts, and how long they are",
  "tides and soundings",
  "sampling a landscape",
  "filling in between the points",
  "error, and where it comes from",
  "spreading an error around a loop",
  "maps from photographs",
  "maps from the sky",
  "networks: roads, rails and rivers",
  "shortest paths",
  "colouring a map",
  "names, and where to put them",
  "generalising",
  "maps of things that move",
  "maps of what people say",
  "a look ahead",
] as const;

/** The chapter of the course's book a lecture belongs to: eleven, about three lectures each. */
export function chapterOf(lecture: number): number {
  const firsts: Array<[number, number]> = [[32, 11], [29, 10], [27, 9], [25, 8], [21, 7], [18, 6], [14, 5], [9, 4], [6, 3], [3, 2], [1, 1]];
  return firsts.find(([from]) => lecture >= from)![1];
}
