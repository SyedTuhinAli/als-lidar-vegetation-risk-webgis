/* map-core.js -- part of frontend/index.html's main script, split out for
   readability. Loaded as a plain <script src>, same global scope and
   execution order as the rest -- see index.html for the load order.

   Leaflet map init, base layers, and the on-map label/highlight/
   neighbour-decoration helpers for both the rail and power domains.
*/
/* ═══════════════════════════════════════════════════════════════════════════
   MAP — preferCanvas:true for click tolerance on thin polylines + perf
═══════════════════════════════════════════════════════════════════════════ */
const map=L.map("map",{zoomControl:true,preferCanvas:true}).setView([50.00,9.45],12);
L.control.scale({imperial:false}).addTo(map);

/* Dedicated canvas renderer for all decoration polylines (neighbour lines +
   highlight strokes).
   All WFS vector layers (segGeoLayer, _powSpanLayer, etc.) land in overlayPane
   (Leaflet default, z-index 400).  A second L.canvas() on the same pane would
   be a sibling <canvas> — DOM order decides which is on top, and the default
   canvas wins because it is appended later when the first WFS layer loads.
   Fix: create a named pane at z-index 450 — above overlayPane (400) but below
   shadowPane (500) and markerPane (600).  The browser composites it on top of
   all WFS canvas layers unconditionally, regardless of load timing or paint order.
   pointerEvents:none so clicks pass through to WFS layers below. */
map.createPane("decorPane");
map.getPane("decorPane").style.zIndex = "450";
map.getPane("decorPane").style.pointerEvents = "none";
const decorRenderer = L.canvas({pane:"decorPane"});

/* flushDecorRenderer() — call immediately after adding all decoration paths.
   Root cause: clearMapDecorations() calls .remove() on old paths → each
   _removePath() calls _requestRedraw() which schedules ONE rAF and sets
   _redrawBounds to the pixel bbox of the removed paths.  New paths added
   after that have _pxBounds===undefined (not yet projected), so _draw()'s
   `layer._pxBounds && layer._pxBounds.intersects(bounds)` check is false
   and they are skipped by the clipped partial redraw — invisible on canvas.
   Fix: cancel the stale partial-redraw rAF, null _redrawBounds so the next
   _redraw() does a full clear+draw with no clip rect and no intersects
   filter, then call _redraw() synchronously right now. */
function flushDecorRenderer(){
  if(decorRenderer._redrawRequest){
    cancelAnimationFrame(decorRenderer._redrawRequest);
    decorRenderer._redrawRequest=null;
  }
  decorRenderer._redrawBounds=null;
  decorRenderer._redraw();
}
const osmL=L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
  {maxZoom:19,attribution:"© OpenStreetMap"}).addTo(map);
const aerL=L.tileLayer(
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
  {maxZoom:19,attribution:"© Esri"});
L.control.layers({"OpenStreetMap":osmL,"Aerial":aerL},null,{collapsed:true}).addTo(map);

async function fetchWFS(typeName,cqlFilter){
  let url=`${CFG.wfsBase}?service=WFS&version=2.0.0&request=GetFeature`
    +`&typeNames=${encodeURIComponent(typeName)}&outputFormat=application/json&srsName=EPSG:25832`;
  if(cqlFilter)url+=`&CQL_FILTER=${encodeURIComponent(cqlFilter)}`;
  const ctrl=new AbortController();
  const timer=setTimeout(()=>ctrl.abort(),20000);
  try{
    const r=await fetch(url,{signal:ctrl.signal});
    if(!r.ok)throw new Error(`WFS ${typeName}: HTTP ${r.status}`);
    return r.json();
  }catch(e){
    if(e.name==="AbortError")throw new Error(`WFS ${typeName}: timed out — is GeoServer running?`);
    throw e;
  }finally{clearTimeout(timer);}
}

/* Optional enhancement, not a hard dependency: the api/ FastAPI service
   serves server-computed risk categories (same rail_segment_risk /
   powerline_span_risk tables Stage 4a/4b publish to GeoServer) as paginated
   GeoJSON, already reprojected to WGS84 server-side -- unlike fetchWFS above,
   callers must NOT run reproject() on what this returns. Returns null (never
   throws) on any failure -- not running, wrong port, CORS, timeout -- so
   every caller can fall back to its existing client-side computation rather
   than breaking the worklist panel. See api/README.md for how to run it
   alongside start_webgis.bat. */
async function fetchRiskAPI(path){
  const ctrl=new AbortController();
  const timer=setTimeout(()=>ctrl.abort(),5000);
  try{
    const r=await fetch(`${CFG.riskApiBase}${path}`,{signal:ctrl.signal});
    if(!r.ok)return null;
    return await r.json();
  }catch(e){
    return null;
  }finally{clearTimeout(timer);}
}

function reproject(geom){
  const f=c=>{const[lo,la]=toWGS(c[0],c[1]);return[lo,la];};
  const walk=(a,d)=>d===0?f(a):a.map(x=>walk(x,d-1));
  const depths={Point:0,LineString:1,MultiLineString:2,Polygon:2,MultiPolygon:3};
  if(depths[geom.type]!==undefined)geom.coordinates=walk(geom.coordinates,depths[geom.type]);
  return geom;
}

/* ═══════════════════════════════════════════════════════════════════════════
   MAP LABELS + HIGHLIGHT
   Rail domain: teal (--rail).  Power domain: amber (--power).
   Neighbour labels are interactive (cursor:pointer) and trigger Potree load.
   clearMapDecorations() is called ONLY by the caller before setHighlight/
   setPowSpanHighlight — NOT inside those functions — so async neighbour
   decoration calls don't race-clear each other on fast repeated clicks.
═══════════════════════════════════════════════════════════════════════════ */
const NEIGHBOUR_N=5;
let mapDecorations=[];
function clearMapDecorations(){mapDecorations.forEach(d=>d.remove());mapDecorations=[];}

function segMidpoint(ft){
  const coords=ft.geometry.coordinates;
  const pts=ft.geometry.type==="LineString"?coords:coords[0];
  const h=Math.floor(pts.length/2);return L.latLng(pts[h][1],pts[h][0]);
}
function powSpanMidpoint(ft){
  const coords=ft.geometry.coordinates;
  const pts=ft.geometry.type==="LineString"?coords:coords[0];
  const h=Math.floor(pts.length/2);return L.latLng(pts[h][1],pts[h][0]);
}

/* Rail neighbour label — teal border, clickable for non-selected */
function addSegLabel(ft,isSelected){
  const p=ft.properties,mid=segMidpoint(ft);
  const lenStr=p.length_m!=null?`${Math.round(p.length_m)} m`:"";
  const inner=isSelected
    ?`<div class="seg-label">▶ Seg <b>${segNum(p.seg_id)}</b>`
      +`<span style="opacity:.65">${lenStr?` · ${lenStr}`:""}</span></div>`
    :`<div class="seg-label-nb">${segNum(p.seg_id)}</div>`;
  const mk=L.marker(mid,{
    icon:L.divIcon({className:"",html:inner,iconSize:[0,0],iconAnchor:[0,8]}),
    interactive:!isSelected,zIndexOffset:isSelected?1000:500,
  }).addTo(map);
  if(!isSelected){
    mk.on("click",()=>{
      if(_clickHandled)return;_clickHandled=true;
      _featureClickedThisCycle=true;
      const nb=segById[p.seg_id];
      if(nb){clearMapDecorations();setHighlight(nb.lyr,ft);}
      openSegment(ft);
    });
  }
  mapDecorations.push(mk);
}

/* Rail neighbour context polyline — white halo + teal dashed stroke.
   renderer:decorRenderer routes these to decorPane (z-index 450), a custom pane
   above overlayPane (400) where segGeoLayer and _powSpanLayer live.
   Guaranteed visible on top regardless of WFS load order or click timing. */
function addNeighbourLine(lyr){
  const ll=lyr.getLatLngs?lyr.getLatLngs():null;if(!ll)return;
  const halo=L.polyline(ll,{color:"#ffffff",weight:9,opacity:.35,
    lineCap:"round",renderer:decorRenderer}).addTo(map);
  const pl=L.polyline(ll,{color:"#3ecfb2",weight:4,opacity:.85,
    lineCap:"round",dashArray:"6 4",renderer:decorRenderer}).addTo(map);
  mapDecorations.push(halo,pl);
}

/* Power span neighbour context polyline — white halo + amber stroke */
function addPowNeighbourLine(lyr){
  const ll=lyr.getLatLngs?lyr.getLatLngs():null;if(!ll)return;
  const halo=L.polyline(ll,{color:"#ffffff",weight:9,opacity:.35,
    lineCap:"round",renderer:decorRenderer}).addTo(map);
  const pl=L.polyline(ll,{color:"#f0a030",weight:4,opacity:.85,
    lineCap:"round",dashArray:"6 4",renderer:decorRenderer}).addTo(map);
  mapDecorations.push(halo,pl);
}

/* Power span neighbour label — border colour matches this span's tier */
function addPowSpanLabel(ft,isSelected){
  const p=ft.properties,mid=powSpanMidpoint(ft);
  const key=powSpanKey(p.tier,p.span_id_local);
  const col=powTierColor(p.tier);
  const html=isSelected
    ?`<div class="pow-label" style="border-color:${col};box-shadow:0 2px 10px ${col}33">⚡ ${POW_TIER_LABEL[p.tier]??p.tier} · Span <b>${p.span_id_local}</b></div>`
    :`<div class="pow-label-nb" style="border-color:${col};color:${col}">${p.span_id_local}</div>`;
  const mk=L.marker(mid,{
    icon:L.divIcon({className:"",html,iconSize:[0,0],iconAnchor:[0,8]}),
    interactive:!isSelected,zIndexOffset:isSelected?1000:500,
  }).addTo(map);
  if(!isSelected){
    mk.on("click",()=>{
      if(_clickHandled)return;_clickHandled=true;
      _featureClickedThisCycle=true;
      const nb=powSpanById[key];
      if(nb){clearMapDecorations();setPowSpanHighlight(nb.lyr,ft);}
      openPowSpan(ft);
    });
  }
  mapDecorations.push(mk);
}

/* Highlight vars — cleared together so switching domains leaves no stale highlight */
let highlight=null;
let powSpanHighlight=null;
function clearAllHighlights(){
  if(highlight){highlight.remove();highlight=null;}
  if(powSpanHighlight){powSpanHighlight.remove();powSpanHighlight=null;}
}

function setHighlight(lyr,ft){
  clearAllHighlights();
  const ll=lyr.getLatLngs?lyr.getLatLngs():null;
  if(ll){
    /* renderer:decorRenderer routes this to decorPane (z-index 450) which sits
       above overlayPane (400) where all WFS layers live. */
    highlight=L.polyline(ll,{color:"#fff",weight:11,opacity:.8,
      lineCap:"round",renderer:decorRenderer}).addTo(map);
  }
  addSegLabel(ft,true);
}
function setPowSpanHighlight(lyr,ft){
  clearAllHighlights();
  const ll=lyr.getLatLngs?lyr.getLatLngs():null;
  if(ll){
    powSpanHighlight=L.polyline(ll,{color:"#fff",weight:8,opacity:.75,
      lineCap:"round",renderer:decorRenderer}).addTo(map);
  }
  addPowSpanLabel(ft,true);
}

function addNeighbourDecorations(segId){
  const allIds=sortedRailSegIds(Object.keys(segById));
  const selIdx=allIds.indexOf(segId);
  if(selIdx<0)return;
  for(let i=1;i<=NEIGHBOUR_N;i++){
    [selIdx-i,selIdx+i].forEach(ni=>{
      if(ni<0||ni>=allIds.length)return;
      const nb=segById[allIds[ni]];if(!nb)return;
      addNeighbourLine(nb.lyr);addSegLabel(nb.ft,false);
    });
  }
}
/* Power span neighbours stay WITHIN the same tier — tiers are physically
   separate lines, so a big-tier span's spatial "neighbours" should never
   include a medium/small-tier span, and span_id_local resets per tier anyway
   so a single cross-tier sort order wouldn't mean anything. */
function addPowNeighbourDecorations(spanKey){
  const entry=powSpanById[spanKey];if(!entry)return;
  const tier=entry.ft.properties.tier;
  const tierIds=sortedPowerSpanIdsForTier(tier);
  const selIdx=tierIds.indexOf(spanKey);
  if(selIdx<0)return;
  for(let i=1;i<=NEIGHBOUR_N;i++){
    [selIdx-i,selIdx+i].forEach(ni=>{
      if(ni<0||ni>=tierIds.length)return;
      const nb=powSpanById[tierIds[ni]];if(!nb)return;
      addPowNeighbourLine(nb.lyr);addPowSpanLabel(nb.ft,false);
    });
  }
}
function sortedPowerSpanIdsForTier(tier){
  return Object.entries(powSpanById)
    .filter(([,{ft}])=>ft.properties.tier===tier)
    .sort((a,b)=>a[1].ft.properties.span_id_local-b[1].ft.properties.span_id_local)
    .map(([k])=>k);
}

