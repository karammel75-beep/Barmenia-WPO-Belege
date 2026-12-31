# Weltpolice Belege

Kleine Web-App (PWA) zum Erfassen von Arztbelegen und zum Erstellen des
„Leistungsauftrags zur Barmenia-Weltpolice“ als PDF.

- Belege fotografieren oder als PDF hinzufügen, Diagnose und Anmerkung frei oder aus Vorschlägen wählen
- Dateiname bzw. eigene Bezeichnung jeder Rechnung in der Belegliste und beim Abrechnen sichtbar (im Beleg änderbar)
- Vorschaubild auch für PDF-Rechnungen; Vorschau antippen öffnet die Rechnung im Vollbild (alle Seiten, auch offline)
- Warnung bei doppelt erfassten Belegen
- **Behandelte Person, Datum und Betrag werden aus Foto oder PDF gelesen** und vorausgefüllt (bitte prüfen). Die Texterkennung läuft komplett auf dem Gerät mit [Tesseract.js](https://github.com/naptha/tesseract.js) (Apache-2.0, `vendor/tesseract/`, Sprachen Indonesisch + Englisch), es wird nichts an einen fremden Dienst geschickt. Beim ersten Mal lädt die App dafür einmalig ca. 8 MB.
- Export als PDF und/oder Word (.docx), wahlweise klein für den E-Mail-Versand
- Automatische Beleg-Nummerierung (z. B. 7a-b) mit Stempel auf jedem Beleg
- PDF mit Tabelle, Summe, Konto, Unterschrift und allen Belegen, teilbar per E-Mail
- PDF-Vorschau mit [pdf.js](https://github.com/mozilla/pdf.js) (Apache-2.0, `vendor/pdfjs/`)
- **Alle Daten bleiben lokal auf dem Gerät** (IndexedDB). Dieses Repository enthält nur den App-Code.
- Optional: **Abgleich zwischen Handy und Computer** über ein eigenes Supabase-Projekt, Ende-zu-Ende-verschlüsselt
  mit einem Belege-Passwort (`cloud.js`). Einrichtung: [SUPABASE.md](SUPABASE.md)

Installation auf dem iPhone: Seite in Safari öffnen → Teilen → „Zum Home-Bildschirm“.

## Gehälter und Zahlungen (`/zahlungen/`)

Zweite kleine App im Unterordner `zahlungen/`: erinnert an wiederkehrende Zahlungen
(z. B. Haushälterin am 9. jedes Monats) und notiert jede Zahlung mit Datum und Betrag.
Vorauszahlungen werden automatisch auf die folgenden Monate angerechnet, so dass man sieht,
bis wann bezahlt ist und was noch offen oder überfällig ist. Monatliche Kalender-Erinnerung
als `.ics`, Sicherung als JSON. Daten bleiben lokal auf dem Gerät (localStorage).
