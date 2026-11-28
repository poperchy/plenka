begin;
grant delete on public.kinopolka_films to authenticated;
drop policy if exists delete_own_frames on storage.objects;
create policy delete_own_frames on storage.objects for delete to authenticated
 using (bucket_id='kinopolka' and (storage.foldername(name))[1]=(select auth.uid())::text);
commit;
