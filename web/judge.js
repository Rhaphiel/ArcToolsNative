/* Arcaea 判定范围 / 模拟判定核心（纯函数，可在浏览器与 Node 中复用）。
 * 设计参考 rank-finale 的 PjskJudge：把判定表数据化、按偏移分类并保留 FAST/LATE，
 * 但这里使用 Arcaea 的 ± 对称窗口（默认 25 / 50 / 100 / 120ms）。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ArcJudge = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DEFAULT_WINDOWS = Object.freeze({ maxPure: 25, pure: 50, far: 100, lost: 120 });
  const PRESETS = Object.freeze({
    default: Object.freeze({ maxPure: 25, pure: 50, far: 100, lost: 120 }),
    maxPure40: Object.freeze({ maxPure: 40, pure: 65, far: 110, lost: 140 }),
    wide: Object.freeze({ maxPure: 40, pure: 80, far: 140, lost: 180 }),
    strict: Object.freeze({ maxPure: 15, pure: 35, far: 70, lost: 95 }),
  });
  const LABELS = { maxPure: 'MAX PURE', pure: 'PURE', far: 'FAR', lost: 'LOST', ignored: '过早未反应' };
  const LIMITS = Object.freeze({ maxPure: [5, 150], pure: [6, 200], far: [7, 250], lost: [8, 300] });

  function clampInt(value, fallback, min, max) {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  }

  /** 将任意输入规范成严格递增的四个窗口：maxPure < pure < far < lost。 */
  function sanitizeWindows(input) {
    const src = input || {};
    const maxPure = clampInt(src.maxPure, DEFAULT_WINDOWS.maxPure, LIMITS.maxPure[0], LIMITS.maxPure[1]);
    const pure = clampInt(src.pure, Math.max(maxPure + 1, DEFAULT_WINDOWS.pure), maxPure + 1, Math.max(maxPure + 1, LIMITS.pure[1]));
    const far = clampInt(src.far, Math.max(pure + 1, DEFAULT_WINDOWS.far), pure + 1, Math.max(pure + 1, LIMITS.far[1]));
    const lost = clampInt(src.lost, Math.max(far + 1, DEFAULT_WINDOWS.lost), far + 1, Math.max(far + 1, LIMITS.lost[1]));
    return { maxPure, pure, far, lost };
  }

  function signed(ms) {
    const n = Math.round(Number(ms) || 0);
    return (n > 0 ? '+' : '') + n;
  }

  /**
   * Arcaea 的击中误差语义（与截图文档一致）：
   *  - |offset| <= maxPure → MAX PURE
   *  - |offset| <= pure    → PURE
   *  - |offset| <= far     → FAR
   *  - |offset| <= lost    → LOST
   *  - offset < -lost      → 击经过早，不触发（不会记 LOST）
   *  - offset > +lost      → LOST（过晚/未击中）
   */
  function classifyOffset(offsetMs, windows) {
    const w = sanitizeWindows(windows);
    const offset = Math.round(Number(offsetMs) || 0);
    const abs = Math.abs(offset);
    let key;
    if (abs <= w.maxPure) key = 'maxPure';
    else if (abs <= w.pure) key = 'pure';
    else if (abs <= w.far) key = 'far';
    else if (abs <= w.lost) key = 'lost';
    else key = offset < 0 ? 'ignored' : 'lost';
    const fastLate = offset < 0 ? 'FAST' : offset > 0 ? 'LATE' : 'JUST';
    return {
      key,
      label: LABELS[key],
      offsetMs: offset,
      fastLate,
      earlyIgnored: key === 'ignored',
      windowMs: key === 'ignored' ? w.lost : w[key],
      windows: w,
    };
  }

  function roundCountsToTotal(values, total) {
    const keys = ['maxPure', 'pure', 'far', 'lost'];
    const safeTotal = Math.max(0, Math.round(Number(total) || 0));
    const raw = keys.map((k) => Math.max(0, Number(values && values[k]) || 0));
    const sum = raw.reduce((a, b) => a + b, 0);
    if (!sum || !safeTotal) return { maxPure: 0, pure: 0, far: 0, lost: 0 };
    const exact = raw.map((v) => (v / sum) * safeTotal);
    const out = exact.map(Math.floor);
    let left = safeTotal - out.reduce((a, b) => a + b, 0);
    const order = exact.map((v, i) => ({ i, frac: v - Math.floor(v) })).sort((a, b) => b.frac - a.frac);
    for (let j = 0; j < order.length && left > 0; j += 1) {
      out[order[j].i] += 1;
      left -= 1;
    }
    return { maxPure: out[0], pure: out[1], far: out[2], lost: out[3] };
  }

  /**
   * 自定义判定分布：
   *  - amount: 四个数量直接使用；若总和 != 总音符数，返回 valid:false + 差额
   *  - percent: 按比例重分配到总音符数（最大余数法，保证合计=total）
   */
  function distributionCounts(mode, values, total) {
    const safeTotal = Math.max(0, Math.round(Number(total) || 0));
    const src = values || {};
    if (mode === 'amount') {
      const out = {
        maxPure: Math.max(0, Math.round(Number(src.maxPure) || 0)),
        pure: Math.max(0, Math.round(Number(src.pure) || 0)),
        far: Math.max(0, Math.round(Number(src.far) || 0)),
        lost: Math.max(0, Math.round(Number(src.lost) || 0)),
      };
      const sum = out.maxPure + out.pure + out.far + out.lost;
      return { counts: out, sum, total: safeTotal, valid: sum === safeTotal, diff: safeTotal - sum };
    }
    const counts = roundCountsToTotal(src, safeTotal);
    return { counts, sum: counts.maxPure + counts.pure + counts.far + counts.lost, total: safeTotal, valid: true, diff: 0 };
  }

  /** 把 amount 分布切到 percent 时，用当前数量/总数换算一个好看的百分比。 */
  function countsToPercent(counts, total) {
    const t = Math.max(1, Number(total) || 1);
    return {
      maxPure: +(((Number(counts.maxPure) || 0) / t) * 100).toFixed(2),
      pure: +(((Number(counts.pure) || 0) / t) * 100).toFixed(2),
      far: +(((Number(counts.far) || 0) / t) * 100).toFixed(2),
      lost: +(((Number(counts.lost) || 0) / t) * 100).toFixed(2),
    };
  }

  /** PJSK 式采样模拟：按 N(0, sd) 生成偏移，用当前自定义窗口分类。 */
  function simulateSamples(total, windows, sdMs, rng) {
    const n = Math.max(0, Math.min(200000, Math.round(Number(total) || 0)));
    const sd = Math.max(1, Number(sdMs) || 24);
    const rand = typeof rng === 'function' ? rng : Math.random;
    const counts = { maxPure: 0, pure: 0, far: 0, lost: 0, ignored: 0 };
    for (let i = 0; i < n; i += 1) {
      // Box-Muller
      let u = 0; let v = 0;
      while (u === 0) u = rand();
      while (v === 0) v = rand();
      const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
      const off = Math.max(-400, Math.min(400, Math.round(z * sd)));
      counts[classifyOffset(off, windows).key] += 1;
    }
    return counts;
  }

  return {
    DEFAULT_WINDOWS, PRESETS, LABELS, LIMITS,
    sanitizeWindows, classifyOffset, distributionCounts, countsToPercent, simulateSamples, signed,
  };
});
