#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>
#import <QuartzCore/QuartzCore.h>
#import "WebAssets.h"
#import "JudgeHook.h"

extern void arc_clock_install(void);
extern void arc_clock_set_rate(double rate);

// Minimal pass-through host view: transparent areas outside WKWebView must not eat game touches.
@interface ArcPassthroughView : UIView
@end
@implementation ArcPassthroughView
- (UIView *)hitTest:(CGPoint)point withEvent:(UIEvent *)event {
    UIView *v = [super hitTest:point withEvent:event];
    return (v == self) ? nil : v;
}
@end

@interface ArcToolsOverlayController : UIViewController <WKScriptMessageHandler>
@property (nonatomic, strong) WKWebView *webView;
@property (nonatomic, strong) UIButton *bubble;
@end

@implementation ArcToolsOverlayController

- (void)loadView {
    self.view = [[ArcPassthroughView alloc] initWithFrame:UIScreen.mainScreen.bounds];
    self.view.backgroundColor = UIColor.clearColor;
    self.view.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
}

- (void)viewDidLoad {
    [super viewDidLoad];
    WKWebViewConfiguration *cfg = [[WKWebViewConfiguration alloc] init];
    cfg.defaultWebpagePreferences.allowsContentJavaScript = YES;
    cfg.allowsInlineMediaPlayback = YES;
    WKUserContentController *ucc = [[WKUserContentController alloc] init];
    [ucc addScriptMessageHandler:self name:@"arcTools"];
    cfg.userContentController = ucc;

    // Injected CSS turns the browser demo into a floating panel; the bubble is native UIKit.
    NSString *css = @"document.documentElement.style.background='transparent';"
        "document.body.style.background='transparent';"
        "var st=document.createElement('style');"
        "st.textContent='html,body,.app{background:transparent!important}"
        ".scene-bg{display:none!important}"
        ".app{padding:0!important;background:transparent!important}"
        ".panel{width:100vw!important;height:100vh!important;border-radius:26px!important}"
        ".logo-badge{display:none!important}"
        ".panel{pointer-events:auto!important}'"
        ";document.head.appendChild(st);";
    WKUserScript *us = [[WKUserScript alloc] initWithSource:css injectionTime:WKUserScriptInjectionTimeAtDocumentEnd forMainFrameOnly:YES];
    [ucc addUserScript:us];

    self.webView = [[WKWebView alloc] initWithFrame:self.view.bounds configuration:cfg];
    self.webView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    self.webView.backgroundColor = UIColor.clearColor;
    self.webView.opaque = NO;
    self.webView.scrollView.backgroundColor = UIColor.clearColor;
    self.webView.scrollView.scrollEnabled = NO;
    self.webView.scrollView.bounces = NO;
    self.webView.scrollView.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;
    [self.view addSubview:self.webView];
    [self.webView loadHTMLString:[NSString stringWithUTF8String:kArcToolsHTML] baseURL:nil];

    self.bubble = [UIButton buttonWithType:UIButtonTypeCustom];
    self.bubble.translatesAutoresizingMaskIntoConstraints = NO;
    [self.bubble setTitle:@"A" forState:UIControlStateNormal];
    [self.bubble setTitleColor:UIColor.whiteColor forState:UIControlStateNormal];
    self.bubble.titleLabel.font = [UIFont systemFontOfSize:34 weight:UIFontWeightHeavy];
    self.bubble.backgroundColor = [UIColor colorWithRed:0.42 green:0.29 blue:0.56 alpha:1.0];
    self.bubble.layer.cornerRadius = 16;
    self.bubble.layer.borderWidth = 2;
    self.bubble.layer.borderColor = [UIColor colorWithWhite:1 alpha:0.85].CGColor;
    self.bubble.layer.shadowColor = [UIColor blackColor].CGColor;
    self.bubble.layer.shadowOpacity = 0.45;
    self.bubble.layer.shadowRadius = 12;
    self.bubble.layer.shadowOffset = CGSizeMake(0, 6);
    [self.bubble addTarget:self action:@selector(showOverlay) forControlEvents:UIControlEventTouchUpInside];
    self.bubble.hidden = YES;
    [self.view addSubview:self.bubble];
    [NSLayoutConstraint activateConstraints:@[
        [self.bubble.centerXAnchor constraintEqualToAnchor:self.view.centerXAnchor],
        [self.bubble.topAnchor constraintEqualToAnchor:self.view.topAnchor constant:4],
        [self.bubble.widthAnchor constraintEqualToConstant:56],
        [self.bubble.heightAnchor constraintEqualToConstant:56],
    ]];
}

- (void)viewDidLayoutSubviews {
    [super viewDidLayoutSubviews];
    if (self.webView.hidden) return;
    CGRect b = self.view.bounds;
    CGFloat w = MIN(1260.0, b.size.width - 32.0);
    CGFloat h = MIN(760.0, b.size.height - 28.0);
    self.webView.frame = CGRectMake((b.size.width - w) * 0.5, (b.size.height - h) * 0.5, w, h);
}

- (void)hideOverlay {
    self.webView.hidden = YES;
    self.bubble.hidden = NO;
    NSLog(@"[ArcTools] overlay hidden; bubble shown");
}

- (void)showOverlay {
    self.webView.hidden = NO;
    self.bubble.hidden = YES;
    [self.view setNeedsLayout];
    [self.view layoutIfNeeded];
    [self.webView evaluateJavaScript:@"window.__arcTools && window.__arcTools.showPanel();" completionHandler:nil];
    NSLog(@"[ArcTools] overlay shown");
}

- (void)userContentController:(WKUserContentController *)userContentController didReceiveScriptMessage:(WKScriptMessage *)message {
    if (![message.name isEqualToString:@"arcTools"] || ![message.body isKindOfClass:NSDictionary.class]) return;
    NSDictionary *d = (NSDictionary *)message.body;
    NSString *action = d[@"action"];
    if ([action isEqualToString:@"hidePanel"]) {
        [self hideOverlay];
    } else if ([action isEqualToString:@"state"]) {
        NSDictionary *w = d[@"windows"];
        if ([w isKindOfClass:NSDictionary.class]) {
            arc_tools_judge_set_windows([w[@"maxPure"] intValue], [w[@"pure"] intValue], [w[@"far"] intValue], [w[@"lost"] intValue]);
        }
        NSLog(@"[ArcTools] state from web: %@", d);
    } else if ([action isEqualToString:@"setAutoplay"]) {
        arc_tools_judge_set_autoplay([d[@"on"] boolValue]);
    } else if ([action isEqualToString:@"setWindows"]) {
        arc_tools_judge_set_windows([d[@"maxPure"] intValue], [d[@"pure"] intValue], [d[@"far"] intValue], [d[@"lost"] intValue]);
    } else if ([action isEqualToString:@"setSpeed"]) {
        arc_tools_judge_set_speed([d[@"rate"] floatValue]);
        arc_clock_set_rate([d[@"rate"] floatValue]);
    } else {
        NSLog(@"[ArcTools] bridge %@: %@", action, d);
    }
}
@end

static UIWindow *gArcToolsWindow = nil;
static ArcToolsOverlayController *gArcToolsController = nil;

static void arcToolsInstallOverlay(void) {
    if (gArcToolsWindow != nil) return;
    if (NSThread.isMainThread == NO) {
        dispatch_async(dispatch_get_main_queue(), ^{ arcToolsInstallOverlay(); });
        return;
    }
    UIWindow *win = nil;
    if (@available(iOS 13.0, *)) {
        for (UIScene *scene in UIApplication.sharedApplication.connectedScenes) {
            if (scene.activationState == UISceneActivationStateForegroundActive && [scene isKindOfClass:UIWindowScene.class]) {
                win = [[UIWindow alloc] initWithWindowScene:(UIWindowScene *)scene];
                break;
            }
        }
    }
    if (win == nil) win = [[UIWindow alloc] initWithFrame:UIScreen.mainScreen.bounds];
    win.frame = UIScreen.mainScreen.bounds;
    win.backgroundColor = UIColor.clearColor;
    win.windowLevel = UIWindowLevelAlert + 20;
    gArcToolsController = [[ArcToolsOverlayController alloc] init];
    win.rootViewController = gArcToolsController;
    win.hidden = NO;
    gArcToolsWindow = win;
    NSLog(@"[ArcTools] native overlay window installed");
    // A second attempt after launch is cheap and helps when the first call happens before the scene is active.
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(2.0 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
        if (gArcToolsWindow.hidden) gArcToolsWindow.hidden = NO;
    });
}

__attribute__((constructor))
static void arcToolsInit(void) {
    NSLog(@"[ArcTools] dylib loaded");
    arc_tools_judge_install();
    arc_clock_install();
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(1.2 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
        arcToolsInstallOverlay();
        // Retry if the foreground scene was not ready yet.
        for (int i = 0; i < 5 && gArcToolsWindow == nil; i++) {
            dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(1.0 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{ arcToolsInstallOverlay(); });
        }
    });
}
