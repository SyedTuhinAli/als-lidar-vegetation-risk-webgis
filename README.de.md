# Spessartbahn Risikomonitor für Schienen- und Stromleitungskorridore

[![CI](https://github.com/SyedTuhinAli/als-lidar-vegetation-risk-webgis/actions/workflows/ci.yml/badge.svg)](https://github.com/SyedTuhinAli/als-lidar-vegetation-risk-webgis/actions/workflows/ci.yml)
[![Python 3.11+](https://img.shields.io/badge/python-3.11%2B-blue)](pyproject.toml) [![Lizenz: Alle Rechte vorbehalten](https://img.shields.io/badge/Lizenz-Alle%20Rechte%20vorbehalten-lightgrey)](LICENSE)
[![PyTorch](https://img.shields.io/badge/PyTorch-Deep%20Learning-EE4C2C)](environment-wsl.yml)

**Sprache:** **Deutsch** | [English](README.md)
*Dieses README, jedes Notebook und das Live-Frontend sind durchgehend zweisprachig (DE/EN) — Details in [docs/LAYOUT.de.md](docs/LAYOUT.de.md).*

Ein vollständiges ALS (Airborne Laser Scanning)-LiDAR-WebGIS zur Überwachung des Vegetationsrisikos
(Grow-in und Fall-in, angelehnt an NERC FAC-003) entlang eines realen
deutschen Bahnkorridors — der Aschaffenburg–Lohr-Spessartbahn — sowie der
parallel verlaufenden 380/110/20-kV-Stromleitungen. Vollständig selbst
entwickelt: Deep-Learning-Punktwolkenklassifikation (RandLA-Net via Myria3D),
räumliche Risikobewertung in PostGIS, Veröffentlichung der Kartendienste über
GeoServer, 3D-Punktwolken-Rendering via Potree und ein Leaflet-basiertes
Frontend zur Durchsicht markierter Bäume und Segmente.

Dieses Projekt wurde zwei Abteilungen der Deutschen Bahn vorgestellt und
stieß auf interessiertes Feedback, darunter eine direkte Rückmeldung des
Teams, das tatsächlich für die Vegetationskontrolle zuständig ist, mit
Interesse an weiterem Zugriff und Datenaustausch — es wurde für einen realen
operativen Anwendungsfall entwickelt, nicht als Demo-Datensatz.

Ein Demo-Video ist hier verfügbar: <https://youtu.be/qs4UApKzuQI>.

![Ein Klick auf ein markiertes Baumsegment öffnet dessen klassifizierte 3D-Punktwolke](docs/images/click-opens-3d-view.gif)
*Ein Segment auf der 2D-Karte (oder in der Prioritätsliste) anklicken — die 3D-Punktwolke lädt, Bäume farblich nach Kronensegmentierung codiert.*

## Je nach Hintergrund hier einsteigen

Dieses Repository deckt mehrere unterschiedliche Fachrichtungen ab — hier direkt zum passenden Teil springen:

- **Software-Entwickler** — [`api/`](api/README.de.md): FastAPI, eine schlanke Schichtung routes → services → schemas, Konfiguration über Umgebungsvariablen, und Tests, die die Service-Schicht mocken und daher ohne laufende Datenbank durchlaufen. CI (`ruff`, `black`, `pytest`) liegt in [`.github/workflows/ci.yml`](.github/workflows/ci.yml). Hierfür ist kein GIS-Hintergrund nötig.
- **GIS-Ingenieur** — [`notebooks/`](notebooks) und [Methodik, illustriert](#methodik-illustriert): die eigentliche Pipeline aus Klassifikation → Korridor-Ableitung → PostGIS-Risikoregeln → GeoServer-Veröffentlichung, einschließlich der Grow-in-/Fall-in-Abstandslogik und der von der DB-Richtlinie 882.9201 / DIN EN 50341 abgeleiteten Schwellenwerte.
- **Geoinformatiker / Full-Stack-Geospatial** — [Architektur](#architektur): wie PostGIS, GeoServer (WMS/WFS), die API und das Leaflet/Potree-Frontend end-to-end zu einem Serving-Stack zusammenspielen.

## Screenshots

![Dashboard — Arbeitsliste Bahnsegmente, 2D-Karte und 3D-Punktwolkenansicht nebeneinander](docs/images/webgis-dashboard-rail-segment42.png)
*Bahnsegment 42, ausgewählt aus der priorisierten Arbeitsliste (vom Server als "High" eingestuft): links die 2D-Karte, rechts die klassifizierte 3D-Punktwolke des Segments — einzelne Baumkronen farblich codiert.*

![Dashboard — Arbeitsliste Stromleitungsspannfelder, 2D-Karte und 3D-Punktwolkenansicht nebeneinander](docs/images/webgis-dashboard-power-span19.png)
*110-kV-Spannfeld 19, ausgewählt aus der Arbeitsliste für Stromleitungen (hier nach roher High/Gesamt-Baumanzahl sortiert): Leiterseile und Maststruktur sichtbar in der 3D-Ansicht, die durch die klassifizierten Baumkronen verläuft.*

## Zentrale Ergebnisse

Die folgenden Zahlen stammen aus der vollständig korrigierten Pipeline — alle
16 Kacheln, manuell korrigierte Punktwolken (siehe
[Manuelle Qualitätskontrolle und Korrektur](docs/PIPELINE_REFERENCE.de.md#manual-qc-and-correction)) —
vollständig durch Stage 3a/3b gelaufen. Neu erzeugt aus der Live-Datenbank,
Stand Dezember 2026, über `make_result_charts.py` — siehe den Eintrag
dieses Skripts unter
[Aufbau des Repositories](#aufbau-des-repositories), falls Sie die Werte
selbst neu erzeugen möchten.

**Hinweis zur Validierung:** Diese Zahlen stammen aus den automatisierten
geometrischen Risikoregeln der Pipeline, nicht aus einer
Feld-Ground-Truth-Erhebung für diesen konkreten Korridor — DB-Kontakte, die
eine frühe Präsentation dieses Projekts gesehen haben, nannten die
Feldvalidierung als naheliegenden nächsten Schritt vor jedem operativen
Einsatz. Die Zahlen sind als Priorisierungswerkzeug zu verstehen, nicht als
zertifiziertes Prüfergebnis. Die zugrundeliegenden ALS-Punktwolken wurden 2025 beflogen — die
Zahlen sind also eine Momentaufnahme des Vegetationszustands jenes Jahres;
durch Baumwachstum seither kann das tatsächliche Risiko heute höher oder
niedriger liegen, je nach Wuchsrate und seitdem erfolgten
Rückschnittmaßnahmen.

**Bahn** — 4.718 Korridorbäume bewertet über 102 Streckenkilometrierungs-Segmente
(je 250 m): 1.064 Bäume mit Risiko (1.062 über Fall-in; die 76 risikobehafteten
Bäume aus dem Grow-in-Test sind nahezu dieselbe Population — nur 2 zusätzliche
Bäume kommen hinzu, da jeder Grow-in-Baum automatisch die Stufe "High" erhält,
weil seine Krone bereits innerhalb der 6-m-Schutzzone liegt), 2.992 Bäume in
Tunnelnähe (erfasst, aber von der Segmentbewertung ausgeschlossen). Auf
Segmentebene: **22 High, 13 Medium, 2 Low-Confidence, 27 None, 38 als Tunnel
ausgeschlossen**.

**Strom** — 3.814 Korridorbäume bewertet über 95 Mast-zu-Mast-Spannfelder
(89 Masten, 3 Spannungsebenen): 1.958 Bäume mit Risiko — vollständig erfasst
durch den Grow-in-Test (Abstand Leiterseil–Baumkrone, für jeden Baum geprüft);
1.119 davon sind zusätzlich durch den pythagoreischen Fall-in-Reichweitentest
markiert. Auf Spannfeldebene: **50 High, 6 Medium, 7 Low-Confidence, 32 None**
— konzentriert bei 20 kV (43 der 50 High-Spannfelder), der Spannungsebene mit
den geringsten Abständen.

![Risikoschweregrad-Verteilung nach Segment und Spannfeld, Bahnsegmente und Stromspannfelder nach Spannungsebene](docs/images/key-results-risk-distribution.png)

**Grow-in vs. Fall-in, nach Spannungsebene.** Die beiden Risikotypen
verhalten sich je nach Infrastruktur sehr unterschiedlich: Bei der Bahn sind
Grow-in-Bäume fast immer sofort als "High" eingestuft, sobald sie überhaupt
im Zielbereich liegen (Krone bereits innerhalb der 6-m-Schutzzone), während
die Fall-in-Schwere kontinuierlich mit der Baumhöhe relativ zum Korridor
ansteigt:

![Bahn Grow-in (Eintritt in die Schutzzone) und Fall-in (Schweregrad) Aufschlüsselung](docs/images/key-results-growin-fallin-rail.png)

Bei Strom wird die Grow-in/Fall-in-Verteilung stark von der Spannungsebene
bestimmt — die niedrigeren, näheren Leiterseile bei 20 kV führen dazu, dass
ein deutlich größerer Anteil naher Bäume bei beiden Tests mit Medium oder
High bewertet wird als bei 110 kV oder 380 kV:

![Strom Grow-in und Fall-in Aufschlüsselung nach Spannungsebene](docs/images/key-results-growin-fallin-power.png)

## Architektur

Stage 0 (`stage0_classify.ipynb`) ist der Einstiegspunkt: Hier läuft das
[FRACTAL-LidarHD](https://huggingface.co/IGNF/FRACTAL-LidarHD_7cl_randlanet)
RandLA-Net-Modell (über [Myria3D](https://github.com/IGNF/myria3d)) über die
rohen ALS-Kacheln, um 7-Klassen-klassifizierte `*_gv7.laz`-Punktwolken zu
erzeugen, die anschließend von Stage 1 verarbeitet werden. Dafür ist eine
CUDA-GPU erforderlich, ausgeführt unter WSL2 — die Conda-Umgebung ist in
`environment-wsl.yml` festgehalten (`environment.yml` im Repository-Root
deckt nur die Windows-seitige `pointcloud`-Umgebung für Stage 1–5 ab). Der
GPU-Stack selbst (PyTorch+CUDA-Build, PyG-Wheels, Myria3D) lässt sich nicht
in einer einfachen `environment.yml` fixieren und wird von den Zellen 3–4 des
Notebooks selbst installiert — siehe die Kommentare dieser Datei für den
manuellen Schritt. Reproduzierbar also grundsätzlich schon, aber nicht etwas,
das ein Reviewer ohne passende GPU-Hardware selbst ausführen kann — die
folgende Pipeline beginnt daher bei den bereits klassifizierten Kacheln.

Die restliche Pipeline läuft in 10 Notebook-Stages, Bahn und Strom parallel
verarbeitet:

[![Durchgängige Pipeline, von der ALS-Punktwolke bis zum Browser](docs/images/pipeline-flow.de.svg)](docs/images/pipeline-flow.de.svg)
*Vektorgrafik — zum Öffnen klicken, in beliebiger Größe ohne Unschärfe.*

Stage 1a ist die eine Ausnahme von "PostGIS beginnt erst bei Stage 3": sie
schreibt direkt nach der Reklassifikation zusätzlich eine abgedünnte Tabelle
`rail_infrastructure_point_preview`, nur damit die frisch klassifizierten
Bahnpunkte schon vor den Risikoregeln aus Stage 2a/3a in GeoServer
vorschaubar sind. Das ist ein QC-Überbleibsel aus einer älteren
Stage-Aufteilung, das bewusst beibehalten wurde — es ist nützlich, auf seine
eigene Preview-Tabelle beschränkt und berührt keine Tabelle, die von den
Risikoregeln gelesen oder geschrieben wird.

Reihenfolge: `stage0 → stage1a → stage1b → stage2a → stage2b → stage3a →
stage3b → stage4a → stage4b → stage5a → stage5b`. Bahn und Strom sind
unabhängige Stränge, die erst im gemeinsamen Frontend zusammenlaufen.

**Risikomodell:** Jeder Baum wird auf zwei unabhängige Risikotypen geprüft —
*Grow-in* (ein Baum innerhalb der verbindlichen Schutzzone der Infrastruktur,
der durch weiteres Höhenwachstum die Leitungen erreichen könnte) und
*Fall-in* (ein Baum außerhalb dieser Zone, aber hoch genug, um die
Infrastruktur im Umsturzfall zu erreichen, geprüft über einen
pythagoreischen Reichweitentest). Die Schwere wird nach vertikalem Abstand
bzw. horizontaler Reichweitenmarge gestuft, wobei Tunnelabschnitte und
Segmente mit geringer Stichprobengröße explizit behandelt werden, statt
stillschweigend falsch eingestuft zu werden.

**Stack:** PyTorch + Myria3D/RandLA-Net (Punktwolkenklassifikation),
PostgreSQL + PostGIS, GeoServer, Python (laspy/PDAL, GeoPandas, SQLAlchemy),
PotreeConverter, Leaflet + Potree im Frontend.

## Pipeline-Referenz

Die illustrierte Schritt-für-Schritt-Methodik (wie die Korridorgeometrie
abgeleitet und jeder Baum bewertet wird), der manuelle QA/Korrektur-Workflow
(CloudCompare-Durchgänge vor Stage 3a/3b), jeder einstellbare Parameter des
oben beschriebenen Modells sowie ein Glossar der Projektbegriffe sind in
[docs/PIPELINE_REFERENCE.de.md](docs/PIPELINE_REFERENCE.de.md#methodik-illustriert)
dokumentiert, statt hier im README.

## Aufbau des Repositories

```
notebooks/             10-stufige LiDAR-Pipeline (Schiene + Strom) — Conda, nicht containerisiert
run_pipeline.py         headless Orchestrator für die obigen Notebooks
api/                    FastAPI-Service über der PostGIS-Risikoausgabe der Pipeline
frontend/               Leaflet- + Potree-WebGIS (index.html) + Proxy-Server
scoring.py              getestete, reine Python-Spezifikation der Risikoformeln (für tests/)
docker-compose.yml      PostGIS + GeoServer + API — der dauerhaft laufende Serving-Stack
docs/                   Setup-Anleitung, Pipeline-/Risikomodell-Referenz, vollständiger Aufbau
```

Die vollständige Datei-für-Datei-Aufschlüsselung — was jedes Skript/jeder
Ordner macht, was per `.gitignore` ausgeschlossen ist und warum — steht in
[docs/LAYOUT.de.md](docs/LAYOUT.de.md).

## Einrichtung

Die vollständige Einrichtung — Conda-Umgebung, Zugangsdaten, Ausführen der
gesamten Pipeline, der Windows-GeoServer-Rechte-Workaround und der Start des
Docker-Serving-Stacks — ist in [docs/SETUP.de.md](docs/SETUP.de.md) beschrieben.

## Datenquellen

Die rohen ALS-Punktwolken stammen vom Open-Geodaten-Portal des Bayerischen
Landesamts für Digitalisierung, Breitband und Vermessung (LDBV)
(<https://geodaten.bayern.de/opengeodata/>), lizenziert unter **CC BY 4.0**
— frei nutzbar mit Namensnennung. Straßen-/Bahn-/Stromleitungs-Vektordaten
stammen von OpenStreetMap. Quellenangabe: *© Bayerische
Vermessungsverwaltung – geodaten.bayern.de, Daten verändert;
© OpenStreetMap-Mitwirkende.*

## Nicht enthalten

Rohe/verarbeitete Punktwolkendaten, GeoPackages und Potree-Octrees sind
über `.gitignore` ausgeschlossen — sie sind mehrere Gigabyte groß, aus den
LDBV-Kacheln über diese Notebooks neu erzeugbar und für eine Versionierung
in Git nicht praktikabel. Die abgeleiteten Risiko-Ausgaben (konkrete
baumgenaue Risikobewertungen für reale Bahn-/Stromleitungsinfrastruktur)
werden hier ebenfalls nicht veröffentlicht, da sie einen aktiven
Versorgungskorridor beschreiben und keine generischen Beispieldaten sind.
Interne Geschäftsunterlagen und Präsentationsmaterialien zu diesem Projekt
sind ebenfalls ausgeschlossen.

## Lizenz

Siehe [`LICENSE`](LICENSE). Dieser Code wird zur Durchsicht und für
Portfolio-Zwecke bereitgestellt — Sie sind herzlich eingeladen, ihn zu
lesen, auszuführen und seine Funktionsweise zu prüfen. Eine darüber
hinausgehende Nutzung (in einem eigenen Projekt, kommerziell oder
anderweitig) erfordert vorherige Rücksprache.
