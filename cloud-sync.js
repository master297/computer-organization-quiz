/*!
 * cloud-sync.js —— 组原刷题：账号登录 + 云端保存 + 多端同步
 *
 * 后端使用 Supabase（免费版即可）：
 *   - 账号：Supabase Auth 邮箱 + 密码
 *   - 数据：表 quiz_progress，每行 = 某个用户的一份刷题进度 JSON（行级安全策略保证只能读写自己的数据）
 *   - 多端同步：离线优先（先存本机 localStorage），联网后按题合并上传；
 *               其他设备的改动实时推送（Supabase Realtime），未开启时每 30 秒轮询兜底
 *
 * 配置：修改下面的 DEFAULT_URL / DEFAULT_KEY，或在同目录放置 supabase_config.js：
 *   window.SUPABASE_CONFIG = { url: 'https://xxxx.supabase.co', key: 'eyJ...（anon public key）' };
 * 临时指定也可以用页面地址参数：?sburl=https://xxxx.supabase.co&sbkey=eyJ...
 *
 * 依赖：window.supabase（supabase-js v2 浏览器版）和 window.mergeQuizData（合并函数）。
 */
(function () {
  'use strict';

  // ======== 配置 ========
  var DEFAULT_URL = '';
  var DEFAULT_KEY = '';
  var SUPABASE_URL = DEFAULT_URL;
  var SUPABASE_KEY = DEFAULT_KEY;
  try {
    if (window.SUPABASE_CONFIG) {
      SUPABASE_URL = window.SUPABASE_CONFIG.url || SUPABASE_URL;
      SUPABASE_KEY = window.SUPABASE_CONFIG.key || SUPABASE_KEY;
    }
  } catch (e) {}
  try {
    var sp = new URLSearchParams(location.search);
    if (sp.get('sburl')) SUPABASE_URL = sp.get('sburl');
    if (sp.get('sbkey')) SUPABASE_KEY = sp.get('sbkey');
  } catch (e) {}

  var TABLE = 'quiz_progress';
  var SESSION_KEY = 'coa_quiz_sb_session'; // 登录态（整页跳转后仍保留）
  var DIRTY_KEY = 'coa_quiz_dirty';       // 是否有尚未同步的本地改动
  var OWNER_KEY = 'coa_quiz_owner';       // 本机数据已绑定到哪个账号
  var SYNC_DELAY = 600;                   // 本地改动后延迟上传（毫秒）
  var POLL_MS = 30000;                    // 轮询间隔

  var cfg = window.QUIZ_CONFIG = window.QUIZ_CONFIG || {};
  cfg.supabaseUrl = SUPABASE_URL;
  cfg.supabaseKey = SUPABASE_KEY;
  cfg.syncEnabled = !!(SUPABASE_URL && SUPABASE_KEY);
  if (!cfg.syncEnabled) return;

  var SB = window.supabase;
  if (!SB || !SB.createClient) {
    setTimeout(function () { cfg.onerror && cfg.onerror('云端组件加载失败，请检查网络'); }, 0);
    return;
  }

  var sb = SB.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: {
      storageKey: SESSION_KEY,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      flowType: 'implicit'
    },
    realtime: { params: { eventsPerSecond: 2 } }
  });

  var state = {
    user: null,
    authKnown: false,      // 启动时登录态是否已确定
    ready: false,          // 本次登录后是否已完成首次同步
    notice: null,          // 登录后需要用户确认的选择
    syncing: false,
    error: '',
    lastSync: null,
    lastUpload: null,      // 最近一次与云端一致（自己上传或已应用）的 data 对象
    localSeq: 0,
    uploading: false,      // 正在把云端结果写回本机（期间不触发上传）
    channel: null,
    timer: null,
    pollTimer: null,
    retryDelay: 5000,
    remoteChanged: false
  };
  var op = 0;              // 同步操作序号，丢弃过期的异步结果

  // ======== 小工具 ========
  function emit() {
    try { window.dispatchEvent(new CustomEvent('cloudchange')); } catch (e) {}
  }
  function notify(msg) { try { if (typeof window.toast === 'function') window.toast(msg); } catch (e) {} }
  function localData() {
    try { return (window.getQuizData && window.getQuizData()) || { records: {}, session: null }; }
    catch (e) { return { records: {}, session: null }; }
  }
  function storageGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function storageSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function storageDel(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function isDirty() { return storageGet(DIRTY_KEY) === '1'; }
  function setDirty(v) { if (v) storageSet(DIRTY_KEY, '1'); else storageDel(DIRTY_KEY); }
  function countRecords(d) { return Object.keys((d && d.records) || {}).length; }
  function recordCountChanged(before, after) {
    var n = countRecords(after) - countRecords(before);
    return n ? ('新增 ' + n + ' 题记录') : '';
  }
  function buildDevice() {
    var ua = navigator.userAgent || '';
    var os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '其他设备';
    var browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '浏览器';
    return { device: os + ' · ' + browser, at: Date.now() };
  }
  function friendlyError(err) {
    var msg = (err && (err.message || err.error_description || err.msg)) || String(err);
    if (/Invalid login credentials/i.test(msg)) return '邮箱或密码错误';
    if (/Email not confirmed/i.test(msg)) return '邮箱还没确认，请先点击确认邮件里的链接';
    if (/already registered|already been registered/i.test(msg)) return '该邮箱已注册，请直接登录';
    if (/Password should be at least/i.test(msg)) return '密码至少 6 位';
    if (/rate limit|too many/i.test(msg)) return '操作太频繁，请稍后再试';
    if (/relation .* does not exist/i.test(msg)) return '云端数据表还没创建，请按 README 创建 quiz_progress 表';
    if (/Invalid API key|No API key/i.test(msg)) return 'Supabase 配置有误（URL 或 anon key 不正确）';
    if (/Failed to fetch|NetworkError|Load failed|ERR_|abort|timeout/i.test(msg)) return '网络异常，稍后会自动重试';
    return msg;
  }
  function clearTimer() { if (state.timer) { clearTimeout(state.timer); state.timer = null; } }
  function schedule(delay) {
    if (!state.user) return;
    setDirty(true); // 本地有未同步改动：标记 dirty（即使此刻有合并提示，也要让之后能正确上传）
    if (state.notice) return;
    clearTimer();
    state.timer = setTimeout(function () { state.timer = null; syncNow(); }, delay);
  }

  // ======== 账号 ========
  async function signUp(email, password) {
    var res = await sb.auth.signUp({ email: email, password: password, options: { emailRedirectTo: location.href.split('#')[0] } });
    if (res.error) throw res.error;
    if (!res.data || !res.data.session) {
      return { needConfirm: true, message: '注册成功！确认邮件已发送到 ' + email + '，请点击邮件里的确认链接后再登录' };
    }
    if (countRecords(localData()) > 0) setDirty(true);
    await beginSession(res.data.user);
    return { needConfirm: false };
  }
  async function signIn(email, password) {
    var res = await sb.auth.signInWithPassword({ email: email, password: password });
    if (res.error) throw res.error;
    await beginSession(res.data.user);
  }
  async function signOut() {
    // 等正在进行的同步结束，避免把数据写回旧账号
    var waited = 0;
    while (state.syncing && waited < 10000) { await new Promise(function (r) { setTimeout(r, 100); }); waited += 100; }
    op++;
    leaveSession();
    await sb.auth.signOut().catch(function () {});
    // 退出登录只清登录态；本机刷题记录保留（再登录同一账号会合并同步，换账号会询问怎么处理）
    state.user = null;
    state.ready = true;
    state.syncing = false;
    setDirty(false);
    emit();
  }
  async function sendReset(email) {
    var res = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.href.split('#')[0] + '?reset=1' });
    if (res.error) throw res.error;
  }
  async function changePassword(newPassword) {
    if (!state.user) throw { message: '请先登录' };
    var res = await sb.auth.updateUser({ password: newPassword });
    if (res.error) throw res.error;
  }
  function ensureSession() {
    return sb.auth.getSession().then(function (r) { return r && r.data && r.data.session; });
  }
  // 当前会话的用户（先校验会话有效，避免 token 失效时仍按旧 user.id 查询）
  async function currentUserOrNull() {
    var session = await ensureSession();
    if (session && session.user) return session.user;
    try {
      var r = await sb.auth.getUser();
      if (r && r.data && r.data.user) return r.data.user;
    } catch (e) {}
    return null;
  }

  // ======== 会话 ========
  function beginSession(user) {
    if (!user) return Promise.resolve();
    clearTimeout(authKnownTimer);
    state.authKnown = true;
    if (state.user && state.user.id !== user.id) leaveSession();
    op++;
    state.user = user;
    state.ready = false;
    state.notice = null;
    state.error = '';
    state.retryDelay = 5000;
    subscribe();
    startPolling();
    emit();
    return syncNow();
  }
  function leaveSession() {
    clearTimer();
    stopPolling();
    if (state.channel) { try { sb.removeChannel(state.channel); } catch (e) {} }
    state.channel = null;
    state.ready = false;
    state.notice = null;
  }
  function subscribe() {
    if (!state.user) return;
    if (state.channel) { try { sb.removeChannel(state.channel); } catch (e) {} }
    try {
      state.channel = sb.channel('quiz-sync-' + state.user.id)
        .on('postgres_changes', { event: '*', schema: 'public', table: TABLE, filter: 'user_id=eq.' + state.user.id }, function (payload) {
          var row = payload && payload.new;
          if (!row || !row.data) return;
          if (state.lastUpload && row.data === state.lastUpload) return; // 自己上传触发的回显
          if (state.syncing) { state.remoteChanged = true; return; }
          if (isDirty()) schedule(150);
          else syncNow();
        })
        .subscribe();
    } catch (e) { state.channel = null; }
  }
  function startPolling() {
    stopPolling();
    state.pollTimer = setInterval(function () {
      if (document.hidden || !state.user || state.syncing || state.notice || state.timer) return;
      pollOnce();
    }, POLL_MS);
  }
  function stopPolling() { if (state.pollTimer) { clearInterval(state.pollTimer); state.pollTimer = null; } }
  async function pollOnce() {
    try {
      var remote = await fetchRemote();
      if (!state.user || state.syncing) return;
      if (remote && remote.data && remote.data !== state.lastUpload) {
        if (isDirty()) schedule(SYNC_DELAY);
        else syncNow();
      }
    } catch (e) {}
  }
  async function fetchRemote() {
    var user = state.user ? await currentUserOrNull() : null;
    if (!user) return null;
    if (state.user && state.user.id !== user.id) state.user = user; // 会话用户以实际会话为准
    var res = await sb.from(TABLE).select('data, updated_at').eq('user_id', user.id).maybeSingle();
    if (res.error) throw res.error;
    return res.data || null;
  }
  async function upsertRemote(records, session, seq) {
    var user = await currentUserOrNull();
    if (!user) throw { message: '登录已失效，请重新登录' };
    state.user = user;
    var payload = { data: { records: records, session: session || null }, seq: seq, user: user.id, device: buildDevice() };
    var res = await sb.from(TABLE).upsert({ user_id: user.id, data: payload, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
    if (res.error) throw res.error;
    return payload;
  }
  function applyLocal(d) {
    state.uploading = true;
    if (window.suspendAutoRender != null) window.suspendAutoRender++; // 应用云端数据时暂不自动重绘页面（避免打断正在作答的题目）
    try {
      if (window.applyQuizData) window.applyQuizData({ records: d.records || {}, session: d.session || null });
      else localStorage.setItem('coa_mobile_quiz_v1', JSON.stringify({ records: d.records || {}, session: d.session || null }));
    } catch (e) {} finally {
      if (window.suspendAutoRender != null) window.suspendAutoRender--;
      state.uploading = false;
    }
  }
  function merge(base, local) {
    var out = window.mergeQuizData(base || { records: {}, session: null }, local || { records: {}, session: null });
    return { records: out.records || {}, session: out.session || null };
  }
  // 合并云端与本机 → 上传 → 把结果写回本机
  async function pushMerged(remote, local, replace) {
    var base = remote && remote.data && remote.data.data ? remote.data.data : null;
    var merged = replace ? { records: local.records || {}, session: local.session || null }
                         : merge(base, { records: local.records || {}, session: local.session || null });
    var seq = ((remote && remote.data && remote.data.seq) || 0) + 1;
    var payload = await upsertRemote(merged.records, merged.session, seq);
    applyLocal(merged);
    setDirty(false);
    state.lastUpload = payload;
    state.localSeq = seq;
    return payload;
  }

  // ======== 同步核心 ========
  async function syncNow() {
    if (!state.user || !cfg.syncEnabled) return;
    if (state.notice) return;
    if (state.syncing) { state.remoteChanged = true; return; }
    var myOp = ++op;
    state.syncing = true;
    state.remoteChanged = false;
    state.error = '';
    emit();
    try {
      var session = await ensureSession();
      if (myOp !== op) return;
      if (!session || !session.user) {
        // 登录已失效
        leaveSession();
        state.user = null;
        state.ready = true;
        state.syncing = false;
        emit();
        return;
      }
      if (session.user.id !== state.user.id) state.user = session.user;
      var user = state.user;
      var remote = await fetchRemote();
      if (myOp !== op) return;
      var remoteData = remote && remote.data ? remote.data : null;
      if (!remoteData) {
        // 兜底：模拟/旧版本服务端在“没有记录”时可能返回 [] 而不是 null
        try {
          var probeUser = state.user ? await currentUserOrNull() : null;
          if (probeUser) {
            var probe = await sb.from(TABLE).select('data, updated_at').eq('user_id', probeUser.id).limit(1);
            if (probe && probe.data && probe.data.length && probe.data[0] && probe.data[0].data) remoteData = probe.data[0];
          }
        } catch (e) {}
      }
      var local = localData();
      var owner = storageGet(OWNER_KEY);

      if (!state.ready) {
        // ---------- 本次登录后的第一次同步 ----------
        state.ready = true;
        var hasLocal = countRecords(local) > 0 || !!local.session;
        if (hasLocal && owner && owner !== user.id) {
          // 本机数据属于另一个账号 → 由用户决定
          state.notice = { type: 'foreign' };
        } else if (!remoteData) {
          if (hasLocal) {
            state.lastUpload = await pushMerged(remote, local);
          } else {
            state.lastUpload = null;
            state.localSeq = 0;
            setDirty(false);
          }
        } else if (remoteData.user && remoteData.user !== user.id) {
          // 云端记录由另一个账号写入 → 由用户决定
          state.notice = { type: 'other' };
        } else if (!hasLocal) {
          // 本机没有数据 → 使用云端数据
          applyLocal(remoteData.data || {});
          state.lastUpload = remoteData;
          state.localSeq = remoteData.seq || 0;
          setDirty(false);
          notify('已加载云端进度（' + countRecords(remoteData.data) + ' 题记录）');
        } else {
          // 同一账号：合并本机与云端后上传
          var sameLocal = JSON.stringify({ records: (remoteData.data && remoteData.data.records) || {}, session: (remoteData.data && remoteData.data.session) || null }) ===
                          JSON.stringify({ records: local.records || {}, session: local.session || null });
          if (sameLocal) {
            state.lastUpload = remoteData;
            state.localSeq = remoteData.seq || 0;
            setDirty(false);
          } else {
            state.lastUpload = await pushMerged(remote, local);
            notify('已合并本机与云端的刷题记录');
          }
        }
        if (!state.notice) storageSet(OWNER_KEY, user.id);
      } else if (remoteData && state.lastUpload && remoteData === state.lastUpload) {
        if (isDirty()) await pushMerged(remote, local);
      } else if (remoteData && isDirty()) {
        // 其他设备更新了云端，同时本机也有改动 → 合并上传
        await pushMerged(remote, local);
      } else if (remoteData && !isDirty()) {
        // 本机没有改动 → 应用云端更新
        if (myOp !== op) return;
        applyLocal(remoteData.data || {});
        state.lastUpload = remoteData;
        state.localSeq = remoteData.seq || 0;
        var changed = remoteData.device && remoteData.device.device && remoteData.device.device !== buildDevice().device
          ? ('来自 ' + remoteData.device.device + ' 的进度已同步') : '云端进度已同步';
        var delta = recordCountChanged(local, remoteData.data || {});
        notify(delta ? (changed + '，' + delta) : changed);
      } else if (!remoteData && isDirty()) {
        await pushMerged(null, local);
      }
      if (myOp !== op) return;
      state.error = '';
      state.retryDelay = 5000;
      state.lastSync = Date.now();
    } catch (err) {
      if (myOp !== op) return;
      state.error = friendlyError(err);
      clearTimer();
      state.retryDelay = Math.min(state.retryDelay * 2, 60000);
      state.timer = setTimeout(function () { state.timer = null; syncNow(); }, state.retryDelay);
      state.syncing = false;
      emit();
      return;
    }
    state.syncing = false;
    emit();
    if (state.remoteChanged) { state.remoteChanged = false; schedule(150); }
    else if (isDirty() && !state.notice) schedule(SYNC_DELAY);
  }

  // ======== 登录后提示的确认处理 ========
  // mode: 'merge' 合并上传 / 'keep' 以云端为准 / 'push' 用本机覆盖云端 / 'cancel' 暂时不做
  window.confirmCloudMerge = async function (mode) {
    if (!state.notice || !state.user) return;
    if (mode === 'cancel') {
      // 暂不处理：保留本机数据，不再自动合并（下次登录或点“立即同步”时会再次询问）
      state.notice = null;
      state.ready = true;
      setDirty(false);
      emit();
      return;
    }
    state.syncing = true;
    try {
      var remote = await fetchRemote();
      var remoteData = remote && remote.data ? remote.data : null;
      var local = localData();
      if (mode === 'merge') {
        await pushMerged(remote, local);
        notify('已合并本机与云端的刷题记录');
      } else if (mode === 'keep') {
        applyLocal((remoteData && remoteData.data) || {});
        state.lastUpload = remoteData;
        state.localSeq = (remoteData && remoteData.seq) || 0;
        setDirty(false);
        notify('已切换到云端进度');
      } else if (mode === 'push') {
        await pushMerged(remote, local, true);
        notify('已用本机进度更新云端');
      }
      storageSet(OWNER_KEY, state.user.id);
      state.notice = null;
      state.error = '';
      state.lastSync = Date.now();
      state.syncing = false;
      emit();
    } catch (err) {
      state.syncing = false;
      notify('操作失败：' + friendlyError(err));
      emit();
    }
  };

  // ======== 界面调用入口 ========
  window.getCloudState = function () {
    var remoteInfo = null;
    if (state.lastUpload && state.lastUpload.device) remoteInfo = { device: state.lastUpload.device.device, at: state.lastUpload.device.at };
    return {
      enabled: cfg.syncEnabled,
      authKnown: state.authKnown !== false,
      signedIn: !!state.user,
      email: state.user ? state.user.email : '',
      ready: state.ready,
      syncing: state.syncing,
      notice: state.notice,
      error: state.error,
      lastSync: state.lastSync,
      remoteInfo: remoteInfo
    };
  };
  window.mergeQuizData = function (base, local) {
    base = base || {}; local = local || {};
    var records = {};
    var r1 = base.records || {}, r2 = local.records || {};
    var ids = {};
    Object.keys(r1).forEach(function (k) { ids[k] = 1; });
    Object.keys(r2).forEach(function (k) { ids[k] = 1; });
    Object.keys(ids).forEach(function (id) {
      var a = r1[id], b = r2[id];
      if (a == null && b == null) return;
      if (a == null) { records[id] = normalizeRecord(b); return; }
      if (b == null) { records[id] = normalizeRecord(a); return; }
      var pa = normalizeRecord(a), pb = normalizeRecord(b);
      if (pa.lastAt !== pb.lastAt) records[id] = pa.lastAt > pb.lastAt ? pa : pb;
      else if (pa.attempts !== pb.attempts) records[id] = pa.attempts > pb.attempts ? pa : pb;
      else records[id] = pa.wrong ? pa : pb;
    });
    var s1 = base.session || null, s2 = local.session || null;
    function sTime(s) { return (s && Number(s.updatedAt)) || 0; }
    var session;
    if (!s1) session = s2;
    else if (!s2) session = s1;
    else if (sTime(s1) !== sTime(s2)) session = sTime(s1) > sTime(s2) ? s1 : s2;
    else {
      var n1 = (s1.ids || []).length, n2 = (s2.ids || []).length;
      if (n1 !== n2) session = n1 > n2 ? s1 : s2;
      else session = (Number(s1.index) || 0) >= (Number(s2.index) || 0) ? s1 : s2;
    }
    return { records: records, session: session };
  };
  function normalizeRecord(r) {
    return { attempts: Number(r.attempts) || 0, lastAt: Number(r.lastAt) || 0, lastCorrect: r.lastCorrect === true, wrong: !!r.wrong };
  }
  window.cloudAction = async function (action, payload) {
    payload = payload || {};
    try {
      if (action === 'login') { await signIn((payload.email || '').trim(), payload.password || ''); return { ok: true }; }
      if (action === 'signup') {
        var r = await signUp((payload.email || '').trim(), payload.password || '');
        return r.needConfirm ? { ok: true, message: r.message } : { ok: true };
      }
      if (action === 'logout') { await signOut(); return { ok: true }; }
      if (action === 'sync') {
        if (!state.user) return { ok: false, error: '请先登录' };
        await syncNow();
        return state.error ? { ok: false, error: state.error } : { ok: true };
      }
      if (action === 'reset') { await sendReset((payload.email || '').trim()); return { ok: true, message: '重置密码邮件已发送，请查收邮箱' }; }
      if (action === 'password') { await changePassword(payload.password || ''); return { ok: true, message: '密码已更新' }; }
    } catch (e) {
      return { ok: false, error: friendlyError(e) };
    }
    return { ok: false, error: '未知操作' };
  };

  // ======== 启动：恢复登录态并开始同步 ========
  function setAuthKnown(v) { if (state.authKnown !== v) { state.authKnown = v; emit(); } }
  // 登录态是否还没确定（防抖 250ms，避免INITIAL_SESSION 到达前界面闪烁显示“未登录”）
  var authKnownTimer = setTimeout(function () { setAuthKnown(true); }, 250);
  // 已保存登录态时通常马上会有 SIGNED_IN；若 INITIAL_SESSION 一直没来（如无网络），最多等 1.5 秒把它当作“未登录”处理
  ensureSession().then(function (s) {
    if (s && s.user) return; // 有登录态：等 handleSession 真正开始同步
    setTimeout(function () { if (!state.user) setAuthKnown(true); }, 1500);
  }).catch(function () { setTimeout(function () { setAuthKnown(true); }, 1500); });
  function handleSession(u) {
    clearTimeout(authKnownTimer);
    state.authKnown = true;
    if (u) {
      if (state.user && state.user.id === u.id) return; // 已为该用户启动同步
      if (countRecords(localData()) > 0) setDirty(true); // 本机已有数据：登录后第一次同步会合并/上传
      beginSession(u);
    } else {
      // 未登录 / 登录态已失效
      if (state.user) return; // 已登录为本页主动退出等场景让位
      state.user = null;
      state.ready = true;
      emit();
    }
  }
  function isAuthCallback(event) {
    try {
      var sp2 = new URLSearchParams(location.search);
      if (sp2.get('reset') === '1') return true;
      var h = location.hash || '';
      return h.indexOf('access_token=') >= 0 || h.indexOf('error_description=') >= 0 || h.indexOf('type=recovery') >= 0;
    } catch (e) { return false; }
  }
  var authQueue = [];
  function processAuthQueue() {
    while (authQueue.length) {
      var evt = authQueue.shift();
      var e = evt.event;
      var u = evt.session && evt.session.user ? evt.session.user : null;
      if (e === 'SIGNED_OUT' && state.user) {
        clearTimeout(authKnownTimer);
        state.authKnown = true;
        op++;
        leaveSession();
        state.user = null;
        state.ready = true;
        state.syncing = false;
        setDirty(false);
        emit();
      } else if (e === 'INITIAL_SESSION' || e === 'SIGNED_IN') {
        // 注册/重置密码等回调地址上不自动同步，等用户提交新密码或登录后再同步
        if (e === 'INITIAL_SESSION' && (isAuthCallback() || !u)) { handleSession(null); continue; }
        handleSession(u);
      } else if (e === 'TOKEN_REFRESHED' || e === 'USER_UPDATED') {
        if (u) { state.user = u; emit(); }
      }
    }
  }
  sb.auth.onAuthStateChange(function (event, session) {
    // 回调必须保持同步且不要在里面 await 其他 supabase 调用，实际处理放到下一拍
    authQueue.push({ event: event, session: session });
    setTimeout(processAuthQueue, 0);
  });

  // 切回前台 / 网络恢复时补一次同步
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && state.user && state.ready && !state.syncing && !state.notice) syncNow();
  });
  window.addEventListener('online', function () { if (state.user && !state.notice) syncNow(); });
  // 本机刷题数据有改动（页面在 persist() 里派发 quizdatachange）
  window.addEventListener('quizdatachange', function () { if (state.user && !state.uploading) schedule(SYNC_DELAY); });
  window.addEventListener('pagehide', function () { if (state.user && isDirty() && !state.syncing) { try { syncNow(); } catch (e) {} } });
  document.addEventListener('visibilitychange', function () { if (document.hidden && state.user && isDirty() && !state.syncing) { try { syncNow(); } catch (e) {} } });
  window.addEventListener('beforeunload', function () { if (state.user && isDirty() && !state.syncing) { try { syncNow(); } catch (e) {} } });

  emit();
})();
