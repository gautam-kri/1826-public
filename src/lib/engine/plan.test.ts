import { describe, expect, it } from "vitest";

import { freeMinutes, gaps, merge, planDay, slotWindow } from "@/lib/engine/plan";

const WAKE = 390; // 06:30
const SLEEP = 1350; // 22:30

describe("merge and gaps", () => {
  it("joins spans that touch", () => {
    expect(merge([{ startMin: 60, endMin: 120 }, { startMin: 0, endMin: 60 }])).toEqual([{ startMin: 0, endMin: 120 }]);
  });

  it("finds what is free between taken spans", () => {
    expect(
      gaps({ startMin: 0, endMin: 300 }, [
        { startMin: 60, endMin: 120 },
        { startMin: 200, endMin: 400 },
      ]),
    ).toEqual([
      { startMin: 0, endMin: 60 },
      { startMin: 120, endMin: 200 },
    ]);
  });
});

describe("slot windows", () => {
  it("keeps every slot inside waking hours", () => {
    expect(slotWindow("night", WAKE, SLEEP)).toEqual({ startMin: SLEEP - 90, endMin: SLEEP });
    expect(slotWindow("wake", WAKE, SLEEP)).toEqual({ startMin: WAKE, endMin: WAKE + 90 });
    expect(slotWindow("evening", WAKE, 1200).endMin).toBe(1200);
  });
});

describe("planDay", () => {
  // The sprint day: blocks at fixed times, with breaks and meals busy.
  const fixed = [
    { item: "MM AM", startMin: 420, minutes: 20 },
    { item: "A", startMin: 440, minutes: 180 },
    { item: "B", startMin: 640, minutes: 180 },
    { item: "C", startMin: 870, minutes: 120 },
    { item: "D", startMin: 1005, minutes: 120 },
    { item: "E", startMin: 1170, minutes: 90 },
    { item: "MM PM", startMin: 1260, minutes: 20 },
  ];
  const busy = [
    { startMin: 620, endMin: 640, label: "Walk" },
    { startMin: 820, endMin: 870, label: "Lunch" },
    { startMin: 990, endMin: 1005, label: "Break" },
    { startMin: 1280, endMin: 1305, label: "Dinner" },
  ];

  it("fits the routines and a campaign session around a packed day", () => {
    const plan = planDay({
      wakeMin: WAKE,
      sleepMin: SLEEP,
      busy,
      fixed,
      flexible: [
        { item: "Stretch", minutes: 10, slot: "wake", priority: 3 },
        { item: "Workout", minutes: 45, slot: "evening", priority: 3 },
        { item: "Tidy up", minutes: 10, slot: "night", priority: 3 },
        { item: "Ukulele", minutes: 30, minMinutes: 15, slot: "evening", priority: 1 },
      ],
    });
    const at = (name: string) => plan.placed.find((p) => p.item === name);
    expect(at("Stretch")?.startMin).toBe(WAKE);
    expect(at("Workout")).toEqual({ item: "Workout", startMin: 1125, minutes: 45 }); // 18:45
    expect(at("Tidy up")?.startMin).toBe(SLEEP - 10); // 22:20, just before lights out
    // 21:45 to 22:20 is free: the ukulele session gets its full half hour.
    expect(at("Ukulele")).toEqual({ item: "Ukulele", startMin: 1305, minutes: 30 });
    expect(plan.deferred).toEqual([]);
  });

  it("shrinks a session that may shrink, and defers what cannot fit", () => {
    const plan = planDay({
      wakeMin: WAKE,
      sleepMin: 600,
      busy: [{ startMin: 400, endMin: 590, label: "Class" }],
      fixed: [],
      flexible: [
        { item: "Long", minutes: 60, slot: "any", priority: 2 },
        { item: "Ukulele", minutes: 30, minMinutes: 5, slot: "any", priority: 1 },
      ],
    });
    // 06:30 to 06:40 and 09:50 to 10:00 are the only free stretches.
    expect(plan.deferred).toEqual(["Long"]);
    expect(plan.placed).toEqual([{ item: "Ukulele", startMin: 390, minutes: 10 }]);
  });

  it("puts higher priority first and keeps the order of equals", () => {
    const plan = planDay({
      wakeMin: 600,
      sleepMin: 700,
      busy: [],
      fixed: [],
      flexible: [
        { item: "low", minutes: 30, slot: "any", priority: 1 },
        { item: "high", minutes: 30, slot: "any", priority: 5 },
        { item: "high2", minutes: 30, slot: "any", priority: 5 },
      ],
    });
    expect(plan.placed.map((p) => p.item)).toEqual(["high", "high2", "low"]);
  });

  it("falls back to any part of the day when its own slot is full", () => {
    const plan = planDay({
      wakeMin: 600,
      sleepMin: 1200,
      busy: [{ startMin: 1020, endMin: 1200, label: "Evening class" }],
      fixed: [],
      flexible: [{ item: "Workout", minutes: 45, slot: "evening", priority: 1 }],
    });
    expect(plan.placed).toEqual([{ item: "Workout", startMin: 600, minutes: 45 }]);
  });

  it("lets a short call share lunch when the midday slot is otherwise full", () => {
    const plan = planDay({
      wakeMin: WAKE,
      sleepMin: SLEEP,
      busy: busy.map((b) => (b.label === "Lunch" ? { ...b, soft: true } : b)),
      fixed,
      flexible: [{ item: "Call", minutes: 15, slot: "midday", priority: 3, allowSoft: true }],
    });
    expect(plan.placed.find((p) => p.item === "Call")?.startMin).toBe(820); // 13:40, at lunch
  });

  it("keeps waking up and lights out at the edges of a crowded day", () => {
    // A crammed Sunday: a catch-up block outranks the routines, and the night is taken.
    const plan = planDay({
      wakeMin: WAKE,
      sleepMin: SLEEP,
      busy: [],
      fixed: [{ item: "Catch-up E", startMin: 1260, minutes: 90 }],
      flexible: [
        { item: "Catch-up A", minutes: 90, slot: "any", priority: 4.6 },
        { item: "Up", minutes: 5, slot: "wake", priority: 4.5 },
        { item: "Lights out", minutes: 0, slot: "night", priority: 4.5 },
      ],
    });
    const at = (name: string) => plan.placed.find((p) => p.item === name);
    expect(at("Up")?.startMin).toBe(WAKE);
    expect(at("Catch-up A")?.startMin).toBe(WAKE + 5);
    expect(at("Lights out")).toEqual({ item: "Lights out", startMin: SLEEP, minutes: 0 });
    expect(plan.deferred).toEqual([]);
  });

  it("counts the free minutes in a day", () => {
    expect(freeMinutes(WAKE, SLEEP, busy)).toBe(SLEEP - WAKE - 20 - 50 - 15 - 25);
  });
});

describe("one item straight after another", () => {
  // The sprint: the field hour ends 18:45, Block E starts 19:45.
  const desk = [
    { item: "block D", startMin: 1005, minutes: 120 },
    { item: "block E", startMin: 1185, minutes: 75 },
  ];

  it("puts the bath straight after the workout, even though it comes first in the queue", () => {
    const plan = planDay({
      wakeMin: WAKE,
      sleepMin: SLEEP,
      busy: [],
      fixed: desk,
      flexible: [
        { item: "bath", minutes: 15, slot: "evening", priority: 4.47, after: "workout", key: "bath" },
        { item: "workout", minutes: 45, slot: "evening", priority: 4.42, key: "workout_4" },
        { item: "ukulele", minutes: 30, slot: "evening", priority: 2 },
      ],
    });
    const at = (name: string) => plan.placed.find((p) => p.item === name)?.startMin;
    expect(at("workout")).toBe(1125); // 18:45
    expect(at("bath")).toBe(1170); // 19:30, before anything of lower priority takes the gap
    expect(at("ukulele")).toBe(1260); // after Block E
    expect(plan.deferred).toEqual([]);
  });

  it("follows a workout with a set time too", () => {
    const plan = planDay({
      wakeMin: WAKE,
      sleepMin: SLEEP,
      busy: [],
      fixed: [{ item: "workout", startMin: 1020, minutes: 70, key: "workout" }],
      flexible: [{ item: "bath", minutes: 15, slot: "evening", priority: 4.47, after: "workout" }],
    });
    expect(plan.placed.find((p) => p.item === "bath")?.startMin).toBe(1090); // 18:10
  });

  it("takes its own slot on a day without the workout", () => {
    const plan = planDay({
      wakeMin: WAKE,
      sleepMin: SLEEP,
      busy: [],
      fixed: [],
      flexible: [{ item: "bath", minutes: 15, slot: "evening", priority: 4.47, after: "workout" }],
    });
    expect(plan.placed.find((p) => p.item === "bath")?.startMin).toBe(1020); // 17:00, the evening's start
  });

  it("does not wait forever for an item that was left off", () => {
    const plan = planDay({
      wakeMin: WAKE,
      sleepMin: 1080,
      busy: [{ startMin: 1020, endMin: 1080, label: "class" }],
      fixed: [],
      flexible: [
        { item: "bath", minutes: 15, slot: "evening", priority: 4.47, after: "workout" },
        { item: "workout", minutes: 700, slot: "evening", priority: 4.42, key: "workout" },
      ],
    });
    expect(plan.deferred).toEqual(["workout"]);
    expect(plan.placed.map((p) => p.item)).toEqual(["bath"]);
  });
});
