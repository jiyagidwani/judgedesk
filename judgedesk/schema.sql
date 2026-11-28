-- JudgeDesk schema. Run this once in your Postgres database (Neon SQL editor, Supabase SQL editor, or psql).

create table if not exists events (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  admin_token text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists rounds (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  round_number int not null,
  name text not null,
  advance_count int not null default 0,
  status text not null default 'pending' check (status in ('pending', 'open', 'closed')),
  unique (event_id, round_number)
);

create table if not exists criteria (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references rounds(id) on delete cascade,
  position int not null default 0,
  name text not null,
  max_score numeric not null check (max_score > 0),
  weight numeric not null default 1 check (weight > 0)
);

create table if not exists judges (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  name text not null,
  token text not null unique
);

create table if not exists participants (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  name text not null,
  status text not null default 'active' check (status in ('active', 'withdrawn')),
  current_round_number int not null default 1,
  created_at timestamptz not null default now()
);

create table if not exists scores (
  id uuid primary key default gen_random_uuid(),
  judge_id uuid not null references judges(id) on delete cascade,
  participant_id uuid not null references participants(id) on delete cascade,
  criterion_id uuid not null references criteria(id) on delete cascade,
  value numeric not null check (value >= 0),
  updated_at timestamptz not null default now(),
  unique (judge_id, participant_id, criterion_id)
);

create index if not exists idx_rounds_event on rounds(event_id);
create index if not exists idx_participants_event on participants(event_id);
create index if not exists idx_judges_event on judges(event_id);
create index if not exists idx_scores_participant on scores(participant_id);
