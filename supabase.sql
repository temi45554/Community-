create table if not exists public.submissions (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  status text not null default 'pending',
  mother_name text,
  age integer,
  sex text,
  marital_status text,
  phone text,
  email text,
  monthly_income numeric,
  driver_license text,
  payment text,
  housing text,
  picture_url text,
  picture_name text,
  acceptance_message text
);

create table if not exists public.public_messages (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  name text,
  email text,
  message text not null
);

create table if not exists public.replies (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  name text,
  email text,
  message text not null
);

create table if not exists public.message_drafts (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  submission_id bigint,
  recipient text,
  email text,
  phone text,
  subject text,
  message text,
  method text
);

insert into storage.buckets (id, name, public)
values ('submission-pictures', 'submission-pictures', true)
on conflict (id) do update set public = true;

alter table public.submissions enable row level security;
alter table public.public_messages enable row level security;
alter table public.replies enable row level security;
alter table public.message_drafts enable row level security;
