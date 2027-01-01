// Static regression guard for both separate-player entry points.
const assert=require("node:assert/strict"),fs=require("node:fs");
const code=fs.readFileSync("App/main.m","utf8");
assert.match(code,/- \(WKWebView \*\)browser\s*\{\s*if \(!_browser\) \[self loadViewIfNeeded\];\s*return _browser;/);
assert.match(code,/- \(void\)openStreamURL:\(NSURL \*\)url\s*\{\s*if \(!streamURL\(url\)\) return;\s*\[self loadViewIfNeeded\];[\s\S]*?\[self\.browser loadRequest:self\.lastStreamRequest\];/);
assert.match(code,/\[controller openStreamURL:url\];/);
assert.match(code,/\[player openStreamURL:url\];/);
assert.doesNotMatch(code,/\[(controller|player)\.browser loadRequest:/);
assert.match(code,/else if \(self\.lastStreamRequest\)/);
console.log("Both stream entry points force WebView creation before loading");
