# Pipeline-Referenz

[← zurück zum README](../README.de.md)

**Sprache:** **Deutsch** | [English](PIPELINE_REFERENCE.md)

Vertiefendes Referenzmaterial zur Risikobewertungs-Pipeline: die
illustrierte Methodik, der manuelle QA/Korrektur-Workflow, jeder
einstellbare Parameter des Risikomodells sowie projektspezifische
Terminologie. Siehe das Haupt-[README](../README.de.md) für Überblick,
Architektur und Ergebnisse.

<a id="methodik-illustriert"></a>
### Methodik, illustriert

Die beiden zentralen Ideen der Pipeline — wie die Korridor-Footprint-/Puffer-/
Segmentgeometrie abgeleitet wird (Stage 1/2) und wie die Risikoregeln jeden
Baum bewerten (Stage 3) — lassen sich leichter anhand von Diagrammen
nachvollziehen als in Textform, ausgehend von der klassifizierten Ausgabe
von Stage 0 über dem Untersuchungsgebiet:

![Pipeline-Eingabe — Untersuchungsgebiet und Stage-0-Klassifikation](images/study-area-classification.png)

**Korridorableitung.** Bahn und Strom definieren Footprint, Suchpuffer und
Segmentierungseinheit unterschiedlich — die Breite des Schutzstreifens bei
Strom ist gesetzlich nach Spannungsebene gestaffelt, die Schutzzone der Bahn
ist mit pauschal 6 m festgelegt, und nur das 250-m-"Segment" der Bahn ist
eine willkürliche linear-referenzierte Einheit (ein Stromspannfeld dagegen
ist der reale Mast-zu-Mast-Abstand):

![Korridorableitung — Bahn und Strom](images/corridor-derivation.png)

**Risiko je Baum.** Jeder Baum wird gegenüber der nächstgelegenen Bahn-
bzw. Stromstruktur mit zwei unabhängigen Tests bewertet: *Fall-in* (könnte
der Baum beim Umstürzen das Leiterseil erreichen, über
`Reichweite = √(H²−h²)`?) und *Grow-in* (liegt das Leiterseil bereits nahe
an der Kronenhöhe?). Fall-in verwendet für beide Domänen dieselben
Schwellenwerte; Grow-in nicht — bei Strom sind die Schwellenwerte auf
Nullabstand verankert (Leiterseil bereits auf/unter Kronenhöhe), bei der
Bahn nicht:

![Risikobaum-Modell — Fall-in und Grow-in](images/risk-tree-model.png)

**Segment-/Spannfeld-Aggregation.** Die Einzelbaum-Schweregrade werden zu
einem Risikowert pro 250-m-Bahnsegment bzw. pro Stromspannfeld aggregiert —
nach Anzahl oder nach Anteil, je nachdem welcher Schwellenwert zuerst
erreicht wird —, mit einer Mindest-Stichprobengrenze, damit eine Handvoll
markierter Bäume in einem größtenteils ungeprüften Segment als
`low_confidence` statt fälschlich als `none` erscheint:

![Segment-/Spannfeld-Risikoaggregation](images/segment-risk-aggregation.svg)

<a id="manual-qc-and-correction"></a>
### Manuelle Qualitätskontrolle und Korrektur

Die Pipeline ist nicht durchgängig vollautomatisch — an mehreren Stellen im
Workflow ist ein manueller Durchgang in
[CloudCompare](https://www.cloudcompare.org/) nötig, bevor die
Risikobewertungsstufe (3a/3b) laufen darf, und jedes spätere Notebook liest
stets die *korrigierte* Datei, nie die rohe automatisierte Ausgabe:

- **Trennung von Bahninfrastruktur und Vegetation.** Die automatisierte
  Reklassifikation (Stage 1a) ist nicht perfekt — Punkte werden übersehen
  oder fälschlich zwischen der Bahn- und der Vegetationsklasse
  umklassifiziert. Stage 2a exportiert einklassige QA-Punktwolken
  (Bahninfrastruktur in Weiß, Vegetation in Grün), damit beide gezielt
  nebeneinander in CloudCompare geprüft und manuell korrigiert werden
  können. Die korrigierte Datei (`rail_infrastructure_white_corrected.laz`)
  ist es, die Stage 3a tatsächlich lädt — ein erneuter Lauf von Stage 2a
  erzeugt die ursprüngliche, unkorrigierte QA-Datei neu, überschreibt aber
  nie die eigenen Korrekturen.
- **Strommasten und Leiterseile.** Die automatisierte OSM-Abstands-
  Hochstufung in Stage 1b findet zuverlässig *eine* Stromleitung, aber
  nicht zuverlässig die richtige Klasse je Punkt — Masten fehlen häufig
  oder sind nur OSM-positioniert statt real erfasst, Leiterseile müssen
  regelmäßig aus den Klassen "unresolved"/Vegetation zurückgewonnen werden,
  und Vegetation bleibt manchmal an der Leiterseil-Klasse hängen. Stage 1b
  gibt eine explizite Korrektur-Checkliste je Kachel für CloudCompare aus:
  Masten korrigieren → Klasse `15`, Leiterseile → Klasse `14`
  (übersehene Punkte aus den Klassen `1`/`5` zurückgewinnen), anschließend
  an Leiterseilen hängengebliebene Vegetation zurück auf Klasse `5`.
  Stage 2b rekonstruiert dann Mast-zu-Mast-Spannfelder *je Spannungsebene*
  aus dieser korrigierten Punktwolke, und diese Rekonstruktion selbst
  benötigt einen zweiten manuellen Durchgang — jede Spannungsebene erhält
  ihre eigene QA-Datei (`qc_big_380kV.laz`, `qc_medium_110kV.laz`,
  `qc_small_20kV.laz`), und nur das jeweilige `*_corrected.laz`-Gegenstück
  wird weiter unten gelesen; ein erneuter Lauf von Stage 2b rührt die
  eigenen Korrekturen nie an, und eine fehlende korrigierte Datei bedeutet
  lediglich, dass die algorithmisch abgeleiteten Spannfelder dieser
  Spannungsebene unverändert übernommen werden.
- **Tunnelabschnitte.** ALS kann nicht unter die Erde sehen, daher müssen
  Tunnelsegmente von den meisten Detektoren ausgeschlossen werden. Stage
  1a/2a markieren Tunnel anhand des OSM-Tags `tunnel=yes`, vereinigt mit
  einem manuell gezeichneten Tunnelzonen-Polygon, da die OSM-Tagging allein
  nicht immer vollständig ist — der QA-Export trennt Tunnel (violett) von
  Oberfläche (weiß), sodass Lücken im OSM-Tagging sichtbar sind und von
  Hand korrigiert werden können.
- **Baumsegmentierung.** Der Watershed-/Baumspitzen-Detektor ist gut, aber
  nicht perfekt — er kann eine Krone in mehrere "Bäume" zerlegen oder zwei
  sich berührende Kronen zu einer verschmelzen, und kein einzelner
  Distanzschwellenwert behebt beide Fehlerarten gleichzeitig. Stage 2a/2b
  exportieren eine baumfarbcodierte QA-LAZ-Datei (jeder erkannte Baum
  erhält seinen eigenen Farbton, golden-angle-rotiert, damit Nachbarn
  visuell unterscheidbar sind), gezielt zur Durchsicht und Korrektur dieser
  Auf-/Verschmelzungen in CloudCompare, bevor Stage 3 das Risiko je Baum
  bewertet — ein unter- oder übersegmentierter Baum fließt sonst direkt mit
  falscher Grow-in-/Fall-in-Geometrie ein.


### Konfigurationsreferenz

Die Diagramme oben zeigen die Form des Modells; dies sind die tatsächlichen
Zahlen dahinter, für alle, die die Methodik prüfen wollen, ohne die
Config-Zelle jedes Notebooks einzeln zu öffnen. **Diese Tabelle ist eine
rein lesende Zusammenfassung — die in jeder Zeile genannte Config-Zelle ist
die einzige maßgebliche Quelle.** Falls ein Wert hier jemals falsch
erscheint, dem Notebook vertrauen, nicht dieser Tabelle.

Die Zeilen unter "Risiko pro Baum" (der Pythagoras-Reichweitentest, beide
Grow-in-Stufen und die Fraction+Count-Regel für Segmente/Spannfelder)
haben zusätzlich eine unabhängig getestete, reine Python-Spezifikation:
`scoring.py` (Repository-Wurzel) + `tests/test_scoring.py`. Dieses Modul
ist NICHT Teil des eigentlichen Pipeline-Ablaufs — die echte Bewertung
läuft weiterhin als PostGIS-SQL innerhalb von Stage 3a/3b — es existiert,
damit genau diese Schwellenwerte automatisierte Testabdeckung haben, ohne
eine laufende PostGIS-Instanz in CI zu benötigen.

| Parameter | Wert | Steuert | Quelle |
|---|---|---|---|
| `EPSG` / `SRID` | `25832` (ETRS89/UTM32N) | Koordinatenreferenzsystem für jede Kachel, jeden OSM-Extrakt und jede PostGIS-Tabelle | alle Notebooks, Config-Zelle |
| **Korridor-Footprint/-Geometrie** | | | |
| Strom `VOLTAGE_HALFWIDTH` | 380kV→40m, 220kV→35m, 60kV→25m Halbbreite, `DEFAULT_HALFWIDTH`=20m, `+EXTRA_MARGIN_M`=10m | Gesetzlich nach Spannungsebene gestaffelte Schutzstreifen-Extraktionspufferbreite (DIN EN 50341 / VDE 0210) | `stage1b_power_corridor_reclass.ipynb`, Zelle 1 |
| Bahn-Fahrdraht-HAG-Band | `RAIL_HAG_MIN`=4,5m, `RAIL_HAG_MAX`=7,5m | Höhenfenster zur Erkennung von Fahr-/Tragseil (EN 50119 / Ril 997 nominal 5,0–5,75m, + Marge) | `stage1a_rail_infrastructure.ipynb`, Zelle 1 |
| Bahn-Schutzzone | `CLEARANCE_ZONE_WIDTH_M`=6,0m | Die Rückschnittzone der DB — pauschale, toleranzfreie vegetationsfreie Zone ab der realen Gleisachse | `stage3a_postgis_rail.ipynb`, Zelle 1 |
| Vegetations-Suchpuffer | `VEG_SEARCH_BUFFER_M`=30m | Wie weit von der Gleisachse Bäume überhaupt segmentiert werden (breiter als die Schutzzone — deckt die Fall-in-Reichweite ab, nicht nur Grow-in) | `stage2a_rail_derivation.ipynb`, Zelle 1 |
| Bahn-Segmentlänge | `SEGMENT_LENGTH_M`=250m | Feste Kilometrierungseinheit zur Aggregation des Bahnrisikos (vs. das reale Mast-zu-Mast-Spannfeld bei Strom) | `stage3a_postgis_rail.ipynb`, Zelle 1 |
| **Risiko je Baum (pythagoreisches Gefahrenbaum-Modell)** | | | |
| Fall-in-Marge | `FALL_IN_MARGIN_HIGH`=1,0, `FALL_IN_MARGIN_MED`=1,3 | `horiz_dist_m <= margin × reach_m` → Schweregrad; gemeinsame Formel und Margen für Bahn und Strom | `stage3a` Zelle 1 / `stage3b` Zelle 1 |
| Grow-in-Abstand (Bahn) | `GROW_IN_HIGH_M`=3,0m, `GROW_IN_MED_M`=8,0m | Vertikale Abstandsschwellenwerte, nur für Footprint-Kandidaten | `stage3a_postgis_rail.ipynb`, Zelle 1 |
| Grow-in-Abstand (Strom) | `GROW_IN_BUFFER_MED_M`=3,0m (HIGH bei Abstand ≤ 0) | Gleiches Modell, bei Strom ist der Abstand bei null verankert (Leiterseil bereits auf/unter Kronenhöhe) — dies ist die im Diagramm hervorgehobene Asymmetrie | `stage3b_postgis_power.ipynb`, Zelle 1 |
| Mindest-Stichprobengrenze | `MIN_TREES_FOR_FRACTION`=5 | Unterhalb dieser Baumanzahl kann ein Segment/Spannfeld nicht allein nach Anteil bewertet werden — Rückfall auf `low_confidence` | `stage3a` Zelle 1 / `stage3b` Zelle 1 |
| **Baumerkennung** | | | |
| Baumgrößen-Untergrenze | `TREE_MIN_HEIGHT`=10,0m, `TREE_MIN_CROWN_R`=1,5m, `MIN_TREE_POINTS`=20 | Mindestgröße, damit etwas als Baum zählt, in beiden Korridoren | `stage2a` Zelle 1 / `stage2b` Zelle 1 |


### Glossar

Begriffe, die in den Notebooks durchgängig verwendet werden, ohne sie jedes
Mal neu zu erklären:

| Begriff | Bedeutung |
|---|---|
| ALS | Airborne Laser Scanning — die für die rohen Punktwolken verwendete LiDAR-Erfassungsmethode (im Gegensatz zu mobilem/terrestrischem Scanning). |
| HAG | Height Above Ground — die Höhe eines Punkts über der lokal interpolierten Geländeoberfläche, nicht über dem Meeresspiegel. |
| CHM | Canopy Height Model — ein Raster, das die Vegetationshöhe je Pixel angibt, abgeleitet aus HAG. |
| IDW | Inverse-Distance Weighting — ein Interpolationsverfahren, das einen Wert an einem Punkt aus benachbarten bekannten Werten schätzt, gewichtet nach Entfernung. |
| LAS-Klassifikationscodes | Ganzzahlige Punktklassen-Labels innerhalb von LAS/LAZ-Dateien (z. B. `2` = Boden, `5` = hohe Vegetation); einige Codes hier sind projektspezifische "Tier"-Codes, die während der Verarbeitung vergeben werden, nicht der generische LAS-Standard. |
| gv7 | Ein Dateinamen-Suffix der LDBV-Punktwolkenkacheln, die dieses Projekt verwendet. |
| Schutzstreifen | Deutscher rechtlicher/regulatorischer Begriff für den verbindlichen Sicherheitskorridor, der um Freileitungen freigehalten werden muss (DIN VDE 0210 / DIN EN 50341). |
| grow-in / fall-in | Die beiden in Stage 3 bewerteten Risikotypen — siehe den Abschnitt "Methodik, illustriert" im README. |
| WMS / WFS | Web Map Service / Web Feature Service — die OGC-Standards, über die GeoServer gerenderte Kartenbilder bzw. rohe Vektor-Features per HTTP ausliefert. |
| workspace / store | GeoServer-Organisationseinheiten: ein Workspace bündelt zusammengehörige Layer (wie ein Namespace); ein Store ist die Datenverbindung (hier die PostGIS-Datenbank), aus der ein Workspace veröffentlicht. |
| SQL-View-Feature-Type | Ein GeoServer-Layer, der auf einer benutzerdefinierten SQL-Abfrage statt auf einer einfachen Tabelle basiert — damit ein Layer berechnete/verknüpfte Daten live aus PostGIS anzeigen kann. |
| SLD | Styled Layer Descriptor — das XML-Format, mit dem GeoServer festlegt, wie ein Layer gerendert wird (Farben, Symbole, Schwellenwerte). |
| Octree | Eine Baumdatenstruktur, die den 3D-Raum rekursiv in kleinere Würfel unterteilt und es einem Viewer erlaubt, nur die für die aktuelle Zoomstufe benötigte Detailtiefe zu laden. |
| Potree | Ein WebGL-Punktwolken-Renderer, der für Octrees vorstrukturierte Daten liest, hier für die browserbasierten 3D-Ansichten verwendet. |
