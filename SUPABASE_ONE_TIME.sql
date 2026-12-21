-- ============================================================
-- 组原刷题 · 一次性修复：给 quiz_progress 表开放 anon/authenticated 权限
-- 在 Supabase 控制台 SQL Editor 里运行，看到 Success 即可
-- （RLS 行级安全仍保证每个账号只能读写自己的那一行）
-- 注：Supabase 自 2026-10-30 起，新建的 public 表不再自动开放 API 权限，
--     所以需要下面 5 行 GRANT，否则前端会报 permission denied for table quiz_progress
-- ============================================================
grant select on table public.quiz_progress to anon, authenticated, service_role;
grant insert on table public.quiz_progress to anon, authenticated, service_role;
grant update on table public.quiz_progress to anon, authenticated, service_role;
grant delete on table public.quiz_progress to anon, authenticated, service_role;
grant usage, select on all sequences in schema public to anon, authenticated, service_role;

-- 以下两行也是必需的：开启行级安全，并让 PostgREST 重新加载
alter table public.quiz_progress enable row level security;
notify pgrst, 'reload schema';
