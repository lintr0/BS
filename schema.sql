-- Storm Royale: Accounts, Trophäen, Bestenliste
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (char_length(username) between 3 and 12),
  created_at timestamptz not null default now()
);
create table public.brawler_trophies (
  user_id uuid not null references auth.users(id) on delete cascade,
  brawler_id int not null check (brawler_id between 0 and 20),
  trophies int not null default 0 check (trophies >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, brawler_id)
);
alter table public.profiles enable row level security;
alter table public.brawler_trophies enable row level security;
-- Lesen darf jeder Eingeloggte (Bestenliste). Schreiben nur der Spielserver (service_role umgeht RLS).
create policy "profiles lesbar" on public.profiles for select to authenticated using (true);
create policy "trophaeen lesbar" on public.brawler_trophies for select to authenticated using (true);

create function public.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
declare u text := left(coalesce(new.raw_user_meta_data->>'username', ''), 12);
begin
  if char_length(u) < 3 then u := 'Spieler' || substr(new.id::text, 1, 4); end if;
  begin
    insert into public.profiles (id, username) values (new.id, u);
  exception when unique_violation then
    insert into public.profiles (id, username) values (new.id, left(u, 7) || substr(new.id::text, 1, 4));
  end;
  return new;
end $$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create view public.leaderboard with (security_invoker = on) as
  select p.username, sum(t.trophies)::int as total
  from public.brawler_trophies t join public.profiles p on p.id = t.user_id
  group by p.username order by total desc limit 50;
