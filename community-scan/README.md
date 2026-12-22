# ASTY Unlockr Community Scan · V1

Eigenständiges Tool für ArbStrategy. Es verändert weder WalletRescue/Unlockr noch My ASTY oder bestehende Worker. Die komplette eigenständige Oberfläche liegt in `../UnlockrCommunityScan.html`. Das Design verwendet die V21-Unlockr-Styles und Original-Assets; die 1200×1200-PNG-Grafik übernimmt das Format von X Signal Lab. `?preview=1` zeigt ausschließlich gekennzeichnete Beispieldaten, ohne RPC-Aufrufe oder echte Posts.

## Cloudflare-Setup (einmalig)

1. Einen neuen D1-Datenspeicher namens `asty-unlockr-community-scan` anlegen. Die ID in `wrangler.toml` einsetzen (nicht die ID eines bestehenden ASTY-Datenspeichers).
2. Schema einspielen:
   ```sh
   cd community-scan
   npx wrangler d1 execute asty-unlockr-community-scan --remote --file=schema.sql
   ```
3. In einem separaten Worker die Secrets setzen und Worker deployen:
   ```sh
   npx wrangler secret put HELIUS_API_KEY
   npx wrangler secret put ADMIN_TOKEN
   npx wrangler deploy
   ```
   ADMIN_TOKEN muss mindestens 24 Zeichen lang sein; besser mit einem Passwortmanager zufällig mindestens 32 Zeichen erzeugen. API-Key und Admin-Token nie ins HTML, ins Repository oder in einen Post aufnehmen. Helius-Schlüssel wie bisher als Worker-Secret verwenden.
4. In Cloudflare im neuen Worker die Custom Domain `communityscan.arbstrategy.net` hinzufügen. Alternativ die Meta-Angabe `community-scan-api` in der HTML-Datei vor Veröffentlichung auf die tatsächliche Worker-URL ändern.
5. Prüfen: `GET /health` antwortet mit `{"ok":true}`. Der Worker muss die Bindung DB und den minütlichen Cron-Trigger besitzen. Wenn Wrangler's Secret-Befehl einen fehlenden Worker meldet, zuerst deployen, danach Secrets setzen und erneut deployen. Keine anderen Cloudflare-Worker ändern.
6. Frontend nach erfolgreichem Test auf GitHub Pages veröffentlichen. Team-Konsole im Browser mit `?team=1` öffnen und mit ADMIN_TOKEN anmelden; kein Token wird dauerhaft im Browser gespeichert.
7. Erster Test: 100 Adressen eines kleinen Tokens, dann 500/1.000. Einen bekannten eigenen Wallet-Bestand aus Unlockr gegen die read-only Klassifizierung prüfen. Erst nach plausibler Prüfung publizieren.

## Scan-Scope und Budget

- Helius DAS `getTokenAccounts` paginiert nach Mint, dedupliziert Besitzer mit positivem Token-Bestand. Maximal 10.000 ausgewählte Adressen; bei Cap/Seitenlimit wird explizit ein unvollständiger Ausschnitt angezeigt. Keine statistische Repräsentativität behaupten.
- Nur bestehende, nicht ausführbare System-Accounts werden untersucht. Eine Adresse ist kein Beweis einer individuellen Person; Exchange- und sonstige Custody-Adressen lassen sich nicht vollständig erkennen.
- Klassische SPL- und konservativ gefilterte Token-2022-Accounts mit exakt null Token-Guthaben, passender Close Authority und tatsächlichem Lamport-Guthaben. Wrapped SOL, Dust-Burn und andere Asset-Recovery-Typen sind bewusst ausgeschlossen; Token-2022 mit unbekannten/restriktiven Erweiterungen wird ausgeschlossen.
- Die Resultate sind Brutto-Schätzungen eines Snapshots; keine Transaktion wird ausgeführt. Vor dem tatsächlichen Schließen wird über das bestehende Unlockr erneut überprüft.
- Max. 4 Helius-RPC-Anfragen/Sekunde aus dem Scanner; 200.000 geschätzte Credits pro UTC-Kalendermonat, separat in D1 konservativ reserviert (DAS 10, Standard 1 pro Versuch). Nach ausgeschöpftem Budget pausiert der Scan. Limits sind keine Garantie für den gemeinsamen Account mit anderen Tools. Helius-Dashboard regelmäßig kontrollieren. Bei Bedarf MONTHLY_SCAN_CREDITS verringern, kein zusätzlicher bezahlter Helius-Tarif vorausgesetzt.
- Hintergrundlauf in kleinen Paketen, mit Lock und Wiederaufnahme; bei API-Ausfällen wird der Job pausiert/erneut versucht und nicht mit fingierten Nullwerten abgeschlossen. Erfolgreiche Wallet-Scans werden 6 Stunden wiederverwendet; Zeitpunkt der ältesten verwendeten Daten angezeigt. Pausierte Jobs können manuell als Partial Report abgeschlossen werden, nicht gescannte Adressen bleiben explizit ausgewiesen.
- Gespeichert werden öffentliche Adressen und Aggregatwerte zur Deduplikation/Verarbeitung; öffentliche Endpunkte liefern ausschließlich Aggregatwerte. Keine Einzeladressen im Ergebnis. Admin-Endpunkte brauchen Bearer-Token; API-Key bleibt serverseitig. CORS auf die erwarteten ASTY-Origins beschränkt. Vor öffentlichem Launch optional zusätzlich Cloudflare API-Ratelimits für /admin/* und /reports einrichten. Alte job-/cache-Daten regelmäßig gemäß gewünschter Aufbewahrung löschen.

## Token-Gegenwert

`potential_SOL × SOL/USD ÷ Token/USD` liefert den **rechnerischen Token-Gegenwert** (kein Kauf, kein executable quote, kein Buyback). Preisquelle DexScreener: Token/SOL jeweils als Base Token, höchstliquider gelisteter Pool mit gültigem USD-Preis und mindestens $1.000 gemeldeter Liquidität. Zeitpunkt und Quelle werden gespeichert. Fehlende/falsche oder nicht ausreichende Preisabdeckung führt zu „unavailable“, niemals zu Null oder erfundenen Daten. Gebühren/Slippage sind nicht berücksichtigt.

## Marketing

Nach expliziter Veröffentlichung wird ein Link mit `?report=<id>` generiert. X-Standard- und Premium-Text, 1200×1200-PNG mit ASTY-Logo/Wolf; SOL, Token-Gegenwert und Coverage. Beispielgrafiken sind gekennzeichnet. Benutzer klicken auf Unlockr für einen individuellen Scan. Kein automatischer Post, keine Auszahlung, kein Wallet-Connect im Community-Tool.

## Teststatus / nächste Schritte

`node --test community-scan/worker.test.mjs` (vom Repo-Root). Syntaxchecks und lokale Tests für Recovery-Filter, Preisumrechnung, Schema und Vorschau-Canvas wurden ausgeführt. Eine echte Helius-Abfrage, Cloudflare/D1-End-to-End-Ausführung und ein vollständiger Browser-/iOS-Test stehen bis zur Einrichtung aus. Öffentliche Freigabe erst nach einem erfolgreichen realen Testscan und Sichtkontrolle der mobilen Oberfläche.
