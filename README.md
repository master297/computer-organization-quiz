# 计算机组成原理刷题（含解析）

《计算机组成原理》考前刷题网页版：**选择 123 · 填空 50 · 判断 60 · 计算 8 · 简答 10 · 设计 8**，共 259 题，**每题都有解析**。

## 在线访问

https://master297.github.io/computer-organization-quiz/

## 功能

- 顺序刷题 / 随机刷题 / 错题重练，记录先保存在浏览器本地（localStorage）
- **账号系统（邮箱 + 密码）**：登录后刷题记录自动保存到云端，**多台设备自动同步**（手机、电脑、平板都能接着刷）
- 离线也能刷：断网时先存本机，联网后自动合并上传；其他设备的改动会实时推送过来
- 选择、填空、判断自动判分；计算、简答、设计题直接查看参考答案与解析（不参与自动判分）
- 答题后显示**解析**：答对自动展开，答错或“查看答案”时折叠，可点「查看详细解析」展开
- 易混题提供「易混辨析」对比块（如移码/补码、溢出判据、总线带宽、操作码扩展、CRC）
- 错题本带完整解析，支持按题型筛选

## 来源

题目与答案来自《计算机组成原理》复习题 PDF；解析为本项目补充整理。

---

## 云同步后端配置（Supabase，免费）

站点是 GitHub Pages 静态页面，账号与云端数据由免费的 [Supabase](https://supabase.com) 提供。

> **当前项目已完成配置**：`supabase_config.js` 已填入项目 `cqrrxgxjdbqsexsuaprb` 的地址与 Publishable key。
> **还差一步（只做一次）**：打开 Supabase 控制台 → **SQL Editor** → 新建查询，粘贴并运行根目录的
> [`SUPABASE_ONE_TIME.sql`](./SUPABASE_ONE_TIME.sql) 里的 4 行 SQL（给表开放 anon/authenticated 权限，
> 否则网页读不到 `quiz_progress` 表），看到 Success 即完成。
>
> 另外：新注册账号默认需要点邮箱里的确认链接才能登录。如果不想让学生确认，去
> **Authentication → Sign In / Providers → Email** 把 **Confirm email** 关掉即可（推荐）。

下面是从零开始配置的完整说明（本项目已配置过前面几步，留作记录/换项目时参考）：

### 1. 创建 Supabase 项目

1. 打开 https://supabase.com ，注册并登录（可用 GitHub 账号）。
2. 点 **New project**：随便起个名字（如 `coa-quiz`），选一个离你近的区域（如 Singapore），设置数据库密码，等待约 1 分钟创建完成。

### 2. 创建数据表

在 Supabase 控制台左侧进入 **SQL Editor**，粘贴下面 SQL 并点 **Run**：

```sql
-- 刷题进度表：每个账号一行
create table if not exists public.quiz_progress (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 开放表权限（RLS 仍保证每人只能访问自己的行）
grant select, insert, update, delete on table public.quiz_progress to anon, authenticated, service_role;
grant usage, select on all sequences in schema public to anon, authenticated, service_role;

-- 行级安全：每个人只能读写自己的进度
alter table public.quiz_progress enable row level security;

drop policy if exists "quiz_progress_select_own" on public.quiz_progress;
drop policy if exists "quiz_progress_insert_own" on public.quiz_progress;
drop policy if exists "quiz_progress_update_own" on public.quiz_progress;
drop policy if exists "quiz_progress_delete_own"   on public.quiz_progress;

create policy "quiz_progress_select_own" on public.quiz_progress
  for select using (auth.uid() = user_id);
create policy "quiz_progress_insert_own" on public.quiz_progress
  for insert with check (auth.uid() = user_id);
create policy "quiz_progress_update_own" on public.quiz_progress
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "quiz_progress_delete_own" on public.quiz_progress
  for delete using (auth.uid() = user_id);

-- 实时推送（其他设备改同步后立即收到）；已开启时会报错 "already member"，可忽略
do $$
begin
  alter publication supabase_realtime add table public.quiz_progress;
exception when duplicate_object then null;
end $$;
```

> 不开启 Realtime 也能用：前端会每 30 秒自动检查一次云端更新（以及切回页面、网络恢复时立即检查）。

### 3. 开启邮箱登录

在 **Authentication → Sign In / Providers → Email** 确认 Email 登录已开启（默认开启）。

推荐在 **Authentication → URL Configuration** 把 **Site URL** 改为
`https://master297.github.io/computer-organization-quiz/`，并在 **Redirect URLs** 里加上
`https://master297.github.io/computer-organization-quiz/**`（重置密码邮件会跳回这里）。

> 注册后需要点邮箱里的确认链接才能登录。如果不想让学生确认邮箱：
> **Authentication → Sign In / Providers → Email** 关闭 **Confirm email** 即可。

### 4. 把项目地址和 Publishable key 填进配置

在 Supabase 控制台 **Project Settings → API Keys** 复制：

- **Project URL**，例如 `https://abcdefghijklmn.supabase.co`
- **Publishable key**（新版叫 `sb_publishable_...`；旧版叫 anon public，是 `eyJ...` 开头的长字符串）

然后编辑仓库里的 `supabase_config.js`：

```js
window.SUPABASE_CONFIG = {
  url: 'https://abcdefghijklmn.supabase.co',
  key: 'sb_publishable_...（或旧版 eyJ 开头的 anon public key）'
};
```

提交到 `main` 分支，GitHub Actions 会自动重新部署，约 1~2 分钟生效。
刷新页面后，右上角「账号」按钮和首页的「账号与云同步」卡片就会出现。

> 安全说明：Publishable / anon key 是公开的客户端密钥，放在网页里没问题；数据安全靠上面 SQL 里的行级安全策略（每人只能读写自己的行）。**不要**把 Secret key（service_role，`sb_secret_...`）填进网页。

### 5. 免费版保活（避免项目被暂停）

Supabase 免费项目连续 7 天没有访问会被暂停。仓库里已带 `.github/workflows/supabase-keepalive.yml`，每天自动访问一次 API，
需要在 GitHub 仓库 **Settings → Secrets and variables → Actions → New repository secret** 添加：

| Name | Value |
| --- | --- |
| `SUPABASE_URL` | 你的 Project URL |
| `SUPABASE_ANON_KEY` | 你的 Publishable key（或旧版 anon public key） |

不配置也能正常使用，只是项目闲置一周后需要到 Supabase 控制台手动恢复。

### 6. 临时体验（不修改文件）

也可以直接用地址参数指定后端：
`https://master297.github.io/computer-organization-quiz/?sburl=https://你的项目.supabase.co&sbkey=你的anon_key`

### 常见问题

- **注册后登录提示“邮箱还没确认”**：去邮箱点确认链接即可；或按上面说明关闭 Confirm email。
- **提示“云端数据表还没创建”**：第 2 步的 SQL 没执行成功，回到 SQL Editor 重新运行。
- **登录后一直同步失败 / 控制台报 `permission denied for table quiz_progress`**：运行一次根目录的 `SUPABASE_ONE_TIME.sql` 即可（给表开放 anon/authenticated 权限）。
- **多设备怎么同步**：每台设备打开同一个网址，用**同一个邮箱和密码**登录即可；登录时会自动合并本机与云端的记录（同一道题以最近一次作答为准）。
- **换了账号**：本机已有其他账号的记录时，登录后会询问「合并 / 用云端覆盖本机 / 用本机覆盖云端」。
- **数据会不会丢**：作答时先写本机，再上传云端，网络异常会自动重试；刷新页面或断网都不会丢失已作答的记录。

## 文件说明

| 文件 | 说明 |
| --- | --- |
| `index.html` | 刷题页面（题库、判分、错题本、云同步钩子） |
| `cloud-sync.js` | 账号登录、云端保存与多端同步逻辑（Supabase Auth + Realtime + 合并算法） |
| `cloud-ui.js` | 首页账号卡片、登录/注册/同步面板界面 |
| `supabase_config.js` | 你的 Supabase 地址与 Publishable key |
| `SUPABASE_ONE_TIME.sql` | 一次性 SQL：给 `quiz_progress` 表开放 anon/authenticated 权限（运行一次） |
| `.github/workflows/pages.yml` | GitHub Pages 自动部署 |
| `.github/workflows/supabase-keepalive.yml` | 每天调用一次 Supabase，避免免费项目被暂停 |

## 更新

编辑文件并提交到 `main` 分支，GitHub Actions 会自动重新部署，约 1~2 分钟生效。
