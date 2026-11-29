# Storm Royale

Solo-Showdown-Battle-Royale im Browser, inspiriert vom Spielprinzip bekannter Mobile-Brawler. **Inoffizielles Fanprojekt** ohne Bezug zu Supercell; alle Figuren und Grafiken sind eigen.

**Stack:** Node.js + `ws` (autoritativer Server, 30 Ticks/s) · HTML5 Canvas · Vanilla JS/CSS

## Features
- 10 Spieler pro Match, Bots füllen auf, Platzierung entscheidet
- 5 Brawler mit eigenem Angriff, **Super** (lädt durch Treffer), 3 Munition mit Nachladen
- Kisten droppen **Power-Cubes** (+10 % Leben und Schaden), Büsche zum Verstecken, Wände, schrumpfendes **Gas**
- **Trophäen pro Brawler** (Platz 1: +10 … Platz 10: −8, Werte in `PL` in `server.js` anpassbar), gespeichert in `trophies.json` pro Browser-Token

## Einrichtung (Supabase)
1. Schema ist im Projekt `xhhyjafdasjizmtmyfvl` bereits eingespielt (`supabase/schema.sql`, nur für neue Projekte nötig).
2. `public/index.html` enthält bereits URL und Publishable Key des Projekts (öffentlich, für Browser gedacht); bei einem anderen Projekt dort `window.CFG` ändern.
3. Server-Env setzen (`.env.example` kopieren zu `.env`): `SUPABASE_URL` und `SUPABASE_SERVICE_ROLE_KEY`. **Der Service-Key bleibt geheim, nie committen, nie in den Browser.**
4. Optional in Supabase → Auth: E-Mail-Bestätigung ausschalten, wenn Registrierung ohne Mail-Klick laufen soll.

Trophäen schreibt nur der Server (RLS erlaubt Clients nur Lesen), der Server prüft das Login-Token bei jeder Verbindung.

## Lokal starten
```bash
npm install
npm run dev   # liest .env, http://localhost:3000
```
Steuerung: WASD · Maus zielen · Linksklick schießen · Leertaste/Rechtsklick Super · **Handy:** linker Stick bewegen, rechter Stick zielen und schießen, Knopf Super.

## Ränge
Pro Brawler: Bronze 0 · Silber 150 · Gold 350 · Diamant 650 · Mythisch 1000 · Legende 1500 Trophäen. Gesamtrang nutzt dieselben Stufen ×4. Werte in `TIERS` (`index.html`).

## Online stellen
GitHub Pages hostet nur statische Dateien. Den Server braucht ein Node-Host (Render, Railway, Fly.io; Start: `npm start`, Env-Variablen aus Schritt 3 dort eintragen).
Optional: `public/index.html` auf GitHub Pages und `?server=dein-dienst.onrender.com` anhängen.

## Bekannte Grenzen
Keine Client-Prediction (spürbar ab ~100 ms Ping), ein Raum, ein Gerät pro Account gleichzeitig.
