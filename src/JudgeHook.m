// ArcToolsNative — actual Arcaea iOS 7.3.1 judge kernel hook.
//
// 7.3.1 locations (verified by disassembly of ArcDark-7.3.1 Arc-mobile):
//   judge entry  VA 0x10093F480  file 0x93F480  (same 12-byte prologue as Xrcdemo's 7.0.255)
//   commit       VA 0x100AF3040  (6 args: stats, note, grade, dir, judge_time, input_time)
//   commit_ln    VA 0x100AF2E64
//   note_group+0x30 clock; clock+0x2d flag; +0x20/+0x28 alt clock; +0x34/+0x28 normal clock
//   note+0x18 note time; note_group+0x38 stats; +0x40 fx object
//
// The static injector writes a 40-byte trampoline at 0x1014D3000 and a 24-byte slot at
// 0x1016BB000; the trampoline jumps here when the handler pointer is non-zero.

#import "JudgeHook.h"
#import <mach-o/dyld.h>
#import <stdatomic.h>
#import <string.h>

static const uint64_t kJudgeEntryOff = 0x93F480ULL;
static const uint64_t kCommitOff     = 0xAF3040ULL;
static const uint64_t kCommitLnOff   = 0xAF2E64ULL;
static const uint64_t kSlotOff       = 0x16BB000ULL;
static const uint64_t kSlotOrigVA    = 0x10093F480ULL;

static uint64_t gImageBase = 0;
static _Atomic(bool) gInstalled = false;
static _Atomic(int) gTh[4] = {25, 50, 100, 120}; // maxPure, pure, far, lost (ms)
static _Atomic(bool) gAutoplay = false;
static _Atomic(float) gSpeed = 1.0f;

static inline uint64_t rd64(uint64_t a) { return *(const volatile uint64_t *)a; }
static inline int32_t rd32(uint64_t a) { return *(const volatile int32_t *)a; }
static inline uint8_t rd8(uint64_t a) { return *(const volatile uint8_t *)a; }

typedef uint64_t (*Fn1)(uint64_t);
typedef void (*Fx0)(uint64_t, uint64_t);
typedef void (*Fx1)(uint64_t, uint64_t, uint64_t, uint64_t);
typedef uint64_t (*CommitFn)(uint64_t, uint64_t, uint64_t, uint64_t, uint64_t, uint64_t);
typedef uint64_t (*CommitLnFn)(uint64_t, uint64_t, uint64_t);

static inline void commit_pure(uint64_t ng, uint64_t note, int32_t judge_time) {
    uint64_t stats = rd64(ng + 0x38);
    uint64_t fx = rd64(ng + 0x40);
    if (stats && gImageBase) {
        CommitFn commit = (CommitFn)(gImageBase + kCommitOff);
        commit(stats, note, 0, 0, (uint64_t)(uint32_t)judge_time, 0xFFFFFFFFULL);
    }
    if (fx) {
        uint64_t vt = rd64(fx);
        Fx1 f1 = vt ? (Fx1)rd64(vt + 8) : NULL;
        if (f1) f1(fx, note, 0, 0);
    }
}

static uint64_t arc_tools_judge_handler(uint64_t ng, uint64_t note, int64_t ts, uint64_t a6) {
    (void)a6;
    if (!ng || !note || !gImageBase) return 0;

    // The same two pre-gates as the original 7.3.1 judge kernel at 0x93F4A0..0x93F4C4.
    uint64_t vt = rd64(note);
    if (vt) {
        Fn1 g1 = (Fn1)rd64(vt + 0x40);
        if (g1 && (g1(note) & 1)) return 0;
        Fn1 g2 = (Fn1)rd64(vt + 0x30);
        if (g2 && (g2(note) & 1)) return 0;
    }

    const int32_t note_ms = rd32(note + 0x18);
    const uint64_t clk = rd64(ng + 0x30);
    if (!clk) return 0;

    int32_t delta = 0;
    int32_t dir = 0;
    int32_t w4 = 0;
    uint32_t dirv = 0;
    if (rd8(clk + 0x2d) == 1) {
        int32_t cur = rd32(clk + 0x20);
        int32_t base = rd32(clk + 0x28);
        int32_t d = note_ms - cur + base;
        delta = d < 0 ? -d : d;
        w4 = cur - base;
        dirv = (uint32_t)w4;
        dir = (w4 >= note_ms) ? 2 : 1;
    } else {
        int32_t cur = rd32(clk + 0x34);
        int32_t base = rd32(clk + 0x28);
        int32_t lead = cur > 0 ? 0 : 3000;
        int32_t d = note_ms - cur + base + lead;
        delta = d < 0 ? -d : d;
        int32_t lead2 = cur > 0 ? 0 : -3000;
        w4 = (cur - base) + lead2;
        dirv = (uint32_t)w4;
        dir = (w4 >= note_ms) ? 2 : 1;
    }

    // Autoplay: force every judged/missed note to MAX PURE at its exact note time.
    if (atomic_load_explicit(&gAutoplay, memory_order_relaxed)) {
        commit_pure(ng, note, note_ms);
        return 1;
    }

    const int t_max = atomic_load_explicit(&gTh[0], memory_order_relaxed);
    const int t_pure = atomic_load_explicit(&gTh[1], memory_order_relaxed);
    const int t_far = atomic_load_explicit(&gTh[2], memory_order_relaxed);
    const int t_lost = atomic_load_explicit(&gTh[3], memory_order_relaxed);
    int grade = -1;
    if (delta < t_max) grade = 0;          // MAX PURE
    else if (delta < t_pure) grade = 1;    // PURE
    else if (delta < t_far) grade = 2;     // FAR
    else if (delta <= t_lost) grade = 3;   // LOST / near-miss LN path

    uint64_t stats = rd64(ng + 0x38);
    uint64_t fx = rd64(ng + 0x40);
    if (grade == 3) {
        if (stats) {
            CommitLnFn commit_ln = (CommitLnFn)(gImageBase + kCommitLnOff);
            commit_ln(stats, note, (uint64_t)dirv);
        }
        if (fx) {
            uint64_t fvt = rd64(fx);
            Fx0 f0 = fvt ? (Fx0)rd64(fvt) : NULL;
            if (f0) f0(fx, note);
        }
        return 1;
    }
    if (grade >= 0) {
        if (stats) {
            CommitFn commit = (CommitFn)(gImageBase + kCommitOff);
            uint64_t a4 = (grade == 0) ? 0 : (uint64_t)(uint32_t)dir;
            commit(stats, note, (uint64_t)(uint32_t)grade, a4, (uint64_t)(uint32_t)w4, (uint64_t)ts);
        }
        if (fx) {
            uint64_t fvt = rd64(fx);
            Fx1 f1 = fvt ? (Fx1)rd64(fvt + 8) : NULL;
            if (f1) f1(fx, note, (uint64_t)(uint32_t)grade, (uint64_t)(uint32_t)dir);
        }
        return 1;
    }
    return 0;
}

uint64_t arc_tools_judge_install(void) {
    if (atomic_load(&gInstalled)) return gImageBase;
    uintptr_t hdr = (uintptr_t)_dyld_get_image_header(0);
    if (!hdr) return 0;
    gImageBase = (uint64_t)hdr;
    uint64_t slot = gImageBase + kSlotOff;
    // Only arm the handler if the static patcher put our slot marker there.
    if (*(volatile uint64_t *)(uintptr_t)(slot + 8) != gImageBase + kJudgeEntryOff) {
        NSLog(@"[ArcTools] judge slot not prepared (base=%#llx slot_orig=%#llx)", gImageBase, *(volatile uint64_t *)(uintptr_t)(slot + 8));
        return 0;
    }
    *(volatile uint64_t *)(uintptr_t)slot = (uint64_t)(uintptr_t)&arc_tools_judge_handler;
    atomic_store(&gInstalled, true);
    NSLog(@"[ArcTools] judge hook installed: entry=%#llx commit=%#llx commit_ln=%#llx", gImageBase + kJudgeEntryOff, gImageBase + kCommitOff, gImageBase + kCommitLnOff);
    return gImageBase;
}

bool arc_tools_judge_is_installed(void) { return atomic_load(&gInstalled); }

void arc_tools_judge_set_windows(int max_pure_ms, int pure_ms, int far_ms, int lost_ms) {
    if (max_pure_ms < 1) max_pure_ms = 1;
    if (pure_ms <= max_pure_ms) pure_ms = max_pure_ms + 1;
    if (far_ms <= pure_ms) far_ms = pure_ms + 1;
    if (lost_ms <= far_ms) lost_ms = far_ms + 1;
    atomic_store(&gTh[0], max_pure_ms);
    atomic_store(&gTh[1], pure_ms);
    atomic_store(&gTh[2], far_ms);
    atomic_store(&gTh[3], lost_ms);
}

void arc_tools_judge_get_windows(int *max_pure_ms, int *pure_ms, int *far_ms, int *lost_ms) {
    if (max_pure_ms) *max_pure_ms = atomic_load(&gTh[0]);
    if (pure_ms) *pure_ms = atomic_load(&gTh[1]);
    if (far_ms) *far_ms = atomic_load(&gTh[2]);
    if (lost_ms) *lost_ms = atomic_load(&gTh[3]);
}

void arc_tools_judge_set_autoplay(bool on) {
    atomic_store(&gAutoplay, on);
    NSLog(@"[ArcTools] autoplay=%d", on ? 1 : 0);
}

bool arc_tools_judge_autoplay(void) { return atomic_load(&gAutoplay); }

void arc_tools_judge_set_speed(float rate) {
    if (!(rate >= 0.25f && rate <= 2.0f)) rate = 1.0f;
    atomic_store(&gSpeed, rate);
}

float arc_tools_judge_speed(void) { return atomic_load(&gSpeed); }
