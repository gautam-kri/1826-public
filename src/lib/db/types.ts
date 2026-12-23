/**
 * The database's types, written by hand to match
 * supabase/migrations/0001_init.sql. A test in lib/demo/database.test.ts checks
 * that every table and column here exists.
 */

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type GoalCategory = "main" | "career" | "vault";
export type GoalModel = "checklist" | "count" | "metric" | "effort" | "meter" | "fun" | "done";
export type DaySlot = "wake" | "morning" | "midday" | "afternoon" | "evening" | "night" | "any";
export type TaskKind = "task" | "target" | "score";
export type TaskSource = "routine" | "desk" | "campaign" | "manual" | "butler";
export type CampaignMode = "finish" | "steady" | "until_done";

/**
 * A table, written compactly: every column is optional on insert except the
 * ones named, which have no default.
 */
type Table<Row extends Record<string, unknown>, Required extends keyof Row> = {
  Row: Row;
  Insert: Partial<Row> & Pick<Row, Required>;
  Update: Partial<Row>;
  Relationships: [];
};

export type Database = {
  public: {
    Tables: {
      settings: Table<
        {
          user_id: string;
          wake_min: number;
          sleep_min: number;
          quiet_start_min: number;
          quiet_end_min: number;
          morning_reminder_min: number;
          plan_rev: number;
          life_seeded_at: string | null;
          sound_on: boolean;
          kcal_target: number;
          use_canteen_menu: boolean;
          /** The work cap: the most Desk plan work a day may hold, and how it climbs. */
          work_cap: Json | null;
          butler_enabled: boolean;
          butler_nudges_per_day: number;
          butler_cap: number;
          butler_voice: boolean;
          /** Butler's conversation before this moment is no longer shown or read. */
          butler_cleared_at: string | null;
          attendance_min_pct: number;
        },
        never
      >;
      push_subscriptions: Table<
        {
          id: string;
          user_id: string;
          endpoint: string;
          p256dh: string;
          auth: string;
          device_label: string | null;
          created_at: string | null;
        },
        "endpoint" | "p256dh" | "auth"
      >;
      notifications_sent: Table<
        {
          id: string;
          user_id: string;
          kind: string;
          dedupe_key: string;
          sent_at: string | null;
        },
        "kind" | "dedupe_key"
      >;
      device_tokens: Table<
        {
          id: string;
          user_id: string;
          kind: "laptop" | "phone" | "wallpaper";
          label: string;
          token_hash: string;
          created_at: string | null;
          last_seen_at: string | null;
        },
        "kind" | "label" | "token_hash"
      >;
      scheduled_pushes: Table<
        {
          id: string;
          user_id: string;
          fire_at: string;
          kind: string;
          ref: string | null;
          title: string;
          body: string;
          url: string;
          speak: boolean;
          sent_at: string | null;
          cancelled_at: string | null;
          created_at: string | null;
        },
        "fire_at" | "kind" | "title" | "body"
      >;
      butler_messages: Table<
        {
          id: string;
          user_id: string;
          role: "user" | "assistant";
          content: string;
          channel: "app" | "laptop" | "phone" | "push" | "system";
          proactive: boolean;
          event: string | null;
          url: string | null;
          actions: Json;
          audio_path: string | null;
          created_at: string | null;
        },
        "role" | "content"
      >;
      butler_memories: Table<
        {
          id: string;
          user_id: string;
          kind: "instruction" | "fact" | "preference" | "person" | "event";
          content: string;
          pinned: boolean;
          source_message_id: string | null;
          created_at: string | null;
          updated_at: string | null;
          last_used_at: string | null;
          search: unknown;
        },
        "content"
      >;
      butler_usage: Table<
        {
          id: string;
          user_id: string;
          at: string;
          provider: string;
          model: string;
          job: string;
          input_tokens: number;
          output_tokens: number;
          cache_read_tokens: number;
          cache_write_tokens: number;
          characters: number;
          cost_usd: number;
        },
        "provider" | "model" | "job"
      >;
      classes: Table<
        {
          id: string;
          user_id: string;
          course: string;
          title: string | null;
          room: string | null;
          weekday: number;
          start_min: number;
          end_min: number;
          created_at: string | null;
        },
        "course" | "weekday" | "start_min" | "end_min"
      >;
      attendance: Table<
        {
          id: string;
          user_id: string;
          course: string;
          day: string;
          start_min: number;
          attended: boolean;
          created_at: string | null;
        },
        "course" | "day" | "attended"
      >;
      life_goals: Table<
        {
          id: string;
          user_id: string;
          key: string | null;
          parent_id: string | null;
          category: GoalCategory;
          title: string;
          tagline: string | null;
          description: string | null;
          quote: string | null;
          model: GoalModel;
          unit: string | null;
          start_value: number | null;
          target_value: number | null;
          current_value: number | null;
          est_hours: number | null;
          weight: number;
          status: "active" | "reserve" | "paused" | "done";
          start_date: string | null;
          end_date: string | null;
          done_at: string | null;
          meta: Json;
          sort: number;
          created_at: string | null;
        },
        "category" | "title"
      >;
      routines: Table<
        {
          id: string;
          user_id: string;
          key: string | null;
          goal_id: string | null;
          title: string;
          details: string | null;
          substeps: Json;
          weekdays: number[];
          variants: Json;
          slot: DaySlot;
          at_min: number | null;
          minutes: number;
          kind: TaskKind;
          target: Json | null;
          xp: number | null;
          on_leave: boolean;
          active: boolean;
          start_date: string | null;
          end_date: string | null;
          /** Every N days from start_date instead of on weekdays. */
          every_days: number | null;
          /** Placed straight after the routine with this key, or one of its family ("workout" for "workout_2"), when it is on the day. */
          after_key: string | null;
          sort: number;
          created_at: string | null;
        },
        "title"
      >;
      campaigns: Table<
        {
          id: string;
          user_id: string;
          goal_id: string;
          title: string;
          start_date: string;
          end_date: string | null;
          mode: CampaignMode;
          minutes: number;
          weekdays: number[];
          slot: DaySlot;
          sessions: Json;
          next_index: number;
          status: "active" | "done" | "stopped";
          note: string | null;
          created_at: string | null;
        },
        "goal_id" | "title" | "start_date" | "mode"
      >;
      day_tasks: Table<
        {
          id: string;
          user_id: string;
          day: string;
          source: TaskSource;
          ref: string;
          goal_id: string | null;
          skill: string | null;
          title: string;
          details: string | null;
          substeps: Json;
          start_min: number | null;
          minutes: number;
          xp: number;
          kind: TaskKind;
          target: Json | null;
          value: number | null;
          effects: Json;
          done_at: string | null;
          crit: boolean;
          carried_from: string | null;
          /** Put on this day on purpose: never moved or regenerated. */
          pinned: boolean;
          /** Dropped on purpose: never carried forward. */
          dismissed_at: string | null;
          sort: number;
          created_at: string | null;
        },
        "day" | "source" | "ref" | "title"
      >;
      progress_events: Table<
        {
          id: string;
          user_id: string;
          goal_id: string | null;
          task_id: string | null;
          counter: string | null;
          day: string;
          minutes: number;
          units: number;
          value: number | null;
          note: string | null;
          created_at: string | null;
        },
        "day"
      >;
      fun_items: Table<
        {
          id: string;
          user_id: string;
          key: string | null;
          parent_id: string | null;
          title: string;
          description: string | null;
          links: Json;
          done_on: string | null;
          start_day: string | null;
          end_day: string | null;
          note: string | null;
          sort: number;
          created_at: string | null;
        },
        "title"
      >;
      vacations: Table<
        {
          id: string;
          user_id: string;
          start_day: string;
          end_day: string;
          reason: string;
          fun_item_id: string | null;
          memo: string | null;
          created_at: string | null;
          /** Leave, or a sick day: a cold, a bad back, recovery. */
          kind: "leave" | "sick";
        },
        "start_day" | "end_day" | "reason"
      >;
      day_notes: Table<
        {
          user_id: string;
          day: string;
          quote: string | null;
          diet: string | null;
          plan_stamp: string | null;
          deferred: Json;
          overrides: Json;
          /** A colour he gave a day before the game. */
          colour: "green" | "blue" | "red" | null;
        },
        "day"
      >;
      game_rewards: Table<
        {
          id: string;
          user_id: string;
          track: "desk" | "life";
          level: number;
          reward: string;
          claimed_at: string | null;
        },
        "track" | "level" | "reward"
      >;
      canteen_menus: Table<
        {
          user_id: string;
          menu: Json;
          file_name: string | null;
          uploaded_at: string | null;
        },
        "menu"
      >;
    };
    Views: {
      day_totals: {
        Row: {
          user_id: string;
          day: string;
          skill: string | null;
          n: number;
          n_done: number;
          minutes: number;
          done_minutes: number;
          xp: number;
          last_done_at: string | null;
          /** Routines among them, which count half toward the colour. */
          n_routine: number;
          n_routine_done: number;
        };
        Relationships: [];
      };
    };
    Functions: Record<never, never>;
    Enums: Record<never, never>;
    CompositeTypes: Record<never, never>;
  };
};

type PublicTables = Database["public"]["Tables"];

export type Tables<T extends keyof PublicTables> = PublicTables[T]["Row"];
export type TablesInsert<T extends keyof PublicTables> = PublicTables[T]["Insert"];
export type TablesUpdate<T extends keyof PublicTables> = PublicTables[T]["Update"];
