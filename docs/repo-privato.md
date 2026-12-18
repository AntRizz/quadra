# Repository privato, solo app Android

Decisione del 18/12/2026: Quadra si distribuisce solo come app Android (APK di prova, poi Google Play).
Il sito non è online e il repository è privato, così il codice non si può leggere né copiare.

## Prima di rendere privato

Chi ha usato Quadra dal **sito** (antrizz.github.io/quadra) o da **iPhone** deve spostare i dati nell'app Android:
1. dal sito: backup `.finbak`;
2. nell'app Android: ripristina il backup e controlla conti, saldi e scadenze.

Quando il repository diventa privato il sito si spegne e i dati rimasti lì non si raggiungono più
(restano nel telefono, ma solo rendendo di nuovo pubblico il repository si potrebbero recuperare).
L'app Android non cambia: i file sono dentro l'APK e i dati restano dove sono.

## Rendere privato (account AntRizz)

https://github.com/AntRizz/quadra/settings → in fondo *Danger Zone* → *Change repository visibility* → *Make private* → conferma.

## Cosa cambia dopo

- `pages.yml` si salta da solo; il workflow iPhone parte solo a mano.
- L'APK di prova continua a essere compilato a ogni modifica, ma i link (release *apk-di-prova*, rami `apk` e `apk-pr`)
  si aprono solo da un browser collegato a GitHub con un account che ha accesso al repository.
  Per i tester: mandare il file `.apk` direttamente (o, più avanti, il test chiuso di Google Play).
- I segreti (chiave di firma Android, ID client Google) restano dove sono.
- Minuti Actions: i repository privati con GitHub Free hanno 2.000 minuti al mese; senza Pages e iPhone
  restano circa 2 minuti per ogni modifica (APK), ampio margine. Il consumo si vede in *Settings* → *Billing*.
- La collaborazione con antoniorizzuto49 resta attiva.

Si torna indietro con *Make public*, ma il codice già visto mentre era pubblico può essere stato copiato:
la protezione legale resta la licenza in `LICENSE`.
