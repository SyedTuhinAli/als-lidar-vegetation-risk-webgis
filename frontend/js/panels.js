/* panels.js -- part of frontend/index.html's main script, split out for
   readability. Loaded as a plain <script src>, same global scope and
   execution order as the rest -- see index.html for the load order.

   Layer-visibility toggles, the point-cloud panel's open/close/collapse,
   segment/span click handlers, the metadata sidebar, and the PC state overlay.
*/
/* ═══════════════════════════════════════════════════════════════════════════
   LAYER TOGGLES
═══════════════════════════════════════════════════════════════════════════ */
function bindTog(cbId,wrapId,getL){
  const cb=document.getElementById(cbId),wrap=document.getElementById(wrapId);
  cb.addEventListener("change",()=>{
    const l=getL();if(l){cb.checked?l.addTo(map):l.remove();}
    wrap.classList.toggle("on",cb.checked);
  });
}
/* Rail segment toggle controls both casing + inner layers together */
(()=>{
  const cb=document.getElementById("t-seg"),wrap=document.getElementById("tw-seg");
  cb.addEventListener("change",()=>{
    if(cb.checked){
      if(segCasingLayer)segCasingLayer.addTo(map);
      if(segGeoLayer)segGeoLayer.addTo(map);
    }else{
      if(segCasingLayer)segCasingLayer.remove();
      if(segGeoLayer)segGeoLayer.remove();
    }
    wrap.classList.toggle("on",cb.checked);
  });
})();
bindTog("t-tree","tw-tree",()=>window._treeLayer);
bindTog("t-pow","tw-pow",()=>window._powLayer);
bindTog("t-tower","tw-tower",()=>window._powObjLayer);
bindTog("t-span","tw-span",()=>window._powSpanLayer);
bindTog("t-railinfra","tw-railinfra",()=>window._railInfraLayer);

/* Blank-map click clears highlights + decorations */
let _featureClickedThisCycle=false;
/* _clickHandled: with preferCanvas:true Leaflet fires click on ALL canvas layers at a
   pixel in the same synchronous event cycle — rail segment AND power span both fire.
   The power span handler runs after the rail handler and calls clearMapDecorations(),
   wiping the neighbour decorations that scheduleLoad's async addNeighbourDecorations()
   already added.  Fix: first layer handler to fire sets _clickHandled=true; every
   subsequent layer handler bails out immediately.  Reset after 0ms timeout so the
   next click starts fresh. */
let _clickHandled=false;
map.on("click",()=>{
  if(_featureClickedThisCycle){_featureClickedThisCycle=false;return;}
  clearAllHighlights();clearMapDecorations();hideMeta();
});
/* Safety reset in case map click never fired (touch / programmatic) */
document.addEventListener("click",()=>{
  setTimeout(()=>{_featureClickedThisCycle=false;_clickHandled=false;},300);
},{capture:true,passive:true});

/* ═══════════════════════════════════════════════════════════════════════════
   PC PANEL — OPEN / CLOSE / COLLAPSE
   closePC resets flexBasis so openPC rAF measurement starts from scratch.
   Escape key closes the panel from anywhere.
═══════════════════════════════════════════════════════════════════════════ */
let pcCollapsed=false;

function openPC(){
  const col=document.getElementById("pc-col");
  const div=document.getElementById("divider");
  col.classList.add("open");
  div.style.display="flex";
  requestAnimationFrame(()=>{
    const ws=document.getElementById("ws");
    const half=Math.round((ws.offsetWidth-6)/2);
    col.style.flexBasis=half+"px";
    map.invalidateSize();
  });
}

function closePC(){
  _loadGen++;
  destroyPotree();
  const col=document.getElementById("pc-col");
  col.classList.remove("open");
  col.style.flexBasis="";           /* reset so next openPC measures correctly */
  document.getElementById("divider").style.display="none";
  showState("idle",i18n("pc.default_msg"));
  hideMeta();
  clearMapDecorations();
  clearAllHighlights();
  document.getElementById("pc-title").textContent=i18n("pc.default_title");
  document.getElementById("viewer-label").classList.remove("vis");
  pcCollapsed=false;
  setTimeout(()=>map.invalidateSize(),80);
}

document.addEventListener("keydown",e=>{
  if(e.key==="Escape"&&document.getElementById("pc-col").classList.contains("open"))closePC();
});

function toggleCollapse(){
  const pcCol=document.getElementById("pc-col");
  const body=document.getElementById("pc-body");
  const btn=document.getElementById("pc-collapse");
  pcCollapsed=!pcCollapsed;
  body.style.display=pcCollapsed?"none":"";
  btn.textContent=pcCollapsed?"⟩⟩":"⟨⟩";
  btn.title=pcCollapsed?i18n("pc.collapse_title_expand"):i18n("pc.collapse_title_collapse");
  pcCol.style.flexBasis=pcCollapsed?"34px":"";
  setTimeout(()=>map.invalidateSize(),80);
}

/* distToPointSeg / nearestSegmentToPoint removed: they existed only to guess
   each tree's nearest corridor segment client-side, back when v_rail_tree_risk
   had no segment_id column at all. Stage 2a now computes that join for real
   (nearest segment by centerline distance, in PostGIS) and publishes it
   directly -- see block #2's tree loading above, which just reads
   ft.properties.segment_id now. */

/* ═══════════════════════════════════════════════════════════════════════════
   SEGMENT / SPAN OPEN HANDLERS
═══════════════════════════════════════════════════════════════════════════ */
function openSegment(ft){
  const p=ft.properties;
  const lenStr=p.length_m!=null?` · ${Math.round(p.length_m)} m`:"";
  const tunnelTag=p.is_tunnel?" 🚇":"";
  document.getElementById("pc-title").textContent=i18n("pct.rail_segment",{n:segNum(p.seg_id),tunnelTag,lenStr});
  setViewerLabel(i18n("vl.rail_segment",{n:segNum(p.seg_id)}));
  const treesHere=railTreesBySegment[p.seg_id]||[];
  const highHere=treesHere.filter(t=>t.properties.combined_severity==="high").length;
  const nearTunnelHere=treesHere.filter(t=>t.properties.near_tunnel).length;
  // n_points isn't in the rail_segment WFS layer (Stage 2a's PostGIS table has
  // no point counts) -- pulled from the Potree index cache instead, pre-warmed
  // in block #1 so it's normally already populated by the time this runs.
  const nPoints=segIdx?.[p.seg_id]?.n_points;
  if(p.is_tunnel){
    showMeta(i18n("mt.rail_segment",{n:segNum(p.seg_id)}),[
      [i18n("k.length_m"), p.length_m?.toFixed(0)??"—"],
      [i18n("k.points"),     nPoints?.toLocaleString()??"—"],
      [i18n("k.status"),     i18n("v.tunnel_not_assessed")],
    ]);
  }else{
    const rows=[
      [i18n("k.length_m"),       p.length_m?.toFixed(0)??"—"],
      [i18n("k.points"),           nPoints?.toLocaleString()??"—"],
      [i18n("k.trees_nearby"),     treesHere.length||"—"],
      [i18n("k.high_risk_trees"),  highHere||"—"],
    ];
    if(nearTunnelHere>0)rows.push([i18n("k.near_tunnel_trees"), i18n("v.near_tunnel_count",{n:nearTunnelHere})]);
    showMeta(i18n("mt.rail_segment",{n:segNum(p.seg_id)}),rows);
  }
  openPC();
  scheduleLoad(String(p.seg_id));
}

/* Called from inline onclick="" in the tower-click "select a span" list
   (Cell 5's showState HTML above) — must stay a global function. */
function selectPowSpanFromKey(key){
  const entry=powSpanById[key];
  if(!entry)return;
  map.fitBounds(entry.lyr.getBounds(),{maxZoom:16,padding:[20,20]});
  clearMapDecorations();setPowSpanHighlight(entry.lyr,entry.ft);
  openPowSpan(entry.ft);
}

function openPowSpan(ft){
  const p=ft.properties;
  const key=powSpanKey(p.tier,p.span_id_local);
  const tierLbl=POW_TIER_LABEL[p.tier]??p.tier;
  document.getElementById("pc-title").textContent=i18n("pct.pow_span",{tierLbl,id:p.span_id_local});
  setViewerLabel(i18n("vl.pow_span",{tierLbl,id:p.span_id_local}));
  const treesInSpan=powerTreesBySpan[key]||[];
  const highInSpan=treesInSpan.filter(e=>e.ft.properties.combined_severity==="high").length;
  showMeta(i18n("pct.pow_span",{tierLbl,id:p.span_id_local}),[
    [i18n("k.tier"),              tierLbl],
    [i18n("k.span_id"),           p.span_id_local],
    [i18n("k.tower_a"),           p.tower_a],
    [i18n("k.tower_b"),           p.is_stub?i18n("v.dead_end"):p.tower_b],
    [i18n("k.length_m"),        p.length_m?.toFixed(0)??"—"],
    [i18n("k.trees_in_span"),     treesInSpan.length||"—"],
    [i18n("k.high_risk_trees"),   highInSpan||"—"],
  ]);
  openPC();
  schedulePowSpanLoad(key);
}

/* ═══════════════════════════════════════════════════════════════════════════
   METADATA SIDEBAR
═══════════════════════════════════════════════════════════════════════════ */
// Escapes dynamic values before they go into innerHTML template literals
// (feature attributes, error messages) -- never applied to the literal
// markup (<br>, <b>, <code>) those templates also contain.
function esc(v){
  return String(v??"").replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function sevCls(v){
  if(!v)return"";const s=String(v).toLowerCase();
  return s==="high"?"hi":s==="medium"?"md":s==="low"?"lo":"";
}
function showMeta(title,kvs){
  const el=document.getElementById("seg-meta");
  document.getElementById("meta-hd").textContent=title;
  [...el.querySelectorAll(".mc")].forEach(c=>c.remove());
  kvs.forEach(([k,v])=>{
    const d=document.createElement("div");d.className="mc";
    d.innerHTML=`<div class="mk">${esc(k)}</div><div class="mv ${sevCls(v)}">${v==null?'—':esc(v)}</div>`;
    el.appendChild(d);
  });
  el.classList.add("vis");
}
function hideMeta(){document.getElementById("seg-meta").classList.remove("vis");}

/* ═══════════════════════════════════════════════════════════════════════════
   PC STATE OVERLAY + VIEWER LABEL
═══════════════════════════════════════════════════════════════════════════ */
function setViewerLabel(text){
  const el=document.getElementById("viewer-label");
  el.textContent=text;el.classList.add("vis");
}
function showTunnelBanner(html){
  const el=document.getElementById("tunnel-banner");
  el.innerHTML=html;el.classList.add("vis");
}
function hideTunnelBanner(){document.getElementById("tunnel-banner").classList.remove("vis");}
function showState(type,html){
  const el=document.getElementById("pc-state");
  el.className=type==="err"?"err":"";
  el.innerHTML=type==="loading"
    ?`<div class="spinner"></div><div class="msg">${html}</div>`
    :`<div class="icon">${type==="err"?"⚠":"⬡"}</div><div class="msg">${html}</div>`;
  el.style.display="flex";
  document.getElementById("viewer-label").classList.remove("vis");
}
function hideState(){document.getElementById("pc-state").style.display="none";}

