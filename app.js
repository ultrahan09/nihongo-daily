(() => {
  'use strict';

  // 1일차 날짜. 이 날부터 하루에 한 문장씩 순서대로 나온다.
  const START = new Date(2026, 11, 8);
  const STORE_KEY = 'nihongo-daily:v1';
  const DAY_MS = 86400000;
  const S = window.SENTENCES || [];
  const $ = (id) => document.getElementById(id);

  // ---------- 날짜 ----------
  const atMidnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dayIndexOf = (d) => Math.round((atMidnight(d) - START) / DAY_MS);
  const dateOf = (idx) => new Date(START.getFullYear(), START.getMonth(), START.getDate() + idx);
  const todayIndex = () => Math.max(0, dayIndexOf(new Date()));
  const sentenceOf = (idx) => S[idx % S.length];
  const WD = ['일', '월', '화', '수', '목', '금', '토'];
  const fmt = (d) => `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')} (${WD[d.getDay()]})`;
  const fmtShort = (d) => `${d.getMonth() + 1}/${d.getDate()}`;

  // ---------- 저장 ----------
  // studied: { [문장 id]: 체크한 시각(ISO) }
  let state = { studied: {} };
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY));
    if (saved && saved.studied) state = saved;
  } catch { /* 저장소를 못 쓰면 메모리에서만 동작 */ }
  const save = () => { try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch { /* 무시 */ } };
  const isDone = (idx) => Boolean(state.studied[sentenceOf(idx).id]);

  // claude.ai 계정으로 볼 때는 계정 DB(data/users/<내 id>)에도 저장해 기기 간에 이어진다.
  // 쓸 권한이 없거나 로컬 파일로 열면 이 브라우저(localStorage)에만 저장한다.
  let cloud = null;
  const setSaveNote = (t) => { $('savenote').textContent = t; };
  function setStudied(id, on) {
    if (on) state.studied[id] = new Date().toISOString();
    else delete state.studied[id];
    save();
    if (!cloud) return;
    const ref = cloud.doc(String(id));
    (on ? ref.set({ at: state.studied[id] }) : ref.delete()).catch(() => {
      cloud = null;
      setSaveNote('학습 기록은 이 브라우저에 저장됩니다.');
    });
  }
  async function connectCloud() {
    if (!window.claude || !window.claude.use) return;
    try {
      const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
      if (!db || !user) return;
      const uid = await user.id();
      if (!uid) return;
      const coll = db.collection('data/users/' + uid);
      const migratedKey = `${STORE_KEY}:migrated:${uid}`;
      let first = true;
      coll.onSnapshot(async (snap) => {
        if (snap.metadata.fromCache && snap.empty) return;
        const remote = {};
        for (const d of snap.docs) remote[d.id] = (d.data() || {}).at || true;
        if (first && !snap.metadata.fromCache) {
          first = false;
          cloud = coll;
          setSaveNote('학습 기록은 내 계정에 저장되어 다른 기기에서도 이어집니다.');
          // 이 브라우저에만 있던 기록을 한 번만 계정으로 옮긴다
          let migrated = false;
          try { migrated = localStorage.getItem(migratedKey) === '1'; } catch { /* 무시 */ }
          if (!migrated) {
            for (const [id, at] of Object.entries(state.studied)) {
              if (remote[id]) continue;
              remote[id] = at;
              try { await coll.doc(String(id)).set({ at }); } catch { cloud = null; setSaveNote('학습 기록은 이 브라우저에 저장됩니다.'); return; }
            }
            try { localStorage.setItem(migratedKey, '1'); } catch { /* 무시 */ }
          }
        }
        if (snap.metadata.fromCache && first) return;
        state.studied = remote;
        save();
        rerender();
      }, () => { cloud = null; });
    } catch { /* 로컬 저장으로 계속 */ }
  }

  // ---------- 후리가나 ----------
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const ruby = (base, rt) => (rt ? `<ruby>${esc(base)}<rt>${esc(rt)}</rt></ruby>` : esc(base));
  // "[韓国|かん|こく]生まれ" → <ruby>韓<rt>かん</rt></ruby><ruby>国<rt>こく</rt></ruby>生まれ
  function furiHtml(furi) {
    let out = '';
    let last = 0;
    for (const m of furi.matchAll(/\[([^\]|]+)\|([^\]]*)\]/g)) {
      out += esc(furi.slice(last, m.index));
      const chars = [...m[1]];
      const reads = m[2].split('|');
      out += reads.length === chars.length
        ? chars.map((c, i) => ruby(c, reads[i])).join('')
        : ruby(m[1], reads.join(''));
      last = m.index + m[0].length;
    }
    return out + esc(furi.slice(last));
  }

  // ---------- 오늘의 문장 ----------
  let current = todayIndex();
  let showFuri = true;
  let showKo = true;

  function renderDay() {
    const s = sentenceOf(current);
    const today = todayIndex();
    $('dayno').textContent = current === today ? `오늘 · ${current + 1}일차` : `${current + 1}일차`;
    $('daydate').textContent = fmt(dateOf(current));
    $('ja').innerHTML = furiHtml(s.furi || s.ja);
    $('ja').classList.toggle('nofuri', !showFuri);
    $('ko').textContent = s.ko;
    $('ko').classList.toggle('hidden', !showKo);
    $('toggle-furi').setAttribute('aria-pressed', showFuri);
    $('toggle-ko').setAttribute('aria-pressed', showKo);
    $('prev').disabled = current <= 0;
    $('next').disabled = current >= today;
    $('gotoday').hidden = current === today;
    const done = isDone(current);
    $('check').textContent = done ? '✓ 공부 완료 (누르면 취소)' : '공부했어요';
    $('check').classList.toggle('done', done);
  }

  $('prev').onclick = () => { if (current > 0) { current--; renderDay(); } };
  $('next').onclick = () => { if (current < todayIndex()) { current++; renderDay(); } };
  $('gotoday').onclick = () => { current = todayIndex(); renderDay(); };
  $('toggle-furi').onclick = () => { showFuri = !showFuri; renderDay(); };
  $('toggle-ko').onclick = () => { showKo = !showKo; renderDay(); };
  $('ko').onclick = () => { if (!showKo) { showKo = true; renderDay(); } };
  $('check').onclick = () => {
    const id = sentenceOf(current).id;
    setStudied(id, !state.studied[id]);
    renderDay();
  };
  // ---------- 음성 ----------
  // 카카오톡·네이버·인스타그램 등 앱 안 브라우저에는 음성 읽기 기능이 없어서
  // Chrome / Safari 로 다시 연다.
  const UA = navigator.userAgent;
  const isAndroid = /Android/i.test(UA);
  const isIOS = /iPhone|iPad|iPod/i.test(UA);
  const inApp = /KAKAOTALK|NAVER\(|NAVER|Instagram|FBAN|FBAV|FB_IAB|Line\/|DaumApps|everytimeApp|BAND\/|SamsungBrowser\/.*CrossApp|; wv\)/i.test(UA);
  function openExternal() {
    const url = location.href;
    if (/KAKAOTALK/i.test(UA)) { location.href = 'kakaotalk://web/openExternal?url=' + encodeURIComponent(url); return true; }
    if (/Line\//i.test(UA)) { location.href = url + (url.includes('?') ? '&' : '?') + 'openExternalBrowser=1'; return true; }
    if (isAndroid) { location.href = 'intent://' + url.replace(/^https?:\/\//, '') + '#Intent;scheme=https;package=com.android.chrome;end'; return true; }
    return false;
  }
  function showBrowserHelp() {
    $('browserhelp').hidden = false;
    $('browserhelp-text').textContent = isIOS
      ? '이 앱 안의 브라우저는 음성을 지원하지 않습니다. 오른쪽 아래(또는 위) 메뉴에서 "Safari로 열기"를 눌러 주세요.'
      : '이 브라우저는 음성을 지원하지 않습니다. Chrome으로 열면 소리를 들을 수 있습니다.';
    $('open-external').hidden = isIOS && !/KAKAOTALK|Line\//i.test(UA);
  }
  $('open-external').onclick = () => { if (!openExternal()) showBrowserHelp(); };
  // 앱 안 브라우저로 들어오면 자동으로 바깥 브라우저로 연다 (한 번만 시도)
  if (inApp) {
    let tried = false;
    try { tried = sessionStorage.getItem('nd-ext') === '1'; sessionStorage.setItem('nd-ext', '1'); } catch { /* 무시 */ }
    if (!tried) openExternal();
  }

  let jaVoice = null;
  function pickVoice() {
    const vs = speechSynthesis.getVoices();
    jaVoice = vs.find((v) => /^ja[-_]JP$/i.test(v.lang) && /Google|Kyoko|O-Ren|Haruka|Nanami/i.test(v.name))
      || vs.find((v) => /^ja/i.test(v.lang)) || null;
  }
  if ('speechSynthesis' in window) {
    pickVoice();
    speechSynthesis.addEventListener?.('voiceschanged', pickVoice);
  }
  $('speak').onclick = () => {
    if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') { showBrowserHelp(); return; }
    if (!jaVoice) pickVoice();
    const u = new SpeechSynthesisUtterance(sentenceOf(current).ja);
    u.lang = 'ja-JP';
    if (jaVoice) u.voice = jaVoice;
    u.rate = 0.9;
    u.onerror = (e) => { if (e.error !== 'interrupted' && e.error !== 'canceled') showBrowserHelp(); };
    speechSynthesis.cancel();
    speechSynthesis.resume();
    speechSynthesis.speak(u);
  };
  // 휴대폰: 카드를 오른쪽으로 밀면 이전 날, 왼쪽으로 밀면 다음 날
  let touchX = null;
  let touchY = null;
  const card = document.querySelector('.card');
  card.addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; touchY = e.touches[0].clientY; }, { passive: true });
  card.addEventListener('touchend', (e) => {
    if (touchX === null) return;
    const dx = e.changedTouches[0].clientX - touchX;
    const dy = e.changedTouches[0].clientY - touchY;
    touchX = null;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if (dx > 0) $('prev').click(); else $('next').click();
  }, { passive: true });

  document.addEventListener('keydown', (e) => {
    if ($('tab-day').hidden) return;
    if (e.key === 'ArrowLeft') $('prev').click();
    if (e.key === 'ArrowRight') $('next').click();
  });

  // ---------- 지난 표현 ----------
  let filter = 'all';
  function renderHistory() {
    const ul = $('hist-list');
    ul.textContent = '';
    for (let i = todayIndex(); i >= 0; i--) {
      const done = isDone(i);
      if ((filter === 'done' && !done) || (filter === 'todo' && done)) continue;
      const s = sentenceOf(i);
      const li = document.createElement('li');
      if (done) li.className = 'done';
      li.innerHTML = `<span class="mark">✓</span>
        <div class="body"><div class="hja" lang="ja">${esc(s.ja)}</div><div class="hko">${esc(s.ko)}</div></div>
        <div class="hdate">${i + 1}일차<br>${fmtShort(dateOf(i))}</div>`;
      li.onclick = () => openDay(i);
      ul.appendChild(li);
    }
    if (!ul.children.length) ul.innerHTML = '<li class="empty" style="cursor:default">해당하는 문장이 없습니다.</li>';
  }
  for (const b of document.querySelectorAll('.filters button')) {
    b.onclick = () => {
      filter = b.dataset.filter;
      for (const o of document.querySelectorAll('.filters button')) o.setAttribute('aria-pressed', o === b);
      renderHistory();
    };
  }

  // ---------- 학습 기록 ----------
  function renderStats() {
    const today = todayIndex();
    const days = today + 1;
    let total = 0;
    for (let i = 0; i <= today; i++) if (isDone(i)) total++;
    // 오늘 아직 안 했어도 어제까지 이어졌으면 연속으로 본다
    let streak = 0;
    for (let i = isDone(today) ? today : today - 1; i >= 0 && isDone(i); i--) streak++;
    const rate = Math.round((total / days) * 100);
    $('st-total').textContent = total;
    $('st-streak').textContent = streak;
    $('st-rate').textContent = `${rate}%`;
    $('st-bar').style.width = `${rate}%`;
    $('st-desc').textContent = `지금까지 공개된 ${days}개 문장 중 ${total}개를 공부했습니다. (전체 ${S.length}문장)`;

    const cal = $('calendar');
    cal.textContent = '';
    const first = Math.max(0, today - 180); // 최근 6개월 정도
    let month = -1;
    for (let i = today; i >= first;) {
      const d = dateOf(i);
      if (d.getMonth() !== month) {
        month = d.getMonth();
        const h = document.createElement('div');
        h.className = 'month';
        h.textContent = `${d.getFullYear()}년 ${month + 1}월`;
        cal.appendChild(h);
        for (const w of WD) { const e = document.createElement('div'); e.className = 'wd'; e.textContent = w; cal.appendChild(e); }
        // 이 달의 1일부터 말일까지 그린다
        const y = d.getFullYear();
        const lastDate = new Date(y, month + 1, 0).getDate();
        for (let k = 0; k < new Date(y, month, 1).getDay(); k++) { const e = document.createElement('div'); e.className = 'cell out'; cal.appendChild(e); }
        for (let dd = 1; dd <= lastDate; dd++) {
          const idx = dayIndexOf(new Date(y, month, dd));
          const c = document.createElement('button');
          c.className = 'cell';
          c.textContent = dd;
          if (idx < 0 || idx > today) c.disabled = true;
          else {
            if (isDone(idx)) c.classList.add('done');
            if (idx === today) c.classList.add('today');
            c.title = sentenceOf(idx).ja;
            c.onclick = () => openDay(idx);
          }
          cal.appendChild(c);
        }
        i = dayIndexOf(new Date(y, month, 1)) - 1; // 이전 달로
      }
    }
  }

  // ---------- 탭 ----------
  const renderers = { day: renderDay, history: renderHistory, stats: renderStats };
  let activeTab = 'day';
  function showTab(name) {
    activeTab = name;
    for (const b of document.querySelectorAll('.tabs button')) b.setAttribute('aria-selected', b.dataset.tab === name);
    for (const n of Object.keys(renderers)) $(`tab-${n}`).hidden = n !== name;
    if (location.hash.slice(1) !== name) { try { history.replaceState(null, '', '#' + name); } catch { /* 무시 */ } }
    renderers[name]();
  }
  function rerender() { renderers[activeTab](); }
  function openDay(idx) { current = idx; showTab('day'); }
  for (const b of document.querySelectorAll('.tabs button')) b.onclick = () => showTab(b.dataset.tab);
  window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (renderers[h] && h !== activeTab) showTab(h); });

  if (!S.length) {
    document.querySelector('main').innerHTML = '<p class="empty">문장 데이터가 없습니다. <code>node scripts/fetch.mjs</code> 를 먼저 실행하세요.</p>';
    return;
  }
  // index.html#history, #stats 로 바로 열 수 있다
  showTab(renderers[location.hash.slice(1)] ? location.hash.slice(1) : 'day');
  connectCloud();

  // 일반 웹 호스팅(https)에서는 오프라인에서도 열리도록 캐시한다
  if ('serviceWorker' in navigator && location.protocol === 'https:' && !location.hostname.endsWith('claude.ai')) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* 무시 */ });
  }

  // 앱을 다시 열었을 때(휴대폰에서 백그라운드 → 복귀) 날짜가 바뀌었으면 바로 반영
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const t = todayIndex();
    if (t !== lastToday) { if (current === lastToday) current = t; lastToday = t; rerender(); }
  });

  // 자정을 넘겨도 탭을 열어 둔 채면 새 문장으로 넘어가도록
  let lastToday = todayIndex();
  setInterval(() => {
    const t = todayIndex();
    if (t !== lastToday) { if (current === lastToday) current = t; lastToday = t; showTab('day'); }
  }, 60000);
})();
