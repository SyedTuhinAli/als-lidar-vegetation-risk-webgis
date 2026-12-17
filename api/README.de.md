# api/

[← zurück zum README](../README.de.md)

**Sprache:** **Deutsch** | [English](README.md)

FastAPI-Backend, das Risikodaten aus PostGIS bereitstellt. Zwei Endpunkte —
`/risk/rail/segments` und `/risk/power/spans` — liefern dieselben
server-seitig berechneten, konfidenzbegrenzten Risikokategorien, die
Stage 4a/4b bereits nach GeoServer veröffentlichen, als paginiertes GeoJSON.
Die Arbeitslisten-Panels für Bahn/Strom im Frontend rufen diese optional auf
(siehe `fetchRiskAPI` in `frontend/js/worklist.js`), um Segmente/Spannfelder nach
der echten PostGIS-Kategorie statt nach einer clientseitigen
Baumanzahl-Näherung zu sortieren, und fallen auf die alten clientseitigen
Zählungen zurück, falls die API nicht erreichbar ist — die Karte
funktioniert also auch weiterhin mit GeoServer allein, wenn dieser Service
nicht mitläuft. Schichtenregel, per Konvention durchgesetzt (nicht durch ein
Tool):

- **`routes/`** — dünn. Request validieren, eine `services/`-Funktion
  aufrufen, Antwort zurückgeben. Kein SQL, keine Geschäftslogik.
- **`services/`** — die einzigen Module, die PostGIS abfragen dürfen. Formen
  Ergebnisse in die von `schemas/` definierten Dicts/Modelle.
- **`schemas/`** — die Antwortverträge (Pydantic-Modelle). Definieren, was
  das Frontend erhält, unabhängig von Tabellen-/Spaltennamen.
- **`config.py`** — die einzige Stelle, an der Zugangsdaten und
  Verbindungseinstellungen aus der Umgebung gelesen werden.
- **`db.py`** — die einzige Stelle, an der die SQLAlchemy-Engine erzeugt
  wird.

**Keine Authentifizierung, und `CORS_ORIGINS` ist standardmäßig `*`** —
eine bewusste Entscheidung für dieses Portfolio-/Demo-Deployment: Beide
Endpunkte sind rein lesend, die Daten sind nicht sensibel. Bitte nicht
ungeprüft als Vorlage für eine produktive API ohne vorherige
Authentifizierung übernehmen.

## Lokal ausführen (ohne Docker), neben `start_webgis.bat`

`start_webgis.bat` bedient das Frontend bereits unter `:8000` (über
`range_server.py`), also die API auf einem **anderen** Port ausführen —
`:8001` —, um einen Portkonflikt zu vermeiden. `CFG.riskApiBase` im Frontend
erwartet genau diesen Port für die lokale (Nicht-Docker-)Nutzung.

Hier zählen nur `PG_*` und `CORS_ORIGINS` — `Settings` in `config.py` hat
überhaupt keine `GS_*`-Felder (die existieren nur für den
`geoserver`-Container von docker-compose; siehe die Kommentare in
`env.example`), daher müssen diese für diese API nicht gesetzt werden. Am
einfachsten ist eine `.env`-Datei innerhalb von `api/`:

```
cd api
pip install -r requirements.txt
cp ../env.example .env
# .env bearbeiten: PG_HOST=localhost, PG_PASS=<ihr echtes lokales Postgres-Passwort>
# (SCHEMA_NAME ist standardmäßig "spessart" -- nur setzen, falls ihre Pipeline
# einen anderen PostGIS-Schemanamen verwendet)
uvicorn main:app --reload --port 8001
```

Die eigene CORS-Middleware der API (`CORS_ORIGINS`, Standard `*`) erlaubt es
dem Frontend unter `:8000`, sie unter `:8001` direkt abzufragen — kein Proxy
nötig. Interaktive API-Dokumentation: <http://localhost:8001/docs>.

## Über Docker Compose ausführen

Vom Repository-Root aus: `docker compose up --build`. Liest `.env` (zuerst
`env.example` nach `.env` kopieren und echte Werte eintragen). Dies
veröffentlicht die API unter `:8000` — das dauerhaft laufende
Serving-Stack-Szenario aus dem Haupt-README, getrennt vom lokalen
Entwicklungsaufbau mit `start_webgis.bat` + `:8001` oben (die beiden sind
nicht dafür gedacht, gleichzeitig zu laufen; der Compose-Stack hat noch
keinen eigenen Frontend-Container).
