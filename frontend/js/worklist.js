/* worklist.js -- part of frontend/index.html's main script, split out for
   readability. Loaded as a plain <script src>, same global scope and
   execution order as the rest -- see index.html for the load order.

   Fetches rail and power features from GeoServer WFS and the risk API,
   and builds the rail/power worklist panels from the results.
*/
/* ═══════════════════════════════════════════════════════════════════════════
   LOAD WFS LAYERS
═══════════════════════════════════════════════════════════════════════════ */
let segGeoLayer=null,segCasingLayer=null,segById={};
let railTreesBySegment={};
let _tunnelSegments=new Set();   // segment_ids flagged is_tunnel in Stage 4a's index.json
/* segIdx/powerSegIdx/_loadGen etc. moved up here (were declared much later,
   near the Potree-loading code) because block #1 below now calls ensureIdx()
   during initial page load to draw the corridor — calling a function that
   references a `let` binding before that binding's own declaration line has
   executed throws "Cannot access before initialization" (temporal dead
   zone), which is exactly what happened here until this fix. */
let segIdx=null;
let powerSegIdx=null;
let powerNotDownloaded=new Set();
let _loadGen=0;
let powerTreesBySpan={};
let powSpanById={};

(async function init(){

  /* 1 — Rail corridor segments — real WFS layer now (Stage 2a computes segment
     geometry + tunnel status once, Stage 3a publishes it as rail_segment).
     Replaces the earlier synthetic-features-from-Potree-index.json approach:
     that existed only because Stage 2a used to have no segment concept at
     all. Potree's index.json is still fetched (ensureIdx, pre-warmed here)
     for octree metadata paths, but geometry/is_tunnel now come from here. */
  try{
    const seg=await fetchWFS(CFG.railSegLayer);
    seg.features.forEach(ft=>reproject(ft.geometry));
    seg.features.forEach(ft=>{if(ft.properties.is_tunnel)_tunnelSegments.add(ft.properties.segment_id);});

    segCasingLayer=L.geoJSON(seg,{
      style:()=>({color:"#1a1a1a",weight:9,opacity:.88,lineCap:"round"}),
      interactive:false,
    }).addTo(map);
    segGeoLayer=L.geoJSON(seg,{
      style:ft=>ft.properties.is_tunnel
        ?{color:"#000000",weight:3,opacity:.9,lineCap:"round",dashArray:"4,5"}
        :{color:"#3ecfb2",weight:4,opacity:.95,lineCap:"round"},  // matches --rail token
      onEachFeature:(ft,lyr)=>{
        const p=ft.properties;
        p.seg_id=p.segment_id;   // segById/addSegLabel/openSegment etc. all key off seg_id
        segById[p.seg_id]={ft,lyr};
        lyr.on("click",()=>{
          if(_clickHandled)return;_clickHandled=true;
          _featureClickedThisCycle=true;
          clearMapDecorations();setHighlight(lyr,ft);openSegment(ft);
        });
        lyr.bindTooltip(
          i18n("tt.segment",{n:segNum(p.seg_id),m:Math.round(p.length_m)})
          +(p.is_tunnel?i18n("tt.tunnel_suffix"):""),
          {sticky:true});
      }
    }).addTo(map);
    if(seg.features.length)map.fitBounds(segGeoLayer.getBounds(),{padding:[30,30]});
    document.getElementById("s-seg").textContent=seg.features.length;

    ensureIdx();   // pre-warm the Potree index cache so the first segment click doesn't wait on it
  }catch(e){
    console.error("Rail segments:",e);
  }

  /* 2 — Rail trees */
  try{
    const tr=await fetchWFS(CFG.treeLayer);
    tr.features.forEach(ft=>reproject(ft.geometry));
    /* segment_id is now authoritative (Stage 2a's real nearest-segment join,
       published by Stage 3a) -- no more client-side distance guessing. */
    tr.features.forEach(ft=>{
      ft.properties._segId=ft.properties.segment_id||null;
      if(ft.properties._segId){
        (railTreesBySegment[ft.properties._segId]=railTreesBySegment[ft.properties._segId]||[]).push(ft);
      }
    });
    window._treeLayer=L.geoJSON(tr,{
      pointToLayer:(ft,ll)=>{
        const p=ft.properties;
        if(p.near_tunnel){
          return L.circleMarker(ll,{radius:2,fillColor:"#000000",color:"#000",weight:.3,fillOpacity:.75});
        }
        return L.circleMarker(ll,{
          radius:p.combined_severity==="high"?3.5:2.5,
          fillColor:p.combined_severity==="high"?"#d73027":"#fc8d59",
          color:"#000",weight:.3,fillOpacity:.78});
      },
      onEachFeature:(ft,lyr)=>{
        const p=ft.properties;
        if(p.near_tunnel){
          lyr.bindTooltip(
            i18n("tt.rail_tree_near_tunnel",{h:p.height_m?.toFixed(1)}),
            {sticky:true});
          lyr.on("click",()=>{
            if(_clickHandled)return;_clickHandled=true;
            _featureClickedThisCycle=true;
            showMeta(i18n("mt.rail_tree",{id:p.tree_id}),[
              [i18n("k.tree_id"),   p.tree_id],
              [i18n("k.height_m"),p.height_m?.toFixed(1)],
              [i18n("k.status"),    i18n("v.not_assessed_tunnel")],
            ]);
            openPC();
            showState("idle",i18n("msg.tunnel_tree",{id:p.tree_id}));
          });
          return;
        }
        lyr.bindTooltip(
          i18n("tt.rail_tree",{
            h:p.height_m?.toFixed(1),
            risk:p.combined_severity?.toUpperCase()??"—",
            gi:p.grow_in_severity??"—",
            fi:p.fall_in_severity??"—",
            vc:p.vertical_clearance_m?.toFixed(1)??"—",
            dr:p.horiz_dist_m?.toFixed(0)??"—",
          }),
          {sticky:true});
        lyr.on("click",()=>{
          if(_clickHandled)return;_clickHandled=true;
          _featureClickedThisCycle=true;
          showMeta(i18n("mt.rail_tree",{id:p.tree_id}),[
            [i18n("k.tree_id"),                 p.tree_id],
            [i18n("k.height_m"),              p.height_m?.toFixed(1)],
            [i18n("k.crown_r_m"),        p.crown_r_m?.toFixed(1)],
            [i18n("k.combined_risk"),           p.combined_severity??"—"],
            [i18n("k.growin_risk"),            p.grow_in_severity??"—"],
            [i18n("k.fallin_risk"),            p.fall_in_severity??"—"],
            [i18n("k.vert_clear_m"),  p.vertical_clearance_m?.toFixed(1)??"—"],
            [i18n("k.dist_rail_m"),    p.horiz_dist_m?.toFixed(0)??"—"],
            [i18n("k.nearest_seg"),         p._segId?segNum(p._segId):"—"],
          ]);
          openPC();
          scheduleLoadForRailTree(p.tree_id,p._segId);
        });
      }
    }).addTo(map);
    document.getElementById("s-tree").textContent=tr.features.length;
    document.getElementById("s-hi").textContent=
      tr.features.filter(f=>f.properties.combined_severity==="high").length;

    /* Rail worklist — corridor segments ranked by high-severity tree count,
       same shape as the power span worklist below (spanCounts). Default
       source: raw tree severities from the client-side nearest-segment join
       above. Enhanced source, when api/ is reachable: Stage 4a's own
       rail_segment_risk table (confidence-floor categories computed
       server-side in PostGIS) via GET /risk/rail/segments -- overwrites
       total/high per segment below with the server's n_total/n_high so the
       ranking reflects the real published risk, not a client approximation. */
    const segTreeCounts={};
    Object.entries(railTreesBySegment).forEach(([segId,trees])=>{
      segTreeCounts[segId]={
        total:trees.length,
        high:trees.filter(t=>t.properties.combined_severity==="high").length,
        length_m:segById[segId]?.ft?.properties?.length_m,
      };
    });
    const railRisk=await fetchRiskAPI("/rail/segments?limit=2000");
    if(railRisk?.items){
      railRisk.items.forEach(seg=>{
        const segId=String(seg.segment_id);
        if(!segTreeCounts[segId]){
          segTreeCounts[segId]={total:0,high:0,length_m:segById[segId]?.ft?.properties?.length_m};
        }
        segTreeCounts[segId].total=seg.n_total;
        segTreeCounts[segId].high=seg.n_high;
      });
      console.info(`Rail worklist: using server-computed risk from api/ (${railRisk.items.length} segment(s))`);
    }
    const topRailSegs=Object.entries(segTreeCounts)
      .filter(([,c])=>c.high>0)
      .sort((a,b)=>b[1].high-a[1].high||b[1].total-a[1].total);
    const wlR=document.getElementById("wl-rail");wlR.innerHTML="";
    if(!topRailSegs.length){
      wlR.innerHTML=`<li class="wi" style="color:var(--dim)">${i18n("wl.no_high_rail")}</li>`;
    }else{
      topRailSegs.slice(0,15).forEach(([segId,counts],i)=>{
        const li=document.createElement("li");
        li.className="wi";
        const lenStr=counts.length_m!=null?` · ${Math.round(counts.length_m)} m`:"";
        li.title=i18n("wl.seg_title",{n:segNum(segId),high:counts.high,total:counts.total,lenStr});
        li.innerHTML=`<span class="wrk">${i+1}</span>`
          +`<span class="wchip" style="background:#d73027"></span>`
          +`<span class="wlbl">${i18n("wl.seg_label",{n:segNum(segId),high:counts.high,total:counts.total,lenStr})}</span>`
          +`<span class="wsc" style="color:#d73027">${counts.high}</span>`;
        li.onclick=()=>{
          const t=segById[segId];
          if(t){map.fitBounds(t.lyr.getBounds(),{maxZoom:16});
            clearMapDecorations();setHighlight(t.lyr,t.ft);openSegment(t.ft);}
        };
        wlR.appendChild(li);
      });
      if(topRailSegs.length>15){
        const more=document.createElement("li");
        more.className="wi";
        more.style.cssText="justify-content:center;color:var(--dim);font-size:10px;cursor:default";
        more.textContent=i18n("wl.showing_top_segments",{n:topRailSegs.length});
        wlR.appendChild(more);
      }
    }
  }catch(e){
    console.warn("Rail trees:",e.message);
    document.getElementById("wl-rail").innerHTML=
      `<li class="wi" style="color:#e8835a">${i18n("wl.failed_rail",{msg:esc(e.message)})}</li>`;
  }


  /* 3 — Power trees (prefetch power index first for worklist filter) */
  const PCOL={high:"#f0a030",medium:"#ffc04d",default:"#5fb0e8"};
  try{await ensurePowerIdx();}catch(e){console.warn("Power index prefetch:",e.message);}
  try{
    const pw=await fetchWFS(CFG.powLayer);
    pw.features.forEach(ft=>reproject(ft.geometry));
    powerTreesBySpan={};
    pw.features.forEach(ft=>{
      const p=ft.properties;
      const key=(p.span_tier!=null&&p.span_id_local!=null)?powSpanKey(p.span_tier,p.span_id_local):"none";
      if(!powerTreesBySpan[key])powerTreesBySpan[key]=[];
      powerTreesBySpan[key].push({ft,lyr:null});
    });
    window._powLayer=L.geoJSON(pw,{
      filter:ft=>{
        const p=ft.properties;
        const key=(p.span_tier!=null&&p.span_id_local!=null)?powSpanKey(p.span_tier,p.span_id_local):"none";
        return !(powerNotDownloaded.size>0&&powerNotDownloaded.has(key));
      },
      pointToLayer:(ft,ll)=>L.circleMarker(ll,{
        radius:ft.properties.combined_severity==="high"?3.0:2.2,
        fillColor:PCOL[ft.properties.combined_severity]??PCOL.default,
        color:"#000",weight:.3,fillOpacity:.72}),
      onEachFeature:(ft,lyr)=>{
        const p=ft.properties;
        const key=(p.span_tier!=null&&p.span_id_local!=null)?powSpanKey(p.span_tier,p.span_id_local):"none";
        const entry=(powerTreesBySpan[key]||[]).find(e=>e.ft===ft);
        if(entry)entry.lyr=lyr;
        lyr.bindTooltip(
          i18n("tt.power_tree",{
            h:p.height_m?.toFixed(1),
            risk:p.combined_severity?.toUpperCase(),
            ha:p.approach_severity??"-",
            va:p.vertical_severity??"-",
            dt:p.dist_to_power?.toFixed(0),
          }),
          {sticky:true});
        lyr.on("click",()=>{
          if(_clickHandled)return;_clickHandled=true;
          _featureClickedThisCycle=true;
          showMeta(i18n("mt.power_tree",{id:p.tree_id}),[
            [i18n("k.tree_id"),              p.tree_id],
            [i18n("k.tier"),                 POW_TIER_LABEL[p.span_tier]??p.span_tier??"—"],
            [i18n("k.height_m"),           p.height_m?.toFixed(1)],
            [i18n("k.crown_r_m"),     p.crown_r_m?.toFixed(1)],
            [i18n("k.encroach_risk"),    p.combined_severity],
            [i18n("k.horiz_risk"),      p.approach_severity??"—"],
            [i18n("k.vert_risk"),        p.vertical_severity??"—"],
            [i18n("k.dist_tower_m"),p.dist_to_power?.toFixed(0)],
          ]);
          openPC();
          if(p.span_tier!=null&&p.span_id_local!=null){
            scheduleLoadForPowerTree(p.span_tier,p.span_id_local,p.tree_id);
          }else{
            showState("idle",i18n("msg.no_span_power",{id:p.tree_id}));
          }
        });
      }
    }).addTo(map);

    /* Power worklist. Default source: raw tree severities per span, same
       pattern as the rail worklist above. Enhanced source, when api/ is
       reachable: Stage 4b's powerline_span_risk table (confidence-floor
       categories, server-side in PostGIS) via GET /risk/power/spans --
       overwrites total/high per span below with the server's
       n_total/n_high. Only merges into spans already present here (i.e.
       spans with at least one power tree found client-side); a span with
       zero trees stays absent from the worklist either way, same as before. */
    const spanCounts={};
    pw.features.forEach(ft=>{
      const p=ft.properties;
      if(p.span_tier==null||p.span_id_local==null)return;
      const key=powSpanKey(p.span_tier,p.span_id_local);
      if(!spanCounts[key])spanCounts[key]={total:0,high:0,tier:p.span_tier,spanIdLocal:p.span_id_local};
      spanCounts[key].total++;
      if(p.combined_severity==="high")spanCounts[key].high++;
    });
    const powerRisk=await fetchRiskAPI("/power/spans?limit=2000");
    if(powerRisk?.items){
      powerRisk.items.forEach(sp=>{
        const key=powSpanKey(sp.tier,sp.span_id_local);
        if(spanCounts[key]){
          spanCounts[key].total=sp.n_total;
          spanCounts[key].high=sp.n_high;
        }
      });
      console.info(`Power worklist: using server-computed risk from api/ (${powerRisk.items.length} span(s))`);
    }
    const topPowSpans=Object.entries(spanCounts)
      .filter(([key])=>!powerNotDownloaded.has(key))
      .sort((a,b)=>b[1].high-a[1].high||b[1].total-a[1].total);
    const wlP=document.getElementById("wl-pow");wlP.innerHTML="";
    const totalPowTrees=pw.features.filter(f=>f.properties.combined_severity==="high").length;
    const coveredSpans=Object.keys(spanCounts).filter(key=>!powerNotDownloaded.has(key)).length;
    document.getElementById("s-pspan").textContent=coveredSpans;
    document.getElementById("s-ptree").textContent=totalPowTrees;
    if(!topPowSpans.length){
      wlP.innerHTML=`<li class="wi" style="color:var(--dim)">${i18n("wl.no_high_pow")}</li>`;
    }else{
      topPowSpans.slice(0,15).forEach(([key,counts],i)=>{
        const tierCol=powTierColor(counts.tier);
        const col=counts.high>0?tierCol:"#ffc04d";
        const li=document.createElement("li");li.className="wi";
        const tierLbl=POW_TIER_LABEL[counts.tier]??counts.tier;
        li.title=i18n("wl.span_title",{tierLbl,id:counts.spanIdLocal,high:counts.high,total:counts.total});
        li.innerHTML=`<span class="wrk">${i+1}</span>`
          +`<span class="wchip" style="background:${col}"></span>`
          +`<span class="wlbl">${i18n("wl.span_label",{tierLbl,id:counts.spanIdLocal,high:counts.high,total:counts.total})}</span>`
          +`<span class="wsc" style="color:${col}">${counts.high}</span>`;
        li.onclick=()=>{
          const spanFt=powSpanById[key];
          if(spanFt){
            map.fitBounds(spanFt.lyr.getBounds(),{maxZoom:16,padding:[20,20]});
            clearMapDecorations();setPowSpanHighlight(spanFt.lyr,spanFt.ft);
            openPowSpan(spanFt.ft);
          }
        };
        wlP.appendChild(li);
      });
      if(topPowSpans.length>15){
        const more=document.createElement("li");
        more.className="wi";
        more.style.cssText="justify-content:center;color:var(--dim);font-size:10px;cursor:default";
        more.textContent=i18n("wl.showing_top_spans",{n:topPowSpans.length});
        wlP.appendChild(more);
      }
    }
  }catch(e){console.warn("Power trees:",e.message);}

  /* 4 — Powerline spans — coloured by tier (POW_TIER_COLORS), not one flat amber */
  try{
    const ps=await fetchWFS(CFG.powSpanLayer);
    ps.features.forEach(ft=>reproject(ft.geometry));
    window._powSpanLayer=L.geoJSON(ps,{
      style:ft=>{
        const p=ft.properties;
        const key=powSpanKey(p.tier,p.span_id_local);
        const noCloud=powerNotDownloaded.size>0&&powerNotDownloaded.has(key);
        return noCloud
          ?{color:"#5a5a5a",weight:2,opacity:.55,lineCap:"round",dashArray:"5 6"}
          :{color:powTierColor(p.tier),weight:3,opacity:.7,lineCap:"round"};
      },
      onEachFeature:(ft,lyr)=>{
        const p=ft.properties;
        const key=powSpanKey(p.tier,p.span_id_local);
        powSpanById[key]={ft,lyr};
        const noCloud=powerNotDownloaded.size>0&&powerNotDownloaded.has(key);
        const tierLbl=POW_TIER_LABEL[p.tier]??p.tier;
        lyr.bindTooltip(
          noCloud
            ?i18n("tt.pow_span_nodl",{tierLbl,id:p.span_id_local})
            :i18n("tt.pow_span_dl",{tierLbl,id:p.span_id_local})+(p.is_stub?i18n("tt.pow_span_stub_suffix"):""),
          {sticky:true});
        lyr.on("click",()=>{
          if(_clickHandled)return;_clickHandled=true;
          _featureClickedThisCycle=true;
          clearMapDecorations();setPowSpanHighlight(lyr,ft);
          if(noCloud)return;
          openPowSpan(ft);
        });
      }
    }).addTo(map);
  }catch(e){console.warn("Powerline spans:",e.message);}

  /* 5 — Powerline objects (towers) — filtered to ONLY towers that are endpoints
     of a studied span. Build a Set of "lon,lat" keys from the first and last
     vertex of every span in powSpanById (already loaded in step 4), then keep
     only powerline_object features whose coordinates match a key within
     SNAP_M metres. This removes:
       • western towers whose spans had no ALS coverage (they never made it into
         powSpanById because the noCloud spans are still listed there, so we check
         powerNotDownloaded too — only endpoints of downloaded spans are shown)
       • eastern towers on OSM lines that cross the corridor but were never
         included as studied spans (e.g. a 380kV line that runs past the AOI
         but has no span in our dataset)
     Note: powerline_object only ever has (tier, tower_id, geometry) — there is
     no "kind"/"source"/pole distinction in this schema, every row is a tower. */
  try{
    /* Collect span endpoints from studied spans (downloaded only) */
    const SNAP_DEG=0.0003; /* ~30m in WGS84 — wide enough for float rounding */
    const spanEndpts=new Set();
    Object.entries(powSpanById).forEach(([key,{ft}])=>{
      if(powerNotDownloaded.has(key))return; /* skip undownloaded spans */
      const coords=ft.geometry.coordinates;
      const pts=ft.geometry.type==="LineString"?coords:coords[0];
      if(!pts||pts.length<2)return;
      const snap=c=>`${Math.round(c[0]/SNAP_DEG)},${Math.round(c[1]/SNAP_DEG)}`;
      spanEndpts.add(snap(pts[0]));
      spanEndpts.add(snap(pts[pts.length-1]));
    });
    const po=await fetchWFS(CFG.powObjLayer);
    po.features.forEach(ft=>reproject(ft.geometry));
    const snapKey=c=>`${Math.round(c[0]/SNAP_DEG)},${Math.round(c[1]/SNAP_DEG)}`;
    const TIER_ICON_SIZE={big_380kV:[18,25],medium_110kV:[16,22],small_20kV:[13,18]};
    window._powObjLayer=L.geoJSON(po,{
      filter:ft=>spanEndpts.has(snapKey(ft.geometry.coordinates)),
      pointToLayer:(ft,ll)=>{
        const [iW,iH]=TIER_ICON_SIZE[ft.properties.tier]??[16,22];
        const tCol=powTierColor(ft.properties.tier);
        const svgHtml=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 28" width="${iW}" height="${iH}" style="display:block;filter:drop-shadow(0 1px 2px rgba(0,0,0,.7))">
  <line x1="10" y1="2"  x2="1"  y2="27" stroke="${tCol}" stroke-width="2.2" stroke-linecap="round"/>
  <line x1="10" y1="2"  x2="19" y2="27" stroke="${tCol}" stroke-width="2.2" stroke-linecap="round"/>
  <line x1="2"  y1="24" x2="18" y2="24" stroke="${tCol}" stroke-width="1.6" stroke-linecap="round"/>
  <line x1="3"  y1="19" x2="17" y2="19" stroke="${tCol}" stroke-width="1.8" stroke-linecap="round"/>
  <line x1="5"  y1="11" x2="15" y2="11" stroke="${tCol}" stroke-width="1.6" stroke-linecap="round"/>
  <circle cx="10" cy="2" r="1.8" fill="${tCol}"/>
</svg>`;
        return L.marker(ll,{
          icon:L.divIcon({
            className:"",
            html:svgHtml,
            iconSize:[iW,iH],
            iconAnchor:[iW/2,iH],  /* anchor at base centre */
          }),
          zIndexOffset:200,
        });
      },
      onEachFeature:(ft,lyr)=>{
        const p=ft.properties;
        const tierLbl=POW_TIER_LABEL[p.tier]??p.tier;
        lyr.bindTooltip(i18n("tt.tower",{id:p.tower_id,tierLbl}),{sticky:true});
        lyr.on("click",()=>{
          if(_clickHandled)return;_clickHandled=true;
          _featureClickedThisCycle=true;
          showMeta(i18n("mt.tower",{id:p.tower_id}),[
            [i18n("k.tower_id"), p.tower_id],
            [i18n("k.tier"),     tierLbl],
          ]);
          openPC();
          /* Towers carry no risk data of their own — risk lives on the spans
             they connect. List the adjacent studied span(s) (same tier,
             tower_a/tower_b === this tower) as clickable options instead of
             just hinting at the map. */
          const adjacent=Object.values(powSpanById).filter(({ft:sft})=>{
            const sp=sft.properties;
            return sp.tier===p.tier&&(sp.tower_a===p.tower_id||sp.tower_b===p.tower_id);
          });
          if(!adjacent.length){
            showState("idle",i18n("msg.tower_header",{id:p.tower_id,tierLbl})+i18n("msg.no_studied_span"));
            return;
          }
          const options=adjacent.map(({ft:sft})=>{
            const sp=sft.properties;
            const key=powSpanKey(sp.tier,sp.span_id_local);
            const col=powTierColor(sp.tier);
            return `<div class="tower-span-opt" style="border-color:${col};color:${col}" `
              +`onclick="selectPowSpanFromKey('${key}')">${i18n("msg.option_span",{id:sp.span_id_local})}`
              +`${sp.is_stub?i18n("v.dead_end_suffix_dim"):''}</div>`;
          }).join("");
          showState("idle",i18n("msg.tower_header",{id:p.tower_id,tierLbl})+i18n("msg.select_span_prompt")
            +`<div style="display:flex;flex-direction:column;gap:6px;margin-top:10px">${options}</div>`);
        });
      }
    }).addTo(map);
  }catch(e){console.warn("Powerline objects:",e.message);}

  /* 6 — Rail infrastructure — display only, WMS raster tile instead of WFS
     points. The old rail_catenary_point layer was one thin sub-class (a few
     thousand points corridor-wide); rail_infrastructure now merges what used
     to be four separate classes (track/catenary/mast/unresolved) into one —
     Stage 0c's corridor-wide total is ~126,000 points, ~20-40x more than
     catenary alone. Loading that many as individual Leaflet circleMarkers
     would be a real client-side performance problem, so this renders as a
     GeoServer WMS tile layer instead (server-side rendering, scales
     regardless of point count). Trade-off: no more per-point click-to-open-
     nearest-segment — the rail tree layer above already offers that via its
     own nearest-segment lookup, so this isn't a functional loss, just a
     different interaction path to the same place. */
  try{
    window._railInfraLayer=L.tileLayer.wms(CFG.wmsBase,{
      layers:CFG.railInfraLayer,
      format:"image/png",
      transparent:true,
      version:"1.1.0",
      opacity:.55,
    }).addTo(map);
  }catch(e){console.warn("Rail infrastructure WMS layer:",e.message);}

})();

