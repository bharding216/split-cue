-- Recurring scheduled workouts. Occurrences are generated from these rules
-- instead of inserting an unbounded number of plan_workouts rows.

create table if not exists workout_recurrences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users on delete cascade not null,
  plan_id uuid references training_plans on delete cascade not null,
  workout_id text,
  workout_data jsonb not null,
  start_date date not null,
  end_date date,
  frequency text not null check (frequency in ('daily', 'weekly')),
  interval int not null default 1 check (interval >= 1),
  weekdays int[],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date is null or end_date >= start_date)
);

create table if not exists workout_occurrence_exceptions (
  id uuid primary key default gen_random_uuid(),
  recurrence_id uuid references workout_recurrences on delete cascade not null,
  user_id uuid references auth.users on delete cascade not null,
  original_date date not null,
  type text not null check (type in ('modified', 'cancelled', 'completed')),
  scheduled_date date,
  workout_overrides jsonb,
  completed_workout_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (recurrence_id, original_date)
);

alter table workout_recurrences enable row level security;
alter table workout_occurrence_exceptions enable row level security;

create policy "Users own their workout recurrences"
  on workout_recurrences for all using (auth.uid() = user_id);

create policy "Users own their workout occurrence exceptions"
  on workout_occurrence_exceptions for all using (auth.uid() = user_id);

create index if not exists idx_workout_recurrences_user
  on workout_recurrences (user_id, start_date);
create index if not exists idx_workout_occurrence_exceptions_recurrence
  on workout_occurrence_exceptions (recurrence_id, original_date);
create index if not exists idx_workout_occurrence_exceptions_user
  on workout_occurrence_exceptions (user_id);
