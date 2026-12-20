TARGET = iphone:clang:latest:14.0
ARCHS = arm64

LIBRARY_NAME = ArcDirectCrack
ArcDirectCrack_FILES = ArcDirectCrack.m
ArcDirectCrack_CFLAGS = -fobjc-arc
ArcDirectCrack_LDFLAGS = -framework Foundation -framework UIKit -Xlinker -not_for_dyld_shared_cache

include $(THEOS)/makefiles/common.mk
include $(THEOS_MAKE_PATH)/library.mk
