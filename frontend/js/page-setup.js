/* page-setup.js -- part of frontend/index.html's main script, split out for
   readability. Loaded as a plain <script src>, same global scope and
   execution order as the rest -- see index.html for the load order.

   Config, i18n strings, language switching, the resize-drag handle,
   and the rail/power worklist-tab buttons.
*/
/* ═══════════════════════════════════════════════════════════════════════════
   CONFIG
   ALS_XMIN: eastern boundary of downloaded tiles (tile 523 starts at x=523000).
   Towers west of this have no ALS coverage and are excluded from the WFS query.
═══════════════════════════════════════════════════════════════════════════ */
const CFG={
  wfsBase:       "http://localhost:8000/geoserver/bahnkorridor/wfs",
  wmsBase:       "http://localhost:8000/geoserver/bahnkorridor/wms",
  /* FastAPI risk service (api/) -- :8001 for local `start_webgis.bat` use,
     since range_server.py already owns :8000. Optional: fetchRiskAPI()
     swallows any failure here (not running, wrong port, CORS) and callers
     fall back to the pre-existing client-side tree-count computation, so
     the map works with GeoServer alone if this isn't running. See
     api/README.md "Run locally (without Docker), alongside start_webgis.bat". */
  riskApiBase:   "http://localhost:8001/risk",
  treeLayer:     "bahnkorridor:rail_tree_risk",
  railInfraLayer:"bahnkorridor:rail_infrastructure",
  railSegLayer:  "bahnkorridor:rail_segment",
  powLayer:      "bahnkorridor:powerline_tree_risk",
  powSpanLayer:  "bahnkorridor:powerline_span",
  powObjLayer:   "bahnkorridor:powerline_object",
  segIndex:      "potree/rail_segments/index.json",
  powerSegIndex: "potree/power_segments/index.json",
  potreeBuild:   "potree/Potree_1.8.2/Potree_1.8.2/build/potree",
  potreeLibs:    "potree/Potree_1.8.2/Potree_1.8.2/libs",
  /* ALS tile footprint east boundary — tiles 521/522 have no downloaded data */
  ALS_XMIN: 523000,
};


/* ═══════════════════════════════════════════════════════════════════════════
   I18N — bilingual UI strings (EN default, DE on request). The whole page is
   re-rendered from scratch on every load (init() IIFE re-fetches WFS and
   rebuilds every layer/tooltip/popup), so a language switch simply persists
   the choice and reloads — every string the user then sees, including ones
   built dynamically from map/tree click handlers, is already in the chosen
   language from the very first render. No live hot-swap of already-rendered
   Leaflet layers is attempted (out of scope / unnecessary given the reload).
═══════════════════════════════════════════════════════════════════════════ */
const I18N={
  en:{
    "page.title":"Spessartbahn Corridor — Vegetation & Power-Line Risk Monitor",
    "hdr.ttl":"Spessartbahn Corridor · Risk Monitor",
    "hdr.route":"Aschaffenburg – Lohr am Main",
    "hdr.survey":"Aerial LiDAR survey",
    "hdr.desc":"Vegetation & power-line encroachment",
    "hdr.databadge":"Data: ALS 2025",
    "hdr.lang_toggle_title":"Switch language (reloads the page)",
    "stat.seg":"Rail segments",
    "stat.tree":"Rail at-risk trees",
    "stat.hi":"High severity trees",
    "stat.pspan":"Power spans (ALS)",
    "stat.ptree":"High encroach trees",
    "lbar.layers":"Layers",
    "lbar.seg":"Rail corridor segments",
    "lbar.tree":"Rail trees (encroachment risk)",
    "lbar.pow":"Power-line trees (encroachment)",
    "lbar.tower":"Towers (studied spans)",
    "lbar.span":"Power spans (380/110/20 kV)",
    "lbar.railinfra":"Rail infrastructure (track/wire/mast)",
    "leg.title_rail":"Rail tree risk severity",
    "leg.rail_high":"High (grow-in or fall-in)",
    "leg.rail_medium":"Medium (grow-in or fall-in)",
    "leg.title_tiers":"Power line tiers",
    "leg.tier_big":"380 kV (big)",
    "leg.tier_medium":"110 kV (medium)",
    "leg.tier_small":"20 kV (small)",
    "leg.title_markers":"Tree & infrastructure markers",
    "leg.rail_tree_high":"Rail tree — high risk",
    "leg.pow_tree_high":"Power tree — high encroachment",
    "leg.pow_tree_medium":"Power tree — medium encroachment",
    "leg.railinfra":"Rail infrastructure (track/wire/mast, display only)",
    "leg.tower":"Tower (studied spans only) — click for adjacent spans",
    "leg.span_nodl":"Power span — ALS not downloaded",
    "wl.title":"Priority worklist",
    "wl.tab_rail":"Rail segments",
    "wl.tab_pow":"Power spans",
    "wl.key_rail":"High = high-severity trees nearby · Total = all trees in segment",
    "wl.key_pow":"High = high-severity trees · Total = all trees in span",
    "wl.loading":"Loading…",
    "wl.no_high_rail":"No high-severity rail trees found.",
    "wl.no_high_pow":"No high-severity power trees found.",
    "wl.failed_rail":"Failed to load rail trees:<br>{msg}",
    "wl.showing_top_segments":"Showing top 15 of {n} segments",
    "wl.showing_top_spans":"Showing top 15 of {n} spans",
    "wl.seg_title":"Segment {n} · {high} high-risk of {total} trees{lenStr}",
    "wl.seg_label":"Seg&nbsp;{n} <small>({high}&nbsp;high / {total}&nbsp;total{lenStr})</small>",
    "wl.span_title":"{tierLbl} span {id} · {high} high-severity trees · {total} total",
    "wl.span_label":"{tierLbl} · Span {id} <small>({high}&nbsp;high / {total}&nbsp;total)</small>",
    "pc.default_title":"3D Point Cloud Viewer",
    "pc.collapse_title_collapse":"Collapse viewer",
    "pc.collapse_title_expand":"Expand viewer",
    "pc.close":"Close",
    "pc.default_msg":"Select a segment or span on the map<br>to load its 3D point cloud here.",
    "pc.meta_default":"Details",
    "k.tree_id":"Tree ID",
    "k.height_m":"Height (m)",
    "k.crown_r_m":"Crown radius (m)",
    "k.combined_risk":"Combined risk",
    "k.growin_risk":"Grow-in risk",
    "k.fallin_risk":"Fall-in risk",
    "k.vert_clear_m":"Vertical clearance (m)",
    "k.dist_rail_m":"Distance to rail (m)",
    "k.nearest_seg":"Nearest segment",
    "k.status":"Status",
    "k.length_m":"Length (m)",
    "k.points":"Points",
    "k.trees_nearby":"Trees nearby",
    "k.high_risk_trees":"High-risk trees",
    "k.near_tunnel_trees":"Near-tunnel trees",
    "k.tier":"Tier",
    "k.span_id":"Span ID",
    "k.tower_a":"Tower A",
    "k.tower_b":"Tower B",
    "k.trees_in_span":"Trees in span",
    "k.encroach_risk":"Encroachment risk",
    "k.horiz_risk":"Horizontal risk",
    "k.vert_risk":"Vertical risk",
    "k.dist_tower_m":"Distance to tower (m)",
    "k.tower_id":"Tower ID",
    "v.not_assessed_tunnel":"Not assessed — near tunnel",
    "v.tunnel_not_assessed":"Tunnel — not risk-assessed",
    "v.near_tunnel_count":"{n} (not risk-assessed)",
    "v.dead_end":"— (dead end)",
    "v.dead_end_suffix":" (dead end)",
    "v.dead_end_suffix_dim":" <span style=\"opacity:.6\">(dead end)</span>",
    "mt.rail_tree":"🌲 Rail tree {id}",
    "mt.power_tree":"⚡ Power tree {id}",
    "mt.tower":"Tower {id}",
    "mt.rail_segment":"Rail segment {n}",
    "disp.pow_span":"{tierLbl} span {id}",
    "msg.span_status_wrap":"⚡ {dispLbl}<br><span style=\"color:var(--dim);font-size:11px\">{body}</span>",
    "tt.segment":"<b>Segment {n}</b><br>Length: {m} m",
    "tt.tunnel_suffix":"<br><span style=\"color:#aab\">🚇 Tunnel — not risk-assessed</span>",
    "tt.rail_tree_near_tunnel":"<b>Rail tree</b><br>Height: {h} m<br><span style=\"color:var(--dim)\">Not assessed — near tunnel</span>",
    "tt.rail_tree":"<b>Rail tree</b><br>Height: {h} m<br>Risk: <b>{risk}</b> (grow-in: {gi}, fall-in: {fi})<br>Vertical clearance: {vc} m<br>Distance to rail: {dr} m",
    "tt.power_tree":"<b>Power-line tree</b><br>Height: {h} m<br>Encroachment risk: <b>{risk}</b><br>Horizontal: {ha} · Vertical: {va}<br>Distance to tower: {dt} m",
    "tt.pow_span_nodl":"<b>{tierLbl} span {id}</b><br><span style=\"color:#999;font-size:10px\">ALS tiles not downloaded</span>",
    "tt.pow_span_dl":"<b>{tierLbl} span {id}</b>",
    "tt.pow_span_stub_suffix":" <span style=\"color:#999;font-size:10px\">(dead end)</span>",
    "tt.tower":"<b>Tower {id}</b> · {tierLbl}",
    "pct.rail_segment":"Rail segment {n}{tunnelTag}{lenStr}",
    "pct.pow_span":"⚡ {tierLbl} span {id}",
    "pct.rail_tree":"🌲 Rail tree {id} — segment {n}",
    "pct.power_tree":"⚡ Power tree {id} — {tierLbl} span {spanId}",
    "vl.rail_segment":"Rail Segment {n} · 3D view",
    "vl.pow_span":"⚡ {tierLbl} Span {id} · 3D view",
    "vl.rail_tree":"🌲 Segment {n} (tree {id}) · 3D view",
    "vl.power_tree":"⚡ {tierLbl} span {spanId} (tree {id}) · 3D view",
    "msg.tunnel_tree":"🌲 Rail tree {id}<br><span style=\"color:var(--dim);font-size:11px\">ALS shows vegetation here, but the rail line runs underground (tunnel) at this point — no encroachment risk applies.</span>",
    "msg.no_span_power":"⚡ Power tree {id}<br><span style=\"color:var(--dim);font-size:11px\">No span assigned — re-run Stage 2b to link this tree to a span.</span>",
    "msg.tower_header":"Tower {id} · {tierLbl}",
    "msg.no_studied_span":"<br><span style=\"color:var(--dim);font-size:11px\">No studied span found at this tower.</span>",
    "msg.option_span":"⚡ Span {id}",
    "msg.select_span_prompt":"<br><span style=\"color:var(--dim);font-size:11px\">Select a span to see its tree risk:</span>",
    "msg.no_segment_assigned":"🌲 Rail tree {id}<br><span style=\"color:var(--dim);font-size:11px\">No segment assigned — re-run Stage 3a to link this tree to a segment.</span>",
    "msg.loading_segment":"Loading 3D — segment {n}…",
    "msg.building_segment":"Building 3D viewer — segment {n}…",
    "msg.no_coverage_segment":"No point-cloud coverage for segment {n}.<br><span style=\"color:var(--dim);font-size:11px\">Outside processed tiles or too few points.</span>",
    "msg.potree_failed":"Potree scripts failed:<br><code>{msg}</code>",
    "msg.loading_span":"Loading 3D — {dispLbl}…",
    "msg.als_not_downloaded":"ALS tiles for this span were not downloaded.<br>Download the missing western tiles and re-run Stage 4b.",
    "msg.no_coverage_extent":"No 3D point cloud — outside the processed ALS extent.",
    "msg.building_span":"Building 3D viewer — {dispLbl}…",
    "msg.no_render_area":"3D viewer has no render area ({w}×{h}px).<br><span style=\"font-size:11px;color:var(--dim)\">Drag the divider wider, then click again.</span>",
    "msg.cloud_failed":"3D cloud failed to load.<br><code>{url}</code>",
    "msg.tunnel_banner":"🚇 <b>Rail segment {n} — tunnel</b><br>ALS shows vegetation above, but the rail line runs underground here — no encroachment risk applies. Point cloud shown for context only."
  },
  de:{
    "page.title":"Spessartbahn-Korridor — Vegetations- und Leitungstrassen-Risikomonitor",
    "hdr.ttl":"Spessartbahn-Korridor · Risikomonitor",
    "hdr.route":"Aschaffenburg – Lohr am Main",
    "hdr.survey":"Luftgestützte LiDAR-Befliegung",
    "hdr.desc":"Vegetations- und Leitungstrassen-Gefährdung",
    "hdr.databadge":"Daten: ALS 2025",
    "hdr.lang_toggle_title":"Sprache wechseln (lädt die Seite neu)",
    "stat.seg":"Bahnsegmente",
    "stat.tree":"Bäume mit Bahnrisiko",
    "stat.hi":"Bäume mit hohem Schweregrad",
    "stat.pspan":"Spannfelder (ALS)",
    "stat.ptree":"Bäume mit hoher Annäherung",
    "lbar.layers":"Ebenen",
    "lbar.seg":"Bahnkorridor-Segmente",
    "lbar.tree":"Bahnbäume (Annäherungsrisiko)",
    "lbar.pow":"Leitungsbäume (Annäherung)",
    "lbar.tower":"Masten (untersuchte Spannfelder)",
    "lbar.span":"Spannfelder (380/110/20 kV)",
    "lbar.railinfra":"Bahninfrastruktur (Gleis/Fahrdraht/Mast)",
    "leg.title_rail":"Risiko-Schweregrad Bahnbäume",
    "leg.rail_high":"Hoch (Grow-in oder Fall-in)",
    "leg.rail_medium":"Mittel (Grow-in oder Fall-in)",
    "leg.title_tiers":"Spannungsebenen",
    "leg.tier_big":"380 kV (groß)",
    "leg.tier_medium":"110 kV (mittel)",
    "leg.tier_small":"20 kV (klein)",
    "leg.title_markers":"Baum- und Infrastruktur-Symbole",
    "leg.rail_tree_high":"Bahnbaum — hohes Risiko",
    "leg.pow_tree_high":"Leitungsbaum — hohe Annäherung",
    "leg.pow_tree_medium":"Leitungsbaum — mittlere Annäherung",
    "leg.railinfra":"Bahninfrastruktur (Gleis/Fahrdraht/Mast, nur Anzeige)",
    "leg.tower":"Mast (nur untersuchte Spannfelder) — klicken für Nachbar-Spannfelder",
    "leg.span_nodl":"Spannfeld — ALS nicht heruntergeladen",
    "wl.title":"Prioritäre Arbeitsliste",
    "wl.tab_rail":"Bahnsegmente",
    "wl.tab_pow":"Spannfelder",
    "wl.key_rail":"Hoch = Bäume mit hohem Risiko in der Nähe · Gesamt = alle Bäume im Segment",
    "wl.key_pow":"Hoch = Bäume mit hohem Risiko · Gesamt = alle Bäume im Spannfeld",
    "wl.loading":"Lädt…",
    "wl.no_high_rail":"Keine Bahnbäume mit hohem Risiko gefunden.",
    "wl.no_high_pow":"Keine Leitungsbäume mit hohem Risiko gefunden.",
    "wl.failed_rail":"Bahnbäume konnten nicht geladen werden:<br>{msg}",
    "wl.showing_top_segments":"Zeigt die ersten 15 von {n} Segmenten",
    "wl.showing_top_spans":"Zeigt die ersten 15 von {n} Spannfeldern",
    "wl.seg_title":"Segment {n} · {high} mit hohem Risiko von {total} Bäumen{lenStr}",
    "wl.seg_label":"Seg&nbsp;{n} <small>({high}&nbsp;hoch / {total}&nbsp;gesamt{lenStr})</small>",
    "wl.span_title":"{tierLbl} Spannfeld {id} · {high} Bäume mit hohem Risiko · {total} gesamt",
    "wl.span_label":"{tierLbl} · Spannfeld {id} <small>({high}&nbsp;hoch / {total}&nbsp;gesamt)</small>",
    "pc.default_title":"3D-Punktwolken-Viewer",
    "pc.collapse_title_collapse":"Viewer einklappen",
    "pc.collapse_title_expand":"Viewer ausklappen",
    "pc.close":"Schließen",
    "pc.default_msg":"Wählen Sie ein Segment oder Spannfeld auf der Karte aus,<br>um die 3D-Punktwolke hier zu laden.",
    "pc.meta_default":"Details",
    "k.tree_id":"Baum-ID",
    "k.height_m":"Höhe (m)",
    "k.crown_r_m":"Kronenradius (m)",
    "k.combined_risk":"Gesamtrisiko",
    "k.growin_risk":"Grow-in-Risiko",
    "k.fallin_risk":"Fall-in-Risiko",
    "k.vert_clear_m":"Vertikaler Abstand (m)",
    "k.dist_rail_m":"Abstand zur Bahnlinie (m)",
    "k.nearest_seg":"Nächstes Segment",
    "k.status":"Status",
    "k.length_m":"Länge (m)",
    "k.points":"Punkte",
    "k.trees_nearby":"Bäume in der Nähe",
    "k.high_risk_trees":"Bäume mit hohem Risiko",
    "k.near_tunnel_trees":"Bäume nahe Tunnel",
    "k.tier":"Spannungsebene",
    "k.span_id":"Spannfeld-ID",
    "k.tower_a":"Mast A",
    "k.tower_b":"Mast B",
    "k.trees_in_span":"Bäume im Spannfeld",
    "k.encroach_risk":"Annäherungsrisiko",
    "k.horiz_risk":"Horizontales Risiko",
    "k.vert_risk":"Vertikales Risiko",
    "k.dist_tower_m":"Abstand zum Mast (m)",
    "k.tower_id":"Mast-ID",
    "v.not_assessed_tunnel":"Nicht bewertet — nahe Tunnel",
    "v.tunnel_not_assessed":"Tunnel — nicht risikobewertet",
    "v.near_tunnel_count":"{n} (nicht risikobewertet)",
    "v.dead_end":"— (Sackgasse)",
    "v.dead_end_suffix":" (Sackgasse)",
    "v.dead_end_suffix_dim":" <span style=\"opacity:.6\">(Sackgasse)</span>",
    "mt.rail_tree":"🌲 Bahnbaum {id}",
    "mt.power_tree":"⚡ Leitungsbaum {id}",
    "mt.tower":"Mast {id}",
    "mt.rail_segment":"Bahnsegment {n}",
    "disp.pow_span":"{tierLbl} Spannfeld {id}",
    "msg.span_status_wrap":"⚡ {dispLbl}<br><span style=\"color:var(--dim);font-size:11px\">{body}</span>",
    "tt.segment":"<b>Segment {n}</b><br>Länge: {m} m",
    "tt.tunnel_suffix":"<br><span style=\"color:#aab\">🚇 Tunnel — nicht risikobewertet</span>",
    "tt.rail_tree_near_tunnel":"<b>Bahnbaum</b><br>Höhe: {h} m<br><span style=\"color:var(--dim)\">Nicht bewertet — nahe Tunnel</span>",
    "tt.rail_tree":"<b>Bahnbaum</b><br>Höhe: {h} m<br>Risiko: <b>{risk}</b> (Grow-in: {gi}, Fall-in: {fi})<br>Vertikaler Abstand: {vc} m<br>Abstand zur Bahnlinie: {dr} m",
    "tt.power_tree":"<b>Leitungsbaum</b><br>Höhe: {h} m<br>Annäherungsrisiko: <b>{risk}</b><br>Horizontal: {ha} · Vertikal: {va}<br>Abstand zum Mast: {dt} m",
    "tt.pow_span_nodl":"<b>{tierLbl} Spannfeld {id}</b><br><span style=\"color:#999;font-size:10px\">ALS-Kacheln nicht heruntergeladen</span>",
    "tt.pow_span_dl":"<b>{tierLbl} Spannfeld {id}</b>",
    "tt.pow_span_stub_suffix":" <span style=\"color:#999;font-size:10px\">(Sackgasse)</span>",
    "tt.tower":"<b>Mast {id}</b> · {tierLbl}",
    "pct.rail_segment":"Bahnsegment {n}{tunnelTag}{lenStr}",
    "pct.pow_span":"⚡ {tierLbl} Spannfeld {id}",
    "pct.rail_tree":"🌲 Bahnbaum {id} — Segment {n}",
    "pct.power_tree":"⚡ Leitungsbaum {id} — {tierLbl} Spannfeld {spanId}",
    "vl.rail_segment":"Bahnsegment {n} · 3D-Ansicht",
    "vl.pow_span":"⚡ {tierLbl} Spannfeld {id} · 3D-Ansicht",
    "vl.rail_tree":"🌲 Segment {n} (Baum {id}) · 3D-Ansicht",
    "vl.power_tree":"⚡ {tierLbl} Spannfeld {spanId} (Baum {id}) · 3D-Ansicht",
    "msg.tunnel_tree":"🌲 Bahnbaum {id}<br><span style=\"color:var(--dim);font-size:11px\">ALS zeigt hier Vegetation, aber die Bahnlinie verläuft an dieser Stelle unterirdisch (Tunnel) — es besteht kein Annäherungsrisiko.</span>",
    "msg.no_span_power":"⚡ Leitungsbaum {id}<br><span style=\"color:var(--dim);font-size:11px\">Kein Spannfeld zugeordnet — Stage 2b erneut ausführen, um diesen Baum einem Spannfeld zuzuordnen.</span>",
    "msg.tower_header":"Mast {id} · {tierLbl}",
    "msg.no_studied_span":"<br><span style=\"color:var(--dim);font-size:11px\">Kein untersuchtes Spannfeld an diesem Mast gefunden.</span>",
    "msg.option_span":"⚡ Spannfeld {id}",
    "msg.select_span_prompt":"<br><span style=\"color:var(--dim);font-size:11px\">Spannfeld wählen, um dessen Baumrisiko zu sehen:</span>",
    "msg.no_segment_assigned":"🌲 Bahnbaum {id}<br><span style=\"color:var(--dim);font-size:11px\">Kein Segment zugeordnet — Stage 3a erneut ausführen, um diesen Baum einem Segment zuzuordnen.</span>",
    "msg.loading_segment":"3D wird geladen — Segment {n}…",
    "msg.building_segment":"3D-Viewer wird aufgebaut — Segment {n}…",
    "msg.no_coverage_segment":"Keine Punktwolken-Abdeckung für Segment {n}.<br><span style=\"color:var(--dim);font-size:11px\">Außerhalb der verarbeiteten Kacheln oder zu wenige Punkte.</span>",
    "msg.potree_failed":"Potree-Skripte fehlgeschlagen:<br><code>{msg}</code>",
    "msg.loading_span":"3D wird geladen — {dispLbl}…",
    "msg.als_not_downloaded":"ALS-Kacheln für dieses Spannfeld wurden nicht heruntergeladen.<br>Fehlende westliche Kacheln herunterladen und Stage 4b erneut ausführen.",
    "msg.no_coverage_extent":"Keine 3D-Punktwolke — außerhalb des verarbeiteten ALS-Bereichs.",
    "msg.building_span":"3D-Viewer wird aufgebaut — {dispLbl}…",
    "msg.no_render_area":"3D-Viewer hat keinen Darstellungsbereich ({w}×{h}px).<br><span style=\"font-size:11px;color:var(--dim)\">Trennlinie breiter ziehen und erneut klicken.</span>",
    "msg.cloud_failed":"3D-Punktwolke konnte nicht geladen werden.<br><code>{url}</code>",
    "msg.tunnel_banner":"🚇 <b>Bahnsegment {n} — Tunnel</b><br>ALS zeigt oben Vegetation, aber die Bahnlinie verläuft hier unterirdisch — es besteht kein Annäherungsrisiko. Punktwolke dient nur zur Orientierung."
  }
};
let LANG=(localStorage.getItem("wg_lang")==="de")?"de":"en";
/* Named i18n(), not t() -- the codebase already uses `t` as an ordinary local
   variable/parameter name in a few places (e.g. openSegment's tree filters,
   a worklist click handler's `const t=segById[segId]`); reusing `t` for the
   global lookup would silently shadow in those scopes. */
function i18n(key,vars){
  const s=(I18N[LANG]&&I18N[LANG][key]!=null)?I18N[LANG][key]:I18N.en[key];
  if(s==null)return key;
  if(!vars)return s;
  return s.replace(/\{(\w+)\}/g,(_,k)=>(vars[k]!==undefined?vars[k]:`{${k}}`));
}
function setLang(lang){
  localStorage.setItem("wg_lang",lang==="de"?"de":"en");
  location.reload();
}
function applyStaticI18n(){
  document.title=i18n("page.title");
  const setText=(id,key)=>{const el=document.getElementById(id);if(el)el.textContent=i18n(key);};
  setText("hdr-ttl","hdr.ttl");
  setText("hdr-route","hdr.route");
  setText("hdr-survey","hdr.survey");
  setText("hdr-desc","hdr.desc");
  setText("hdr-databadge","hdr.databadge");
  setText("l-seg","stat.seg");setText("l-tree","stat.tree");setText("l-hi","stat.hi");
  setText("l-pspan","stat.pspan");setText("l-ptree","stat.ptree");
  setText("bl-layers","lbar.layers");
  setText("lbl-seg","lbar.seg");setText("lbl-tree","lbar.tree");setText("lbl-pow","lbar.pow");
  setText("lbl-tower","lbar.tower");setText("lbl-span","lbar.span");setText("lbl-railinfra","lbar.railinfra");
  setText("leg-title-rail","leg.title_rail");
  setText("leg-rail-high","leg.rail_high");setText("leg-rail-medium","leg.rail_medium");
  setText("leg-title-tiers","leg.title_tiers");
  setText("leg-tier-big","leg.tier_big");setText("leg-tier-medium","leg.tier_medium");setText("leg-tier-small","leg.tier_small");
  setText("leg-title-markers","leg.title_markers");
  setText("leg-rail-tree-high","leg.rail_tree_high");
  setText("leg-pow-tree-high","leg.pow_tree_high");setText("leg-pow-tree-medium","leg.pow_tree_medium");
  setText("leg-railinfra","leg.railinfra");setText("leg-tower","leg.tower");setText("leg-span-nodl","leg.span_nodl");
  setText("wl-title","wl.title");setText("wl-tab-rail","wl.tab_rail");setText("wl-tab-pow","wl.tab_pow");
  setText("wkey-rail","wl.key_rail");setText("wkey-pow","wl.key_pow");
  document.querySelectorAll(".i18n-loading").forEach(el=>el.textContent=i18n("wl.loading"));
  setText("pc-close-lbl","pc.close");
  setText("pc-state-default-msg","pc.default_msg");
  const coll=document.getElementById("pc-collapse");
  if(coll)coll.title=i18n("pc.collapse_title_collapse");
  const langBtn=document.getElementById("lang-toggle");
  if(langBtn){
    langBtn.textContent=LANG==="de"?"EN":"DE";
    langBtn.title=i18n("hdr.lang_toggle_title");
    langBtn.onclick=()=>setLang(LANG==="de"?"en":"de");
  }
}
applyStaticI18n();

proj4.defs("EPSG:25832",
  "+proj=utm +zone=32 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs");
const toWGS=(x,y)=>proj4("EPSG:25832","EPSG:4326",[x,y]);

/* RAMP/scoreColor: no longer used — was for the old per-segment risk_score,
   which doesn't exist in the new schema (Stage 2a scores individual trees,
   not segments). Left defined rather than deleted in case a future segment-
   level rollup view gets added and wants this ramp back. */
const RAMP=[[10,"#1a9850"],[20,"#91cf60"],[35,"#d9ef8b"],
            [50,"#fee08b"],[65,"#fc8d59"],[75,"#d73027"]];
function scoreColor(s){for(const[b,c]of RAMP)if(s<=b)return c;return"#d73027";}

/* Power tier colours — 3 voltage tiers, distinct from each other and from the
   rail teal / risk-severity ramp. Shared between the 2D map (span lines, tower
   icons) and CLASS_COLORS above (3D octree). Medium keeps the app's original
   --power amber since that was already the established "power domain" colour;
   big/small get new colours that don't collide with it, rail teal, or r1-r6. */
const POW_TIER_COLORS={
  big_380kV:    "#e63991",
  medium_110kV: "#f0a030",
  small_20kV:   "#4fc3f7",
};
const POW_TIER_LABEL={big_380kV:"380 kV",medium_110kV:"110 kV",small_20kV:"20 kV"};
function powTierColor(tier){return POW_TIER_COLORS[tier]??"#f0a030";}

/* Power span/tower key — span_id_local and tower_id both restart at 0 within
   each tier (Stage 1b fix, so "medium span 0" can't collide with an unrelated
   big-tier span sharing the same number), so tier must always be part of the
   key. Every power lookup table (powSpanById, powerTreesBySpan, index.json)
   is keyed this way — never by span_id_local/tower_id alone. */
function powSpanKey(tier,spanIdLocal){return `${tier}_${spanIdLocal}`;}
function powTowerKey(tier,towerId){return `${tier}_${towerId}`;}

/* Rail segment IDs from Stage 4a are flat "seg_{N}" strings (a single
   chronological running counter, west -> east) — not plain integers like the
   old rail_segment scheme, so Number("seg_0") is still NaN and a numeric
   sort/lookup would still silently break (this was a real bug here until
   fixed: both addNeighbourDecorations and scheduleLoad used to do exactly
   that). Sort by the embedded integer instead. */
function parseSegId(id){
  const m=/^seg_(\d+)$/.exec(id);
  return m?Number(m[1]):Infinity;
}
function sortedRailSegIds(ids){
  return [...ids].sort((a,b)=>parseSegId(a)-parseSegId(b));
}
/* Display-only: segment_id is already the full "seg_87" text, so any label
   template that also writes "Seg "/"Segment " in front of it duplicates the
   word ("Seg seg_87"). Use this for anything shown to the user; keep the raw
   segId for lookups/keys (segById, railTreesBySegment, scheduleLoad, etc). */
function segNum(segId){
  const n=parseSegId(segId);
  return Number.isFinite(n)?n:segId;
}

/* ═══════════════════════════════════════════════════════════════════════════
   DRAG-TO-RESIZE
═══════════════════════════════════════════════════════════════════════════ */
(function initResize(){
  const div=document.getElementById("divider");
  const pcCol=document.getElementById("pc-col");
  let startX=0,startW=0;
  div.addEventListener("mousedown",e=>{
    e.preventDefault();startX=e.clientX;startW=pcCol.offsetWidth;
    div.classList.add("dragging");document.body.classList.add("resizing");
    function onMove(e){
      const delta=startX-e.clientX;
      const newW=Math.max(160,Math.min(window.innerWidth*0.82,startW+delta));
      pcCol.style.flex=`0 0 ${newW}px`;map.invalidateSize();
    }
    function onUp(){
      div.classList.remove("dragging");document.body.classList.remove("resizing");
      document.removeEventListener("mousemove",onMove);
      document.removeEventListener("mouseup",onUp);
      map.invalidateSize();
      if(viewer){
        const area=document.getElementById("potree_render_area");
        try{viewer.renderer?.setSize(area.clientWidth,area.clientHeight);}catch(_){}
      }
    }
    document.addEventListener("mousemove",onMove);
    document.addEventListener("mouseup",onUp);
  });
})();

/* ═══════════════════════════════════════════════════════════════════════════
   WORKLIST TABS
═══════════════════════════════════════════════════════════════════════════ */
function switchTab(which){
  document.getElementById("tab-rail").classList.toggle("on",which==="rail");
  document.getElementById("tab-pow").classList.toggle("on",which==="pow");
  document.getElementById("wl-rail").style.display=which==="rail"?"":"none";
  document.getElementById("wl-pow").style.display=which==="pow"?"":"none";
  document.getElementById("wkey-rail").style.display=which==="rail"?"":"none";
  document.getElementById("wkey-pow").style.display=which==="pow"?"":"none";
}

