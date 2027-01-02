# Scrub Android ProGuard / R8 keep rules (ready for release minification)

-keep class ir.scrub.study.MainActivity { *; }
-keep class ir.scrub.study.ScrubOtaPlugin { *; }
-keepclassmembers class ir.scrub.study.ScrubOtaPlugin {
    @com.getcapacitor.PluginMethod <methods>;
}
-keep class com.getcapacitor.** { *; }
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
