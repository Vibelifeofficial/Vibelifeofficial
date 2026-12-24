# MainActivity uses WebViewCompat.addWebMessageListener (no @JavascriptInterface bridge).
-keepattributes *Annotation*
-dontwarn android.webkit.**
-dontwarn androidx.webkit.**
