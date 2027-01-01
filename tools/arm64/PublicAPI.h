// Minimal public API declarations for compiling this specific arm64 target.
// The Xcode project uses the platform headers instead.
#define NULL ((void *)0)
#define nil ((id)0)
#define NO ((_Bool)0)
typedef _Bool BOOL;
typedef unsigned long NSUInteger;
typedef long NSInteger;
typedef struct {NSUInteger location, length;} NSRange;
typedef struct CGPoint {double x, y;} CGPoint;
typedef struct CGSize {double width, height;} CGSize;
typedef struct CGRect {CGPoint origin; CGSize size;} CGRect;
#define CGRectZero ((CGRect){{0,0},{0,0}})
typedef NSInteger WKNavigationActionPolicy;
typedef NSInteger UIScrollViewContentInsetAdjustmentBehavior;
#define MAX(a,b) ((a)>(b)?(a):(b))
enum { WKNavigationActionPolicyCancel=0, WKNavigationActionPolicyAllow=1, UIScrollViewContentInsetAdjustmentNever=2 };
@class NSString, NSData, NSURL, NSCharacterSet, NSDictionary, NSArray, NSError, NSURLResponse, WKUserContentController, WKScriptMessage;
@protocol UIApplicationDelegate @end
@protocol UIWindowSceneDelegate @end
@protocol WKNavigationDelegate @end
@protocol WKScriptMessageHandlerWithReply @end
// Reserve the first word for the Objective-C runtime. Clang folds direct
// NSObject subclass field offsets into the generated arm64 instructions.
__attribute__((objc_root_class))
@interface NSObject { Class isa; }
+ (Class)class;
+ (instancetype)alloc;
+ (instancetype)new;
- (instancetype)init;
- (BOOL)isKindOfClass:(Class)cls;
@end
@interface NSString : NSObject
@property(readonly) NSUInteger length;
@property(readonly) NSString *lowercaseString;
- (BOOL)isEqualToString:(NSString *)s;
- (NSRange)rangeOfCharacterFromSet:(NSCharacterSet *)s;
- (NSString *)stringByAppendingString:(NSString *)s;
@end
@interface NSData : NSObject
@property(readonly) NSUInteger length;
@end
@interface NSCharacterSet : NSObject
+ (instancetype)characterSetWithCharactersInString:(NSString *)s;
@property(readonly) NSCharacterSet *invertedSet;
@end
@interface NSArray : NSObject
+ (instancetype)arrayWithObjects:(const id [])objects count:(NSUInteger)n;
- (BOOL)containsObject:(id)obj;
@end
@interface NSDictionary : NSObject
+ (instancetype)dictionary;
+ (instancetype)dictionaryWithObjects:(const id [])objects forKeys:(const id [])keys count:(NSUInteger)n;
- (id)objectForKeyedSubscript:(id)key;
@end
@interface NSURL : NSObject
+ (instancetype)URLWithString:(NSString *)s;
@property(readonly) BOOL isFileURL;
@property(readonly) NSURL *URLByDeletingLastPathComponent;
@property(readonly) NSString *scheme, *path, *host, *user, *password;
@property(readonly) id port;
@end
@interface NSBundle : NSObject
+ (instancetype)mainBundle;
- (NSURL *)URLForResource:(NSString *)n withExtension:(NSString *)ext subdirectory:(NSString *)directory;
@end
@interface NSURLSessionConfiguration : NSObject
+ (instancetype)ephemeralSessionConfiguration;
@property double timeoutIntervalForRequest,timeoutIntervalForResource;
@end
@interface NSURLRequest : NSObject
@property(readonly) NSURL *URL;
@end
@interface NSURLResponse : NSObject
@property(readonly) NSURL *URL;
@end
@interface NSHTTPURLResponse : NSURLResponse
@property(readonly) NSInteger statusCode;
@end
@interface NSURLSessionDataTask : NSObject
- (void)resume;
@end
@interface NSURLSession : NSObject
+ (instancetype)sessionWithConfiguration:(NSURLSessionConfiguration *)cfg;
- (void)invalidateAndCancel;
- (NSURLSessionDataTask *)dataTaskWithURL:(NSURL *)url completionHandler:(void (^)(NSData *, NSURLResponse *, NSError *))handler;
@end
@interface NSOperationQueue : NSObject
+ (instancetype)mainQueue;
- (void)addOperationWithBlock:(void (^)(void))block;
@end
@interface NSJSONSerialization : NSObject
+ (id)JSONObjectWithData:(NSData *)data options:(NSUInteger)o error:(NSError **)e;
@end
@interface UIResponder : NSObject @end
@interface UIColor : NSObject
+ (UIColor *)blackColor;
@end
@interface UIView : UIResponder
@property BOOL opaque;
@property(strong) UIColor *backgroundColor;
@end
@interface UIScrollView : UIView
@property NSInteger contentInsetAdjustmentBehavior;
@property BOOL bounces;
@end
@interface UIViewController : UIResponder
@property(strong) UIView *view;
@end
@interface UIScene : UIResponder @end
@interface UIWindowScene : UIScene @end
@class UISceneSession, UISceneConnectionOptions;
@interface UIWindow : UIView
- (instancetype)initWithWindowScene:(UIWindowScene *)scene;
@property(strong) UIViewController *rootViewController;
- (void)makeKeyAndVisible;
@end
enum { UIApplicationStateActive=0 };
@interface UIApplication : UIResponder
@property BOOL idleTimerDisabled;
@property(readonly) NSInteger applicationState;
+ (instancetype)sharedApplication;
- (void)openURL:(NSURL *)url options:(NSDictionary *)opts completionHandler:(void (^)(BOOL))completion;
@end
@interface WKFrameInfo : NSObject
@property(readonly) BOOL isMainFrame;
@property(readonly) NSURLRequest *request;
@end
@interface WKScriptMessage : NSObject
@property(readonly) WKFrameInfo *frameInfo;
@property(readonly) id body;
@end
@interface WKContentWorld : NSObject
+ (WKContentWorld *)pageWorld;
@end
@interface WKUserContentController : NSObject
- (void)addScriptMessageHandlerWithReply:(id)handler contentWorld:(WKContentWorld *)world name:(NSString *)name;
@end
@interface WKWebsiteDataStore : NSObject
+ (instancetype)nonPersistentDataStore;
@end
@interface WKWebViewConfiguration : NSObject
@property(strong) WKWebsiteDataStore *websiteDataStore;
@property(readonly) WKUserContentController *userContentController;
@end
@interface WKWebView : UIView
- (instancetype)initWithFrame:(CGRect)frame configuration:(WKWebViewConfiguration *)config;
@property(weak) id navigationDelegate;
@property(readonly) UIScrollView *scrollView;
- (id)loadFileURL:(NSURL *)url allowingReadAccessToURL:(NSURL *)directory;
@end
@interface WKNavigationAction : NSObject
@property(readonly) WKFrameInfo *sourceFrame;
@property(readonly) NSURLRequest *request;
@property(readonly) WKFrameInfo *targetFrame;
@end
extern int UIApplicationMain(int, char **, NSString *, NSString *);
extern NSString *NSStringFromClass(Class);
#define YES ((_Bool)1)
@class WKNavigation;
enum { WKContentModeDesktop=2, UIBarButtonItemStylePlain=0, WKAudiovisualMediaTypeNone=0 };
@interface NSURLRequest (Fog)
+ (instancetype)requestWithURL:(NSURL *)url;
@end
@interface NSString (Fog)
- (BOOL)hasSuffix:(NSString *)suffix;
@end
@interface NSError : NSObject
@property(readonly) NSInteger code;
@end
@interface UIBarButtonItem : NSObject
- (instancetype)initWithTitle:(NSString *)title style:(NSInteger)style target:(id)target action:(SEL)action;
@end
@interface UINavigationItem : NSObject
@property(copy) NSString *title;
@property(strong) UIBarButtonItem *leftBarButtonItem;
@property(copy) NSArray *rightBarButtonItems;
@end
@interface UIViewController (Fog)
@property(readonly) UINavigationItem *navigationItem;
@end
@interface UINavigationController : UIViewController
- (instancetype)initWithRootViewController:(UIViewController *)controller;
@end
@interface WKWebpagePreferences : NSObject
@property NSInteger preferredContentMode;
@end
@interface WKPreferences : NSObject
@property BOOL elementFullscreenEnabled;
@end
@interface WKWebViewConfiguration (Fog)
@property(readonly) WKWebpagePreferences *defaultWebpagePreferences;
@property(readonly) WKPreferences *preferences;
@property BOOL allowsInlineMediaPlayback;
@property NSUInteger mediaTypesRequiringUserActionForPlayback;
@end
@interface WKWebView (Fog)
@property BOOL allowsBackForwardNavigationGestures;
@property(readonly) BOOL canGoBack;
@property(readonly) NSURL *URL;
- (WKNavigation *)loadRequest:(NSURLRequest *)request;
- (WKNavigation *)goBack;
- (WKNavigation *)reload;
@end
enum { WKNavigationTypeLinkActivated=0, WKNavigationTypeOther=-1 };
@interface WKNavigationAction (Fog)
@property(readonly) NSInteger navigationType;
@end

// Native dialogs and isolated scripts available on iOS 16.
@protocol WKUIDelegate @end
@class UINavigationController, WKUserScript, UIAlertAction;
enum { NSUTF8StringEncoding=4, WKUserScriptInjectionTimeAtDocumentStart=0, WKUserScriptInjectionTimeAtDocumentEnd=1,
       UIAlertControllerStyleAlert=1, UIAlertActionStyleDefault=0, UIAlertActionStyleCancel=1 };
@interface NSString (FogSource)
+ (instancetype)stringWithContentsOfURL:(NSURL *)url encoding:(NSUInteger)encoding error:(NSError **)error;
@end
@interface WKContentWorld (Fog)
+ (WKContentWorld *)defaultClientWorld;
@end
@interface WKUserScript : NSObject
- (instancetype)initWithSource:(NSString *)source injectionTime:(NSInteger)time
             forMainFrameOnly:(BOOL)main inContentWorld:(WKContentWorld *)world;
@end
@interface WKUserContentController (FogScripts)
- (void)addUserScript:(WKUserScript *)script;
@end
@interface WKWebView (FogScripts)
@property(weak) id UIDelegate;
- (void)evaluateJavaScript:(NSString *)script inFrame:(WKFrameInfo *)frame
            inContentWorld:(WKContentWorld *)world completionHandler:(void (^)(id, NSError *))handler;
@end
@interface UINavigationItem (Fog)
@property(copy) NSArray *leftBarButtonItems;
@end
@interface UIViewController (FogNav)
@property(readonly) UINavigationController *navigationController;
@property(readonly) UIViewController *presentedViewController;
@property NSUInteger edgesForExtendedLayout;
- (void)presentViewController:(UIViewController *)controller animated:(BOOL)animate completion:(void (^)(void))handler;
@end
@interface UINavigationController (FogNav)
- (void)pushViewController:(UIViewController *)controller animated:(BOOL)animate;
@property(readonly) UIViewController *topViewController;
@end
@interface UIAlertController : UIViewController
+ (instancetype)alertControllerWithTitle:(NSString *)title message:(NSString *)message preferredStyle:(NSInteger)style;
- (void)addAction:(UIAlertAction *)action;
@end
@interface UIAlertAction : NSObject
+ (instancetype)actionWithTitle:(NSString *)title style:(NSInteger)style handler:(void (^)(UIAlertAction *))handler;
@end
@interface UITextField : UIView
@property(copy) NSString *placeholder, *text;
@property(getter=isSecureTextEntry) BOOL secureTextEntry;
@property NSInteger keyboardType, autocorrectionType, autocapitalizationType;
@end
@interface UIAlertController (FogText)
- (void)addTextFieldWithConfigurationHandler:(void (^)(UITextField *))configure;
@property(readonly) NSArray *textFields;
@end
@interface NSArray (FogText)
@property(readonly) id firstObject;
@end
@interface WKWebView (FogAsync)
- (void)callAsyncJavaScript:(NSString *)script arguments:(NSDictionary *)arguments inFrame:(WKFrameInfo *)frame
             inContentWorld:(WKContentWorld *)world completionHandler:(void (^)(id, NSError *))handler;
@end
enum { UIKeyboardTypeURL=3, UITextAutocorrectionTypeNo=1, UITextAutocapitalizationTypeNone=0 };
@interface NSURLRequest (FogNavigation)
@property(readonly) NSString *HTTPMethod;
@end
@interface NSCharacterSet (FogLink)
+ (instancetype)whitespaceAndNewlineCharacterSet;
@end
@interface NSString (FogLink)
- (NSString *)stringByTrimmingCharactersInSet:(NSCharacterSet *)set;
- (BOOL)hasPrefix:(NSString *)prefix;
@end
@interface NSUserDefaults : NSObject
+ (instancetype)standardUserDefaults;
- (NSString *)stringForKey:(NSString *)key;
- (void)setObject:(id)obj forKey:(NSString *)key;
@end

// App-owned fullscreen uses documented UIKit interfaces only.
typedef NSUInteger UIRectEdge;
typedef struct { double top, left, bottom, right; } UIEdgeInsets;
static inline BOOL UIEdgeInsetsEqualToEdgeInsets(UIEdgeInsets a, UIEdgeInsets b) {
    return a.top==b.top&&a.left==b.left&&a.bottom==b.bottom&&a.right==b.right;
}
enum { UIRectEdgeNone=0, UIRectEdgeAll=15,
       UIViewAutoresizingFlexibleWidth=2, UIViewAutoresizingFlexibleHeight=16,
       UIButtonTypeSystem=1, UIControlStateNormal=0, UIControlEventTouchUpInside=64 };
static inline CGRect CGRectMake(double x,double y,double w,double h) {
    return (CGRect){{x,y},{w,h}};
}
static inline double CGRectGetMidX(CGRect r) { return r.origin.x+r.size.width/2; }
static inline double CGRectGetMaxX(CGRect r) { return r.origin.x+r.size.width; }
@interface NSString (FogSafeLayout)
+ (instancetype)stringWithFormat:(NSString *)format, ...;
@end
@interface UIFont : NSObject
+ (instancetype)systemFontOfSize:(double)size weight:(double)weight;
@end
#define UIFontWeightMedium 0.23
@interface UILabel : UIView
@property(strong) UIFont *font;
@end
@interface UIColor (FogScreen)
+ (UIColor *)whiteColor;
+ (UIColor *)colorWithWhite:(double)white alpha:(double)alpha;
@end
@interface UIView (FogScreen)
@property(readonly) UIWindow *window;
- (instancetype)initWithFrame:(CGRect)frame;
@property CGRect frame;
@property(readonly) CGRect bounds;
@property NSUInteger autoresizingMask;
@property BOOL hidden;
@property(copy) NSString *accessibilityLabel;
@property(readonly) UIEdgeInsets safeAreaInsets;
- (void)addSubview:(UIView *)view;
- (void)setNeedsLayout;
@end
@interface UIButton : UIView
@property(readonly) UILabel *titleLabel;
+ (instancetype)buttonWithType:(NSInteger)type;
- (void)setTitle:(NSString *)title forState:(NSUInteger)state;
- (void)setTitleColor:(UIColor *)color forState:(NSUInteger)state;
- (void)addTarget:(id)target action:(SEL)action forControlEvents:(NSUInteger)events;
@end
@interface UIGestureRecognizer : NSObject
@property BOOL enabled;
@end
@interface UIViewController (FogScreen)
@property(readonly) UIView *viewIfLoaded;
- (void)loadViewIfNeeded;
- (void)viewDidLayoutSubviews;
- (void)viewWillDisappear:(BOOL)animated;
- (void)setNeedsStatusBarAppearanceUpdate;
- (void)setNeedsUpdateOfScreenEdgesDeferringSystemGestures;
@end
@interface UINavigationController (FogScreen)
@property(readonly) UIGestureRecognizer *interactivePopGestureRecognizer;
- (void)setNavigationBarHidden:(BOOL)hidden animated:(BOOL)animated;
@end
@interface UINavigationItem (FogScreen)
@property(strong) UIBarButtonItem *rightBarButtonItem;
@end
