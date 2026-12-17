/* potree-viewer.js -- part of frontend/index.html's main script, split out for
   readability. Loaded as a plain <script src>, same global scope and
   execution order as the rest -- see index.html for the load order.

   The Potree 3D point-cloud subsystem: lazy script loading, point
   classification colouring, and scheduling/building the viewer for a
   clicked segment, span, or individual tree.
*/
/* ═══════════════════════════════════════════════════════════════════════════
   POTREE SUBSYSTEM
   Single generation counter (_loadGen) owns all cancellation for both rail
   and power flows. Every click increments it; every async step captures myGen
   at call time and aborts if _loadGen has moved on.
   Domain colour scheme:
     Selected cloud  → --cloud-sel (#00e676 bright green)
     Rail neighbours → --rail-nb   (#1a6657 teal-dim)
     Power neighbours→ --power-nb  (#7a4800 amber-dim)
   activeIdx uses the domain argument directly — rail→safeSegIdx, power→safePowIdx.
   Never use safePowIdx[id] as a lookup: rail seg IDs and power span IDs are both
   small sequential integers that overlap, so the lookup returns false positives and
   routes rail neighbours into the power index on every click after the first.
═══════════════════════════════════════════════════════════════════════════ */
let potreeLoaded=false;
let _potreeLoadPromise=null;
let viewer=null;

async function ensureIdx(){
  if(segIdx!==null)return segIdx;
  try{
    const r=await fetch(CFG.segIndex,{cache:"no-cache"});
    if(!r.ok)throw new Error(`HTTP ${r.status}`);
    const j=await r.json();segIdx=j.segments||{};
  }catch(e){segIdx=null;console.warn("segIdx failed:",e.message);}
  return segIdx??{};
}
async function ensurePowerIdx(){
  if(powerSegIdx!==null)return powerSegIdx;
  try{
    const r=await fetch(CFG.powerSegIndex,{cache:"no-cache"});
    if(!r.ok)throw new Error(`HTTP ${r.status}`);
    const j=await r.json();
    powerSegIdx=j.segments||{};
    powerNotDownloaded=new Set((j.not_downloaded||[]).map(String));
  }catch(e){powerSegIdx=null;console.warn("powerSegIdx failed:",e.message);}
  return powerSegIdx??{};
}

function loadPotreeScripts(){
  if(potreeLoaded)return Promise.resolve();
  if(_potreeLoadPromise)return _potreeLoadPromise;
  const B=CFG.potreeBuild,L=CFG.potreeLibs;
  const css=h=>{const l=document.createElement("link");l.rel="stylesheet";l.href=h;document.head.appendChild(l);};
  const js=s=>new Promise((ok,fail)=>{
    const el=document.createElement("script");el.src=s;
    el.onload=ok;el.onerror=()=>fail(new Error("Failed: "+s));
    document.head.appendChild(el);
  });
  css(`${B}/potree.css`);
  css(`${L}/jquery-ui/jquery-ui.min.css`);
  css(`${L}/openlayers3/ol.css`);
  css(`${L}/spectrum/spectrum.css`);
  css(`${L}/jstree/themes/mixed/style.css`);
  _potreeLoadPromise=(async()=>{
    await js(`${L}/jquery/jquery-3.1.1.min.js`);
    await js(`${L}/spectrum/spectrum.js`);
    await js(`${L}/jquery-ui/jquery-ui.min.js`);
    await js(`${L}/three.js/build/three.min.js`);
    await js(`${L}/other/BinaryHeap.js`);
    await js(`${L}/tween/tween.min.js`);
    await js(`${L}/d3/d3.js`);
    await js(`${L}/proj4/proj4.js`);
    await js(`${L}/openlayers3/ol.js`);
    await js(`${L}/i18next/i18next.js`);
    await js(`${L}/jstree/jstree.js`);
    await js(`${B}/potree.js`);
    try{await js(`${L}/plasio/js/laslaz.js`);}catch(_){}
    potreeLoaded=true;
  })();
  return _potreeLoadPromise;
}

function destroyPotree(){
  if(_hudRAF){cancelAnimationFrame(_hudRAF);_hudRAF=null;}
  document.getElementById("potree-compass")?.classList.remove("vis");
  document.getElementById("tunnel-banner")?.classList.remove("vis");
  if(viewer){
    try{viewer.renderer?.setAnimationLoop(null);}catch(_){}
    try{viewer.renderer?.dispose?.();}catch(_){}
    try{(viewer.scene?.pointclouds||[]).forEach(pc=>{try{pc.dispose?.();}catch(_){}});}catch(_){}
    viewer=null;
  }
  window.viewer=null;
  const area=document.getElementById("potree_render_area");
  if(area)[...area.children].forEach(c=>{
    if(c.id!=="pc-state"&&c.id!=="viewer-label"&&c.id!=="potree-compass"&&c.id!=="tunnel-banner")c.remove();
  });
  ["potree_sidebar_container","potree_description_container"].forEach(id=>{
    const el=document.getElementById(id);if(el)el.remove();
  });
  document.querySelectorAll(".potree_sidebar_toggle,.potree_menu_toggle").forEach(el=>el.remove());
}

/* Compass update loop — built independently of Potree's own camera/pivot API
   since this version's exact internals weren't available to verify against.
   Reads only the active THREE.js camera's world direction, standard three.js,
   not Potree-specific. Camera heading is projected onto the XY (map) plane --
   point cloud CRS is EPSG:25832 (UTM) where +Y = north, +X = east, so heading
   = atan2(dirX, dirY). The "N" label rotates opposite the camera's heading so
   it always points toward true north on screen.
   (A scale bar used to live here too -- pulled for now; Potree may have its
   own way to do this properly, worth revisiting rather than reinventing it.) */
let _hudRAF=null;
function startPotreeHud(localViewer){
  const compassEl=document.getElementById("potree-compass");
  const needleEl=document.getElementById("compass-needle");
  compassEl.classList.add("vis");

  function tick(){
    if(localViewer!==viewer){_hudRAF=null;return;} // viewer was swapped/destroyed
    try{
      const cam=localViewer.scene.getActiveCamera();
      const dir=new THREE.Vector3();
      cam.getWorldDirection(dir);
      const headingDeg=Math.atan2(dir.x,dir.y)*180/Math.PI;
      needleEl.style.transform=`rotate(${-headingDeg}deg)`;
    }catch(e){/* camera not ready yet this frame -- try again next frame */}
    _hudRAF=requestAnimationFrame(tick);
  }
  tick();
}

/* Classification codes merged into segment/span octrees by Stage 4a/4b:
     5  vegetation (unchanged upstream)      10 rail_infrastructure (Stage 0c
     merged the old rail_track/rail_catenary/rail_unresolved/rail_mast four
     classes into this one single code — see Stage 0c's own header notes)
     83/84/85 power wire  — big/medium/small tier (Stage 1b's corrected per-tier classes)
     93/94/95 power tower — big/medium/small tier (same corrected classes)
   Wire gets one colour per tier (POW_TIER_COLORS, shared with the 2D map):
   83 pink/magenta, 84 orange, 85 steel blue. Towers get a white/silver/grey
   family instead of blue — the first version made towers a steel-blue
   variant too, which read as visually indistinguishable from 85's steel-blue
   wire in the 3D view. White/grey has no hue overlap with any wire colour or
   vegetation green, so tower vs wire vs vegetation stays unambiguous at a
   glance regardless of tier. */
const CLASS_COLORS={
  5:  [0.20,0.55,0.30,1.0],   // vegetation — forest green, always this regardless of severity/tier
  10: [0.69,0.72,0.75,1.0],   // rail_infrastructure (unified track/wire/mast) — steel grey
  83: [0.90,0.22,0.56,1.0],   // power wire — big/380kV — pink/magenta
  84: [0.94,0.63,0.19,1.0],   // power wire — medium/110kV — orange/amber
  85: [0.31,0.76,0.97,1.0],   // power wire — small/20kV — steel blue
  93: [0.97,0.97,0.98,1.0],   // power tower — big/380kV — near-white
  94: [0.82,0.83,0.85,1.0],   // power tower — medium/110kV — light grey
  95: [0.62,0.64,0.67,1.0],   // power tower — small/20kV — mid grey
};

/* Per-span-local tree classification codes (Stage 4b Cell 7/9). Codes
   [TREE_CODE_BASE, TREE_CODE_BASE+TREE_CODE_RANGE) are reused across
   DIFFERENT spans -- safe, since each span is its own octree/material -- so
   their colours are generated on the fly per viewer build (treeCodeColor)
   rather than hand-picked like CLASS_COLORS above. Must match Stage 4b
   Cell 2's TREE_CODE_BASE/TREE_CODE_RANGE. */
const TREE_CODE_BASE=100, TREE_CODE_RANGE=150;

function hslToRgb(h,s,l){
  const k=n=>(n+h*12)%12;
  const a=s*Math.min(l,1-l);
  const f=n=>l-a*Math.max(-1,Math.min(k(n)-3,Math.min(9-k(n),1)));
  return [f(0),f(8),f(4)];
}
function treeCodeColor(code){
  // golden-angle hue rotation -- cheap way to get many visually distinct
  // categorical colours without hand-picking each one
  const hue=((code-TREE_CODE_BASE)*137.508)%360;
  const [r,g,b]=hslToRgb(hue/360,0.55,0.5);
  return [r,g,b,1.0];
}

/* Colour comes from viewer.classifications, set ONCE in buildViewer -- not from
   anything set here. Potree's own Viewer.update() calls updateMaterialDefaults(pointcloud)
   for every visible cloud, every frame, which does:
     material.classification = viewer.classifications; material.recomputeClassification();
   unconditionally, for every point cloud in the scene. Any per-material classification
   scheme set here would just be overwritten a frame later -- confirmed live (pc.material
   .classification === Potree.ClassificationScheme.DEFAULT within one requestAnimationFrame
   of setting it directly). So dim can't be baked into per-class colours there either, since
   every cloud's material gets synced back to the SAME shared viewer.classifications object.
   material.opacity<1 was tried and rejected -- confirmed live that Potree's own opacity
   setter switches the material to blending:AdditiveBlending, depthTest:false as soon as
   opacity<1 (its built-in mode for translucent points), which reads as a glowing overlay
   that ignores depth, not a clean dim. Instead: wrap recomputeClassification (per-material,
   since each point cloud has its own material + classificationTexture even though the
   scheme they read from is shared) to darken the RGB bytes of the LUT texture it just
   built, leaving alpha (class visibility) untouched. Potree calls recomputeClassification
   itself every frame already, so the wrapped version reapplies dim automatically with no
   extra loop of our own -- confirmed live, idempotent across repeated frame syncs. */
function applyClassificationColor(pc,dim=1.0){
  try{
    const m=pc.material;
    m.pointSizeType=Potree.PointSizeType.FIXED;
    m.size=2.0;
    m.activeAttributeName="classification";
    if(dim<1.0){
      const origRecompute=m.recomputeClassification.bind(m);
      m.recomputeClassification=function(){
        origRecompute();
        const data=this.classificationTexture.image.data;
        for(let i=0;i<data.length;i+=4){
          data[i]=data[i]*dim;data[i+1]=data[i+1]*dim;data[i+2]=data[i+2]*dim;
        }
        this.classificationTexture.needsUpdate=true;
      };
    }
    m.needsUpdate=true;
  }catch(e){console.warn("applyClassificationColor:",e.message);}
}

/* Highlight ONE tree's classification code at full brightness while dimming
   every other code (vegetation, wire, tower, other trees in the same span) --
   same classificationTexture-patch trick as applyClassificationColor's dim
   wrapper above, just inverted: here we know the single texel (== the
   classification byte value, since Potree's LUT is indexed by code) to leave
   alone rather than dimming all of them uniformly. Only ever applied to the
   selected cloud, never neighbours -- see buildViewer's highlightCode param. */
function highlightTreeCode(pc,code,dimOthers=0.35){
  try{
    const m=pc.material;
    const origRecompute=m.recomputeClassification.bind(m);
    m.recomputeClassification=function(){
      origRecompute();
      const data=this.classificationTexture.image.data;
      for(let texel=0;texel<data.length/4;texel++){
        if(texel===code)continue;
        const i=texel*4;
        data[i]=data[i]*dimOthers;data[i+1]=data[i+1]*dimOthers;data[i+2]=data[i+2]*dimOthers;
      }
      this.classificationTexture.needsUpdate=true;
    };
    m.needsUpdate=true;
  }catch(e){console.warn("highlightTreeCode:",e.message);}
}

/* addCatenaryOverlay3D removed: it drew a separate WFS-sourced catenary-only
   point set as bright 3D sprites on top of the octree's own class-16 colour.
   Stage 0c merged rail_track/rail_catenary/rail_unresolved/rail_mast into one
   class-10 code, so there's no longer a distinct "catenary" subset left to
   single out this way — the unified rail_infrastructure class already
   renders via CLASS_COLORS[10] in the octree itself, making a duplicate
   overlay redundant rather than additive. */


function loadCloud(localViewer,metaUrl,name,dim=1.0){
  return new Promise(resolve=>{
    Potree.loadPointCloud(metaUrl,name,ev=>{
      if(!ev||!ev.pointcloud||!localViewer){resolve(null);return;}
      const pc=ev.pointcloud;
      localViewer.scene.addPointCloud(pc);
      applyClassificationColor(pc,dim);
      resolve(pc);
    });
  });
}

/* Rail segment load — no early-exit tunnel branch here (unlike the old
   scheme, which skipped loading entirely for a tunnel). Tunnel segments are
   now detected from the data itself (Stage 4a's rail-point-density check,
   embedded as is_tunnel in index.json — see openSegment) and still get their
   octree loaded normally: the vegetation above a tunnel is real ALS data,
   shown for context, just not risk-scored. The tunnel message is shown by
   waitThenBuild once loading finishes (checks _tunnelSegments), not here. */
async function scheduleLoad(segId,highlightCode=null){
  const myGen=++_loadGen;
  showState("loading",i18n("msg.loading_segment",{n:segNum(segId)}));
  const idx=await ensureIdx();
  if(myGen!==_loadGen)return;
  addNeighbourDecorations(segId);
  flushDecorRenderer(); // force full redraw — clears stale _redrawBounds from clearMapDecorations()
  const entry=idx[segId];
  if(!entry||!entry.metadata){
    showState("idle",i18n("msg.no_coverage_segment",{n:segNum(segId)}));
    return;
  }
  try{await loadPotreeScripts();}
  catch(e){if(myGen!==_loadGen)return;showState("err",i18n("msg.potree_failed",{msg:esc(e.message)}));return;}
  if(myGen!==_loadGen)return;
  const allIds=sortedRailSegIds(Object.keys(idx));
  const selIdx=allIds.indexOf(segId);
  const nbIds=[];
  if(selIdx>=0){
    for(let i=1;i<=NEIGHBOUR_N;i++){
      if(selIdx-i>=0&&idx[allIds[selIdx-i]])nbIds.push(String(allIds[selIdx-i]));
      if(selIdx+i<allIds.length&&idx[allIds[selIdx+i]])nbIds.push(String(allIds[selIdx+i]));
    }
  }
  destroyPotree();
  showState("loading",i18n("msg.building_segment",{n:segNum(segId)}));
  requestAnimationFrame(()=>waitThenBuild(myGen,entry.metadata,segId,nbIds,"rail",0,highlightCode));
}

/* Rail tree click → auto-load + highlight parity with scheduleLoadForPowerTree
   below. segId is p._segId (already the real segment_id, Stage 3a's nearest-
   centerline join — see the removed distToPointSeg note above). Looks up this
   tree's per-segment-local classification code (Stage 5a Cell 7/9, same
   "trees" map shape as the power index) BEFORE triggering the segment load,
   so buildViewer can highlight it the moment the selected cloud finishes
   loading — see highlightTreeCode. */
async function scheduleLoadForRailTree(treeId,segId){
  if(segId==null){
    showState("idle",i18n("msg.no_segment_assigned",{id:treeId}));
    return;
  }
  const segEntry=segById[segId];
  if(segEntry){clearMapDecorations();setHighlight(segEntry.lyr,segEntry.ft);}
  document.getElementById("pc-title").textContent=i18n("pct.rail_tree",{id:treeId,n:segNum(segId)});
  setViewerLabel(i18n("vl.rail_tree",{n:segNum(segId),id:treeId}));
  showMeta(i18n("mt.rail_tree",{id:treeId}),[[i18n("k.nearest_seg"),segNum(segId)]]);
  const idx=await ensureIdx();
  const treeInfo=idx[segId]?.trees?.[String(treeId)];
  if(!treeInfo)console.warn(`No tree-code entry for tree ${treeId} in segment ${segId} — highlight skipped.`);
  scheduleLoad(segId,treeInfo?treeInfo.code:null);
}

/* Power span load — spanKey is the full "tier_spanIdLocal" string (see
   powSpanKey), matching both powSpanById and index.json's segment keys. */
async function schedulePowSpanLoad(spanKey,highlightCode=null){
  const myGen=++_loadGen;
  const spanEntry=powSpanById[spanKey];
  const tier=spanEntry?.ft?.properties?.tier;
  const spanIdLocal=spanEntry?.ft?.properties?.span_id_local;
  const dispLbl=tier?i18n("disp.pow_span",{tierLbl:POW_TIER_LABEL[tier]??tier,id:spanIdLocal}):spanKey;
  showState("loading",i18n("msg.loading_span",{dispLbl}));
  const pidx=await ensurePowerIdx();
  if(myGen!==_loadGen)return;
  addPowNeighbourDecorations(spanKey);
  flushDecorRenderer(); // same fix as rail
  const entry=pidx[spanKey];
  if(!entry||!entry.metadata){
    const notDl=powerNotDownloaded.has(spanKey);
    showState("idle",i18n("msg.span_status_wrap",{
      dispLbl,
      body:notDl?i18n("msg.als_not_downloaded"):i18n("msg.no_coverage_extent"),
    }));
    return;
  }
  const tierIds=tier?sortedPowerSpanIdsForTier(tier):[];
  const selIdx=tierIds.indexOf(spanKey);
  const nbSpans=[];
  if(selIdx>=0){
    for(let i=1;i<=NEIGHBOUR_N;i++){
      if(selIdx-i>=0&&pidx[tierIds[selIdx-i]])nbSpans.push(tierIds[selIdx-i]);
      if(selIdx+i<tierIds.length&&pidx[tierIds[selIdx+i]])nbSpans.push(tierIds[selIdx+i]);
    }
  }
  try{await loadPotreeScripts();}
  catch(e){if(myGen!==_loadGen)return;showState("err",i18n("msg.potree_failed",{msg:esc(e.message)}));return;}
  if(myGen!==_loadGen)return;
  destroyPotree();
  showState("loading",i18n("msg.building_span",{dispLbl}));
  requestAnimationFrame(()=>waitThenBuild(myGen,entry.metadata,spanKey,nbSpans,"power",0,highlightCode));
}

async function scheduleLoadForPowerTree(tier,spanIdLocal,treeId){
  const key=powSpanKey(tier,spanIdLocal);
  const tierLbl=POW_TIER_LABEL[tier]??tier;
  const spanEntry=powSpanById[key];
  if(spanEntry){clearMapDecorations();setPowSpanHighlight(spanEntry.lyr,spanEntry.ft);}
  document.getElementById("pc-title").textContent=i18n("pct.power_tree",{id:treeId,tierLbl,spanId:spanIdLocal});
  setViewerLabel(i18n("vl.power_tree",{tierLbl,spanId:spanIdLocal,id:treeId}));
  showMeta(i18n("mt.power_tree",{id:treeId}),[[i18n("k.tier"),tierLbl],[i18n("k.span_id"),spanIdLocal]]);
  /* Look up this tree's per-span-local classification code (Stage 4b Cell 7/9)
     BEFORE triggering the span load, so buildViewer can highlight it the
     moment the selected cloud finishes loading -- see highlightTreeCode. */
  const pidx=await ensurePowerIdx();
  const treeInfo=pidx[key]?.trees?.[String(treeId)];
  if(!treeInfo)console.warn(`No tree-code entry for tree ${treeId} in span ${key} -- highlight skipped.`);
  schedulePowSpanLoad(key,treeInfo?treeInfo.code:null);
}

/* Wait for render area to have real dimensions before building */
function waitThenBuild(myGen,metaUrl,id,nbIds,domain,elapsed,highlightCode=null){
  if(myGen!==_loadGen)return;
  const area=document.getElementById("potree_render_area");
  if(area&&area.clientWidth>10&&area.clientHeight>10){
    buildViewer(myGen,metaUrl,id,nbIds,domain,highlightCode);
  }else if(elapsed<4000){
    setTimeout(()=>waitThenBuild(myGen,metaUrl,id,nbIds,domain,elapsed+40,highlightCode),40);
  }else{
    showState("err",
      i18n("msg.no_render_area",{w:area?.clientWidth??0,h:area?.clientHeight??0}));
  }
}

/* Build the Potree viewer + load selected cloud + ±5 neighbours.
   Both selected and neighbour clouds use the SAME classification colour
   scheme (CLASS_COLORS) -- vegetation, wire tier, tower tier all stay
   identifiable in neighbour context too, not just a flat domain-tint blob.
   Only brightness differs: NB_DIM scales every class's colour toward black
   (see applyClassificationColor) so the selected cloud reads as clearly
   "the one you clicked" while neighbours still show real class detail.
   activeIdx: check power index first (power span IDs live there); fall back to
   seg index. This prevents power neighbours being looked up in the rail index. */
const NB_DIM=0.42;
async function buildViewer(myGen,metaUrl,id,nbIds,domain,highlightCode=null){
  if(myGen!==_loadGen)return;
  const area=document.getElementById("potree_render_area");
  viewer=new Potree.Viewer(area);
  /* Potree's Viewer.update() copies viewer.classifications onto every visible point
     cloud's material every frame (updateMaterialDefaults), so this is the one place
     that actually needs to carry our classification colours -- see the comment above
     applyClassificationColor for how this was found. */
  viewer.classifications=Object.assign({},Potree.ClassificationScheme.DEFAULT);
  for(const[code,rgba]of Object.entries(CLASS_COLORS))
    viewer.classifications[code]={color:rgba,visible:true};
  for(let c=TREE_CODE_BASE;c<TREE_CODE_BASE+TREE_CODE_RANGE;c++)
    viewer.classifications[c]={color:treeCodeColor(c),visible:true};
  window.viewer=viewer;
  const localViewer=viewer;
  localViewer.setEDLEnabled(true);
  localViewer.setFOV(60);
  localViewer.setPointBudget(3_000_000);
  localViewer.setMinNodeSize(40);
  localViewer.setBackground("gradient");
  requestAnimationFrame(()=>{
    ["potree_sidebar_container","potree_description_container"].forEach(sid=>{
      const el=document.getElementById(sid);
      if(el&&el.parentElement!==area){area.appendChild(el);el.style.display="none";}
    });
    document.querySelectorAll(".potree_sidebar_toggle,.potree_menu_toggle")
      .forEach(el=>{el.style.display="none";});
  });

  /* Selected cloud — full-brightness classification colour (vegetation green,
     wire tier colour, tower tier colour) so every merged Stage 4a/4b class is
     visible as itself, not blended into a flat tint. */
  const selPc=await loadCloud(localViewer,metaUrl,`sel_${id}`,1.0);
  if(myGen!==_loadGen)return;
  if(!selPc){
    showState("err",i18n("msg.cloud_failed",{url:metaUrl}));return;
  }
  hideState();   // always reveal the canvas once the cloud has actually loaded
  if(domain==="rail"&&_tunnelSegments.has(id)){
    showTunnelBanner(i18n("msg.tunnel_banner",{n:segNum(id)}));
  }else{
    hideTunnelBanner();
  }
  if(highlightCode!=null)highlightTreeCode(selPc,highlightCode);
  document.getElementById("viewer-label").classList.add("vis");
  if(area.clientWidth>10&&localViewer.renderer)
    localViewer.renderer.setSize(area.clientWidth,area.clientHeight);
  try{localViewer.fitToScreen();}
  catch(_){
    const c=selPc.boundingBox.getCenter(new THREE.Vector3());
    const s=selPc.boundingBox.getSize(new THREE.Vector3());
    const d=Math.max(s.x,s.y,60);
    localViewer.scene.view.position.set(c.x-d,c.y-d,c.z+d);
    localViewer.scene.view.lookAt(c);
  }
  startPotreeHud(localViewer);

  /* Neighbour clouds — same classification colours, dimmed (NB_DIM) so the
     selected cloud still reads as the focus, but vegetation/wire/tower
     context around it stays identifiable instead of one flat tint blob.
     Camera stays on the initial selected-cloud fit above -- neighbours load
     into that view rather than triggering a second, wider re-fit. */
  const safeSegIdx=segIdx||{};
  const safePowIdx=powerSegIdx||{};
  /* Use the domain argument — NOT a safePowIdx[id] lookup.
     Rail seg IDs and power span IDs are both small sequential integers and overlap
     numerically, so safePowIdx[railSegId] can return a valid entry and route rail
     neighbours into the wrong (power) index on every click after the first. */
  const activeIdx=domain==="power"?safePowIdx:safeSegIdx;
  for(const nbId of nbIds){
    if(myGen!==_loadGen)break;
    const nbEntry=activeIdx[nbId]??null;
    if(!nbEntry||!nbEntry.metadata)continue;
    if(localViewer!==viewer)break;
    await loadCloud(localViewer,nbEntry.metadata,`nb_${nbId}`,NB_DIM);
  }
}
