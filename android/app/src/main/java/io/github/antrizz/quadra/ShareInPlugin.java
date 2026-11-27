package io.github.antrizz.quadra;

import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;

/**
 * "Condividi → Quadra" e "Apri con → Quadra": l'estratto conto arriva dall'app della banca, dalla posta o da
 * Download senza passare dal gestore dei file. Il file resta in memoria finché l'app sbloccata lo chiede.
 */
@CapacitorPlugin(name = "QuadraShareIn")
public class ShareInPlugin extends Plugin {
    private static final int MAX_BYTES = 15 * 1024 * 1024;
    private static JSObject pending;
    private static ShareInPlugin instance;

    @Override
    public void load() {
        instance = this;
    }

    /** Chiamato da MainActivity quando arriva un intent di condivisione o di apertura. */
    public static void receive(Context ctx, Intent intent) {
        if (intent == null) return;
        Uri uri = null;
        String action = intent.getAction();
        if (Intent.ACTION_SEND.equals(action)) uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        else if (Intent.ACTION_VIEW.equals(action)) uri = intent.getData();
        if (uri == null) return;
        try (InputStream in = ctx.getContentResolver().openInputStream(uri)) {
            if (in == null) return;
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[64 * 1024];
            int n, total = 0;
            while ((n = in.read(buf)) > 0) {
                total += n;
                if (total > MAX_BYTES) return;
                out.write(buf, 0, n);
            }
            JSObject file = new JSObject();
            file.put("name", displayName(ctx, uri));
            file.put("mime", intent.getType());
            file.put("data", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
            pending = file;
            if (instance != null) instance.notifyListeners("fileShared", new JSObject().put("name", file.getString("name")));
        } catch (Exception ignored) {
            // file non leggibile: l'utente può sempre importarlo dalla scheda Importa
        }
        // l'intent non va riletto se l'attività viene ricreata (rotazione dello schermo)
        intent.setAction(Intent.ACTION_MAIN);
    }

    private static String displayName(Context ctx, Uri uri) {
        try (Cursor c = ctx.getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                String name = c.getString(0);
                if (name != null) return name;
            }
        } catch (Exception ignored) {
            // nome non disponibile
        }
        String last = uri.getLastPathSegment();
        return last != null ? last : "estratto-conto";
    }

    /** Restituisce il file arrivato (se c'è) e lo dimentica. */
    @PluginMethod
    public void take(PluginCall call) {
        JSObject out = pending != null ? pending : new JSObject();
        pending = null;
        call.resolve(out);
    }
}
