/* Arcaea Tools · iOS 判定模拟版 — 离线面板逻辑（无外网、无依赖）。 */
(function () {
  'use strict';
  const A = window.ArcJudge;
  const STORAGE_KEY = 'arctools-ios:v1';
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  const KEYS = ['maxPure', 'pure', 'far', 'lost'];
  const KEY_LABELS = { maxPure: 'MAX PURE', pure: 'PURE', far: 'FAR', lost: 'LOST' };
  const KEY_CLASS = { maxPure: 'jp', pure: 'pu', far: 'fa', lost: 'lo', ignored: 'ignored' };
  const MODE_TEXT = {
    manual: { pill: '手动', hint: '单键测试', note: '手动：只做单键判定测试，不预测整曲分布。' },
    allPM: { pill: '全 PM', hint: '全 PURE 模拟', note: '全 PM：整曲所有音符按 MAX PURE 计入。' },
    custom: { pill: '自定义', hint: '模拟分布', note: '用下方「自定义判定」的数量/百分比模拟整曲结果。' },
  };

  function freshState() {
    return {
      tab: 'play',
      mode: 'custom',
      distMode: 'amount',
      windows: { ...A.DEFAULT_WINDOWS },
      total: 1000,
      amount: { maxPure: 980, pure: 15, far: 4, lost: 1 },
      percent: { maxPure: 98, pure: 1.5, far: 0.3, lost: 0.2 },
      offset: 0,
      speed: 100,
      accent: 'purple',
      opacity: 100,
      singleTested: false,
    };
  }

  function loadState() {
    const s = freshState();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return s;
      const saved = JSON.parse(raw);
      if (!saved || typeof saved !== 'object') return s;
      if (['play', 'range', 'ladder', 'shards', 'speed', 'look', 'settings'].includes(saved.tab)) s.tab = saved.tab;
      if (['manual', 'allPM', 'custom'].includes(saved.mode)) s.mode = saved.mode;
      if (['amount', 'percent'].includes(saved.distMode)) s.distMode = saved.distMode;
      s.windows = A.sanitizeWindows(saved.windows || s.windows);
      s.total = Math.max(1, Math.min(99999, Math.round(Number(saved.total) || 1000)));
      if (saved.amount) KEYS.forEach((k) => { s.amount[k] = Math.max(0, Math.round(Number(saved.amount[k]) || 0)); });
      if (saved.percent) KEYS.forEach((k) => { s.percent[k] = Math.max(0, Number(saved.percent[k]) || 0); });
      s.offset = Math.max(-200, Math.min(200, Math.round(Number(saved.offset) || 0)));
      s.speed = Math.max(25, Math.min(200, Math.round(Number(saved.speed) || 100)));
      if (['purple', 'blue', 'rose', 'mint'].includes(saved.accent)) s.accent = saved.accent;
      s.opacity = Math.max(80, Math.min(100, Math.round(Number(saved.opacity) || 100)));
    } catch (err) { /* corrupted storage -> defaults */ }
    return s;
  }

  let state = loadState();
  let hiddenByUser = false;
  let toastTimer = 0;
  let nativeAutoplay = false;

  function hasNativeBridge() {
    return !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.arcTools);
  }

  function postNative(action, payload) {
    try {
      if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.arcTools) {
        window.webkit.messageHandlers.arcTools.postMessage(Object.assign({ action }, payload || {}));
      }
    } catch (err) { /* running outside WKWebView */ }
  }

  function saveState() {
    try {
      const toSave = { ...state };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
    } catch (err) { /* storage may be disabled in private WebView; keep in-memory state */ }
    const el = $('#save-state');
    if (el) el.textContent = '方案已保存';
    postNative('state', { windows: state.windows, mode: state.mode, distMode: state.distMode, accent: state.accent });
  }

  function showToast(msg) {
    const t = $('#toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 1800);
  }

  function colorClass(key) { return KEY_CLASS[key] || key; }

  /* ---------------- tabs ---------------- */
  function setTab(tab) {
    if (!['play', 'range', 'ladder', 'shards', 'speed', 'look', 'settings'].includes(tab)) return;
    state.tab = tab;
    const activeTab = (tab === 'range') ? 'play' : tab;
    $$('#tabs .tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === activeTab));
    $$('.tab-panel').forEach((p) => p.classList.toggle('active', p.dataset.panel === tab));
    const body = $('#tab-body');
    if (body) body.scrollTop = 0;
  }

  function syncControlValues() {
    // tabs
    const activeTab = (state.tab === 'range') ? 'play' : state.tab;
    $$('#tabs .tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === activeTab));
    $$('.tab-panel').forEach((p) => p.classList.toggle('active', p.dataset.panel === state.tab));
    // mode & distribution toggles
    $$('#mode-seg button').forEach((b) => b.classList.toggle('active', b.dataset.mode === state.mode));
    $$('#dist-seg button').forEach((b) => b.classList.toggle('active', b.dataset.dist === state.distMode));
    // totals & counts
    const totalEl = $('#total-notes');
    if (totalEl) totalEl.value = state.total;
    const source = state.distMode === 'amount' ? state.amount : state.percent;
    KEYS.forEach((k) => {
      const cnt = $('#cnt-' + k);
      if (cnt) {
        cnt.value = state.distMode === 'amount' ? Math.round(source[k]) : (Math.round(source[k] * 100) / 100);
        cnt.disabled = state.mode !== 'custom';
      }
    });
    if (totalEl) totalEl.disabled = state.mode !== 'custom';
    $$('[data-unit="dist"]').forEach((u) => { u.textContent = state.distMode === 'amount' ? '个' : '%'; });
    const distSeg = $('#dist-seg');
    if (distSeg) distSeg.classList.toggle('disabled', state.mode !== 'custom');
    // offset
    const off = $('#offset-slider');
    if (off) off.value = state.offset;
    // speed
    const sp = $('#speed-slider');
    if (sp) sp.value = state.speed;
    const sv = $('#speed-value');
    if (sv) sv.textContent = (state.speed / 100).toFixed(2) + 'x';
    $$('#speed-presets button').forEach((b) => b.classList.toggle('active', Number(b.dataset.speed) === state.speed));
    // appearance
    document.body.dataset.accent = state.accent;
    $$('#accent-swatches .swatch').forEach((b) => b.classList.toggle('active', b.dataset.accent === state.accent));
    const op = $('#panel-opacity');
    if (op) op.value = state.opacity;
    const opv = $('#panel-opacity-val');
    if (opv) opv.textContent = state.opacity + '%';
    document.documentElement.style.setProperty('--panel-alpha', String(state.opacity / 100));
  }

  function syncRangeControls() {
    KEYS.forEach((k) => {
      const slider = $('#range-' + k);
      const num = $('#num-' + k);
      if (slider) slider.value = state.windows[k];
      if (num) num.value = state.windows[k];
    });
    $$('#preset-row .preset-btn').forEach((b) => {
      const p = A.PRESETS[b.dataset.preset];
      b.classList.toggle('active', !!p && KEYS.every((k) => p[k] === state.windows[k]));
    });
  }

  function updateRangeVisuals() {
    const w = state.windows;
    const pct = (v, domain) => Math.max(0, Math.min(100, (v / domain) * 100)).toFixed(2) + '%';
    const rvW = $('#range-visual');
    if (rvW) {
      const lost = rvW.querySelector('.rv.lost'); if (lost) lost.style.width = '100%';
      const far = rvW.querySelector('.rv.far'); if (far) far.style.width = pct(w.far, w.lost);
      const pure = rvW.querySelector('.rv.pure'); if (pure) pure.style.width = pct(w.pure, w.lost);
      const max = rvW.querySelector('.rv.max'); if (max) max.style.width = pct(w.maxPure, w.lost);
    }
    const bv = $('#bandviz');
    if (bv) {
      const m = bv.querySelector('.bv.lost'); if (m) m.style.width = pct(w.lost, 200);
      const f = bv.querySelector('.bv.far'); if (f) f.style.width = pct(w.far, 200);
      const p = bv.querySelector('.bv.pure'); if (p) p.style.width = pct(w.pure, 200);
      const x = bv.querySelector('.bv.max'); if (x) x.style.width = pct(w.maxPure, 200);
      const marker = bv.querySelector('.bv-marker'); if (marker) marker.style.left = (((state.offset + 200) / 400) * 100).toFixed(2) + '%';
    }
    const chips = $('#range-chips');
    if (chips) {
      chips.innerHTML = '';
      KEYS.forEach((k) => {
        const span = document.createElement('span');
        span.className = 'range-chip ' + colorClass(k);
        span.innerHTML = KEY_LABELS[k] + ' <b>±' + w[k] + ' ms</b>';
        chips.appendChild(span);
      });
    }
    const summary = '±' + w.maxPure + ' / ±' + w.pure + ' / ±' + w.far + ' / ±' + w.lost + ' ms';
    const fw = $('#footer-window'); if (fw) fw.textContent = summary;
    const wf = $('#window-foot'); if (wf) wf.textContent = summary;
    const pm = $('#preview-max'); if (pm) pm.textContent = String(w.maxPure);
    KEYS.forEach((k) => { const r = $('#rule-' + k); if (r) r.textContent = '±' + w[k] + ' ms'; });
  }

  function updateDistribution() {
    const hint = $('#mode-hint'); if (hint) hint.textContent = MODE_TEXT[state.mode].hint;
    const note = $('#mode-note'); if (note) note.textContent = MODE_TEXT[state.mode].note;
    const pill = $('#result-status'); if (pill) pill.textContent = MODE_TEXT[state.mode].pill;
    const warning = $('#dist-warning');
    let pred = null;
    let warnText = '';
    if (state.mode === 'allPM') {
      pred = { maxPure: state.total, pure: 0, far: 0, lost: 0 };
    } else if (state.mode === 'custom') {
      const vals = state.distMode === 'amount' ? state.amount : state.percent;
      const res = A.distributionCounts(state.distMode, vals, state.total);
      if (state.distMode === 'amount') {
        if (!res.valid) {
          warnText = '数量合计 ' + res.sum + ' ≠ 整曲 ' + res.total + ' 音符（差额 ' + (res.diff > 0 ? '+' : '') + res.diff + '）。请调整数值，或切到「百分比」自动归一。';
        }
      } else {
        const pctSum = KEYS.reduce((sum, k) => sum + (Number(vals[k]) || 0), 0);
        if (Math.abs(pctSum - 100) > 0.061) {
          warnText = '百分比合计 ' + (Math.round(pctSum * 100) / 100) + '%，模拟时将按比例归一化到 ' + res.total + ' 个音符。';
        }
      }
      if (res.valid) pred = res.counts;
    } else {
      pred = null;
    }
    if (warning) {
      warning.hidden = !warnText;
      warning.textContent = warnText;
    }
    const single = A.classifyOffset(state.offset, state.windows);
    KEYS.forEach((k) => {
      const p = $('[data-pred="' + k + '"]');
      if (p) p.textContent = pred ? String(pred[k]) : '—';
      const r = $('[data-real="' + k + '"]');
      if (r) {
        if (!state.singleTested) r.textContent = '—';
        else r.textContent = (single.key !== 'ignored' && single.key === k) ? '1' : '0';
      }
    });
    const foot = $('#pred-foot');
    if (foot) {
      if (state.mode === 'custom' && state.distMode === 'amount') foot.textContent = '整曲 ' + state.total + ' 音符 · 数量合计 ' + (state.amount.maxPure + state.amount.pure + state.amount.far + state.amount.lost);
      else foot.textContent = '整曲 ' + state.total + ' 音符';
    }
  }

  function renderNative() {
    const card = $('#native-card');
    if (!card) return;
    const on = hasNativeBridge();
    card.hidden = !on;
    const label = $('#native-autoplay-label');
    if (label) label.textContent = '自动打歌：' + (nativeAutoplay ? '开' : '关');
  }

  function updateSingle() {
    const single = A.classifyOffset(state.offset, state.windows);
    const label = $('#single-label');
    if (label) {
      label.textContent = single.label;
      label.className = 'single-label ' + colorClass(single.key);
    }
    const off = $('#single-offset');
    if (off) {
      let text = '偏移 ' + A.signed(state.offset) + ' ms · ' + single.fastLate;
      if (single.earlyIgnored) text += ' · 击经过早，不会触发';
      else if (single.fastLate === 'JUST') text += ' · 正中';
      off.textContent = text;
    }
    const slider = $('#offset-slider');
    if (slider) { slider.value = state.offset; slider.setAttribute('aria-valuetext', '偏移 ' + A.signed(state.offset) + ' ms'); }
    const bv = $('#bandviz .bv-marker');
    if (bv) bv.style.left = (((state.offset + 200) / 400) * 100).toFixed(2) + '%';
    const out = $('#single-result');
    if (out) out.textContent = JSON.stringify({ label: single.label, offset: single.offsetMs, fastLate: single.fastLate });
    return single;
  }

  function render() {
    syncControlValues();
    syncRangeControls();
    updateRangeVisuals();
    updateSingle();
    updateDistribution();
    renderNative();
  }

  /* ---------------- Event handlers ---------------- */
  function onModeClick(ev) {
    const btn = ev.target.closest('button[data-mode]');
    if (!btn) return;
    state.mode = btn.dataset.mode;
    saveState();
    render();
  }

  function onDistSegClick(ev) {
    const btn = ev.target.closest('button[data-dist]');
    if (!btn) return;
    if (state.mode !== 'custom') { state.mode = 'custom'; }
    const next = btn.dataset.dist;
    if (next === state.distMode) { render(); return; }
    if (next === 'percent') {
      state.percent = A.countsToPercent(state.amount, state.total);
    } else {
      state.amount = A.distributionCounts('percent', state.percent, state.total).counts;
    }
    state.distMode = next;
    saveState();
    render();
  }

  function onDistInput(ev) {
    const target = ev.target;
    if (target.id === 'total-notes') {
      state.mode = 'custom';
      state.total = Math.max(1, Math.min(99999, Math.round(Number(target.value) || 1)));
    } else if (target.matches('#cnt-maxPure,#cnt-pure,#cnt-far,#cnt-lost')) {
      state.mode = 'custom';
      const key = target.id.slice(4);
      const v = Math.max(0, Number(target.value));
      if (!Number.isFinite(v)) return;
      if (state.distMode === 'amount') state.amount[key] = Math.round(v);
      else state.percent[key] = Math.round(v * 100) / 100;
    } else return;
    saveState();
    render();
  }

  function onOffsetInput(ev) {
    state.offset = Math.max(-200, Math.min(200, Math.round(Number(ev.target.value) || 0)));
    state.singleTested = true;
    saveState();
    updateSingle();
    updateDistribution();
  }

  function setOffset(v) {
    const n = Math.max(-200, Math.min(200, Math.round(Number(v) || 0)));
    state.offset = n;
    state.singleTested = true;
    saveState();
    updateSingle();
    updateDistribution();
  }

  function applyWindowValue(key, rawValue, fromSlider) {
    let raw = Number(rawValue);
    if (!Number.isFinite(raw)) raw = state.windows[key];
    raw = Math.round(raw);
    const next = { ...state.windows, [key]: raw };
    const clean = A.sanitizeWindows(next);
    const adjusted = KEYS.some((k) => clean[k] !== next[k]) || clean[key] !== raw;
    state.windows = clean;
    const warning = $('#range-warning');
    if (warning) {
      if (adjusted) {
        warning.hidden = false;
        warning.textContent = '已自动调整边界，保持 MAX PURE < PURE < FAR < LOST。当前：' + clean.maxPure + ' / ' + clean.pure + ' / ' + clean.far + ' / ' + clean.lost + ' ms。';
      } else {
        warning.hidden = true;
        warning.textContent = '';
      }
    }
    saveState();
    syncRangeControls();
    updateRangeVisuals();
    updateSingle();
    updateDistribution();
    return clean;
  }

  function onRangeSlider(ev) {
    const key = ev.target.dataset.key || ev.target.id.replace('range-', '');
    if (KEYS.includes(key)) applyWindowValue(key, ev.target.value, true);
  }

  function onRangeNumber(ev) {
    const key = ev.target.dataset.key || ev.target.id.replace('num-', '');
    if (KEYS.includes(key)) applyWindowValue(key, ev.target.value, false);
  }

  function applyPreset(name) {
    const preset = A.PRESETS[name];
    if (!preset) return;
    state.windows = { ...preset };
    const warning = $('#range-warning'); if (warning) warning.hidden = true;
    saveState();
    syncRangeControls();
    updateRangeVisuals();
    updateSingle();
    updateDistribution();
    showToast('已套用预设：' + state.windows.maxPure + ' / ' + state.windows.pure + ' / ' + state.windows.far + ' / ' + state.windows.lost + ' ms');
  }

  function resetRange(showMsg) {
    state.windows = { ...A.DEFAULT_WINDOWS };
    const warning = $('#range-warning'); if (warning) warning.hidden = true;
    saveState();
    syncRangeControls();
    updateRangeVisuals();
    updateSingle();
    updateDistribution();
    if (showMsg) showToast('判定范围已恢复默认：25 / 50 / 100 / 120 ms');
  }

  function resetAll() {
    state = freshState();
    hiddenByUser = false;
    document.body.classList.remove('ui-hidden');
    try { localStorage.removeItem(STORAGE_KEY); } catch (err) {}
    const warning = $('#range-warning'); if (warning) warning.hidden = true;
    const warning2 = $('#dist-warning'); if (warning2) warning2.hidden = true;
    saveState();
    render();
    showToast('已重置全部设置');
  }

  function hidePanel() {
    hiddenByUser = true;
    if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.arcTools) {
      postNative('hidePanel');
      return;
    }
    document.body.classList.add('ui-hidden');
  }

  function showPanel() {
    hiddenByUser = false;
    document.body.classList.remove('ui-hidden');
  }

  function onVisibilityChange() {
    if (!document.hidden && hiddenByUser) showPanel();
  }

  /* ---------------- wiring ---------------- */
  function wire() {
    $('#tabs').addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-tab]');
      if (b) { setTab(b.dataset.tab); saveState(); }
    });
    $('#mode-seg').addEventListener('click', onModeClick);
    $('#dist-seg').addEventListener('click', onDistSegClick);
    $('#total-notes').addEventListener('input', onDistInput);
    KEYS.forEach((k) => $('#cnt-' + k).addEventListener('input', onDistInput));
    $('#offset-slider').addEventListener('input', onOffsetInput);
    $('#speed-slider').addEventListener('input', (ev) => {
      state.speed = Math.max(25, Math.min(200, Math.round(Number(ev.target.value) || 100)));
      saveState();
      syncControlValues();
      postNative('setSpeed', { rate: state.speed / 100 });
    });
    $('#speed-presets').addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-speed]');
      if (!b) return;
      state.speed = Number(b.dataset.speed);
      saveState();
      syncControlValues();
      postNative('setSpeed', { rate: state.speed / 100 });
    });
    $('#quick-offsets').addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-offset]');
      if (b) setOffset(Number(b.dataset.offset));
    });
    $('#reset-offset').addEventListener('click', () => { state.offset = 0; state.singleTested = false; saveState(); updateSingle(); updateDistribution(); });
    $('#goto-range').addEventListener('click', () => { setTab('range'); saveState(); });
    $('#back-to-play').addEventListener('click', () => { setTab('play'); saveState(); });
    $('#logo-badge').addEventListener('click', () => { if (!hiddenByUser) { setTab('play'); saveState(); } });

    KEYS.forEach((k) => {
      const slider = $('#range-' + k);
      const num = $('#num-' + k);
      slider.addEventListener('input', onRangeSlider);
      num.addEventListener('change', onRangeNumber);
      slider.dataset.key = k;
      num.dataset.key = k;
    });
    $('#preset-row').addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-preset]');
      if (b) applyPreset(b.dataset.preset);
    });
    $('#apply-range').addEventListener('click', () => {
      saveState();
      showToast('已应用：MAX PURE ±' + state.windows.maxPure + ' · PURE ±' + state.windows.pure + ' · FAR ±' + state.windows.far + ' · LOST ±' + state.windows.lost + ' ms');
    });
    $('#reset-range').addEventListener('click', () => resetRange(true));
    $('#settings-reset-range').addEventListener('click', () => resetRange(true));
    $('#settings-reset-all').addEventListener('click', resetAll);

    $('#accent-swatches').addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-accent]');
      if (!b) return;
      state.accent = b.dataset.accent;
      saveState();
      syncControlValues();
    });
    $('#panel-opacity').addEventListener('input', (ev) => {
      state.opacity = Math.max(80, Math.min(100, Math.round(Number(ev.target.value) || 100)));
      saveState();
      syncControlValues();
    });

    ['#hide-panel-btn', '#footer-hide', '#settings-hide'].forEach((sel) => $(sel).addEventListener('click', hidePanel));
    const autoBtn = $('#native-autoplay');
    if (autoBtn) autoBtn.addEventListener('click', () => {
      if (!hasNativeBridge()) return;
      nativeAutoplay = !nativeAutoplay;
      postNative('setAutoplay', { on: nativeAutoplay });
      renderNative();
      showToast('自动打歌：' + (nativeAutoplay ? '开（强制 MAX PURE）' : '关'));
    });
    document.addEventListener('visibilitychange', onVisibilityChange);
    document.addEventListener('webkitvisibilitychange', onVisibilityChange);
    window.addEventListener('focus', () => { if (hiddenByUser) showPanel(); });
  }

  wire();
  render();
  postNative('setSpeed', { rate: state.speed / 100 });

  // Small debug surface for automated smoke tests; not used by UI.
  window.__arcTools = {
    getState: () => JSON.parse(JSON.stringify(state)),
    isHidden: () => hiddenByUser,
    showPanel,
    hidePanel,
    setTab,
    render,
  };
})();
