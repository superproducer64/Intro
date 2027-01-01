alter table public.pivot_test_sessions
  add column if not exists cohort text not null default 'general';

comment on column public.pivot_test_sessions.cohort is 'Which access code the participant used — lets David group rows (e.g. by pair, or by recruitment batch) without collecting any names.';
