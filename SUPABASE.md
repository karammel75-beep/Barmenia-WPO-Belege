# Abgleich zwischen Handy und Computer einrichten

Damit Belege, die du auf dem Handy erfasst, auch auf dem Mac erscheinen (und umgekehrt),
verbindet die App beide Geräte mit deinem eigenen kostenlosen Supabase-Speicher.
Die Einrichtung dauert etwa 15 bis 20 Minuten und geht am besten **am Computer**.

Alle Rechnungen und Angaben werden **auf dem Gerät verschlüsselt**, bevor sie hochgeladen werden.
Supabase sieht nur unlesbare Daten.

## 1. Kostenloses Supabase-Konto und Projekt

1. Auf <https://supabase.com> auf **Start your project** klicken und dich anmelden, z. B. mit deinem GitHub- oder Google-Konto.
2. **New project** anlegen:
   - Name: `belege`
   - Database Password: auf **Generate a password** klicken. Dieses Passwort brauchst du für die App nicht.
   - Region: **Southeast Asia (Singapore)**, das liegt am nächsten an Jakarta.
   - Plan: **Free**
3. Warten, bis das Projekt fertig ist (1 bis 2 Minuten).

## 2. Speicher anlegen (einmal SQL ausführen)

1. Links auf **SQL Editor** klicken.
2. Den Text aus [`supabase-setup.sql`](supabase-setup.sql) komplett hineinkopieren.
   Er steht auch unter <https://karammel75-beep.github.io/barmenia-wpo-belege/supabase-setup.sql>.
3. Auf **Run** klicken. Unten sollte „Success. No rows returned“ stehen.

## 3. Deinen Benutzer anlegen und weitere Anmeldungen sperren

1. Links **Authentication** → **Users** → **Add user** → **Create new user**.
2. Deine E-Mail-Adresse und ein **Konto-Passwort** eingeben. Den Haken bei **Auto Confirm User** setzen und auf **Create user** klicken.
3. Danach unter **Authentication** → **Sign In / Providers** (bzw. **Settings**) den Schalter
   **Allow new users to sign up** **ausschalten** und speichern. So kann sich niemand anderes in deinem Speicher anmelden.

## 4. Adresse und Schlüssel abschreiben

Oben auf **Connect** klicken oder links **Project Settings** → **API Keys** bzw. **Data API** öffnen. Du brauchst:

- **Project URL**, z. B. `https://abcdefghijklmnopqrst.supabase.co`
- **Publishable key**, beginnt mit `sb_publishable_…`. Ältere Projekte haben stattdessen einen **anon public** key, der geht auch.

Diese beiden Angaben sind nicht geheim. Den **secret** bzw. **service_role** Schlüssel brauchst du **nicht**, bitte nirgends eintragen.

## 5. In der App verbinden: zuerst Handy, dann Mac

In der Belege-App auf **Einstellungen** → **Abgleich Handy & Computer** gehen und eintragen:

- Supabase-Adresse und Schlüssel aus Schritt 4
- E-Mail und Konto-Passwort aus Schritt 3
- **Belege-Passwort**: ein neues Passwort nur zum Verschlüsseln, mindestens 8 Zeichen.
  Auf **allen Geräten dasselbe** eingeben und **gut aufschreiben**. Ohne dieses Passwort lassen sich die Belege
  aus der Cloud nicht mehr öffnen. Auf den Geräten selbst bleiben sie trotzdem erhalten.

Auf **Verbinden** tippen. Das erste Gerät lädt alle vorhandenen Belege hoch. Auf dem zweiten Gerät erscheinen sie
nach dem Verbinden automatisch. Oben neben dem **+** zeigt ☁︎ ✓, dass alles abgeglichen ist.

## Gut zu wissen

- **Offline:** Die App funktioniert weiter wie bisher. Änderungen werden abgeglichen, sobald wieder Internet da ist.
- **Pausieren:** Kostenlose Supabase-Projekte pausieren, wenn sie [7 Tage lang nicht benutzt](https://supabase.com/docs/guides/platform/free-project-pausing) werden.
  Dann kommt eine E-Mail von Supabase und die App zeigt „Keine Verbindung“. Im Supabase-Dashboard auf **Restore project** klicken, dann geht es weiter. Es gehen keine Daten verloren.
- **Kosten:** Der Free-Plan enthält 1 GB Dateispeicher, das reicht für Tausende Belege.
