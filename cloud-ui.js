/*!
 * cloud-ui.js —— 组原刷题：账号界面（登录/注册/同步面板/合并确认）
 * 依赖 cloud-sync.js 提供的 window.getCloudState / window.cloudAction / window.confirmCloudMerge
 */
(function () {
  'use strict';
  if (!window.QUIZ_CONFIG || !window.QUIZ_CONFIG.syncEnabled || !window.getCloudState) return;

  var CSS = [
    '.cloud-card{background:#fff;border:1px solid var(--line);border-radius:17px;padding:13px 14px;margin-top:14px;display:flex;align-items:center;gap:10px}',
    '.cloud-dot{width:9px;height:9px;border-radius:50%;background:#b9c4bf;flex:none}',
    '.cloud-dot.ok{background:#2ea36f}.cloud-dot.warn{background:#e0a43a}.cloud-dot.err{background:#d05050}',
    '.cloud-info{flex:1;min-width:0}',
    '.cloud-info strong{display:block;font-size:14px;line-height:1.4;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.cloud-info span{display:block;font-size:12px;color:var(--muted);line-height:1.5;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.cloud-card button{flex:none;border:0;background:var(--green2);color:var(--green);font-weight:700;font-size:13px;border-radius:10px;padding:7px 11px}',
    '.cloud-page{background:#fff;border:1px solid var(--line);border-radius:20px;padding:20px 18px;margin-top:6px}',
    '.cloud-page h2{font-size:20px;margin:0 0 6px}',
    '.cloud-sub{font-size:13px;color:var(--muted);line-height:1.7;margin:0 0 16px}',
    '.cloud-label{display:block;font-size:13px;font-weight:700;margin:12px 0 6px}',
    '.cloud-input{width:100%;border:1px solid var(--line);border-radius:12px;background:#fbfcfa;padding:11px 12px;font:inherit;font-size:15px;color:var(--ink);outline:none}',
    '.cloud-input:focus{border-color:#9cc9bb;background:#fff}',
    '.cloud-error{background:var(--redbg);color:var(--red);border-radius:12px;padding:9px 12px;font-size:13px;line-height:1.6;margin-top:12px}',
    '.cloud-ok{background:#eaf6f0;color:var(--green);border-radius:12px;padding:9px 12px;font-size:13px;line-height:1.6;margin-top:12px}',
    '.cloud-actions{display:flex;flex-direction:column;gap:10px;margin-top:18px}',
    '.cloud-actions button{min-height:46px;border-radius:14px;font-weight:700;font-size:15px}',
    '.cloud-actions .primary{border:0;background:var(--green);color:#fff}',
    '.cloud-actions .secondary{border:1px solid var(--line);background:#fff;color:var(--ink)}',
    '.cloud-actions .plain{border:0;background:transparent;color:var(--muted);font-weight:500;font-size:13.5px;min-height:34px}',
    '.cloud-actions .danger{border:0;background:transparent;color:var(--red);font-weight:600;font-size:13.5px;min-height:36px}',
    '.cloud-sect{border-top:1px solid var(--line);margin-top:16px;padding-top:16px}',
    '.cloud-row{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:13.5px;line-height:1.8;color:var(--muted)}',
    '.cloud-row b{color:var(--ink);font-weight:600;overflow-wrap:anywhere;text-align:right}',
    '.cloud-tip{background:#fff7ea;border:1px solid #f0dcb8;border-radius:14px;padding:12px 14px;margin-top:12px;font-size:13px;line-height:1.7;color:#7a5510}',
    '.cloud-tip .cloud-actions{margin-top:10px;gap:8px}',
    '.cloud-tip .cloud-actions button{min-height:40px}',
    '.cloud-tip .cloud-actions .inline{display:flex;gap:8px}.cloud-tip .cloud-actions .inline button{flex:1}'
  ].join('\n');
  var st = document.createElement('style');
  st.id = 'cloud-ui-style';
  st.textContent = CSS;
  document.head.appendChild(st);

  // ======== 页面结构 ========
  // 独立容器：#cloud-wrap 放在 .app 容器内的 #app 之后；页面主体是 #app，账号视图打开时只隐藏 #app
  var wrap = document.createElement('div');
  wrap.id = 'cloud-wrap';
  var app = document.getElementById('app');
  if (app && app.parentNode) app.parentNode.insertBefore(wrap, app.nextSibling);
  var viewHost = document.createElement('div');
  viewHost.id = 'cloud-view';
  viewHost.hidden = true;
  wrap.appendChild(viewHost);

  var modalRoot = document.createElement('div');
  modalRoot.id = 'cloud-modal';
  document.body.appendChild(modalRoot);

  var ui = { view: null, mode: 'login', email: '', busy: false, error: '', message: null, notice: null };

  function fmtTime(ts) {
    if (!ts) return '';
    var d = new Date(ts), p = function (n) { return (n < 10 ? '0' : '') + n; };
    var sameDay = new Date().toDateString() === d.toDateString();
    return (sameDay ? '今天 ' : ((d.getMonth() + 1) + '月' + d.getDate() + '日 ')) + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  // 页面的全局状态 view（let，不会挂到 window）在“返回首页”时才应隐藏“返回首页”按钮
  function pageTopActionHidden() {
    if (ui.view) return false;
    var a = document.getElementById('app');
    if (!a) return true;
    if (a.querySelector('.question-card, .wrong-tools, .completion')) return false; // 作答页/错题本/完成页：显示“返回首页”
    return true;
  }

  function statusLine(cs) {
    if (cs.authKnown === false) return { dot: '', text: '正在检查登录状态…' };
    if (!cs.signedIn) return { dot: '', text: '登录后云同步，换设备也能接着刷' };
    if (cs.notice) return { dot: 'warn', text: '需要你确认如何处理本机与云端的数据' };
    if (cs.error) return { dot: 'err', text: '同步异常：' + cs.error };
    if (cs.syncing) return { dot: 'warn', text: '正在同步…' };
    var t = cs.lastSync ? ('已同步 ' + fmtTime(cs.lastSync)) : '正在同步…';
    if (cs.remoteInfo && cs.remoteInfo.at) t += ' · 最新来自 ' + cs.remoteInfo.device + '（' + fmtTime(cs.remoteInfo.at) + '）';
    return { dot: 'ok', text: t };
  }

  // ======== 首页账号卡片（每次首页渲染后刷新） ========
  function refreshCard() {
    var cs = window.getCloudState();
    var home = document.getElementById('cloud-card');
    if (home) {
      var s = statusLine(cs);
      home.innerHTML =
        '<span class="cloud-dot ' + s.dot + '"></span>' +
        '<div class="cloud-info"><strong>' + (cs.signedIn ? '云同步 · ' + esc(cs.email) : '账号与云同步') + '</strong><span>' + esc(s.text) + '</span></div>' +
        '<button type="button" data-cloud-open="1">' + (cs.signedIn ? '账号' : '登录') + '</button>';
    }
    var tip = document.getElementById('cloud-notice');
    if (tip) {
      if (cs.signedIn && cs.notice) {
        tip.innerHTML = noticeHTML(cs.notice, 'compact');
        tip.hidden = false;
      } else if (cs.signedIn && cs.error && !cs.notice) {
        tip.innerHTML = '<div class="cloud-tip">同步异常：' + esc(cs.error) + '<div class="cloud-actions"><button class="secondary" type="button" data-cloud-act="retry">重试同步</button></div></div>';
        tip.hidden = false;
      } else {
        tip.innerHTML = '';
        tip.hidden = true;
      }
    }
  }

  function injectCard() {
    var appEl = document.getElementById('app');
    if (!appEl) return;
    // 页面顶层的 let/const 不会挂到 window 上（只有函数声明会），不能依赖 window.view；
    // 用地上的内容判断当前是不是首页
    var quizLike = appEl.querySelector('.question-card, .wrong-tools, .completion');
    if (quizLike) return; // 答题页 / 错题本 / 完成页
    if (!appEl.querySelector('.hero')) return; // 还没渲染过首页
    if (document.getElementById('cloud-card')) { refreshCard(); return; }
    var card = document.createElement('div');
    card.id = 'cloud-card';
    card.className = 'cloud-card';
    card.addEventListener('click', function (e) {
      if (e.target.closest('[data-cloud-open]')) openView('sync');
    });
    var tip = document.createElement('div');
    tip.id = 'cloud-notice';
    tip.hidden = true;
    tip.addEventListener('click', function (e) {
      var b = e.target.closest('[data-cloud-mode]');
      if (b) { csConfirm(b.dataset.cloudMode); return; }
      var a = e.target.closest('[data-cloud-act]');
      if (a && a.dataset.cloudAct === 'retry') csSync();
    });
    // 放在“从某题开始”卡片之后；同时隐藏页面自带的“记录仅保存在当前手机浏览器”提示（登录后记录会存云端）
    var anchor = appEl.querySelector('.startfrom') || appEl.querySelector('.actions') || appEl.lastElementChild;
    if (anchor && anchor.parentNode) {
      anchor.parentNode.insertBefore(card, anchor.nextSibling);
      card.parentNode.insertBefore(tip, card.nextSibling);
    } else {
      appEl.appendChild(card);
      appEl.appendChild(tip);
    }
    appEl.querySelectorAll('.note').forEach(function (n) { if (n !== tip) n.hidden = true; });
    refreshCard();
  }

  function noticeHTML(n, compact) {
    var h = '';
    if (n.type === 'foreign') {
      h = '本机已有其他账号的刷题记录。请选择如何处理：<div class="cloud-actions">' +
        '<button class="primary" type="button" data-cloud-mode="merge">合并本机与云端记录（推荐）</button>' +
        '<div class="inline"><button class="secondary" type="button" data-cloud-mode="keep">用云端覆盖本机</button><button class="secondary" type="button" data-cloud-mode="push">用本机覆盖云端</button></div>' +
        '<button class="plain" type="button" data-cloud-mode="cancel">暂不处理</button></div>';
    } else if (n.type === 'other') {
      h = '云端进度最近被其他账号改过，是否用本机进度覆盖云端？<div class="cloud-actions"><button class="primary" type="button" data-cloud-mode="push">用本机覆盖云端</button><button class="plain" type="button" data-cloud-mode="cancel">暂不处理</button></div>';
    }
    return '<div class="cloud-tip">' + h + '</div>';
  }

  // ======== 账号视图 ========
  function openView(newView, mode) {
    ui.view = newView || 'sync';
    ui.error = '';
    ui.message = null;
    syncHiddenClass();
    var cs = window.getCloudState();
    if (newView === 'reset') { ui.view = 'auth'; ui.mode = 'reset'; }
    else if (newView === 'auth') { ui.view = 'auth'; ui.mode = mode || 'login'; }
    else if (newView === 'sync' || newView === 'account') ui.view = 'sync';
    else ui.view = 'auth';
    if (mode) ui.mode = mode;
    if (ui.view === 'auth' && cs.signedIn && ui.mode !== 'reset') ui.view = 'sync';
    if (ui.view === 'sync' && cs.authKnown !== false && !cs.signedIn) { ui.view = 'auth'; ui.mode = 'login'; }
    render();
    if (mode === 'password' && cs.signedIn) openPasswordModal();
  }
  function closeView() {
    ui.view = null;
    ui.error = '';
    ui.message = null;
    syncHiddenClass();
    render();
  }
  // 账号视图打开时隐藏页面主体（纯 CSS，避免干扰页面自己的状态与渲染）
  function syncHiddenClass() {
    document.body.classList.toggle('cloud-view', !!ui.view);
  }
  function render() {
    var cs = window.getCloudState();
    if (ui.view === 'sync' && cs.authKnown !== false && !cs.signedIn) { ui.view = 'auth'; ui.mode = ui.mode === 'reset' ? 'reset' : 'login'; }
    if (ui.view === 'auth' && cs.signedIn && ui.mode !== 'reset') { ui.view = 'sync'; }
    var inApp = !!ui.view;
    // 账号视图在独立的 #cloud-wrap 里显示（与页面 #app 互不干扰，共用同一个顶部栏）
    viewHost.hidden = !inApp;
    syncHiddenClass();
    var topAction = document.getElementById('topAction');
    if (topAction) topAction.hidden = false;
    var accBtn = document.getElementById('accountBtn');
    if (accBtn) accBtn.hidden = inApp;
    if (!inApp) {
      viewHost.innerHTML = '';
      if (topAction) topAction.hidden = pageTopActionHidden();
      return;
    }
    var page = ui.view === 'auth' ? authHTML(cs) : syncHTML(cs);
    page = page.replace(/^<div class="cloud-page">/, '').replace(/<\/div>$/, '');
    viewHost.innerHTML = '<div class="cloud-page" style="margin:18px 16px 0">' + page + '</div>';
    var tb = document.getElementById('cloudTopBack');
    if (tb) tb.onclick = closeView;
    window.scrollTo(0, 0);
    bindView();
  }
  function authHTML(cs) {
    var err = ui.error ? '<div class="cloud-error">' + esc(ui.error) + '</div>' : '';
    var msg = ui.message ? '<div class="cloud-ok">' + esc(ui.message) + '</div>' : '';
    var email = esc(ui.email || '');
    if (ui.mode === 'reset') {
      return '<div class="cloud-page"><h2>找回密码</h2><p class="cloud-sub">输入注册时使用的邮箱，我们会发送一封重置密码的邮件。</p>' +
        '<label class="cloud-label" for="cloudEmail">邮箱</label><input class="cloud-input" id="cloudEmail" type="email" autocomplete="email" inputmode="email" placeholder="name@example.com" value="' + email + '">' + err + msg +
        '<div class="cloud-actions"><button class="primary" id="cloudSubmit" type="button"' + (ui.busy ? ' disabled' : '') + '>' + (ui.busy ? '发送中…' : '发送重置邮件') + '</button>' +
        '<button class="plain" id="cloudBack" type="button">返回登录</button></div></div>';
    }
    var isLogin = ui.mode === 'login';
    return '<div class="cloud-page"><h2>' + (isLogin ? '登录账号' : '注册账号') + '</h2>' +
      '<p class="cloud-sub">' + (isLogin ? '登录后，刷题记录会自动保存到云端，换手机或电脑也能接着刷。' : '用邮箱注册一个账号，刷题记录会保存在云端，多台设备自动同步。') + '</p>' +
      '<label class="cloud-label" for="cloudEmail">邮箱</label><input class="cloud-input" id="cloudEmail" type="email" autocomplete="email" inputmode="email" placeholder="name@example.com" value="' + email + '">' +
      '<label class="cloud-label" for="cloudPassword">密码</label><input class="cloud-input" id="cloudPassword" type="password" autocomplete="' + (isLogin ? 'current-password' : 'new-password') + '" placeholder="' + (isLogin ? '输入密码' : '至少 6 位') + '">' +
      (isLogin ? '' : '<label class="cloud-label" for="cloudPassword2">确认密码</label><input class="cloud-input" id="cloudPassword2" type="password" autocomplete="new-password" placeholder="再输入一次密码">') +
      err + msg +
      '<div class="cloud-actions">' +
      '<button class="primary" id="cloudSubmit" type="button"' + (ui.busy ? ' disabled' : '') + '>' + (ui.busy ? '请稍候…' : (isLogin ? '登录' : '注册并登录')) + '</button>' +
      '<button class="secondary" id="cloudSwitch" type="button">' + (isLogin ? '没有账号？去注册' : '已有账号？去登录') + '</button>' +
      (isLogin ? '<button class="plain" id="cloudReset" type="button">忘记密码？</button>' : '') +
      '<button class="plain" id="cloudCancel" type="button">暂不登录，先离线刷题</button>' +
      '</div></div>';
  }
  function syncHTML(cs) {
    var s = statusLine(cs);
    var err = cs.error && !cs.notice ? '<div class="cloud-error">同步异常：' + esc(cs.error) + '</div>' : '';
    return '<div class="cloud-page"><h2>账号与云同步</h2>' +
      '<p class="cloud-sub"><span class="cloud-dot ' + s.dot + '" style="display:inline-block;margin-right:6px"></span>' + esc(s.text) + '</p>' +
      '<div class="cloud-row"><span>当前账号</span><b>' + esc(cs.email) + '</b></div>' +
      '<div class="cloud-row"><span>上次同步</span><b>' + (cs.lastSync ? fmtTime(cs.lastSync) : '—') + '</b></div>' +
      (cs.remoteInfo && cs.remoteInfo.at ? '<div class="cloud-row"><span>最新进度来自</span><b>' + esc(cs.remoteInfo.device) + '（' + fmtTime(cs.remoteInfo.at) + '）</b></div>' : '') +
      err +
      (cs.notice ? noticeHTML(cs.notice, 'page') : '') +
      '<div class="cloud-actions">' +
      '<button class="primary" id="cloudSyncNow" type="button"' + (cs.syncing ? ' disabled' : '') + '>' + (cs.syncing ? '同步中…' : '立即同步') + '</button>' +
      '<button class="secondary" id="cloudChangePwd" type="button">修改密码</button>' +
      '<button class="danger" id="cloudLogout" type="button">退出登录</button>' +
      '<button class="plain" id="cloudCancel" type="button">返回</button>' +
      '</div><p class="cloud-sub" style="margin:14px 0 0">刷题记录先保存在本机，联网时自动同步到云端；其他设备登录同一账号即可看到最新进度。</p></div>';
  }

  // ======== 事件 ========
  function bindView() {
    var $ = function (id) { return document.getElementById(id); };
    var v = viewHost;
    if (ui.view === 'auth') {
      var submit = $('cloudSubmit');
      if (submit) submit.onclick = submitAuth;
      var sw = $('cloudSwitch');
      if (sw) sw.onclick = function () { ui.mode = ui.mode === 'login' ? 'signup' : 'login'; ui.error = ''; ui.message = null; var em = $('cloudEmail'); if (em) ui.email = em.value; render(); };
      var rs = $('cloudReset');
      if (rs) rs.onclick = function () { ui.mode = 'reset'; ui.error = ''; ui.message = null; var em2 = $('cloudEmail'); if (em2) ui.email = em2.value; render(); };
      var back = $('cloudBack');
      if (back) back.onclick = function () { ui.mode = 'login'; ui.error = ''; ui.message = null; render(); };
      var cancel = $('cloudCancel');
      if (cancel) cancel.onclick = closeView;
      v.onkeydown = function (e) { if (e.key === 'Enter' && e.target && e.target.tagName === 'INPUT') { e.preventDefault(); submitAuth(); } };
    } else if (ui.view === 'sync') {
      var now = $('cloudSyncNow');
      if (now) now.onclick = csSync;
      var pwd = $('cloudChangePwd');
      if (pwd) pwd.onclick = openPasswordModal;
      var out = $('cloudLogout');
      if (out) out.onclick = function () { if (confirm('确定退出登录吗？退出后本机的刷题记录会保留。')) csLogout(); };
      var cancel2 = $('cloudCancel');
      if (cancel2) cancel2.onclick = closeView;
      v.onclick = function (e) {
        var b = e.target.closest('[data-cloud-mode]');
        if (b) csConfirm(b.dataset.cloudMode);
      };
    }
  }
  async function submitAuth() {
    if (ui.busy) return;
    ui.error = ''; ui.message = null; // 先清掉旧提示再校验；校验失败时 setError 会重新写入并重绘
    var $ = function (id) { return document.getElementById(id); };
    var emailEl = $('cloudEmail');
    var email = emailEl ? emailEl.value.trim() : '';
    ui.email = email;
    if (ui.mode === 'reset') {
      if (!email) return setError('请输入邮箱');
      ui.busy = true; ui.error = ''; ui.message = null; render();
      var r = await window.cloudAction('reset', { email: email });
      ui.busy = false;
      if (r.ok) { ui.message = r.message; ui.error = ''; } else ui.error = r.error;
      render();
      return;
    }
    var pwd = ($('cloudPassword') || {}).value || '';
    var pwd2 = ($('cloudPassword2') || {}).value || '';
    if (!email || email.indexOf('@') < 1) return setError('请输入正确的邮箱地址');
    if (!pwd) return setError('请输入密码');
    if (ui.mode === 'signup') {
      if (pwd.length < 6) return setError('密码至少 6 位');
      if (pwd !== pwd2) return setError('两次输入的密码不一致');
    }
    ui.busy = true; render();
    var mode = ui.mode;
    var res = await window.cloudAction(mode === 'login' ? 'login' : 'signup', { email: email, password: pwd });
    ui.busy = false;
    if (!res.ok) { ui.error = res.error; render(); return; }
    if (res.message) { ui.message = res.message; render(); return; }
    ui.view = 'sync'; ui.error = ''; ui.message = null; render();
  }
  function setError(msg) { ui.error = msg; ui.message = null; render(); }
  async function csSync() {
    var r = await window.cloudAction('sync');
    if (!r.ok) window.toast(r.error || '同步失败');
  }
  async function csLogout() {
    await window.cloudAction('logout');
    ui.view = null;
    ui.mode = 'login';
    ui.error = ''; ui.message = null;
    render();
    refreshCard();
  }
  async function csConfirm(mode) {
    await window.confirmCloudMerge(mode);
    ui.error = '';
    refreshCard();
    if (ui.view) render();
  }
  function openPasswordModal() {
    closeModal();
    var root = modalRoot;
    root.innerHTML = '<div class="cloud-modal-mask" id="cloudMask"><div class="cloud-modal" role="dialog" aria-modal="true"><h3>修改密码</h3>' +
      '<label class="cloud-label" for="cloudNewPwd">新密码</label><input class="cloud-input" id="cloudNewPwd" type="password" autocomplete="new-password" placeholder="至少 6 位">' +
      '<label class="cloud-label" for="cloudNewPwd2">确认新密码</label><input class="cloud-input" id="cloudNewPwd2" type="password" autocomplete="new-password" placeholder="再输入一次">' +
      '<div class="cloud-error" id="cloudModalErr" hidden></div>' +
      '<div class="cloud-actions"><button class="primary" id="cloudPwdSave" type="button">保存</button><button class="plain" id="cloudPwdCancel" type="button">取消</button></div></div></div>';
    var mask = document.getElementById('cloudMask');
    mask.onclick = function (e) { if (e.target === mask) closeModal(); };
    document.getElementById('cloudPwdCancel').onclick = closeModal;
    document.getElementById('cloudPwdSave').onclick = async function () {
      var p1 = document.getElementById('cloudNewPwd').value, p2 = document.getElementById('cloudNewPwd2').value;
      var err = document.getElementById('cloudModalErr');
      if (p1.length < 6) { err.textContent = '密码至少 6 位'; err.hidden = false; return; }
      if (p1 !== p2) { err.textContent = '两次输入的密码不一致'; err.hidden = false; return; }
      var r = await window.cloudAction('password', { password: p1 });
      if (!r.ok) { err.textContent = r.error; err.hidden = false; return; }
      closeModal();
      window.toast(r.message || '密码已更新');
    };
  }
  function closeModal() { modalRoot.innerHTML = ''; }

  // ======== 与页面交互 ========
  window.renderCloudView = function (v, mode) { openView(v || 'sync', mode); };
  window.isCloudView = function () { return !!ui.view; };
  window.closeCloudView = function () { closeView(); };

  window.addEventListener('cloudchange', function () {
    refreshCard();
    var cs = window.getCloudState();
    if (ui.view === 'sync' && ((cs.authKnown !== false && !cs.signedIn) || cs.syncing)) render();
    else if (ui.view === 'auth' && cs.signedIn && ui.mode === 'login') { ui.view = 'sync'; render(); }
    else if (ui.view === 'auth' && ui.mode === 'login' && cs.authKnown !== false && !cs.signedIn) render();
  });
  window.addEventListener('cloudcard', function () { injectCard(); refreshCard(); });

  // 包装 setView / renderHome / render：切换账号视图时隐藏页面，回到首页时恢复并刷新卡片
  var _setView = window.setView;
  window.setView = function (v) {
    if (ui.view) { ui.view = null; viewHost.hidden = true; ui.error = ''; ui.message = null; syncHiddenClass(); var tb = document.getElementById('topAction'); if (tb) tb.hidden = false; var ab2 = document.getElementById('accountBtn'); if (ab2) ab2.hidden = false; }
    if (v === 'quiz' && window.getCloudState) {
      var cs = window.getCloudState();
      if (cs.notice) window.setTimeout(function () { toast('本机与云端的数据需要确认如何处理，请回到首页'); }, 300);
    }
    return _setView.apply(this, arguments);
  };
  var _renderHome = window.renderHome;
  window.renderHome = function () {
    var r = _renderHome.apply(this, arguments);
    if (!ui.view) injectCard();
    return r;
  };
  var _render = window.render;
  window.render = function () {
    var r = _render.apply(this, arguments);
    if (!ui.view) {
      if (viewHost.hidden === false) { viewHost.hidden = true; syncHiddenClass(); var tb = document.getElementById('topAction'); if (tb) tb.hidden = pageTopActionHidden(); var ab = document.getElementById('accountBtn'); if (ab) ab.hidden = false; }
      refreshCard();
    }
    return r;
  };

  // 首页渲染后确保卡片存在
  injectCard();
})();
