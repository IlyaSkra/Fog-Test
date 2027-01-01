from pathlib import Path
import json
def stub(name,classes='',symbols='',path=None):
 syms=symbols.split()
 for c in classes.split():syms.extend(['_OBJC_CLASS_$_'+c,'_OBJC_METACLASS_$_'+c])
 target=path or f"/System/Library/Frameworks/{name}.framework/{name}"
 Path('lib'+name+'.tbd').write_text(f"""--- !tapi-tbd
tbd-version: 4
targets: [ arm64-ios ]
install-name: '{target}'
exports:
  - targets: [ arm64-ios ]
    symbols: {json.dumps(syms)}
...
""")
stub('System',symbols='__Block_object_assign __NSConcreteGlobalBlock __NSConcreteStackBlock ___stack_chk_fail ___stack_chk_guard dyld_stub_binder',path='/usr/lib/libSystem.B.dylib')
stub('objc','NSObject','__objc_empty_cache _objc_alloc _objc_autoreleaseReturnValue _objc_autoreleasePoolPop _objc_autoreleasePoolPush _objc_msgSend _objc_msgSendSuper2 _objc_release _objc_retain _objc_retainAutoreleasedReturnValue _objc_storeStrong _objc_unsafeClaimAutoreleasedReturnValue _objc_retainBlock _objc_opt_class _objc_opt_isKindOfClass',path='/usr/lib/libobjc.A.dylib')
stub('Foundation','NSUserDefaults NSArray NSBundle NSCharacterSet NSDictionary NSHTTPURLResponse NSJSONSerialization NSOperationQueue NSString NSURLRequest NSURL NSURLSession NSURLSessionConfiguration','_NSStringFromClass')
stub('CoreFoundation',symbols='___CFConstantStringClassReference')
stub('UIKit','UIApplication UIColor UIResponder UIView UIViewController UIWindow UIButton UIAlertAction UIAlertController UIBarButtonItem UINavigationController','_UIApplicationMain')
stub('WebKit','WKContentWorld WKUserScript WKWebView WKWebViewConfiguration WKWebsiteDataStore')
