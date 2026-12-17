# Einrichtung

[← zurück zum README](../README.de.md)

**Sprache:** **Deutsch** | [English](SETUP.md)

1. Conda-Umgebung erstellen: `conda env create -f environment.yml`. (Stage 0
   benötigt eine separate WSL2-Umgebung, `environment-wsl.yml` — siehe
   [Architektur](../README.de.md#architektur); überspringen, falls Sie bei
   den bereits klassifizierten `*_gv7.laz`-Kacheln starten, was der
   übliche Fall ist.)
2. Zugangsdaten als Umgebungsvariablen setzen, bevor Jupyter gestartet wird
   — `SPESSARTBAHN_PG_PASSWORD`, `SPESSARTBAHN_GS_PASSWORD` — oder
   `setup_credentials.py` interaktiv ausführen. In den Notebooks ist
   nichts fest codiert.
3. Optional `SPESSARTBAHN_BASE_DIR` setzen, falls die Notebooks außerhalb
   des Standardlayouts des `notebooks/`-Ordners ausgeführt werden.
4. PostgreSQL 17 + PostGIS und GeoServer müssen lokal erreichbar sein (oder
   die Verbindungseinstellungen in der Config-Zelle jedes Notebooks
   anpassen).
5. [PotreeConverter](https://github.com/potree/PotreeConverter/releases)
   herunterladen (hier Version 2.1.1, Windows-Binärdateien) und so
   entpacken, dass die ausführbare Datei unter
   `006_tools/PotreeConverter_windows_x64/PotreeConverter.exe` relativ zum
   Projekt-Root landet (oder dort, wo `SPESSARTBAHN_BASE_DIR` hinzeigt).
   Wird nur für Stage 5a/5b benötigt — fehlt sie, geben diese Notebooks die
   Konvertierungsbefehle stattdessen nur aus, statt fehlzuschlagen, sodass
   der Rest der Pipeline trotzdem ausgeführt werden kann.
6. Das [Potree-1.8.2-Viewer-Release](https://github.com/potree/potree/releases/tag/1.8.2)
   herunterladen und so entpacken, dass die Ordner `build/potree` und
   `libs` unter `frontend/potree/Potree_1.8.2/Potree_1.8.2/build/potree`
   bzw. `frontend/potree/Potree_1.8.2/Potree_1.8.2/libs` relativ zum
   Projekt-Root landen — `frontend/index.html` lädt den Viewer genau aus
   diesen Pfaden (`potreeBuild` / `potreeLibs`). Wird nur benötigt, um die
   3D-Punktwolken tatsächlich im Frontend anzusehen; die Karten-/
   Risikotabellen-Seite der Oberfläche funktioniert auch ohne.

Die gesamte Pipeline mit einem einzigen Befehl durchgängig ausführen:

```
python run_pipeline.py
```

Dies führt jede Stage headless über `jupyter nbconvert` aus, in der oben
genannten Reihenfolge, und schreibt ein Log je Stage nach
`notebooks/run_logs/`. Mit `--only stage1a stage2a` eine Teilmenge
ausführen, oder mit `--from-stage stage3a` nach einem Fehler an einer
Stelle fortsetzen.

### Windows: GeoServer-Datenverzeichnis-Rechte (nur bei lokaler Installation)

Falls GeoServer eine lokale Windows-Installation ist statt des unten
beschriebenen Docker-Service, ist sein Datenverzeichnis
(`C:\ProgramData\GeoServer` standardmäßig) genauso gesperrt wie
`C:\Program Files`. Das idempotente Veröffentlichungsmuster von Stage 4a/4b
(`DELETE featureType → pollen bis verschwunden → den veralteten
Featuretype-Ordner auf der Festplatte löschen → POST neu`) muss bei jedem
erneuten Durchlauf Dateien in diesem Verzeichnis löschen und neu anlegen —
ein nicht erhöhter Python-Kernel kann das standardmäßig nicht, und man sieht
`Access is denied` beim `rmdir`-Schritt.

Einmaliger Fix, einmal pro Workspace in einer erhöhten Eingabeaufforderung
oder PowerShell auszuführen:

```
icacls "C:\ProgramData\GeoServer\workspaces\<ihr-workspace>" /grant "<ihr-benutzername>:(OI)(CI)F" /T
```

(In PowerShell das gesamte Argument `<user>:(OI)(CI)F` als eine
zusammenhängende Zeichenkette in Anführungszeichen setzen — unquotiert
versucht PowerShell, `(OI)` als Subexpression zu interpretieren.)

Falls GeoServer selbst gar nicht erst startet (`Unable to create temp dir`
im Start-Log), gilt dieselbe Rechte-Sperre für das Installationsverzeichnis
— Modify-Rechte auf `C:\Program Files\GeoServer` auf demselben Weg vergeben,
über dessen Eigenschaften → Sicherheit-Tab.

**Dateien, die bereits vor dem `icacls`-Grant existiert haben.** `/grant`
*fügt* nur einen neuen ALLOW-Eintrag hinzu — es löscht keine widersprüchliche
Berechtigung, die eine Datei bereits bei ihrer ursprünglichen Erstellung
erhalten hat (z. B. noch aus der Zeit, als GeoServer als Windows-Dienst
unter einem anderen Sicherheitskontext lief). Diese veraltete,
dateispezifische Berechtigung gewinnt gegenüber der neuen, vererbten
Ordnerberechtigung, sodass Featuretype-Ordner und Style-Dateien, die vor dem
Grant existierten, trotz erfolgreichem `icacls`-Befehl weiterhin mit
`Access is denied` (Zelle 6) oder einem knappen, detaillosen `400 Bad
Request` (`upload_style` in Zelle 7) fehlschlagen können.

Beide Stage4a/4b-Notebooks umgehen dies inzwischen automatisch: Zelle 4
startet GeoServer jetzt **erhöht** (`Start-Process -Verb RunAs` auf
`startup.bat`, ein UAC-Prompt pro GeoServer-Neustart) statt als normalen
Hintergrundprozess. Der erhöhte Start erlaubt es GeoServers eigenen internen
Löschvorgängen (Zelle 6s `DELETE featureType → pollen → rmdir`, Zelle 7s
`upload_style` mit `DELETE ?purge=true → pollen → POST neu`), diese
veralteten dateispezifischen Berechtigungen direkt zu überschreiben, sodass
kein manuelles Shift+Löschen im Explorer mehr nötig ist. Falls GeoServer
bereits nicht erhöht lief (gestartet vor diesem Fix oder aus einer früheren
Sitzung), startet Zelle 4 ihn nicht neu — zuerst den alten
`java.exe`/`javaw.exe`-Prozess beenden (Task-Manager → Details-Tab), damit
der erhöhte Neustart tatsächlich erfolgt.

### Die "Zentrale Ergebnisse"-Diagramme neu erzeugen

Nach Stage 3a/3b (oder jedes Mal, wenn sich die korrigierten Daten ändern)
können die drei Diagramme im "Zentrale Ergebnisse"-Abschnitt des README
direkt aus der laufenden Datenbank neu erzeugt werden:

```
conda activate pointcloud
set SPESSARTBAHN_PG_PASSWORD=<ihr lokales Postgres-Passwort>
python make_result_charts.py
```

Dies schreibt frische PNGs nach `docs/images/` — vor dem Commit prüfen, da
sich die zugrunde liegenden Kategorieverteilungen (nicht nur das Styling)
ändern können, falls sich die korrigierten Daten geändert haben.

### Das Ergebnis lokal ansehen (ohne Docker)

Wenn PostGIS und GeoServer bereits durch die obige Pipeline befüllt sind
(lokale Installationen, nicht Docker), ist der einfachste Weg, sich das
WebGIS tatsächlich anzusehen:

```
frontend\start_webgis.bat
```

Doppelklicken oder aus einem Terminal ausführen. Die Datei erhöht sich
selbst, stellt sicher, dass GeoServer läuft, bedient `frontend/` unter
`http://localhost:8000` (über `range_server.py`, das auch WFS/WMS-Anfragen
an GeoServer weiterleitet), und öffnet das Frontend im Browser. Dies ist
der primäre Weg, wie das Projekt im Alltag tatsächlich genutzt wird.

Optional zusätzlich den FastAPI-Service (`api/`) auf einem separaten Port
daneben laufen lassen, sodass die Bahn-/Strom-Arbeitslisten in der
Seitenleiste nach der echten, PostGIS-berechneten Risikokategorie statt
nach einer clientseitigen Baumanzahl sortieren — siehe den Abschnitt
"Lokal ausführen (ohne Docker)" in [`api/README.de.md`](../api/README.de.md).
Das ist additiv: Karte
und Arbeitslisten funktionieren auch ohne ihn einwandfrei, nur mit einer
gröberen clientseitigen Sortierung.

### Den Serving-Stack (PostGIS + GeoServer + API) mit Docker ausführen

Alternativ benötigen die dauerhaft laufenden Services PostgreSQL oder
GeoServer gar nicht lokal installiert:

```
cp env.example .env   # zuerst echte Werte eintragen
docker compose up --build
```

Dies startet PostGIS, GeoServer (`kartoza/geoserver:2.25.2`,
Standard-Admin-Zugangsdaten überschrieben aus `.env` — nicht zwingend
dieselbe GeoServer-Version wie eine lokale Windows-Installation; das
REST-/Publish-Verhalten sollte übereinstimmen, wurde aber nicht Zeile für
Zeile dagegen geprüft) und die API unter <http://localhost:8000>
(interaktive Dokumentation unter `/docs`). `make up` / `make down` /
`make logs` sind Abkürzungen für dasselbe.

Dies ist ein eigenständiges Szenario gegenüber `start_webgis.bat` oben,
keine Ergänzung dazu — beide sind nicht dafür gedacht, gemeinsam zu
laufen. `start_webgis.bat` bindet sich ohnehin nicht an diesen Stack an:
`range_server.py` belegt bereits `:8000` selbst (ein Konflikt mit der API
hier), und `CFG.riskApiBase` im Frontend ist fest auf `:8001` eingestellt,
nicht auf `:8000` dieses Stacks. Für die Risiko-Sortierung im Frontend
lokal die Nicht-Docker-Einrichtung unter `:8001` im Abschnitt
"Lokal ausführen (ohne Docker)" von `api/README.de.md` verwenden.
