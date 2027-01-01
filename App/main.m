#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>

static NSURL *resource(NSString *name, NSString *extension) {
    return [[NSBundle mainBundle] URLForResource:name withExtension:extension subdirectory:@"Web"];
}

static NSString *script(NSString *name) {
    NSURL *url = resource(name, @"js");
    return url ? [NSString stringWithContentsOfURL:url encoding:NSUTF8StringEncoding error:NULL] : nil;
}

// The bridge has a single fixed preferences key. No URL, web requests or input history.
static BOOL streamURL(NSURL *url);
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

// The free check is a separate, local-only page. Keep the existing browser alive.
@interface TestController : UIViewController
@end
@implementation TestController
- (void)loadView {
    self.edgesForExtendedLayout = 0;
    self.navigationItem.title = @"Проверка iPhone";
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    addPadStorage(config, [WKContentWorld pageWorld]);
    config.websiteDataStore = [WKWebsiteDataStore nonPersistentDataStore];
    config.allowsInlineMediaPlayback = YES;
    config.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
    WKWebView *web = [[WKWebView alloc] initWithFrame:CGRectZero configuration:config];
    self.view = web;
    NSURL *file = resource(@"test", @"html");
    [web loadFileURL:file allowingReadAccessToURL:file.URLByDeletingLastPathComponent];
}
@end

@interface LauncherController : UIViewController <WKNavigationDelegate, WKUIDelegate>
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
- (WKWebView *)browser { return (WKWebView *)self.view; }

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
    NSString *gamepad = script(@"gamepad");
    if (gamepad.length) {
        WKUserScript *input = [[WKUserScript alloc] initWithSource:gamepad
            injectionTime:WKUserScriptInjectionTimeAtDocumentStart forMainFrameOnly:YES
            inContentWorld:[WKContentWorld pageWorld]];
        [config.userContentController addUserScript:input];
    }
    NSString *controls = script(@"remote");
    if (controls.length) {
        WKUserScript *pad = [[WKUserScript alloc] initWithSource:controls
            injectionTime:WKUserScriptInjectionTimeAtDocumentEnd forMainFrameOnly:YES
            inContentWorld:[WKContentWorld defaultClientWorld]];
        [config.userContentController addUserScript:pad];
    }
    config.defaultWebpagePreferences.preferredContentMode = WKContentModeDesktop;
    config.preferences.elementFullscreenEnabled = YES;
    config.allowsInlineMediaPlayback = YES;
    config.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
    WKWebView *web = [[WKWebView alloc] initWithFrame:CGRectZero configuration:config];
    web.navigationDelegate = self;
    web.UIDelegate = self;
    web.allowsBackForwardNavigationGestures = YES;
    self.view = web;
    if (!self.standalone) self.navigationItem.leftBarButtonItems = @[[self button:@"‹" action:@selector(back)],
                                              [self button:@"ПК" action:@selector(computers)]];
    self.navigationItem.rightBarButtonItems = @[[self button:@"Видео" action:@selector(videoMenu)],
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
            [controller.browser loadRequest:[NSURLRequest requestWithURL:url]];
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
            self.browser.allowsBackForwardNavigationGestures = !computerPage(self.browser.URL);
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
- (void)refresh {
    if (self.browser.URL) [self.browser reload];
    else if (!self.standalone) [self home];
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
                [player.browser loadRequest:[NSURLRequest requestWithURL:url]];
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

- (void)webView:(WKWebView *)web didFinishNavigation:(WKNavigation *)navigation {
    web.allowsBackForwardNavigationGestures = !computerPage(web.URL);
    self.navigationItem.title = web.URL.host;
}
- (void)webView:(WKWebView *)web didFailNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    if (error.code != -999) self.navigationItem.title = @"Ошибка загрузки";
}
- (void)webView:(WKWebView *)web didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    [self webView:web didFailNavigation:navigation withError:error];
}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)web {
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
    self.window.rootViewController = [[UINavigationController alloc] initWithRootViewController:[LauncherController new]];
    [self.window makeKeyAndVisible];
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
