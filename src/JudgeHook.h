#import <Foundation/Foundation.h>
#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif
uint64_t arc_tools_judge_install(void);
void arc_tools_judge_set_windows(int max_pure_ms, int pure_ms, int far_ms, int lost_ms);
void arc_tools_judge_get_windows(int *max_pure_ms, int *pure_ms, int *far_ms, int *lost_ms);
void arc_tools_judge_set_autoplay(bool on);
bool arc_tools_judge_autoplay(void);
bool arc_tools_judge_is_installed(void);
void arc_tools_judge_set_speed(float rate);
float arc_tools_judge_speed(void);
#ifdef __cplusplus
}
#endif
