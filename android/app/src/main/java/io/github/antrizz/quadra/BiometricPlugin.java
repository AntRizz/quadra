package io.github.antrizz.quadra;

import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.view.View;
import android.view.ViewTreeObserver;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;
import androidx.lifecycle.Lifecycle;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Sblocco con impronta nell'app Android.
 *
 * Una chiave AES nasce dentro il Keystore di Android (nel chip sicuro se il telefono lo ha) e si può usare
 * SOLO dopo un'impronta riconosciuta: non esce mai dal telefono e nemmeno l'app ne vede i byte.
 * Con quella chiave si cifra il PIN; sul telefono resta solo il PIN cifrato. Se si aggiunge una nuova
 * impronta nelle impostazioni, Android invalida la chiave e serve di nuovo il PIN (protezione voluta).
 *
 * Affidabilità (1.4.1): la finestra dell'impronta si apre solo quando l'app è davvero in primo piano
 * (attività "resumed" e finestra con il focus). Aperta prima, mentre Android riporta l'app dal sottofondo,
 * il sistema la ignorava in silenzio o la chiudeva subito ("operazione annullata"). Se il sistema la
 * chiude da solo si riprova in automatico; una sola richiesta alla volta.
 *
 * Codici restituiti a JS: CANCELLED (annullata da chi usa l'app), LOCKOUT (troppi tentativi),
 * INVALID (impronte cambiate), FAILED (errore del sensore o del sistema), ERROR (altro).
 */
@CapacitorPlugin(name = "QuadraBiometric")
public class BiometricPlugin extends Plugin {
    private static final String ALIAS = "quadra-pin";
    private static final int AUTH = BiometricManager.Authenticators.BIOMETRIC_STRONG;
    /** attesa dopo il focus: lascia finire l'animazione di ritorno in primo piano */
    private static final long SETTLE_MS = 250;
    /** se il focus non arriva (alcuni telefoni) si apre comunque, purché l'app sia in primo piano */
    private static final long FOCUS_TIMEOUT_MS = 1500;
    /** chiusure decise dal sistema (non da chi usa l'app) ritentate in automatico */
    private static final int MAX_SYSTEM_RETRIES = 2;

    private final Handler main = new Handler(Looper.getMainLooper());
    /** la richiesta in corso: al massimo una */
    private Request current;

    private interface CipherFactory {
        Cipher create() throws Exception;
    }

    private interface CipherTask {
        void run(Cipher cipher) throws Exception;
    }

    private final class Request {
        final PluginCall call;
        final String title;
        final CipherFactory factory;
        final CipherTask task;
        BiometricPrompt prompt;
        int retries = 0;
        boolean done = false;
        long waitingSince = 0;
        ViewTreeObserver.OnWindowFocusChangeListener focusListener;

        Request(PluginCall call, String title, CipherFactory factory, CipherTask task) {
            this.call = call;
            this.title = title;
            this.factory = factory;
            this.task = task;
        }
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        int r = BiometricManager.from(getContext()).canAuthenticate(AUTH);
        JSObject out = new JSObject();
        out.put("available", r == BiometricManager.BIOMETRIC_SUCCESS);
        out.put("enrolled", r != BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED);
        call.resolve(out);
    }

    /** Cifra il segreto (il PIN) dopo l'impronta. Restituisce dati e iv in base64. */
    @PluginMethod
    public void encrypt(PluginCall call) {
        String secret = call.getString("secret");
        if (secret == null) {
            call.reject("Manca il segreto", "ERROR");
            return;
        }
        try {
            deleteKey();
            createKey();
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()), "ERROR");
            return;
        }
        start(new Request(call, "Attiva lo sblocco con l'impronta", () -> {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, getKey());
            return cipher;
        }, (c) -> {
            byte[] data = c.doFinal(secret.getBytes(StandardCharsets.UTF_8));
            JSObject out = new JSObject();
            out.put("data", Base64.encodeToString(data, Base64.NO_WRAP));
            out.put("iv", Base64.encodeToString(c.getIV(), Base64.NO_WRAP));
            call.resolve(out);
        }));
    }

    /** Chiede l'impronta e restituisce il segreto in chiaro. */
    @PluginMethod
    public void decrypt(PluginCall call) {
        String data = call.getString("data");
        String iv = call.getString("iv");
        if (data == null || iv == null) {
            call.reject("Dati mancanti", "ERROR");
            return;
        }
        byte[] bytes = Base64.decode(data, Base64.NO_WRAP);
        byte[] ivBytes = Base64.decode(iv, Base64.NO_WRAP);
        start(new Request(call, "Sblocca Quadra", () -> {
            SecretKey key = getKey();
            if (key == null) throw new MissingKey();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, ivBytes));
            return cipher;
        }, (c) -> {
            JSObject out = new JSObject();
            out.put("secret", new String(c.doFinal(bytes), StandardCharsets.UTF_8));
            call.resolve(out);
        }));
    }

    @PluginMethod
    public void remove(PluginCall call) {
        deleteKey();
        call.resolve();
    }

    /** Chiude la finestra dell'impronta se aperta (per esempio se si entra con il PIN). */
    @PluginMethod
    public void cancel(PluginCall call) {
        main.post(() -> {
            Request r = current;
            if (r != null) finish(r, "Annullata", "CANCELLED");
            call.resolve();
        });
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        main.post(() -> {
            Request r = current;
            if (r != null && r.prompt == null && !r.done) whenReady(r);
        });
    }

    private static final class MissingKey extends Exception {}

    private void start(Request r) {
        main.post(() -> {
            // una sola richiesta: quella vecchia viene chiusa (chi la aspettava riceve CANCELLED)
            Request old = current;
            if (old != null) finish(old, "Sostituita da una nuova richiesta", "CANCELLED");
            current = r;
            whenReady(r);
        });
    }

    private boolean resumed(FragmentActivity a) {
        return a != null && !a.isFinishing() && a.getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED);
    }

    /** Apre la finestra solo con l'app in primo piano e con il focus (o dopo un breve timeout). */
    private void whenReady(Request r) {
        if (r.done || current != r) return;
        FragmentActivity a = getActivity();
        if (!resumed(a)) {
            // l'app è in sottofondo: si riprende da handleOnResume
            r.waitingSince = 0;
            return;
        }
        View decor = a.getWindow().getDecorView();
        if (decor.hasWindowFocus()) {
            removeFocusListener(r, decor);
            main.postDelayed(() -> show(r), SETTLE_MS);
            return;
        }
        if (r.waitingSince == 0) r.waitingSince = SystemClock.uptimeMillis();
        if (SystemClock.uptimeMillis() - r.waitingSince >= FOCUS_TIMEOUT_MS) {
            removeFocusListener(r, decor);
            show(r);
            return;
        }
        if (r.focusListener == null) {
            r.focusListener = (hasFocus) -> {
                if (hasFocus) main.post(() -> whenReady(r));
            };
            decor.getViewTreeObserver().addOnWindowFocusChangeListener(r.focusListener);
        }
        main.postDelayed(() -> whenReady(r), FOCUS_TIMEOUT_MS);
    }

    private void removeFocusListener(Request r, View decor) {
        if (r.focusListener == null) return;
        try {
            decor.getViewTreeObserver().removeOnWindowFocusChangeListener(r.focusListener);
        } catch (Exception ignored) {
            // osservatore già sostituito
        }
        r.focusListener = null;
    }

    private void show(Request r) {
        if (r.done || current != r || r.prompt != null) return;
        FragmentActivity a = getActivity();
        if (!resumed(a) || a.getSupportFragmentManager().isStateSaved()) {
            // tornata in sottofondo nel frattempo: authenticate() verrebbe ignorata in silenzio
            r.waitingSince = 0;
            return;
        }
        Cipher cipher;
        try {
            cipher = r.factory.create();
        } catch (KeyPermanentlyInvalidatedException e) {
            deleteKey();
            finish(r, "Le impronte del telefono sono cambiate", "INVALID");
            return;
        } catch (MissingKey e) {
            finish(r, "Chiave assente", "INVALID");
            return;
        } catch (Exception e) {
            finish(r, String.valueOf(e.getMessage()), "ERROR");
            return;
        }
        BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
            .setTitle(r.title)
            .setSubtitle("Appoggia il dito sul sensore")
            .setNegativeButtonText("Usa la password")
            .setAllowedAuthenticators(AUTH)
            .setConfirmationRequired(false)
            .build();
        r.prompt = new BiometricPrompt(a, ContextCompat.getMainExecutor(getContext()), new BiometricPrompt.AuthenticationCallback() {
            @Override
            public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                if (r.done) return;
                BiometricPrompt.CryptoObject co = result.getCryptoObject();
                if (co == null || co.getCipher() == null) {
                    finish(r, "Impronta senza chiave", "ERROR");
                    return;
                }
                try {
                    r.done = true;
                    if (current == r) current = null;
                    r.task.run(co.getCipher());
                } catch (Exception e) {
                    r.call.reject(String.valueOf(e.getMessage()), "ERROR");
                }
            }

            @Override
            public void onAuthenticationError(int code, CharSequence msg) {
                if (r.done) return;
                onError(r, code, String.valueOf(msg));
            }
        });
        try {
            r.prompt.authenticate(info, new BiometricPrompt.CryptoObject(cipher));
        } catch (Exception e) {
            finish(r, String.valueOf(e.getMessage()), "ERROR");
        }
    }

    private void onError(Request r, int code, String msg) {
        switch (code) {
            case BiometricPrompt.ERROR_NEGATIVE_BUTTON:
            case BiometricPrompt.ERROR_USER_CANCELED:
                finish(r, msg, "CANCELLED");
                return;
            case BiometricPrompt.ERROR_LOCKOUT:
            case BiometricPrompt.ERROR_LOCKOUT_PERMANENT:
                finish(r, msg, "LOCKOUT");
                return;
            case BiometricPrompt.ERROR_CANCELED:
            case BiometricPrompt.ERROR_HW_UNAVAILABLE:
            case BiometricPrompt.ERROR_UNABLE_TO_PROCESS:
                // chiusa dal sistema (app tornata in sottofondo, sensore occupato un attimo): si riprova
                if (r.retries < MAX_SYSTEM_RETRIES) {
                    r.retries++;
                    r.prompt = null;
                    r.waitingSince = 0;
                    main.postDelayed(() -> whenReady(r), 400);
                    return;
                }
                finish(r, msg, "FAILED");
                return;
            default:
                finish(r, msg, "FAILED");
        }
    }

    private void finish(Request r, String msg, String code) {
        if (r.done) return;
        r.done = true;
        if (current == r) current = null;
        if (r.prompt != null) {
            try {
                r.prompt.cancelAuthentication();
            } catch (Exception ignored) {
                // già chiusa
            }
        }
        r.call.reject(msg, code);
    }

    private void createKey() throws Exception {
        KeyGenParameterSpec.Builder b = new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setUserAuthenticationRequired(true)
            .setInvalidatedByBiometricEnrollment(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            // ogni uso della chiave richiede un'impronta (forte), niente finestra di validità
            b.setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG);
        }
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        kg.init(b.build());
        kg.generateKey();
    }

    private SecretKey getKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        return (SecretKey) ks.getKey(ALIAS, null);
    }

    private void deleteKey() {
        try {
            KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
            ks.load(null);
            ks.deleteEntry(ALIAS);
        } catch (Exception ignored) {
            // già assente
        }
    }
}
