package io.github.antrizz.quadra;

import android.accounts.Account;
import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.CancellationSignal;
import android.provider.Settings;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import androidx.credentials.CreateCredentialResponse;
import androidx.credentials.CreatePasswordRequest;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.GetPasswordOption;
import androidx.credentials.PasswordCredential;
import androidx.credentials.exceptions.CreateCredentialCancellationException;
import androidx.credentials.exceptions.CreateCredentialException;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.NoCredentialException;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.auth.api.identity.RevokeAccessRequest;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;
import java.util.Arrays;
import java.util.List;

/**
 * Accesso nell'app Android.
 *
 * 1) Password nel gestore password del telefono (Credential Manager): Quadra propone di salvare nome utente e
 *    password quando si crea il profilo e, all'accesso, li rilegge dalla finestra di sistema. La password non
 *    esce dal telefono per colpa di Quadra: la custodisce il gestore scelto dall'utente (di solito Google).
 * 2) Google Drive: autorizzazione con Google Identity Services (AuthorizationClient), solo per lo spazio
 *    nascosto dell'app su Drive (drive.appdata) e l'indirizzo email da mostrare. Nessun account Quadra,
 *    nessun server: il token resta in memoria e serve solo a caricare e scaricare il backup cifrato.
 * 3) Impostazioni delle notifiche di Quadra, per quando Android le blocca.
 *
 * Codici d'errore verso JS: CANCELLED (annullato da chi usa l'app), NONE (nessuna password salvata),
 * NEEDS_CONSENT (serve il consenso di Google, si chiede solo con interactive=true), FAILED (altro).
 */
@CapacitorPlugin(name = "QuadraAccount")
public class AccountPlugin extends Plugin {
    private static final List<Scope> SCOPES = Arrays.asList(
        new Scope("https://www.googleapis.com/auth/drive.appdata"),
        new Scope("email")
    );

    private CredentialManager credentials;
    private ActivityResultLauncher<IntentSenderRequest> consentLauncher;
    private PluginCall pendingConsent;

    @Override
    public void load() {
        credentials = CredentialManager.create(getContext());
        // registrato durante onCreate dell'attività, come vuole androidx.activity
        consentLauncher = getActivity().registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), (res) -> {
            PluginCall call = pendingConsent;
            pendingConsent = null;
            if (call == null) return;
            if (res.getResultCode() != Activity.RESULT_OK) {
                call.reject("Accesso a Google annullato", "CANCELLED");
                return;
            }
            try {
                AuthorizationResult r = Identity.getAuthorizationClient(getActivity()).getAuthorizationResultFromIntent(res.getData());
                resolveToken(call, r);
            } catch (ApiException e) {
                call.reject("Google non ha concesso l'accesso (" + e.getStatusCode() + ")", "FAILED");
            }
        });
    }

    // ---------- password ----------

    @PluginMethod
    public void savePassword(PluginCall call) {
        String user = call.getString("username", "");
        String pw = call.getString("password", "");
        if (user.isEmpty() || pw.isEmpty()) {
            call.reject("Nome utente e password servono entrambi", "FAILED");
            return;
        }
        CreatePasswordRequest req = new CreatePasswordRequest(user, pw);
        credentials.createCredentialAsync(getActivity(), req, new CancellationSignal(), ContextCompat.getMainExecutor(getContext()),
            new CredentialManagerCallback<CreateCredentialResponse, CreateCredentialException>() {
                @Override
                public void onResult(CreateCredentialResponse result) {
                    call.resolve();
                }

                @Override
                public void onError(CreateCredentialException e) {
                    if (e instanceof CreateCredentialCancellationException) call.reject("Salvataggio annullato", "CANCELLED");
                    else call.reject(String.valueOf(e.getMessage()), "FAILED");
                }
            });
    }

    @PluginMethod
    public void getPassword(PluginCall call) {
        GetCredentialRequest req = new GetCredentialRequest.Builder().addCredentialOption(new GetPasswordOption()).build();
        credentials.getCredentialAsync(getActivity(), req, new CancellationSignal(), ContextCompat.getMainExecutor(getContext()),
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override
                public void onResult(GetCredentialResponse result) {
                    Credential c = result.getCredential();
                    if (c instanceof PasswordCredential) {
                        PasswordCredential p = (PasswordCredential) c;
                        JSObject ret = new JSObject();
                        ret.put("username", p.getId());
                        ret.put("password", p.getPassword());
                        call.resolve(ret);
                    } else call.reject("Nessuna password salvata per Quadra", "NONE");
                }

                @Override
                public void onError(GetCredentialException e) {
                    if (e instanceof GetCredentialCancellationException) call.reject("Annullato", "CANCELLED");
                    else if (e instanceof NoCredentialException) call.reject("Nessuna password salvata per Quadra", "NONE");
                    else call.reject(String.valueOf(e.getMessage()), "FAILED");
                }
            });
    }

    // ---------- Google Drive ----------

    @PluginMethod
    public void googleAuthorize(PluginCall call) {
        boolean interactive = Boolean.TRUE.equals(call.getBoolean("interactive", false));
        String email = call.getString("email");
        AuthorizationRequest.Builder b = AuthorizationRequest.builder().setRequestedScopes(SCOPES);
        if (email != null && !email.isEmpty()) b.setAccount(new Account(email, "com.google"));
        Identity.getAuthorizationClient(getActivity())
            .authorize(b.build())
            .addOnSuccessListener((r) -> {
                if (!r.hasResolution()) {
                    resolveToken(call, r);
                    return;
                }
                if (!interactive || r.getPendingIntent() == null) {
                    call.reject("Serve il consenso di Google", "NEEDS_CONSENT");
                    return;
                }
                if (pendingConsent != null) pendingConsent.reject("Sostituita da una nuova richiesta", "CANCELLED");
                pendingConsent = call;
                consentLauncher.launch(new IntentSenderRequest.Builder(r.getPendingIntent().getIntentSender()).build());
            })
            .addOnFailureListener((e) -> call.reject("Google non raggiungibile: " + e.getMessage(), "FAILED"));
    }

    /** Il token non è più valido (Drive risponde 401): lo si toglie dalla cache di Google Play services. */
    @PluginMethod
    public void googleClearToken(PluginCall call) {
        String token = call.getString("token", "");
        if (token.isEmpty()) {
            call.resolve();
            return;
        }
        Identity.getAuthorizationClient(getActivity())
            .clearToken(ClearTokenRequest.builder().setToken(token).build())
            .addOnSuccessListener((v) -> call.resolve())
            .addOnFailureListener((e) -> call.resolve());
    }

    /** Scollega Google: toglie a Quadra l'accesso concesso (i file su Drive restano). */
    @PluginMethod
    public void googleRevoke(PluginCall call) {
        String email = call.getString("email", "");
        if (email.isEmpty()) {
            call.resolve();
            return;
        }
        Identity.getAuthorizationClient(getActivity())
            .revokeAccess(RevokeAccessRequest.builder().setAccount(new Account(email, "com.google")).setScopes(SCOPES).build())
            .addOnSuccessListener((v) -> call.resolve())
            .addOnFailureListener((e) -> call.resolve());
    }

    private void resolveToken(PluginCall call, AuthorizationResult r) {
        String token = r.getAccessToken();
        if (token == null) {
            call.reject("Google non ha restituito l'accesso", "FAILED");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("accessToken", token);
        call.resolve(ret);
    }

    // ---------- notifiche ----------

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        Intent i;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
        } else {
            i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
        }
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getActivity().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("Impostazioni non aperte", "FAILED");
        }
    }
}
