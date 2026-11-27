package io.github.antrizz.quadra;

import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;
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
 */
@CapacitorPlugin(name = "QuadraBiometric")
public class BiometricPlugin extends Plugin {
    private static final String ALIAS = "quadra-pin";
    private static final int AUTH = BiometricManager.Authenticators.BIOMETRIC_STRONG;

    private interface CipherTask {
        void run(Cipher cipher) throws Exception;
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
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, createKey());
            prompt(call, cipher, "Attiva lo sblocco con l'impronta", (c) -> {
                byte[] data = c.doFinal(secret.getBytes(StandardCharsets.UTF_8));
                JSObject out = new JSObject();
                out.put("data", Base64.encodeToString(data, Base64.NO_WRAP));
                out.put("iv", Base64.encodeToString(c.getIV(), Base64.NO_WRAP));
                call.resolve(out);
            });
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()), "ERROR");
        }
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
        try {
            SecretKey key = getKey();
            if (key == null) {
                call.reject("Chiave assente", "INVALID");
                return;
            }
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)));
            byte[] bytes = Base64.decode(data, Base64.NO_WRAP);
            prompt(call, cipher, "Sblocca Quadra", (c) -> {
                JSObject out = new JSObject();
                out.put("secret", new String(c.doFinal(bytes), StandardCharsets.UTF_8));
                call.resolve(out);
            });
        } catch (KeyPermanentlyInvalidatedException e) {
            deleteKey();
            call.reject("Le impronte del telefono sono cambiate", "INVALID");
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()), "ERROR");
        }
    }

    @PluginMethod
    public void remove(PluginCall call) {
        deleteKey();
        call.resolve();
    }

    private void prompt(PluginCall call, Cipher cipher, String title, CipherTask task) {
        FragmentActivity activity = getActivity();
        activity.runOnUiThread(() -> {
            BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
                .setTitle(title)
                .setSubtitle("Appoggia il dito sul sensore")
                .setNegativeButtonText("Usa il PIN")
                .setAllowedAuthenticators(AUTH)
                .build();
            BiometricPrompt bp = new BiometricPrompt(activity, ContextCompat.getMainExecutor(getContext()), new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                    BiometricPrompt.CryptoObject co = result.getCryptoObject();
                    if (co == null || co.getCipher() == null) {
                        call.reject("Impronta senza chiave", "ERROR");
                        return;
                    }
                    try {
                        task.run(co.getCipher());
                    } catch (Exception e) {
                        call.reject(String.valueOf(e.getMessage()), "ERROR");
                    }
                }

                @Override
                public void onAuthenticationError(int code, CharSequence msg) {
                    call.reject(String.valueOf(msg), "CANCELLED");
                }
            });
            bp.authenticate(info, new BiometricPrompt.CryptoObject(cipher));
        });
    }

    private SecretKey createKey() throws Exception {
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
        return kg.generateKey();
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
