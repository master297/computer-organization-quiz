/*
 * Supabase 配置（对应项目：https://cqrrxgxjdbqsexsuaprb.supabase.co）
 *
 * 这里填的是「Publishable key」（即 anon / public 角色，新版控制台叫 sb_publishable_...）：
 *   - 它是公开的客户端密钥，放在前端代码里没有问题；
 *   - 数据安全由数据库的行级安全策略（见 README.md 里的 SQL）保证，每个人只能读写自己的行。
 * 不要把 Secret key（service_role，形如 sb_secret_...）填在这里！
 */
window.SUPABASE_CONFIG = {
  url: 'https://cqrrxgxjdbqsexsuaprb.supabase.co',
  key: 'sb_publishable_GGhYi1aXMUpfgKBXcEkK0A_5sRIf7Rb'
};
