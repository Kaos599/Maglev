# Add project specific ProGuard rules here.
# By default, the flags in this file are appended to flags specified
# in /usr/local/Cellar/android-sdk/24.3.3/tools/proguard/proguard-android.txt
# You can edit the include path and order by changing the proguardFiles
# directive in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# react-native-reanimated
-keep class com.swmansion.reanimated.** { *; }
-keep class com.facebook.react.turbomodule.** { *; }

# Add any project specific keep options here:

# R8 runs in release builds (android.enableMinifyInReleaseBuilds). Rust looks these classes and methods up
# by name through JNI, and R8 sees no direct use, so without these rules a release APK loses the bridge.
# The same entry points are also kept by the engine module's consumer-rules.pro; the wildcard below covers
# the rest of the engine classes, and androidx.webkit is kept by name because the WebView bridge reflects on it.
-keep class com.maglev.engine.** { *; }
-keepnames class androidx.webkit.**
-keepclassmembers class * {
    native <methods>;
}
