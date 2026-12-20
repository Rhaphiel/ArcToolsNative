// ArcToolsNative — time-warp speed hook (ported from XRC's clock approach).
// Arcaea's clock ultimately reads gettimeofday; rebinding it makes the game clock
// (notes, chart, animation) run at the selected rate. 1.00x is a complete no-op.
#import <Foundation/Foundation.h>
#include <sys/time.h>
#include <stdatomic.h>
#include "fishhook.h"

static int (*g_orig_gettimeofday)(struct timeval *, void *) = NULL;
static _Atomic(uint64_t) g_t0_real = 0;
static _Atomic(uint64_t) g_t0_warp = 0;
static _Atomic(uint32_t) g_rate_x1000 = 1000;

static uint64_t arc_real_now_us(void) {
    struct timeval tv = {0};
    if (g_orig_gettimeofday && g_orig_gettimeofday(&tv, NULL) == 0)
        return (uint64_t)tv.tv_sec * 1000000ULL + (uint64_t)tv.tv_usec;
    if (gettimeofday(&tv, NULL) == 0)
        return (uint64_t)tv.tv_sec * 1000000ULL + (uint64_t)tv.tv_usec;
    return 0;
}

static uint64_t arc_warp_now(uint64_t real) {
    uint32_t r = atomic_load_explicit(&g_rate_x1000, memory_order_relaxed);
    if (r >= 999 && r <= 1001) return real;
    uint64_t tr = atomic_load(&g_t0_real), tw = atomic_load(&g_t0_warp);
    if (tr == 0 || real <= tr) return tw ? tw : real;
    return tw + (uint64_t)((double)(real - tr) * ((double)r / 1000.0));
}

void arc_clock_set_rate(double rate) {
    if (!(rate >= 0.25 && rate <= 2.0)) rate = 1.0;
    uint64_t now = arc_real_now_us();
    uint64_t warp = arc_warp_now(now);
    atomic_store(&g_t0_real, now);
    atomic_store(&g_t0_warp, warp ? warp : now);
    atomic_store(&g_rate_x1000, (uint32_t)(rate * 1000.0 + 0.5));
    NSLog(@"[ArcTools] clock rate = %.2f", rate);
}

static int arc_gettimeofday(struct timeval *tv, void *tz) {
    int r = g_orig_gettimeofday ? g_orig_gettimeofday(tv, tz) : gettimeofday(tv, tz);
    if (r != 0 || !tv) return r;
    uint32_t rate = atomic_load_explicit(&g_rate_x1000, memory_order_relaxed);
    if (rate >= 999 && rate <= 1001) return r;
    uint64_t real = (uint64_t)tv->tv_sec * 1000000ULL + (uint64_t)tv->tv_usec;
    uint64_t warp = arc_warp_now(real);
    tv->tv_sec = (time_t)(warp / 1000000ULL);
    tv->tv_usec = (suseconds_t)(warp % 1000000ULL);
    return r;
}

void arc_clock_install(void) {
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        struct rebinding rs[1] = {
            { "gettimeofday", (void *)arc_gettimeofday, (void **)&g_orig_gettimeofday },
        };
        int rc = rebind_symbols(rs, 1);
        NSLog(@"[ArcTools] gettimeofday hook rc=%d orig=%p", rc, g_orig_gettimeofday);
    });
}
