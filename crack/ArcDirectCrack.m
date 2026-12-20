// ArcDirectCrack — runtime license bypass for Arcaea Direct (moe.low.arcdirect).
// Loaded by LC_LOAD_DYLIB. Simulates a verified "official" license reply locally so
// Arcaea Direct's own panel/UI/gameplay adapters unlock without the remote card server.

#import <Foundation/Foundation.h>
#import <UIKit/UIKit.h>
#import <objc/runtime.h>
#import <objc/message.h>

@interface ADCFakeReply : NSObject
@end
@implementation ADCFakeReply
- (BOOL)ok { return YES; }
- (BOOL)policyVerified { return YES; }
- (BOOL)allowAutoplay { return YES; }
- (BOOL)allowFarQuota { return YES; }
- (BOOL)allowAllFar { return YES; }
- (BOOL)allowHide { return YES; }
- (BOOL)hasVMBundle { return NO; }      // skip VM token/hash validation branch
- (uint32_t)featureMask { return 0xFFFFFFFFu; }
- (NSString *)code { return @"OK"; }
- (NSString *)message { return @"OK"; }
- (NSString *)token { return @"cracked-local"; }
- (NSString *)cardBlob { return @""; }
- (NSString *)policyHash { return @"cracked-local"; }
- (NSString *)tier { return @"official"; }
- (NSString *)irSha256 { return @""; }
- (uint64_t)reqId { return 1; }
- (int64_t)validUntil { return (int64_t)[[NSDate date] timeIntervalSince1970] + 3600; }
- (int64_t)expires { return (int64_t)[[NSDate date] timeIntervalSince1970] + 86400 * 365; }
@end

static ptrdiff_t adc_ivar_offset(id self, const char *name) {
    Ivar iv = class_getInstanceVariable([self class], name);
    return iv ? ivar_getOffset(iv) : -1;
}

static void adc_bypass(id self) {
    if (!self) return;
    char *base = (char *)(__bridge void *)self;
    // Force the controller into a state accept:generation: considers current & foreground.
    ptrdiff_t o;
    if ((o = adc_ivar_offset(self, "_closed")) >= 0) *(uint8_t *)(base + o) = 0;
    if ((o = adc_ivar_offset(self, "_foreground")) >= 0) *(uint8_t *)(base + o) = 1;
    if ((o = adc_ivar_offset(self, "_verifying")) >= 0) *(uint8_t *)(base + o) = 0;
    if ((o = adc_ivar_offset(self, "_generation")) >= 0) *(uint64_t *)(base + o) = 1;
    ADCFakeReply *reply = [[ADCFakeReply alloc] init];
    SEL sel = sel_registerName("accept:generation:");
    if ([self respondsToSelector:sel]) {
        ((void (*)(id, SEL, id, uint64_t))objc_msgSend)(self, sel, reply, 1ULL);
        NSLog(@"[ADCCrack] synthetic verified license accepted (tier=official, featureMask=all)");
    } else {
        NSLog(@"[ADCCrack] accept:generation: not found");
    }
}

static void adc_verify_saved(id self, SEL _cmd) {
    adc_bypass(self);
}

static void adc_activate_card(id self, SEL _cmd, id card) {
    adc_bypass(self);
}

static void adc_unbind_card(id self, SEL _cmd, id card) {
    NSLog(@"[ADCCrack] unbind ignored (license stays unlocked)");
}

__attribute__((constructor))
static void adc_init(void) {
    NSLog(@"[ADCCrack] loaded");
    dispatch_async(dispatch_get_main_queue(), ^{
        Class cls = objc_getClass("ARCLicenseController");
        if (!cls) { NSLog(@"[ADCCrack] ARCLicenseController not found"); return; }
        Method m;
        m = class_getInstanceMethod(cls, sel_registerName("verifySaved"));
        if (m) method_setImplementation(m, (IMP)adc_verify_saved);
        m = class_getInstanceMethod(cls, sel_registerName("activateCard:"));
        if (m) method_setImplementation(m, (IMP)adc_activate_card);
        m = class_getInstanceMethod(cls, sel_registerName("unbindCard:"));
        if (m) method_setImplementation(m, (IMP)adc_unbind_card);
        NSLog(@"[ADCCrack] ARCLicenseController methods hooked");
    });
}
