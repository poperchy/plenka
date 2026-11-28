begin;
create table public.kinopolka_films (
 owner_id uuid not null references auth.users on delete cascade,
 id uuid not null,
 title text not null default '',
 recognized_text text not null default '',
 seen boolean not null default false,
 pending boolean not null default true,
 created bigint not null,
 example_image text check(example_image in ('img/space.jpg','img/dune.jpg','img/matrix.jpg')),
 primary key(owner_id,id)
);
alter table public.kinopolka_films enable row level security;
revoke all on public.kinopolka_films from anon, authenticated;
grant select,insert,update,delete on public.kinopolka_films to authenticated;
create policy own_collection on public.kinopolka_films for all to authenticated
 using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()));
insert into storage.buckets (id,name,public) values ('kinopolka','kinopolka',false);
create policy read_own_frames on storage.objects for select to authenticated
 using (bucket_id='kinopolka' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy add_own_frames on storage.objects for insert to authenticated
 with check (bucket_id='kinopolka' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy delete_own_frames on storage.objects for delete to authenticated
 using (bucket_id='kinopolka' and (storage.foldername(name))[1]=(select auth.uid())::text);
commit;
