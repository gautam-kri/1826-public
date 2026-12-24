import { readFileSync } from "node:fs";

import { beforeAll, describe, expect, it } from "vitest";

import { DEMO_DAY, OWNER, WINDOW } from "@/config/owner";
import { loadGame } from "@/lib/db/game";
import { loadLife } from "@/lib/db/life";
import { addOwnTask, tickTask } from "@/lib/db/today";
import { clientOn, demoClient } from "@/lib/demo/client";
import { openDemoDatabase, type DemoDatabase } from "@/lib/demo/database";
import { tellStory } from "@/lib/demo/story";
import { DEMO_USER } from "@/lib/demo/user";

let db: DemoDatabase;
const user = DEMO_USER.id;
const owner = () => clientOn(async () => db, "authenticated");
const service = () => clientOn(async () => db, "service_role");

beforeAll(async () => {
  db = await openDemoDatabase();
  await tellStory(db);
}, 120_000);

describe("the migration", () => {
  it("runs, turns row-level security on for every table and gives a new user settings", async () => {
    const { rows } = await db.pg.query<{ relname: string }>("select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and relkind = 'r' and not relrowsecurity");
    expect(rows).toEqual([]);
    const { data } = await owner().from("settings").select("*").single();
    expect(data).toMatchObject({ user_id: user, wake_min: 390, butler_cap: 15 });
  });

  it("has exactly the tables and columns that types.ts says", () => {
    const source = readFileSync("src/lib/db/types.ts", "utf8");
    const written = new Map<string, string[]>();
    for (const [, table, body] of source.matchAll(/^ {6}(\w+): (?:Table<\n {8}\{|\{\n {8}Row: \{)\n([\s\S]*?)\n {8}\}/gm)) {
      written.set(table, [...body.matchAll(/^ {10}(\w+): /gm)].map((m) => m[1]).sort());
    }
    const actual = new Map([...db.schema].map(([table, columns]) => [table, [...columns.keys()].sort()]));
    expect([...written.keys()].sort()).toEqual([...actual.keys()].sort());
    for (const [table, columns] of actual) expect([table, written.get(table)]).toEqual([table, columns]);
  });

  it("keeps one person's rows from another, on reading and on writing", async () => {
    const other = "00000000-0000-4000-8000-000000000002";
    await db.pg.query("insert into auth.users (id) values ($1)", [other]);
    await service().from("day_tasks").insert({ user_id: other, day: DEMO_DAY, source: "manual", ref: "theirs", title: "Not his" });
    expect((await service().from("day_tasks").select("id").eq("user_id", other)).data).toHaveLength(1);
    expect((await owner().from("day_tasks").select("id").eq("user_id", other)).data).toEqual([]);
    expect((await owner().from("day_totals").select("n").eq("user_id", other)).data).toEqual([]);
    const { error } = await owner().from("day_tasks").insert({ user_id: other, day: DEMO_DAY, source: "manual", ref: "forged", title: "Forged" });
    expect(error?.code).toBe("42501");
  });
});

describe("the demo's story", () => {
  it("is mid-plan: a list for today, some of it done, a rating and a streak worked out from the days before", async () => {
    const { data: today } = await owner().from("day_tasks").select("*").eq("user_id", user).eq("day", DEMO_DAY);
    expect(today!.length).toBeGreaterThan(8);
    expect(today!.some((t) => t.done_at)).toBe(true);
    expect(today!.some((t) => !t.done_at)).toBe(true);

    const life = await loadLife(owner(), user);
    const game = await loadGame(owner(), user, DEMO_DAY, life);
    expect(game.started).toBe(true);
    expect(game.level.level).toBeGreaterThan(3);
    expect(game.history.redDays).toBeGreaterThan(0);
    expect(game.history.sDays).toBeGreaterThan(5);
    expect(game.sickDays.has("2025-07-11")).toBe(true);
    expect(game.preseason?.done).toBe(true);
    expect([...life.progress.values()].some((p) => p > 0)).toBe(true);
  });

  it("ticks a task: the task, its goal's progress and the XP all move, and an untick takes them back", async () => {
    const life = await loadLife(owner(), user);
    const goal = life.rows.find((g) => g.key === "main.body.stretch")!;
    const { id } = await addOwnTask(owner(), user, DEMO_DAY, { title: "Stretch by the harbour", minutes: 30, goalId: goal.id });
    const xpNow = async () => (await loadGame(owner(), user, DEMO_DAY, await loadLife(owner(), user))).totalXp;
    const before = await xpNow();

    const tick = await tickTask(owner(), user, id!, { done: true });
    expect(tick.done).toBe(true);
    expect((await owner().from("progress_events").select("minutes, goal_id").eq("task_id", id!)).data).toEqual([{ minutes: 30, goal_id: goal.id }]);
    expect(await xpNow()).toBeGreaterThanOrEqual(before + tick.xp!);

    await tickTask(owner(), user, id!, { done: false });
    expect((await owner().from("progress_events").select("id").eq("task_id", id!)).data).toEqual([]);
    expect(await xpNow()).toBe(before);
  });

  it("has nothing in it from later than now, at any hour it is opened", async () => {
    const { rows } = await db.pg.query<{ later: number; day: string }>(
      `select ((select count(*) from day_tasks where done_at > now()) + (select count(*) from progress_events where created_at > now())
        + (select count(*) from butler_messages where created_at > now()))::int as later, (now() at time zone '${WINDOW.timeZone}')::date::text as day`,
    );
    expect(rows).toEqual([{ later: 0, day: DEMO_DAY }]);
  });

  it("belongs to nobody real", () => {
    expect(OWNER.name).toBe("Tobias Quill");
    expect(DEMO_USER.email).toMatch(/\.invalid$/);
  });
});

describe("the in-process stand-in for Supabase's REST layer", () => {
  it("answers the filters, orders and pages the app uses", async () => {
    const goals = owner().from("life_goals");
    const { data: career } = await goals.select("id, key").like("key", "career.%").order("key").range(0, 1);
    expect(career).toHaveLength(2);
    expect(Object.keys(career![0]).sort()).toEqual(["id", "key"]);
    const { count } = await owner().from("life_goals").select("id", { count: "exact", head: true }).not("key", "is", null);
    expect(count).toBeGreaterThan(50);
    const { data: found } = await owner().from("butler_memories").select("content").textSearch("search", "survey | nothing", { config: "english" });
    expect(found).toEqual([{ content: "Ottoline is his survey partner." }]);
    const { data: either } = await owner().from("butler_memories").select("kind").or("pinned.eq.true,kind.eq.person").order("kind");
    expect(either).toEqual([{ kind: "instruction" }, { kind: "person" }]);
    const { data: listed } = await owner().from("butler_messages").select("event").not("event", "in", "(briefing,class)");
    expect(listed).toEqual([{ event: "night" }]);
  });

  it("upserts, ignores duplicates, and keeps a database default where the client asks for it", async () => {
    const note = (quote: string) => owner().from("day_notes").upsert({ user_id: user, day: "2025-09-09", quote }, { onConflict: "user_id,day" });
    await note("one");
    await note("two");
    expect((await owner().from("day_notes").select("quote, deferred").eq("day", "2025-09-09").single()).data).toEqual({ quote: "two", deferred: [] });
    const again = await owner().from("life_goals").upsert([{ user_id: user, key: "career.studio", category: "career" as const, title: "Changed" }], { onConflict: "user_id,key", ignoreDuplicates: true }).select("id");
    expect(again).toMatchObject({ data: [], error: null });
    const mixed = [
      { user_id: user, day: "2025-09-09", minutes: 5 },
      { user_id: user, day: "2025-09-09", units: 2 },
    ];
    expect((await owner().from("progress_events").insert(mixed, { defaultToNull: false })).error).toBeNull();
    // Without that, the missing column is null, which the table refuses: as on a real server.
    expect((await owner().from("progress_events").insert(mixed)).error?.code).toBe("23502");
  });

  it("tells one row from none, and from a mistake", async () => {
    expect((await owner().from("fun_items").select("id").eq("title", "nothing like it").maybeSingle())).toMatchObject({ data: null, error: null });
    expect((await owner().from("fun_items").select("id").eq("title", "nothing like it").single()).error?.code).toBe("PGRST116");
    expect((await owner().from("fun_items").update({ note: "x" }).eq("title", "nothing like it").select("id").maybeSingle())).toMatchObject({ data: null, error: null });
    expect((await owner().from("fun_items").select("nonsense" as "id")).error?.message).toContain("no column nonsense");
    expect((await owner().from("users" as "settings").select("*")).error?.message).toContain("no table called users");
  });

  it("treats every value as a value, never as SQL", async () => {
    const title = `'); drop table day_tasks; -- "quoted" (a,b)`;
    const { data } = await owner().from("fun_items").insert({ user_id: user, title }).select("id, title").single();
    expect(data?.title).toBe(title);
    expect((await owner().from("fun_items").select("title").in("title", [title, "x,y"])).data).toEqual([{ title }]);
    expect((await owner().from("day_tasks").select("id").limit(1)).error).toBeNull();
  });

  it("exists only in the demo", () => {
    // Tests are not the demo: the way in that the app uses is shut.
    expect(() => demoClient("service_role")).toThrow("outside the demo");
  });
});
