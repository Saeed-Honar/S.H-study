package ir.scrub.study;

import android.os.Bundle;
import android.webkit.WebSettings;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    @SuppressWarnings("deprecation")
    public void onCreate(Bundle savedInstanceState) {
        ScrubOtaStore.prepareOnBoot(this);
        registerPlugin(ScrubOtaPlugin.class);
        super.onCreate(savedInstanceState);
        if (this.bridge != null) {
            WebSettings settings = this.bridge.getWebView().getSettings();
            if (settings != null) {
                settings.setAllowFileAccessFromFileURLs(false);
                settings.setAllowUniversalAccessFromFileURLs(false);
                settings.setGeolocationEnabled(false);
                settings.setSavePassword(false);
            }
            this.bridge.setWebViewClient(new ScrubOtaWebViewClient(this.bridge));
            if (ScrubOtaStore.hasAnyOverlayFast(this)) {
                this.bridge.getWebView().stopLoading();
                this.bridge.getWebView().loadUrl(this.bridge.getAppUrl());
            }
        }
    }
}
