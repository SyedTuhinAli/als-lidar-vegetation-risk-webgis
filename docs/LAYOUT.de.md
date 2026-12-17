# Aufbau des Repositories

## Aufbau des Repositories

- `notebooks/` — die oben beschriebene 10-stufige Pipeline. Erzeugt die
  Daten; läuft über Conda, nicht containerisiert (einmalige, rechenintensive
  Verarbeitung großer lokaler LiDAR-Kacheln — nichts, das jeder Reviewer
  selbst erneut ausführen sollte). Zu jedem Notebook gibt es ein
  `*.de.ipynb`-Gegenstück mit identischem Code und einer deutschen
  Übersetzung jedes Kommentars und jeder Markdown-Zelle — der Code selbst
  ist identisch, nur die Kommentierung unterscheidet sich.
- `run_pipeline.py` — führt Stage 1a bis 5b vollständig headless über
  `jupyter nbconvert` aus (ein Befehl statt jedes Notebook einzeln zu
  öffnen), protokolliert jede Stage nach `notebooks/run_logs/`.
  `--only`/`--from-stage`, um eine Teilmenge auszuführen oder an einer
  Stelle fortzusetzen; siehe [docs/SETUP.de.md](docs/SETUP.de.md).
- `api/` — eine FastAPI-Serviceschicht über der PostGIS-Ausgabe der
  Pipeline (`routes/` → `services/` → `schemas/`, siehe
  [`api/README.de.md`](api/README.de.md) für die Schichtenregel, und
  `tests/` für die Testabdeckung).
  Interaktive Dokumentation unter `/docs`, sobald der Service läuft.
  Stellt `/risk/rail/segments` und `/risk/power/spans` bereit — dieselben
  konfidenzbegrenzten Risikokategorien, die Stage 4a/4b nach GeoServer
  veröffentlichen. Die Arbeitslisten in der Frontend-Seitenleiste rufen
  diese API optional auf (`fetchRiskAPI` in `frontend/js/worklist.js`), um Segmente/
  Spannfelder nach dieser server-seitig berechneten Kategorie statt nach
  einer clientseitigen Baumanzahl zu sortieren, und fallen auf die
  clientseitige Zählung zurück, falls die API nicht läuft — die Karte
  selbst wird in beiden Fällen vollständig aus GeoServers WFS/WMS gerendert
  (über den Proxy von `range_server.py`); siehe
  [`api/README.de.md`](api/README.de.md), wie die API neben
  `start_webgis.bat` gestartet wird.
- `frontend/` — das Leaflet- + Potree-WebGIS (`index.html`), sein Range-/
  CORS-Proxy-Server (`range_server.py`) und ein Windows-Starter
  (`start_webgis.bat`). `index.html` hat einen eingebauten DE/EN-Umschalter
  (oben rechts im Header) für deutschsprachige Prüfer:innen — eine Seite,
  keine separate Datei, da der gesamte Inhalt clientseitig aus Live-
  GeoServer-Daten erzeugt wird; der Wechsel lädt die Seite in der gewählten
  Sprache neu.
- `frontend/js/` — die clientseitige Logik von `index.html`, nach Thema
  aufgeteilt (`page-setup.js`, `map-core.js`, `worklist.js`, `panels.js`,
  `potree-viewer.js`) und als einfache `<script src>`-Tags in dieser
  Reihenfolge geladen, kein Build-Schritt oder Bundler nötig — derselbe
  globale Scope wie bei einer einzigen Datei, nur leichter zu überblicken.
- `scoring.py` + `tests/test_scoring.py` — reine Python-Spezifikation,
  unabhängig getestet, der Pythagoras-Fall-in/Grow-in-Formeln und der
  Fraction+Count-Aggregationsregel für Segmente/Spannfelder, abgeglichen
  mit den Schwellenwerten aus
  [docs/PIPELINE_REFERENCE.de.md](docs/PIPELINE_REFERENCE.de.md#konfigurationsreferenz).
  Die eigentliche Pipeline bewertet weiterhin per PostGIS-SQL in Stage
  3a/3b -- dies existiert, damit diese Schwellenwerte CI-fähige
  Testabdeckung haben, ohne eine laufende Datenbank zu benötigen.
- `tests/` — Pytest-Tests für die API und die obige Scoring-Spezifikation,
  gegen eine gemockte Serviceschicht ausgeführt (keine laufende Datenbank
  nötig).
- `docker-compose.yml` — verbindet PostGIS + GeoServer + API miteinander;
  der dauerhaft laufende Serving-Stack, getrennt von der Pipeline oben.
- `env.example` — dokumentiert die Umgebungsvariablen, die der
  Serving-Stack benötigt; nach `.env` kopieren (in `.gitignore`) und mit
  echten Werten befüllen.
- `Makefile` — `make up` / `down` / `logs` / `reset-db` / `test` / `lint`.
- `.github/workflows/ci.yml` — lintet (`ruff`, `black`), führt die
  API-Tests aus und validiert `docker-compose.yml` bei jedem Push.
- `environment.yml`, `setup_credentials.py`, `check_geo_stack.py` —
  Hilfsskripte zur Einrichtung der Pipeline-Umgebung (Stage 1–5, Windows).
  Für den Docker-Serving-Stack nicht erforderlich — siehe stattdessen
  `docker-compose.yml`.
- `make_result_charts.py` — erzeugt die drei oben gezeigten
  "Zentrale Ergebnisse"-Diagramme direkt aus `rail_segment_risk`/
  `powerline_span_risk`/`v_rail_tree_risk`/`v_powerline_tree_risk`
  (der PostGIS-Ausgabe von Stage 3a/3b) neu, damit sie stets mit der
  echten Datenbank übereinstimmen, statt manuell bearbeitete Exporte zu
  sein. In der `pointcloud`-Conda-Umgebung ausführen, sobald sich die
  korrigierten Daten aus Stage 3a/3b ändern.
- `environment-wsl.yml` — separate Conda-Umgebung (`mls`) nur für Stage 0,
  die WSL2 und eine CUDA-GPU benötigt; siehe [Architektur](#architektur)
  oben.
- `006_tools/` — nicht versioniert (Drittanbieter-Binärdatei, siehe
  [docs/SETUP.de.md](docs/SETUP.de.md) Schritt 5): erwarteter Speicherort für
  `PotreeConverter.exe`, von Stage 5a/5b zum Erzeugen der Octrees je
  Segment/Spannfeld genutzt.
- `frontend/potree/` — nicht versioniert (Drittanbieter-Viewer +
  generierte Octrees, siehe [docs/SETUP.de.md](docs/SETUP.de.md) Schritt 6):
  erwarteter Speicherort für den Potree-1.8.2-Viewer-Build/die Libraries
  sowie die von Stage 5a/5b erzeugten Octrees je Segment/Spannfeld.
- `pyproject.toml` — Projektmetadaten sowie Lint-/Format-Tool-Konfiguration
  (`ruff`, `black`), gemeinsam genutzt von Pipeline und `api/`. Conda +
  `environment.yml` bleibt der unterstützte Weg zur Einrichtung der
  Pipeline-Umgebung; dies ist kein installierbares Paket.
- [`docs/SETUP.de.md`](docs/SETUP.de.md), [`docs/PIPELINE_REFERENCE.de.md`](docs/PIPELINE_REFERENCE.de.md) — vollständige
  Setup-Anleitung und die ausführliche Pipeline-/Risikomodell-Referenz,
  aus diesem README ausgelagert, um es überschaubar zu halten.
