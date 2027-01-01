package ir.scrub.study;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        ScrubOtaStore.prepareOnBoot(this);
        registerPlugin(ScrubOtaPlugin.class);
        super.onCreate(savedInstanceState);
        if (this.bridge != null) {
            this.bridge.setWebViewClient(new ScrubOtaWebViewClient(this.bridge));
            if (ScrubOtaStore.shouldUseCodeOverlay(this) || ScrubOtaStore.hasContentOverlay(this)) {
                this.bridge.getWebView().stopLoading();
                this.bridge.getWebView().loadUrl(this.bridge.getAppUrl());
            }
        }
    }
}
