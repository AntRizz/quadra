// ID client "Applicazione web" di Google Cloud, per l'accesso con Google sul sito e su iPhone.
// Non è un segreto (finisce comunque nella pagina). Si può impostare anche con la variabile
// VITE_GOOGLE_CLIENT_ID al momento della build. Vuoto: sul sito il pulsante Google non compare.
// Nell'app Android non serve: Google riconosce l'app dal pacchetto e dalla firma (client Android).
export const GOOGLE_WEB_CLIENT_ID: string = (import.meta.env?.VITE_GOOGLE_CLIENT_ID as string | undefined) ?? '';
