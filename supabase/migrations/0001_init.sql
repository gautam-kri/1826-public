-- ===========================================================================
-- 1826: the schema.
--
-- One owner, but row-level security is on everywhere: every row belongs to a
-- user and only that user can read or write it. Every "day" column is a
-- calendar date in the owner's time zone (src/config/owner.ts); where a day
-- begins is worked out by the application, never by the database.
--
-- The demo runs this same file in an in-process Postgres (src/lib/demo).
-- ===========================================================================

-- ---- Settings ------------------------------------------------------------------

create table settings (
  user_id uuid primary key references auth.users default auth.uid(),
  -- The shape of the day, in minutes after midnight.
  wake_min int not null default 390,             -- 06:30
  sleep_min int not null default 1350,           -- 22:30
  quiet_start_min int not null default 1410,     -- 23:30
  quiet_end_min int not null default 480,        -- 08:00
  morning_reminder_min int not null default 510, -- 08:30
  -- Bumped whenever routines, campaigns or the day's shape change, so today's
  -- checklist is planned again the next time it is opened.
  plan_rev int not null default 1,
  -- When the starting goals and routines were written.
  life_seeded_at timestamptz,
  sound_on boolean not null default true,
  kcal_target int not null default 2300,
  use_canteen_menu boolean not null default false,
  -- The most Desk plan work a day may hold, and how it climbs (engine/workcap.ts).
  work_cap jsonb,
  butler_enabled boolean not null default true,
  -- Lines Butler may volunteer in a day, beyond reminders that were asked for.
  butler_nudges_per_day int not null default 12 check (butler_nudges_per_day between 0 and 60),
  -- What Butler's thinking may cost a month before it falls back to Gemini, in
  -- the currency of src/config/owner.ts.
  butler_cap int not null default 15 check (butler_cap between 0 and 20000),
  butler_voice boolean not null default true,
  -- Messages before this moment are no longer shown or read. They are kept.
  butler_cleared_at timestamptz,
  -- The share of classes a course must be attended.
  attendance_min_pct int not null default 75 check (attendance_min_pct between 0 and 100)
);

-- ---- Goals ---------------------------------------------------------------------

create table life_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users default auth.uid(),
  -- A stable name for goals 1826 set up itself ('main.body.workout'), so routines,
  -- the Desk plan and the seed can find them. Null for ones added by hand.
  key text check (key is null or char_length(key) <= 80),
  parent_id uuid references life_goals(id) on delete cascade,
  category text not null check (category in ('main', 'career', 'vault')),
  title text not null check (char_length(title) between 1 and 160),
  tagline text check (tagline is null or char_length(tagline) <= 280),
  description text check (description is null or char_length(description) <= 8000),
  quote text check (quote is null or char_length(quote) <= 600),
  -- How the bar is worked out (engine/goals.ts): a checklist of children, a
  -- count, a reading between two values, effort with diminishing returns, a Desk
  -- meter, the Fun tab, or simply done.
  model text not null default 'checklist'
    check (model in ('checklist', 'count', 'metric', 'effort', 'meter', 'fun', 'done')),
  unit text check (unit is null or char_length(unit) <= 40),
  start_value numeric,
  target_value numeric,
  current_value numeric,
  est_hours numeric check (est_hours is null or est_hours > 0),
  weight numeric not null default 1 check (weight > 0),
  status text not null default 'active' check (status in ('active', 'reserve', 'paused', 'done')),
  start_date date,
  end_date date,
  done_at timestamptz,
  -- Anything particular to the goal: a watch-list title's kind, year and runtime;
  -- a meter's components.
  meta jsonb not null default '{}'::jsonb,
  sort int not null default 0,
  created_at timestamptz default now(),
  unique (user_id, key)
);
create index life_goals_user_parent on life_goals (user_id, parent_id);

-- ---- Routines: what comes back every day or every week --------------------------

create table routines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users default auth.uid(),
  key text check (key is null or char_length(key) <= 80),
  goal_id uuid references life_goals(id) on delete set null,
  title text not null check (char_length(title) between 1 and 160),
  details text check (details is null or char_length(details) <= 8000),
  substeps jsonb not null default '[]'::jsonb,
  -- ISO weekdays, Monday 1 to Sunday 7.
  weekdays int[] not null default '{1,2,3,4,5,6,7}',
  -- Or every N days from start_date instead.
  every_days int check (every_days is null or every_days between 2 and 60),
  -- Per weekday: a different title, details, substeps or length ({"1": {...}}).
  variants jsonb not null default '{}'::jsonb,
  slot text not null default 'any'
    check (slot in ('wake', 'morning', 'midday', 'afternoon', 'evening', 'night', 'any')),
  at_min int check (at_min is null or at_min between 0 and 1439),
  -- 0 for something that takes no time on the clock ("Lights out").
  minutes int not null default 15 check (minutes between 0 and 600),
  -- Placed straight after the routine with this key, or one of its family
  -- ("workout" follows workout_1 to workout_4), when it is on the day.
  after_key text check (after_key is null or char_length(after_key) <= 80),
  -- task: tick it. target: a number to stay under or reach. score: a number to enter.
  kind text not null default 'task' check (kind in ('task', 'target', 'score')),
  target jsonb,
  xp int check (xp is null or xp between 0 and 500),
  -- Still on the list on a day of leave.
  on_leave boolean not null default false,
  active boolean not null default true,
  start_date date,
  end_date date,
  sort int not null default 0,
  created_at timestamptz default now(),
  unique (user_id, key)
);

-- ---- Campaigns: a goal put on the timeline for a while --------------------------

create table campaigns (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users default auth.uid(),
  goal_id uuid not null references life_goals(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  start_date date not null,
  end_date date,
  -- finish: the whole goal in the window. steady: what fits each day.
  -- until_done: no end date, a session a day until it is done.
  mode text not null check (mode in ('finish', 'steady', 'until_done')),
  minutes int not null default 30 check (minutes between 5 and 600),
  weekdays int[] not null default '{1,2,3,4,5,6,7}',
  slot text not null default 'any'
    check (slot in ('wake', 'morning', 'midday', 'afternoon', 'evening', 'night', 'any')),
  -- The sessions, in order: [{title, minutes, details, substeps, units}].
  sessions jsonb not null default '[]'::jsonb,
  next_index int not null default 0,
  status text not null default 'active' check (status in ('active', 'done', 'stopped')),
  note text,
  created_at timestamptz default now()
);

-- ---- The checklist --------------------------------------------------------------

create table day_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users default auth.uid(),
  day date not null,
  source text not null check (source in ('routine', 'desk', 'campaign', 'manual', 'butler')),
  -- What it came from: a routine id, a Desk plan key, campaign:index, or a fresh
  -- id for one added by hand.
  ref text not null check (char_length(ref) between 1 and 120),
  goal_id uuid references life_goals(id) on delete set null,
  skill text check (skill is null or char_length(skill) <= 20),
  title text not null check (char_length(title) between 1 and 200),
  details text check (details is null or char_length(details) <= 12000),
  substeps jsonb not null default '[]'::jsonb,
  start_min int check (start_min is null or start_min between 0 and 1439),
  minutes int not null default 15 check (minutes between 0 and 1440),
  xp int not null default 0 check (xp between 0 and 5000),
  kind text not null default 'task' check (kind in ('task', 'target', 'score')),
  target jsonb,
  value numeric,
  -- What ticking it does: [{goal_key | goal_id, minutes, units, counter, amount}].
  effects jsonb not null default '[]'::jsonb,
  done_at timestamptz,
  -- A lucky tick: double XP. Decided once per task, so ticking again cannot re-roll it.
  crit boolean not null default false,
  carried_from date,
  -- Put on a day on purpose: never moved or regenerated by laying the day out again.
  pinned boolean not null default false,
  -- Dropped on purpose: never carried forward again.
  dismissed_at timestamptz,
  sort int not null default 0,
  created_at timestamptz default now(),
  unique (user_id, day, source, ref)
);
create index day_tasks_user_day on day_tasks (user_id, day);
create index day_tasks_user_source_ref on day_tasks (user_id, source, ref);

-- ---- What the ticks did ---------------------------------------------------------

create table progress_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users default auth.uid(),
  goal_id uuid references life_goals(id) on delete cascade,
  task_id uuid references day_tasks(id) on delete cascade,
  -- A Desk plan counter ('applications', 'drill_best', 'course_lectures').
  counter text check (counter is null or char_length(counter) <= 60),
  day date not null,
  minutes numeric not null default 0,
  units numeric not null default 0,
  value numeric,
  note text check (note is null or char_length(note) <= 600),
  created_at timestamptz default now()
);
create index progress_events_user_goal on progress_events (user_id, goal_id);

-- ---- The Fun tab ----------------------------------------------------------------

create table fun_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users default auth.uid(),
  key text check (key is null or char_length(key) <= 80),
  parent_id uuid references fun_items(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  description text check (description is null or char_length(description) <= 4000),
  links jsonb not null default '[]'::jsonb,
  -- When it happened. Null: still to do.
  done_on date,
  start_day date,
  end_day date,
  note text check (note is null or char_length(note) <= 300),
  sort int not null default 0,
  created_at timestamptz default now(),
  unique (user_id, key)
);

-- ---- Leave ----------------------------------------------------------------------

create table vacations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users default auth.uid(),
  -- A sick day neither counts nor breaks the streak, like any leave, but has its
  -- own colour on the grid.
  kind text not null default 'leave' check (kind in ('leave', 'sick')),
  start_day date not null,
  end_day date not null check (end_day >= start_day),
  reason text not null check (char_length(reason) between 1 and 300),
  fun_item_id uuid references fun_items(id) on delete set null,
  -- What Butler said it costs.
  memo text check (memo is null or char_length(memo) <= 4000),
  created_at timestamptz default now()
);

-- ---- What is kept about a day ---------------------------------------------------

create table day_notes (
  user_id uuid not null references auth.users default auth.uid(),
  day date not null,
  -- The line to carry, and what to eat from the canteen's menu.
  quote text check (quote is null or char_length(quote) <= 400),
  diet text check (diet is null or char_length(diet) <= 4000),
  -- The plan_rev and code version the list was laid out from; a different stamp
  -- means it is laid out again, keeping every tick.
  plan_stamp text check (plan_stamp is null or char_length(plan_stamp) <= 40),
  -- What was due but did not fit: [{title, minutes}].
  deferred jsonb not null default '[]'::jsonb,
  -- Changes Butler made to one task that day, kept so laying the day out again
  -- does not undo them: {"routine:<id>": {"title": ..., "details": ...}}.
  overrides jsonb not null default '{}'::jsonb,
  -- A colour given by hand to a day from before the game.
  colour text check (colour in ('green', 'blue', 'red')),
  primary key (user_id, day)
);

-- ---- Rewards, one for each level ------------------------------------------------

create table game_rewards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users default auth.uid(),
  track text not null check (track in ('desk', 'life')),
  level int not null check (level between 1 and 200),
  reward text not null check (char_length(reward) between 1 and 200),
  claimed_at timestamptz,
  unique (user_id, track, level)
);

-- ---- The canteen menu -----------------------------------------------------------

create table canteen_menus (
  user_id uuid primary key references auth.users default auth.uid(),
  -- {"1": {"breakfast": [...], "lunch": [...], "snacks": [...], "dinner": [...]}, ...}
  menu jsonb not null,
  file_name text check (file_name is null or char_length(file_name) <= 200),
  uploaded_at timestamptz default now()
);

-- ---- Timetable and attendance ---------------------------------------------------

create table classes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users default auth.uid(),
  course text not null check (char_length(course) between 1 and 40),
  title text check (title is null or char_length(title) <= 120),
  room text check (room is null or char_length(room) <= 60),
  -- ISO weekday: Monday 1 to Sunday 7.
  weekday smallint not null check (weekday between 1 and 7),
  start_min int not null check (start_min between 0 and 1439),
  end_min int not null check (end_min between 1 and 1440 and end_min > start_min),
  created_at timestamptz default now()
);

create table attendance (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users default auth.uid(),
  course text not null check (char_length(course) between 1 and 40),
  day date not null,
  start_min int not null default 0 check (start_min between 0 and 1439),
  attended boolean not null,
  created_at timestamptz default now(),
  unique (user_id, course, day, start_min)
);

-- ---- Butler ---------------------------------------------------------------------

create table butler_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users default auth.uid(),
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(content) between 1 and 8000),
  channel text not null default 'app' check (channel in ('app', 'laptop', 'phone', 'push', 'system')),
  -- Said unprompted (a briefing, a class), not in reply.
  proactive boolean not null default false,
  event text check (event is null or char_length(event) <= 40),
  url text check (url is null or char_length(url) <= 300),
  -- What Butler changed in this reply: [{id, tool, summary, undo}].
  actions jsonb not null default '[]'::jsonb,
  -- Its speech, once made, in the butler-audio bucket.
  audio_path text,
  created_at timestamptz default now()
);
create index butler_messages_time_idx on butler_messages (user_id, created_at desc);

create table butler_memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users default auth.uid(),
  kind text not null default 'fact' check (kind in ('instruction', 'fact', 'preference', 'person', 'event')),
  content text not null check (char_length(content) between 1 and 1000),
  pinned boolean not null default false,
  source_message_id uuid references butler_messages(id) on delete set null,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  last_used_at timestamptz,
  search tsvector generated always as (to_tsvector('english', content)) stored
);
create index butler_memories_search_idx on butler_memories using gin (search);

-- Every model call and every spoken line, with what it cost.
create table butler_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users default auth.uid(),
  at timestamptz not null default now(),
  provider text not null check (char_length(provider) <= 20),
  model text not null check (char_length(model) <= 80),
  job text not null check (char_length(job) <= 40),
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cache_read_tokens int not null default 0,
  cache_write_tokens int not null default 0,
  characters int not null default 0,
  cost_usd numeric not null default 0
);
create index butler_usage_time_idx on butler_usage (user_id, at);

-- Butler's speech, cached so a line is paid for once however many devices say it.
insert into storage.buckets (id, name, public)
values ('butler-audio', 'butler-audio', false)
on conflict (id) do nothing;

-- ---- Devices and pushes ---------------------------------------------------------

-- Keys for screens outside the browser session. Only a key's SHA-256 is stored.
create table device_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users default auth.uid(),
  kind text not null check (kind in ('laptop', 'phone', 'wallpaper')),
  label text not null check (char_length(label) between 1 and 60),
  token_hash text not null unique,
  created_at timestamptz default now(),
  last_seen_at timestamptz
);

create table push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users default auth.uid(),
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  device_label text,
  created_at timestamptz default now()
);

-- What has been sent, so nothing is sent twice.
create table notifications_sent (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users default auth.uid(),
  kind text not null,
  dedupe_key text not null,
  sent_at timestamptz default now(),
  unique (user_id, kind, dedupe_key)
);

-- Sent on the minute by /api/cron/minute: a reminder Butler was asked for.
create table scheduled_pushes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users default auth.uid(),
  fire_at timestamptz not null,
  kind text not null check (char_length(kind) between 1 and 40),
  -- What it belongs to, so it can be cancelled.
  ref text check (ref is null or char_length(ref) <= 80),
  title text not null check (char_length(title) between 1 and 120),
  body text not null check (char_length(body) between 1 and 600),
  url text not null default '/now' check (char_length(url) <= 300),
  -- Also put it in Butler's conversation, where the app can speak it.
  speak boolean not null default true,
  sent_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz default now()
);
create index scheduled_pushes_due_idx
  on scheduled_pushes (fire_at) where sent_at is null and cancelled_at is null;

-- ---- Each day's checklist, summed -----------------------------------------------

-- One row per day and skill: how much was on the list, how much was done, and
-- the XP it earned (a crit counts twice). security_invoker, so it shows each
-- person only their own rows, as the table does.
create view day_totals with (security_invoker = on) as
select
  user_id,
  day,
  skill,
  count(*)::int as n,
  count(done_at)::int as n_done,
  coalesce(sum(minutes), 0)::int as minutes,
  coalesce(sum(minutes) filter (where done_at is not null), 0)::int as done_minutes,
  coalesce(sum(case when crit then xp * 2 else xp end) filter (where done_at is not null), 0)::int as xp,
  max(done_at) as last_done_at,
  -- A routine counts half toward the day's colour.
  count(*) filter (where source = 'routine')::int as n_routine,
  count(done_at) filter (where source = 'routine')::int as n_routine_done
from day_tasks
group by user_id, day, skill;

-- ---- Row-level security: every row belongs to exactly one user ------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'settings', 'life_goals', 'routines', 'campaigns', 'day_tasks', 'progress_events',
    'fun_items', 'vacations', 'day_notes', 'game_rewards', 'canteen_menus', 'classes',
    'attendance', 'butler_messages', 'butler_memories', 'butler_usage', 'device_tokens',
    'push_subscriptions', 'notifications_sent', 'scheduled_pushes'
  ] loop
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy %I on %I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())',
      t || '_owner', t
    );
  end loop;
end
$$;

grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
