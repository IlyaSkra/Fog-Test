#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>
#if __has_include(<GameController/GameController.h>)
#import <GameController/GameController.h>
#define FOG_GAMECONTROLLER 1
#endif

static NSURL *resource(NSString *name, NSString *extension) {
    return [[NSBundle mainBundle] URLForResource:name withExtension:extension subdirectory:@"Web"];
}

static NSString *script(NSString *name) {
    NSURL *url = resource(name, @"js");
    return url ? [NSString stringWithContentsOfURL:url encoding:NSUTF8StringEncoding error:NULL] : nil;
}

// The bridge has a single fixed preferences key. No URL, web requests or input history.
static BOOL streamURL(NSURL *url);
static BOOL computerPage(NSURL *url);
@interface PadPreferences : NSObject <WKScriptMessageHandlerWithReply>
@end
@implementation PadPreferences
- (void)userContentController:(WKUserContentController *)controller
      didReceiveScriptMessage:(WKScriptMessage *)message
                 replyHandler:(void (^)(id, NSString *))reply {
    NSURL *url = message.frameInfo.request.URL;
    BOOL test = url.isFileURL && [url.path isEqualToString:resource(@"test", @"html").path];
    if (!message.frameInfo.isMainFrame || (!test && !streamURL(url)) ||
        ![message.body isKindOfClass:[NSString class]]) {
        reply(nil, @"Unavailable");
        return;
    }
    NSString *value = message.body;
    NSUserDefaults *defaults = [NSUserDefaults standardUserDefaults];
    NSString *key = @"FogPad.layouts.v1";
    if ([value isEqualToString:@"read"]) {
        reply([defaults stringForKey:key] ?: @"", nil);
    } else if (value.length < 64000 && [value hasPrefix:@"{"]) {
        [defaults setObject:value forKey:key];
        reply(@"ok", nil);
    } else {
        reply(nil, @"Invalid settings");
    }
}
@end

static void addPadStorage(WKWebViewConfiguration *config, WKContentWorld *world) {
    [config.userContentController addScriptMessageHandlerWithReply:[PadPreferences new]
                                                     contentWorld:world name:@"fogPad"];
}

// App-owned fullscreen: keep the same WKWebView and its live connection.
// No WebKit/AVKit fullscreen presentation is created, so its swipe-to-dismiss
// recognizer is never involved. The explicit native exit button stays visible.
@interface FogScreenController : UIViewController
@property (nonatomic, strong) WKWebView *browser;
@property (nonatomic, strong) UIButton *screenExit;
@property (nonatomic) BOOL gameScreen;
@property (nonatomic) BOOL savedWebSwipe;
@property (nonatomic) BOOL savedPopSwipe;
@property (nonatomic) UIScrollViewContentInsetAdjustmentBehavior savedInsetBehavior;
@property (nonatomic) NSUInteger screenRequest;
@property (nonatomic) BOOL ownsIdleTimer;
@property (nonatomic) BOOL safeInsetsSent;
@property (nonatomic) BOOL hapticVisible;
@property (nonatomic) UIEdgeInsets lastSafeInsets;
#if FOG_GAMECONTROLLER
@property (nonatomic, strong) NSTimer *hardwareTimer;
@property (nonatomic, copy) NSString *lastHardwarePacket;
@property (nonatomic) NSTimeInterval lastHardwareSend;
@property (nonatomic) BOOL hardwarePending;
@property (nonatomic) BOOL hardwareObserving;
@property (nonatomic) NSUInteger hardwareEpoch;
- (void)hardwareChanged:(NSNotification *)note;
- (void)stopHardwareTimer;
#endif
- (void)updateStreamAwake:(BOOL)active;
- (void)installBrowser:(WKWebView *)web;
- (void)toggleGameScreen;
- (void)exitGameScreen;
- (WKContentWorld *)screenWorld;
@end

@interface FogNavigationController : UINavigationController
@end

@implementation FogNavigationController
- (UIViewController *)childViewControllerForStatusBarHidden { return self.topViewController; }
- (UIViewController *)childViewControllerForScreenEdgesDeferringSystemGestures { return self.topViewController; }
@end

@implementation FogScreenController
@synthesize browser = _browser;
// Access to the embedded WKWebView must not depend on the asynchronous push
// transition. Before 0.3.1 the view getter implicitly loaded the controller.
- (WKWebView *)browser {
    if (!_browser) [self loadViewIfNeeded];
    return _browser;
}
- (WKContentWorld *)screenWorld { return [WKContentWorld pageWorld]; }

- (void)installBrowser:(WKWebView *)web {
    UIView *container = [[UIView alloc] initWithFrame:CGRectZero];
    container.backgroundColor = [UIColor blackColor];
    self.browser = web;
    web.frame = container.bounds;
    web.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    [container addSubview:web];

    UIButton *exit = [UIButton buttonWithType:UIButtonTypeSystem];
    [exit setTitle:@"×" forState:UIControlStateNormal];
    exit.titleLabel.font = [UIFont systemFontOfSize:24 weight:UIFontWeightMedium];
    // Keep the native escape control compact; it does not reserve a video row.
    [exit setTitleColor:[UIColor whiteColor] forState:UIControlStateNormal];
    exit.backgroundColor = [UIColor colorWithWhite:0 alpha:0.72];
    exit.accessibilityLabel = @"Выйти из полноэкранного режима";
    [exit addTarget:self action:@selector(exitGameScreen) forControlEvents:UIControlEventTouchUpInside];
    exit.hidden = YES;
    self.screenExit = exit;
    [container addSubview:exit];
    self.view = container;
}

- (BOOL)prefersStatusBarHidden { return self.gameScreen; }
- (UIRectEdge)preferredScreenEdgesDeferringSystemGestures {
    return self.gameScreen ? UIRectEdgeAll : UIRectEdgeNone;
}
- (void)viewDidLayoutSubviews {
    [super viewDidLayoutSubviews];
    CGRect bounds = self.view.bounds;
    UIEdgeInsets safe = self.view.safeAreaInsets;
    // The full-size video may extend behind the notch; the controls must not.
    self.screenExit.frame = CGRectMake(CGRectGetMaxX(bounds) - MAX(8, safe.right) - 44,
        MAX(6, safe.top), 44, 44);
    if (self.gameScreen && (!self.safeInsetsSent || !UIEdgeInsetsEqualToEdgeInsets(safe,self.lastSafeInsets))) {
        self.safeInsetsSent = YES;
        self.lastSafeInsets = safe;
        NSString *js = [NSString stringWithFormat:@"window.fogSetSafeInsets?.(%g,%g,%g,%g)",
            (double)safe.top,(double)safe.right,(double)safe.bottom,(double)safe.left];
        [self.browser evaluateJavaScript:js inFrame:nil inContentWorld:[self screenWorld] completionHandler:nil];
    }
}
- (void)applyGameScreen:(BOOL)enabled {
    if (self.gameScreen == enabled) return;
    UINavigationController *navigation = self.navigationController;
    if (enabled) {
        self.savedWebSwipe = self.browser.allowsBackForwardNavigationGestures;
        self.savedPopSwipe = navigation.interactivePopGestureRecognizer.enabled;
        self.savedInsetBehavior = self.browser.scrollView.contentInsetAdjustmentBehavior;
        self.browser.scrollView.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;
        self.browser.allowsBackForwardNavigationGestures = NO;
        navigation.interactivePopGestureRecognizer.enabled = NO;
    }
    self.gameScreen = enabled;
    self.safeInsetsSent = NO;
    self.edgesForExtendedLayout = enabled ? UIRectEdgeAll : UIRectEdgeNone;
    self.screenExit.hidden = !enabled;
    [navigation setNavigationBarHidden:enabled animated:NO];
    if (!enabled) {
        self.browser.allowsBackForwardNavigationGestures = self.savedWebSwipe;
        self.browser.scrollView.contentInsetAdjustmentBehavior = self.savedInsetBehavior;
        navigation.interactivePopGestureRecognizer.enabled = self.savedPopSwipe;
    }
    [self setNeedsStatusBarAppearanceUpdate];
    [navigation setNeedsStatusBarAppearanceUpdate];
    [self setNeedsUpdateOfScreenEdgesDeferringSystemGestures];
    [navigation setNeedsUpdateOfScreenEdgesDeferringSystemGestures];
    [self.view setNeedsLayout];
}
- (void)toggleGameScreen {
    if (self.gameScreen) { [self exitGameScreen]; return; }
    NSUInteger request = ++self.screenRequest;
    [self.browser evaluateJavaScript:@"window.fogSetImmersive?.(true) || 'missing'"
       inFrame:nil inContentWorld:[self screenWorld] completionHandler:^(id value, NSError *error) {
        if (request != self.screenRequest || self.navigationController.topViewController != self) return;
        if (!error && [value isKindOfClass:[NSString class]] && [value isEqualToString:@"on"]) {
            [self applyGameScreen:YES];
        } else {
            UIAlertController *box = [UIAlertController alertControllerWithTitle:@"Полный экран"
                message:@"Откройте веб-плеер МТС или локальный тест."
                preferredStyle:UIAlertControllerStyleAlert];
            [box addAction:[UIAlertAction actionWithTitle:@"ОК" style:UIAlertActionStyleCancel handler:nil]];
            if (!self.presentedViewController) [self presentViewController:box animated:YES completion:nil];
        }
    }];
}
- (void)exitGameScreen {
    ++self.screenRequest;
    if (!self.gameScreen) return;
    [self applyGameScreen:NO];
    [self.browser evaluateJavaScript:@"window.fogSetImmersive?.(false)"
       inFrame:nil inContentWorld:[self screenWorld] completionHandler:nil];
}
#if FOG_GAMECONTROLLER
- (BOOL)hardwareEligible {
    NSURL *url = self.browser.URL;
    return computerPage(url) || (url.isFileURL && [url.path isEqualToString:resource(@"test", @"html").path]);
}
- (GCExtendedGamepad *)hardwareProfile {
    for (GCController *controller in GCController.controllers) {
        if (controller.extendedGamepad) return controller.extendedGamepad;
    }
    return nil;
}
- (void)stopHardwareTimer {
    [self.hardwareTimer invalidate];self.hardwareTimer = nil;
    self.hardwareEpoch++;
    self.hardwarePending = NO;
    if (self.lastHardwarePacket) {
        [_browser evaluateJavaScript:@"window.fogPhysicalFrame?.(null)" inFrame:nil
            inContentWorld:[WKContentWorld pageWorld] completionHandler:nil];
    }
    self.lastHardwarePacket = nil;
}
- (void)sendHardwareFrame {
    if (self.navigationController.topViewController != self || !self.viewIfLoaded.window ||
        [UIApplication sharedApplication].applicationState != UIApplicationStateActive || ![self hardwareEligible]) {
        [self stopHardwareTimer];return;
    }
    GCExtendedGamepad *p = [self hardwareProfile];
    if (!p) { [self stopHardwareTimer];return; }
    if (self.hardwarePending) return;
    // Gamepad standard mapping: 4 axes, 17 buttons; Apple Y is inverted.
    // Quantize only slightly to avoid flooding IPC with analog noise.
    NSString *packet = [NSString stringWithFormat:
        @"[%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f]",
        (double)p.leftThumbstick.xAxis.value, -(double)p.leftThumbstick.yAxis.value,
        (double)p.rightThumbstick.xAxis.value, -(double)p.rightThumbstick.yAxis.value,
        (double)p.buttonA.value,(double)p.buttonB.value,(double)p.buttonX.value,(double)p.buttonY.value,
        (double)p.leftShoulder.value,(double)p.rightShoulder.value,(double)p.leftTrigger.value,(double)p.rightTrigger.value,
        (double)p.buttonOptions.value,(double)p.buttonMenu.value,(double)p.leftThumbstickButton.value,(double)p.rightThumbstickButton.value,
        (double)p.dpad.up.value,(double)p.dpad.down.value,(double)p.dpad.left.value,(double)p.dpad.right.value,(double)p.buttonHome.value];
    NSTimeInterval now = NSDate.timeIntervalSinceReferenceDate;
    if ([packet isEqualToString:self.lastHardwarePacket] && now-self.lastHardwareSend < .5) return;
    self.lastHardwarePacket = packet;self.lastHardwareSend = now;
    self.hardwarePending = YES;
    NSUInteger epoch = self.hardwareEpoch;
    NSString *js = [NSString stringWithFormat:@"window.fogPhysicalFrame?.(%@)",packet];
    __weak FogScreenController *weakSelf = self;
    [self.browser evaluateJavaScript:js inFrame:nil inContentWorld:[WKContentWorld pageWorld] completionHandler:^(id value, NSError *error) {
        FogScreenController *owner = weakSelf;
        if (owner && owner.hardwareEpoch == epoch) owner.hardwarePending = NO;
    }];
}
- (void)hardwareChanged:(NSNotification *)note {
    if (!self.hardwareObserving || self.navigationController.topViewController != self ||
        !self.viewIfLoaded.window || [UIApplication sharedApplication].applicationState != UIApplicationStateActive ||
        ![self hardwareEligible] || ![self hardwareProfile]) {
        [self stopHardwareTimer];return;
    }
    if (!self.hardwareTimer) {
        __weak FogScreenController *weakSelf = self;
        self.hardwareTimer = [NSTimer timerWithTimeInterval:1.0/60.0 repeats:YES block:^(NSTimer *timer) {
            FogScreenController *owner = weakSelf;
            if (owner) [owner sendHardwareFrame];
            else [timer invalidate];
        }];
        [[NSRunLoop mainRunLoop] addTimer:self.hardwareTimer forMode:NSRunLoopCommonModes];
    }
    [self sendHardwareFrame];
}
- (void)hardwareResign:(NSNotification *)note { [self stopHardwareTimer]; }
#endif
- (void)viewDidAppear:(BOOL)animated {
    [super viewDidAppear:animated];
    self.hapticVisible = YES;
#if FOG_GAMECONTROLLER
    if (!self.hardwareObserving) {
        self.hardwareObserving = YES;
        NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
        [center addObserver:self selector:@selector(hardwareChanged:) name:GCControllerDidConnectNotification object:nil];
        [center addObserver:self selector:@selector(hardwareChanged:) name:GCControllerDidDisconnectNotification object:nil];
        [center addObserver:self selector:@selector(hardwareChanged:) name:UIApplicationDidBecomeActiveNotification object:nil];
        [center addObserver:self selector:@selector(hardwareResign:) name:UIApplicationWillResignActiveNotification object:nil];
    }
    [self hardwareChanged:nil];
#endif
}
- (void)updateStreamAwake:(BOOL)active {
    UIApplication *app = [UIApplication sharedApplication];
    if (active && self.navigationController.topViewController == self &&
        self.viewIfLoaded.window && app.applicationState == UIApplicationStateActive) {
        app.idleTimerDisabled = YES;
        self.ownsIdleTimer = YES;
    } else if (self.ownsIdleTimer) {
        app.idleTimerDisabled = NO;
        self.ownsIdleTimer = NO;
    }
}
- (void)viewWillDisappear:(BOOL)animated {
    [self updateStreamAwake:NO];
    self.hapticVisible = NO;
#if FOG_GAMECONTROLLER
    [self stopHardwareTimer];
    if (self.hardwareObserving) {
        self.hardwareObserving = NO;
        NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
        [center removeObserver:self name:GCControllerDidConnectNotification object:nil];
        [center removeObserver:self name:GCControllerDidDisconnectNotification object:nil];
        [center removeObserver:self name:UIApplicationDidBecomeActiveNotification object:nil];
        [center removeObserver:self name:UIApplicationWillResignActiveNotification object:nil];
    }
#endif
    [self exitGameScreen];
    [super viewWillDisappear:animated];
}
@end

// Restricted, isolated bridge only reports whether video is playing.
@interface FogPlaybackActivity : NSObject <WKScriptMessageHandlerWithReply>
@property (nonatomic, weak) FogScreenController *owner;
@end
@implementation FogPlaybackActivity
- (void)userContentController:(WKUserContentController *)controller
      didReceiveScriptMessage:(WKScriptMessage *)message
                 replyHandler:(void (^)(id, NSString *))reply {
    if (!message.frameInfo.isMainFrame || !streamURL(message.frameInfo.request.URL) ||
        ![message.body isKindOfClass:[NSString class]]) {
        reply(nil, @"Unavailable"); return;
    }
    NSString *state = message.body;
    if (![state isEqualToString:@"active"] && ![state isEqualToString:@"inactive"]) {
        reply(nil, @"Invalid state"); return;
    }
    [self.owner updateStreamAwake:[state isEqualToString:@"active"]];
    reply(@"ok", nil);
}
@end

// A local haptic tap is an app UI effect only. The handler is restricted to the
// isolated controls world, not a service page or its frames. It has no settings,
// network calls, or input history; a weak owner avoids retaining the controller.
@interface FogHaptic : NSObject <WKScriptMessageHandler>
@property (nonatomic, weak) FogScreenController *owner;
@property (nonatomic, strong) UIImpactFeedbackGenerator *generator;
@property (nonatomic) NSTimeInterval lastTap;
@end
@implementation FogHaptic
- (void)userContentController:(WKUserContentController *)controller
      didReceiveScriptMessage:(WKScriptMessage *)message {
    if (![NSThread isMainThread] || ![message.name isEqualToString:@"fogHaptic"] ||
        ![message.world isEqual:[WKContentWorld defaultClientWorld]] ||
        !message.frameInfo.isMainFrame || ![message.body isKindOfClass:[NSString class]] ||
        ![message.body isEqualToString:@"tap"]) return;
    FogScreenController *owner = self.owner;
    if (!owner || !owner.hapticVisible || !owner.viewIfLoaded.window ||
        owner.navigationController.topViewController != owner || owner.presentedViewController ||
        [UIApplication sharedApplication].applicationState != UIApplicationStateActive) return;
    WKWebView *web = owner.browser;
    if (!web || message.webView != web) return;
    NSURL *url = message.frameInfo.request.URL;
    NSURL *current = web.URL;
    NSURL *local = resource(@"test", @"html");
    BOOL test = local && url.isFileURL && current.isFileURL &&
        [url.path isEqualToString:local.path] && [current.path isEqualToString:local.path];
    if (!test && (!computerPage(url) || !computerPage(current) || ![url isEqual:current])) return;
    // Monotonic time, one light impact at most every 80 ms (no queued feedback).
    NSTimeInterval now = [NSProcessInfo processInfo].systemUptime;
    if (self.lastTap > 0 && now - self.lastTap < .08) return;
    self.lastTap = now;
    if (!self.generator) self.generator = [[UIImpactFeedbackGenerator alloc] initWithStyle:UIImpactFeedbackStyleLight];
    [self.generator impactOccurred];
}
@end

static void addHaptic(WKWebViewConfiguration *config, FogScreenController *owner) {
    FogHaptic *handler = [FogHaptic new];
    handler.owner = owner;
    [config.userContentController addScriptMessageHandler:handler
        contentWorld:[WKContentWorld defaultClientWorld] name:@"fogHaptic"];
}

// The free check is a separate, local-only page. Keep the existing browser alive.
@interface TestController : FogScreenController
@end
@implementation TestController
#if FOG_GAMECONTROLLER
- (BOOL)hardwareEligible { return YES; }
#endif
- (void)loadView {
    self.edgesForExtendedLayout = 0;
    self.navigationItem.title = @"Проверка iPhone";
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    addPadStorage(config, [WKContentWorld pageWorld]);
    addHaptic(config, self);
    // The local test keeps its existing bundled page-world control script.
    // Forward only its dedicated local event, synchronously associated with a
    // real pointerdown, through the isolated handler. Never inject this relay
    // in the actual remote player's web view.
    NSString *localHapticRelay =
        @"if(location.protocol==='file:' && location.pathname.endsWith('/test.html')){"
        @"let pointerAt=-Infinity;"
        @"document.addEventListener('pointerdown',e=>{if(e.isTrusted)pointerAt=performance.now()},true);"
        @"document.addEventListener('fog-local-haptic',()=>{"
        @"if(performance.now()-pointerAt>150)return;pointerAt=-Infinity;"
        @"window.webkit?.messageHandlers?.fogHaptic?.postMessage('tap');});}";
    WKUserScript *localHaptic = [[WKUserScript alloc] initWithSource:localHapticRelay
        injectionTime:WKUserScriptInjectionTimeAtDocumentStart forMainFrameOnly:YES
        inContentWorld:[WKContentWorld defaultClientWorld]];
    [config.userContentController addUserScript:localHaptic];
    config.websiteDataStore = [WKWebsiteDataStore nonPersistentDataStore];
    config.allowsInlineMediaPlayback = YES;
    config.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
    config.preferences.elementFullscreenEnabled = NO;
    WKWebView *web = [[WKWebView alloc] initWithFrame:CGRectZero configuration:config];
    [self installBrowser:web];
    self.navigationItem.rightBarButtonItem = [[UIBarButtonItem alloc] initWithTitle:@"Экран" style:UIBarButtonItemStylePlain target:self action:@selector(toggleGameScreen)];
    NSURL *file = resource(@"test", @"html");
    [web loadFileURL:file allowingReadAccessToURL:file.URLByDeletingLastPathComponent];
}
@end

@interface LauncherController : FogScreenController <WKNavigationDelegate, WKUIDelegate>
@property (nonatomic, strong) NSURLRequest *lastStreamRequest;
- (void)openStreamURL:(NSURL *)url;
@end

@interface StreamController : LauncherController
@end

// A link opened directly by the Fog Play site keeps the site's signed-in store.
// A manually pasted URL still opens in an independent ephemeral store.
@interface SiteStreamController : StreamController
@end

static BOOL streamURL(NSURL *url) {
    NSString *host = url.host.lowercaseString;
    if (![url.scheme.lowercaseString isEqualToString:@"https"] || url.user || url.password || url.port) return NO;
    return [host isEqualToString:@"fogplay.mts.ru"] || [host hasSuffix:@".fogplay.mts.ru"] ||
           [host isEqualToString:@"remoteplay.mts.ru"] || [host hasSuffix:@".remoteplay.mts.ru"];
}

static BOOL computerPage(NSURL *url) {
    return streamURL(url) && [url.host.lowercaseString isEqualToString:@"fogplay.mts.ru"] &&
           ([url.path isEqualToString:@"/comp"] || [url.path isEqualToString:@"/comp/"]);
}

static NSURL *pastedURL(NSString *value) {
    NSCharacterSet *spaces = [NSCharacterSet whitespaceAndNewlineCharacterSet];
    NSString *clean = [value stringByTrimmingCharactersInSet:spaces];
    if (!clean.length || [clean rangeOfCharacterFromSet:spaces].length) return nil;
    // Keep the session query untouched, including repeated parameters and '+'.
    if ([clean.lowercaseString hasPrefix:@"fogplay.mts.ru/"] ||
        [clean.lowercaseString hasPrefix:@"remoteplay.mts.ru/"]) {
        clean = [@"https://" stringByAppendingString:clean];
    }
    NSURL *url = [NSURL URLWithString:clean];
    return streamURL(url) ? url : nil;
}

@implementation LauncherController
- (BOOL)standalone { return NO; }
- (BOOL)privateStore { return NO; }
- (WKContentWorld *)screenWorld { return [WKContentWorld defaultClientWorld]; }

- (UIBarButtonItem *)button:(NSString *)title action:(SEL)action {
    return [[UIBarButtonItem alloc] initWithTitle:title style:UIBarButtonItemStylePlain target:self action:action];
}

- (void)loadView {
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    self.edgesForExtendedLayout = 0;
    if (self.privateStore) config.websiteDataStore = [WKWebsiteDataStore nonPersistentDataStore];
    NSString *hint = script(@"iphone");
    if (hint.length) {
        WKUserScript *userScript = [[WKUserScript alloc] initWithSource:hint
            injectionTime:WKUserScriptInjectionTimeAtDocumentEnd forMainFrameOnly:YES
            inContentWorld:[WKContentWorld defaultClientWorld]];
        [config.userContentController addUserScript:userScript];
    }
    addPadStorage(config, [WKContentWorld defaultClientWorld]);
    addHaptic(config, self);
    FogPlaybackActivity *activity = [FogPlaybackActivity new];
    activity.owner = self;
    [config.userContentController addScriptMessageHandlerWithReply:activity
        contentWorld:[WKContentWorld defaultClientWorld] name:@"fogPlayback"];
    NSString *gamepad = script(@"gamepad");
    if (gamepad.length) {
        WKUserScript *input = [[WKUserScript alloc] initWithSource:gamepad
            injectionTime:WKUserScriptInjectionTimeAtDocumentStart forMainFrameOnly:YES
            inContentWorld:[WKContentWorld pageWorld]];
        [config.userContentController addUserScript:input];
    }
    NSString *network = script(@"network");
    if (network.length) {
        WKUserScript *probe = [[WKUserScript alloc] initWithSource:network
            injectionTime:WKUserScriptInjectionTimeAtDocumentEnd forMainFrameOnly:YES
            inContentWorld:[WKContentWorld pageWorld]];
        [config.userContentController addUserScript:probe];
    }
    NSString *controls = script(@"remote");
    if (controls.length) {
        WKUserScript *pad = [[WKUserScript alloc] initWithSource:controls
            injectionTime:WKUserScriptInjectionTimeAtDocumentEnd forMainFrameOnly:YES
            inContentWorld:[WKContentWorld defaultClientWorld]];
        [config.userContentController addUserScript:pad];
    }
    config.defaultWebpagePreferences.preferredContentMode = WKContentModeDesktop;
    config.preferences.elementFullscreenEnabled = NO;
    config.allowsInlineMediaPlayback = YES;
    config.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
    WKWebView *web = [[WKWebView alloc] initWithFrame:CGRectZero configuration:config];
    web.navigationDelegate = self;
    web.UIDelegate = self;
    web.allowsBackForwardNavigationGestures = !self.standalone;
    [self installBrowser:web];
    if (!self.standalone) self.navigationItem.leftBarButtonItems = @[[self button:@"‹" action:@selector(back)],
                                              [self button:@"ПК" action:@selector(computers)]];
    self.navigationItem.rightBarButtonItems = @[[self button:@"Экран" action:@selector(toggleGameScreen)],
                                               [self button:@"Видео" action:@selector(videoMenu)],
                                               [self button:@"Пульт" action:@selector(remote)]];
    if (!self.standalone) [self home];
}

- (void)videoMenu {
    UIAlertController *menu = [UIAlertController alertControllerWithTitle:@"Видео"
        message:@"Диагностика работает внутри Fog Test. Она не останавливает аренду ПК."
        preferredStyle:UIAlertControllerStyleAlert];
    if (!self.standalone) {
        [menu addAction:[UIAlertAction actionWithTitle:@"Открыть ссылку МТС" style:UIAlertActionStyleDefault
            handler:^(UIAlertAction *action) { [self askLink]; }]];
    }
    if (computerPage(self.browser.URL)) {
        [menu addAction:[UIAlertAction actionWithTitle:@"Сменить вид страницы" style:UIAlertActionStyleDefault
            handler:^(UIAlertAction *action) { [self videoAction:@"layout"]; }]];
    }
    [menu addAction:[UIAlertAction actionWithTitle:@"Сеть и стабильность" style:UIAlertActionStyleDefault
        handler:^(UIAlertAction *action) { [self networkMenu]; }]];
    [menu addAction:[UIAlertAction actionWithTitle:@"Проверить кадры" style:UIAlertActionStyleDefault
        handler:^(UIAlertAction *action) { [self videoAction:@"frames"]; }]];
    [menu addAction:[UIAlertAction actionWithTitle:@"Другой вывод видео" style:UIAlertActionStyleDefault
        handler:^(UIAlertAction *action) { [self videoAction:@"output"]; }]];
    [menu addAction:[UIAlertAction actionWithTitle:@"Тест без аренды" style:UIAlertActionStyleDefault
        handler:^(UIAlertAction *action) { [self testDevice]; }]];
    [menu addAction:[UIAlertAction actionWithTitle:@"Обновить страницу" style:UIAlertActionStyleDefault
        handler:^(UIAlertAction *action) { [self refresh]; }]];
    [menu addAction:[UIAlertAction actionWithTitle:@"Закрыть" style:UIAlertActionStyleCancel handler:nil]];
    [self presentViewController:menu animated:YES completion:nil];
}

- (void)networkMenu {
    [self.browser evaluateJavaScript:@"window.fogNetworkReport?.() || 'Откройте веб-трансляцию МТС.'"
        inFrame:nil inContentWorld:[WKContentWorld defaultClientWorld] completionHandler:^(id value, NSError *error) {
        if (self.navigationController.topViewController != self || self.presentedViewController) return;
        NSString *report = !error && [value isKindOfClass:[NSString class]] ? value : @"Сведения о потоке пока недоступны.";
        UIAlertController *box = [UIAlertController alertControllerWithTitle:@"Сеть и стабильность"
            message:report preferredStyle:UIAlertControllerStyleAlert];
        if (computerPage(self.browser.URL)) {
            [box addAction:[UIAlertAction actionWithTitle:@"Скорость (ниже качество)" style:UIAlertActionStyleDefault
                handler:^(UIAlertAction *action) {
                    [self.browser evaluateJavaScript:@"window.fogNetworkSpeed?.() || 'Настройка недоступна.'"
                        inFrame:nil inContentWorld:[WKContentWorld defaultClientWorld]
                        completionHandler:^(id result, NSError *err) {
                            [self showTitle:@"Стабильный поток" text:(!err && [result isKindOfClass:[NSString class]]) ? result : @"Настройка недоступна."
                                accept:@"ОК" cancel:NO reply:nil];
                        }];
                }]];
        }
        if (streamURL(self.browser.URL)) {
            [box addAction:[UIAlertAction actionWithTitle:@"Возобновить видео" style:UIAlertActionStyleDefault
                handler:^(UIAlertAction *action) {
                    [self.browser callAsyncJavaScript:@"return await (window.fogTryResumeVideo?.() || 'Функция недоступна.')"
                        arguments:[NSDictionary dictionary] inFrame:nil inContentWorld:[WKContentWorld defaultClientWorld]
                        completionHandler:^(id result, NSError *err) {
                            [self showTitle:@"Возврат видео" text:(!err && [result isKindOfClass:[NSString class]]) ? result : @"Не удалось возобновить видео."
                                accept:@"ОК" cancel:NO reply:nil];
                        }];
                }]];
        }
        [box addAction:[UIAlertAction actionWithTitle:@"Закрыть" style:UIAlertActionStyleCancel handler:nil]];
        [self presentViewController:box animated:YES completion:nil];
    }];
}

- (void)askLink {
    UIAlertController *prompt = [UIAlertController alertControllerWithTitle:@"Ссылка трансляции"
        message:@"Вставьте ссылку целиком, включая параметры после «?». Она откроется в отдельном временном окне. Не передавайте её другим. Может действовать тариф МТС."
        preferredStyle:UIAlertControllerStyleAlert];
    [prompt addTextFieldWithConfigurationHandler:^(UITextField *field) {
        field.placeholder = @"fogplay.mts.ru/comp/?…";
        field.keyboardType = UIKeyboardTypeURL;
        field.autocorrectionType = UITextAutocorrectionTypeNo;
        field.autocapitalizationType = UITextAutocapitalizationTypeNone;
        field.secureTextEntry = YES;
    }];
    UITextField *input = prompt.textFields.firstObject;
    [prompt addAction:[UIAlertAction actionWithTitle:@"Отмена" style:UIAlertActionStyleCancel handler:nil]];
    [prompt addAction:[UIAlertAction actionWithTitle:@"Открыть здесь" style:UIAlertActionStyleDefault
        handler:^(UIAlertAction *action) {
            NSURL *url = pastedURL(input.text);
            input.text = nil;
            if (!streamURL(url)) {
                [self showTitle:@"Ссылка не подходит" text:@"Нужна HTTPS-ссылка на fogplay.mts.ru, remoteplay.mts.ru или их поддомен. Ссылка App Store и код ПК не подходят."
                   accept:@"ОК" cancel:NO reply:nil];
                return;
            }
            StreamController *controller = [StreamController new];
            [self.navigationController pushViewController:controller animated:YES];
            [controller openStreamURL:url];
        }]];
    [self presentViewController:prompt animated:YES completion:nil];
}

- (void)videoAction:(NSString *)name {
    if (!streamURL(self.browser.URL)) {
        [self showTitle:@"Видео" text:@"Откройте веб-трансляцию МТС." accept:@"ОК" cancel:NO reply:nil];
        return;
    }
    [self.browser callAsyncJavaScript:script(name) arguments:[NSDictionary dictionary] inFrame:nil
        inContentWorld:[WKContentWorld defaultClientWorld] completionHandler:^(id value, NSError *error) {
        if (!error && [value isKindOfClass:[NSString class]] && ![value length]) return;
        NSString *text = !error && [value isKindOfClass:[NSString class]] ? value : @"Проверка недоступна на этой странице.";
        [self showTitle:@"Видео" text:text accept:@"ОК" cancel:NO reply:nil];
    }];
}

- (void)testDevice {
    [self.navigationController pushViewController:[TestController new] animated:YES];
}

- (void)showTitle:(NSString *)title text:(NSString *)text
       accept:(NSString *)accept cancel:(BOOL)cancel reply:(void (^)(BOOL))reply {
    if (self.presentedViewController || self.navigationController.topViewController != self) {
        if (reply) reply(NO);
        return;
    }
    UIAlertController *box = [UIAlertController alertControllerWithTitle:title message:text
                                               preferredStyle:UIAlertControllerStyleAlert];
    if (cancel) {
        [box addAction:[UIAlertAction actionWithTitle:@"Отмена" style:UIAlertActionStyleCancel
                       handler:^(UIAlertAction *action) { if (reply) reply(NO); }]];
    }
    [box addAction:[UIAlertAction actionWithTitle:accept style:UIAlertActionStyleDefault
                   handler:^(UIAlertAction *action) { if (reply) reply(YES); }]];
    [self presentViewController:box animated:YES completion:nil];
}

- (void)remote {
    [self.browser evaluateJavaScript:@"window.fogTogglePad?.() || 'missing'" inFrame:nil
        inContentWorld:[WKContentWorld defaultClientWorld] completionHandler:^(id value, NSError *error) {
        NSString *status = [value isKindOfClass:[NSString class]] ? value : nil;
        if ([status isEqualToString:@"on"]) {
            self.browser.allowsBackForwardNavigationGestures = NO;
        } else {
            self.browser.allowsBackForwardNavigationGestures = !self.gameScreen && !self.standalone && !computerPage(self.browser.URL);
            if ([status isEqualToString:@"off"]) return;
            [self showTitle:@"Пульт" text:error ? @"Страница ещё не готова." :
                @"Откройте игровой поток Fog Play. Проверить кнопки без аренды можно через «Видео → Тест без аренды»."
                accept:@"ОК" cancel:NO reply:nil];
        }
    }];
}

// Do not silently dismiss browser confirmations or automatically accept them.
- (void)webView:(WKWebView *)web runJavaScriptAlertPanelWithMessage:(NSString *)message
    initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(void))completion {
    [self showTitle:frame.request.URL.host text:message accept:@"ОК" cancel:NO
        reply:^(BOOL accepted) { completion(); }];
}

- (void)webView:(WKWebView *)web runJavaScriptConfirmPanelWithMessage:(NSString *)message
    initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(BOOL))completion {
    [self showTitle:frame.request.URL.host text:message accept:@"ОК" cancel:YES reply:completion];
}

- (void)home {
    [self.browser loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:@"https://fogplay.mts.ru/"]]];
}
- (void)computers {
    [self.browser loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:@"https://fogplay.mts.ru/computer/"]]];
}
- (void)back {
    if (self.browser.canGoBack) [self.browser goBack];
    else [self home];
}
- (void)openStreamURL:(NSURL *)url {
    if (!streamURL(url)) return;
    [self loadViewIfNeeded];
    self.lastStreamRequest = [NSURLRequest requestWithURL:url];
    self.navigationItem.title = @"Загрузка…";
    [self.browser loadRequest:self.lastStreamRequest];
}
- (void)refresh {
    if (self.browser.URL && (self.standalone || computerPage(self.browser.URL))) {
        [self showTitle:@"Обновить игровой плеер?" text:@"МТС предупреждает, что обновление вкладки может прервать трансляцию и завершить аренду. Если кадры зависли, сначала попробуйте режим «Скорость»."
            accept:@"Обновить" cancel:YES reply:^(BOOL accepted) {
                if (accepted) [self.browser reload];
            }];
        return;
    }
    if (self.browser.URL) [self.browser reload];
    else if (self.lastStreamRequest) {
        self.navigationItem.title = @"Загрузка…";
        [self.browser loadRequest:self.lastStreamRequest];
    } else if (!self.standalone) [self home];
}

- (void)webView:(WKWebView *)web decidePolicyForNavigationAction:(WKNavigationAction *)action
 decisionHandler:(void (^)(WKNavigationActionPolicy))handler {
    NSURL *url = action.request.URL;
    NSString *host = url.host.lowercaseString;
    BOOL https = [url.scheme.lowercaseString isEqualToString:@"https"];
    BOOL internal = [host isEqualToString:@"mts.ru"] || [host hasSuffix:@".mts.ru"];
    if (action.targetFrame && !action.targetFrame.isMainFrame) {
        handler(WKNavigationActionPolicyAllow);
        return;
    }
    BOOL remote = [host isEqualToString:@"remoteplay.mts.ru"] || [host hasSuffix:@".remoteplay.mts.ru"];
    if (!self.standalone && streamURL(url) && (remote || computerPage(url)) &&
        action.sourceFrame.isMainFrame && (action.navigationType == WKNavigationTypeLinkActivated ||
        action.navigationType == WKNavigationTypeOther) && [action.request.HTTPMethod isEqualToString:@"GET"] &&
        streamURL(web.URL) && !computerPage(web.URL)) {
        // Handle the web link and scripted navigation. Never turn a POST into a GET.

        handler(WKNavigationActionPolicyCancel);
        UIAlertController *choice = [UIAlertController alertControllerWithTitle:@"Подключение МТС"
            message:@"Выберите «Открыть здесь» для веб-плеера. Тариф и время аренды определяет МТС."
            preferredStyle:UIAlertControllerStyleAlert];
        [choice addAction:[UIAlertAction actionWithTitle:@"Открыть здесь" style:UIAlertActionStyleDefault
            handler:^(UIAlertAction *item) {
                SiteStreamController *player = [SiteStreamController new];
                [self.navigationController pushViewController:player animated:YES];
                [player openStreamURL:url];
            }]];
        [choice addAction:[UIAlertAction actionWithTitle:@"Открыть через iOS" style:UIAlertActionStyleDefault
            handler:^(UIAlertAction *item) {
                [[UIApplication sharedApplication] openURL:url options:[NSDictionary dictionary] completionHandler:nil];
            }]];
        [choice addAction:[UIAlertAction actionWithTitle:@"Отмена" style:UIAlertActionStyleCancel handler:nil]];
        if (!self.presentedViewController) [self presentViewController:choice animated:YES completion:nil];
        return;
    }
    if (self.standalone && !streamURL(url)) {
        handler(WKNavigationActionPolicyCancel);
        [self showTitle:@"Внешний переход остановлен" text:@"Страница пытается открыть другое приложение или сайт. Для веб-плеера нужна действующая HTTPS-ссылка на трансляцию." accept:@"ОК" cancel:NO reply:nil];
        return;
    }
    if (https && internal && action.targetFrame) {
        self.navigationItem.title = @"Загрузка…";
        handler(WKNavigationActionPolicyAllow);
        return;
    }
    handler(WKNavigationActionPolicyCancel);
    if (https && internal) [web loadRequest:action.request];
    else if (https && host.length && (action.navigationType == WKNavigationTypeLinkActivated ||
             [action.sourceFrame.request.URL.host.lowercaseString hasSuffix:@".mts.ru"])) {
        [self showTitle:@"Открыть вне Fog Test?" text:host accept:@"Открыть" cancel:YES reply:^(BOOL yes) {
            if (yes) [[UIApplication sharedApplication] openURL:url options:[NSDictionary dictionary] completionHandler:nil];
        }];
    } else self.navigationItem.title = @"Переход закрыт";
}

- (void)webView:(WKWebView *)web didStartProvisionalNavigation:(WKNavigation *)navigation {
#if FOG_GAMECONTROLLER
    [self stopHardwareTimer];
#endif
    [self updateStreamAwake:NO];
    [self exitGameScreen];
    self.navigationItem.title = @"Загрузка…";
}
- (void)webView:(WKWebView *)web didFinishNavigation:(WKNavigation *)navigation {
    web.allowsBackForwardNavigationGestures = !self.gameScreen && !self.standalone && !computerPage(web.URL);
    self.navigationItem.title = web.URL.host;
#if FOG_GAMECONTROLLER
    [self hardwareChanged:nil];
#endif
}
- (void)webView:(WKWebView *)web didFailNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    if (error.code == -1009) self.navigationItem.title = @"Нет сети";
    else if (error.code == -1001) self.navigationItem.title = @"Нет ответа сервера";
    else if (error.code == -1005) self.navigationItem.title = @"Связь прервана";
    else if (error.code != -999) self.navigationItem.title = @"Ошибка загрузки";
}
- (void)webView:(WKWebView *)web didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    [self webView:web didFailNavigation:navigation withError:error];
}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)web {
#if FOG_GAMECONTROLLER
    [self stopHardwareTimer];
#endif
    [self updateStreamAwake:NO];
    [self exitGameScreen];
    self.navigationItem.title = @"Видео → Обновить";
}
@end

@implementation StreamController
- (BOOL)standalone { return YES; }
- (BOOL)privateStore { return YES; }
@end

@implementation SiteStreamController
- (BOOL)privateStore { return NO; }
@end

@interface SceneDelegate : UIResponder <UIWindowSceneDelegate>
@property (nonatomic, strong) UIWindow *window;
@end
@implementation SceneDelegate
- (void)scene:(UIScene *)scene willConnectToSession:(UISceneSession *)session
      options:(UISceneConnectionOptions *)options {
    self.window = [[UIWindow alloc] initWithWindowScene:(UIWindowScene *)scene];
    self.window.rootViewController = [[FogNavigationController alloc] initWithRootViewController:[LauncherController new]];
    [self.window makeKeyAndVisible];
}
- (void)sceneWillResignActive:(UIScene *)scene {
    [UIApplication sharedApplication].idleTimerDisabled = NO;
}
- (void)sceneDidEnterBackground:(UIScene *)scene {
    [UIApplication sharedApplication].idleTimerDisabled = NO;
}
@end

@interface AppDelegate : UIResponder <UIApplicationDelegate>
@end
@implementation AppDelegate
@end

int main(int argc, char **argv) {
    @autoreleasepool {
        return UIApplicationMain(argc, argv, nil, NSStringFromClass([AppDelegate class]));
    }
}
