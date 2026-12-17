package io.github.antrizz.quadra;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // plugin dell'app: vanno registrati prima di super.onCreate
        registerPlugin(PrintPlugin.class);
        registerPlugin(BiometricPlugin.class);
        registerPlugin(ShareInPlugin.class);
        registerPlugin(FilesPlugin.class);
        registerPlugin(AccountPlugin.class);
        super.onCreate(savedInstanceState);
        ShareInPlugin.receive(this, getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        ShareInPlugin.receive(this, intent);
    }
}
