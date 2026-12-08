create table public.artisong_profiles (
 id uuid primary key references auth.users(id), name text not null check(length(btrim(name)) between 1 and 40),
 platform text not null check(platform in ('spotify','apple_music','deezer','youtube_music')), created_at timestamptz not null default now()
);
create table public.artisong_sessions (
 id uuid primary key default gen_random_uuid(), host_id uuid not null references public.artisong_profiles(id),
 title text not null check(length(btrim(title)) between 1 and 100), phase text not null default 'submission' check(phase in ('submission','voting','closed')), created_at timestamptz not null default now()
);
create table public.artisong_members (
 session_id uuid not null references public.artisong_sessions(id), user_id uuid not null references public.artisong_profiles(id), joined_at timestamptz not null default now(), primary key(session_id,user_id)
);
create table public.artisong_tracks (
 id uuid primary key default gen_random_uuid(), session_id uuid not null, user_id uuid not null, title text not null check(length(btrim(title)) between 1 and 160), artist text not null check(length(btrim(artist)) between 1 and 160), links jsonb not null default '{}'::jsonb check(jsonb_typeof(links)='object'), created_at timestamptz not null default now(),
 foreign key(session_id,user_id) references public.artisong_members(session_id,user_id), unique(session_id,user_id), unique(session_id,id,user_id)
);
create table public.artisong_votes (
 session_id uuid not null, voter_id uuid not null, track_id uuid not null, author_id uuid not null, rank integer not null check(rank between 1 and 99),
 primary key(session_id,voter_id,track_id), unique(session_id,voter_id,rank), check(voter_id <> author_id),
 foreign key(session_id,voter_id) references public.artisong_members(session_id,user_id),
 foreign key(session_id,track_id,author_id) references public.artisong_tracks(session_id,id,user_id)
);
create index artisong_members_user_idx on public.artisong_members(user_id);
alter table public.artisong_profiles enable row level security;
alter table public.artisong_sessions enable row level security;
alter table public.artisong_members enable row level security;
alter table public.artisong_tracks enable row level security;
alter table public.artisong_votes enable row level security;
revoke all on public.artisong_profiles,public.artisong_sessions,public.artisong_members,public.artisong_tracks,public.artisong_votes from public,anon,authenticated;
grant select,insert,update on public.artisong_profiles to authenticated;
grant select on public.artisong_sessions,public.artisong_members,public.artisong_tracks,public.artisong_votes to authenticated;
create policy artisong_profile_self on public.artisong_profiles for all to authenticated using (id=(select auth.uid())) with check(id=(select auth.uid()));
create schema if not exists artisong_private;
revoke all on schema artisong_private from public,anon,authenticated;
grant usage on schema artisong_private to authenticated;
create function artisong_private.is_member(s uuid) returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from public.artisong_members where session_id=s and user_id=(select auth.uid()))$$;
revoke all on function artisong_private.is_member(uuid) from public,anon,authenticated;
grant execute on function artisong_private.is_member(uuid) to authenticated;
create policy artisong_sessions_read on public.artisong_sessions for select to authenticated using(artisong_private.is_member(id));
create policy artisong_members_read on public.artisong_members for select to authenticated using(artisong_private.is_member(session_id));
create policy artisong_tracks_read on public.artisong_tracks for select to authenticated using(artisong_private.is_member(session_id));
create policy artisong_votes_read on public.artisong_votes for select to authenticated using(artisong_private.is_member(session_id));
