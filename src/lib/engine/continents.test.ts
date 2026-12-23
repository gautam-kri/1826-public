import { describe, expect, it } from "vitest";

import { continentsIn, visitedContinents } from "@/lib/engine/continents";

const set = (text: string) => [...continentsIn(text)].sort();

describe("continents a line names", () => {
  it("finds countries, cities and sights on every continent", () => {
    expect(set("Taipei trip")).toEqual(["asia"]);
    expect(set("Paris and London with friends")).toEqual(["europe"]);
    expect(set("Safari in the Masai Mara")).toEqual(["africa"]);
    expect(set("New York for New Year")).toEqual(["north_america"]);
    expect(set("Machu Picchu by the Inca Trail")).toEqual(["south_america"]);
    expect(set("Sydney Opera House")).toEqual(["oceania"]);
    expect(set("An Antarctica cruise")).toEqual(["antarctica"]);
  });

  it("reads accents and lower case", () => {
    expect(set("são paulo")).toEqual(["south_america"]);
    expect(set("i went to bali")).toEqual(["asia"]);
  });

  it("does not mistake ordinary words or vague names for places", () => {
    expect(set("Cycling trip")).toEqual([]);
    expect(set("a turkey dinner")).toEqual([]);
    expect(set("Go up in a hot-air balloon")).toEqual([]);
    expect(set("nice weather, a split second")).toEqual([]);
    expect(set("South America backpacking")).toEqual(["south_america"]);
  });

  it("reads capitalised names that are also words", () => {
    expect(set("Hot-air balloon in Turkey")).toEqual(["asia"]);
    expect(set("A week in Chile")).toEqual(["south_america"]);
    expect(set("Road trip across America")).toEqual(["north_america"]);
  });

  it("can name two continents at once", () => {
    expect(set("Interrail Europe, then Egypt")).toEqual(["africa", "europe"]);
  });
});

describe("continents the Fun tab has been to", () => {
  it("counts finished things only, and a sub-thing's parent", () => {
    const visited = visitedContinents([
      { id: "a", parentId: null, title: "Taipei trip", description: null, doneOn: null },
      { id: "b", parentId: "a", title: "The night market", description: null, doneOn: "2025-10-02" },
      { id: "c", parentId: null, title: "Iceland for the Northern Lights", description: null, doneOn: null },
      { id: "d", parentId: null, title: "Kenya safari", description: "The Great Migration", doneOn: "2028-05-10" },
    ]);
    expect([...visited].sort()).toEqual(["africa", "asia"]);
  });
});
