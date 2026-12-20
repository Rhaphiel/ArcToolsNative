TARGET = iphone:clang:latest:14.0
ARCHS = arm64

LIBRARY_NAME = ArcToolsNative
ArcToolsNative_FILES = src/Tweak.m src/JudgeHook.m src/ClockHook.m src/fishhook.c
ArcToolsNative_CFLAGS = -fobjc-arc -Isrc
ArcToolsNative_LDFLAGS = -framework UIKit -framework WebKit -framework QuartzCore -Xlinker -not_for_dyld_shared_cache

include $(THEOS)/makefiles/common.mk
include $(THEOS_MAKE_PATH)/library.mk
