package io.github.antrizz.quadra;

import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.webkit.MimeTypeMap;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/**
 * File dell'app senza passare da "Condividi":
 * - save: scrive il file nella cartella Download del telefono (backup, esportazioni);
 * - open: apre il file con l'app giusta ("Apri con Calendario" per le scadenze .ics);
 * - share: manda il file a un'altra app (Drive, WhatsApp, email...), anche come ripiego se il salvataggio non riesce.
 */
@CapacitorPlugin(name = "QuadraFiles")
public class FilesPlugin extends Plugin {

    @PluginMethod
    public void save(PluginCall call) {
        String name = call.getString("name");
        String mime = call.getString("mime", "application/octet-stream");
        String data = call.getString("data");
        if (name == null || data == null) {
            call.reject("Manca il file.");
            return;
        }
        byte[] bytes = Base64.decode(data, Base64.DEFAULT);
        mime = mimeFor(name, mime);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver cr = getContext().getContentResolver();
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Quadra");
                Uri uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (uri == null) throw new Exception("cartella Download non disponibile");
                try (OutputStream out = cr.openOutputStream(uri)) {
                    if (out == null) throw new Exception("file non scrivibile");
                    out.write(bytes);
                }
            } else {
                // Android 9 e precedenti: la cartella Download pubblica richiede un permesso in più.
                // Meglio far scegliere all'utente dove mandarlo (Drive, Files, email): ci pensa share() dal JS.
                call.reject("Su questa versione di Android scegli dove salvarlo.", "LEGACY");
                return;
            }
            JSObject r = new JSObject();
            r.put("folder", "Download/Quadra");
            call.resolve(r);
        } catch (Exception e) {
            call.reject("File non salvato: " + e.getMessage());
        }
    }

    @PluginMethod
    public void open(PluginCall call) {
        String name = call.getString("name");
        String mime = call.getString("mime", "application/octet-stream");
        String data = call.getString("data");
        if (name == null || data == null) {
            call.reject("Manca il file.");
            return;
        }
        try {
            File f = new File(getContext().getCacheDir(), name);
            try (FileOutputStream out = new FileOutputStream(f)) {
                out.write(Base64.decode(data, Base64.DEFAULT));
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
            Intent view = new Intent(Intent.ACTION_VIEW);
            view.setDataAndType(uri, mime);
            view.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(view, call.getString("title", "Apri con"));
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(chooser);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("Nessuna app sul telefono apre questo file.");
        } catch (Exception e) {
            call.reject("File non aperto: " + e.getMessage());
        }
    }

    @PluginMethod
    public void share(PluginCall call) {
        String name = call.getString("name");
        String mime = call.getString("mime", "application/octet-stream");
        String data = call.getString("data");
        if (name == null || data == null) {
            call.reject("Manca il file.");
            return;
        }
        try {
            File dir = new File(getContext().getCacheDir(), "condivisi");
            if (!dir.exists() && !dir.mkdirs()) throw new Exception("cartella non disponibile");
            File f = new File(dir, name);
            try (FileOutputStream out = new FileOutputStream(f)) {
                out.write(Base64.decode(data, Base64.DEFAULT));
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(mimeFor(name, mime));
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(send, call.getString("title", "Salva o invia"));
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(chooser);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("Nessuna app sul telefono può ricevere questo file.");
        } catch (Exception e) {
            call.reject("File non condiviso: " + e.getMessage());
        }
    }

    /**
     * Tipo del file deciso dall'estensione, come lo conosce Android: se il tipo dato non corrisponde,
     * alcune versioni aggiungono un'altra estensione (es. "movimenti.csv.txt") o rifiutano il file.
     */
    private static String mimeFor(String name, String fallback) {
        int dot = name.lastIndexOf('.');
        if (dot >= 0) {
            String ext = name.substring(dot + 1).toLowerCase();
            if (ext.equals("finbak")) return "application/octet-stream";
            String m = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
            if (m != null) return m;
        }
        return fallback;
    }
}
