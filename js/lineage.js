const LINEAGE_TRACE_CACHE={};

function computeFieldMapping(node,upstreamNodesWithEdge){
  if(!node.columns||!node.columns.length)return[];
  const tblName=node.name||node.id.split(':')[1];

  // 收集所有edge上的fieldMappings
  const edgeFmMap={};
  for(const{node:upNode,edge:upEdge}of upstreamNodesWithEdge){
    const key=upEdge.source+'->'+upEdge.target;
    const efms=EFM[key];
    if(efms){
      for(const m of efms){
        if(!edgeFmMap[m.field]){
          edgeFmMap[m.field]={mapping:m,sourceNode:upNode,sourceEdge:upEdge};
        }
      }
    }
  }

  // 全局字段映射
  const scriptMappings=FM[tblName]||[];
  const smIdx={};
  scriptMappings.forEach(m=>{smIdx[m.field]=m});

  // 构建上游表字段索引
  const upFieldIdx={};
  for(const{node:upNode}of upstreamNodesWithEdge){
    if(upNode.columns){
      const upTblName=upNode.name||upNode.id.split(':')[1];
      upFieldIdx[upTblName]=new Set(upNode.columns.map(c=>c.name));
    }
  }

  return node.columns.map(col=>{
    const cn=col.name.toLowerCase();
    // 系统字段
    if(SYS_FIELDS.has(cn)){
      let desc='系统字段';
      if(cn==='id')desc='系统字段: 雪花ID';
      else if(cn==='relate_id')desc='系统字段: 关联上游主键id';
      else if(cn==='create_time')desc='系统字段: 同步时间';
      else if(cn==='update_time')desc='系统字段: 更新时间';
      else if(cn==='delete_flag')desc='系统字段: 删除标识';
      else if(cn==='version')desc='系统字段: 版本号';
      else if(cn==='creator')desc='系统字段: 创建人';
      else if(cn==='updater')desc='系统字段: 更新人';
      return{...col,mappingType:'system',mappingDesc:desc,sourceInfo:null};
    }

    // 优先使用edge上的fieldMappings
    const efm=edgeFmMap[col.name];
    if(efm&&efm.mapping){
      const m=efm.mapping;
      const srcNode=efm.sourceNode;
      const srcLayer=srcNode?srcNode.layer:'';
      const srcTblName=srcNode?srcNode.name:'';

      if(m.is_direct){
        const srcField=m.source_fields&&m.source_fields.length?m.source_fields[0]:col.name;
        const srcTable=m.source_tables&&m.source_tables.length?m.source_tables[0]:srcTblName;
        return{...col,mappingType:'direct',mappingDesc:'直接映射',sourceInfo:{table:srcTable,layer:srcLayer,fields:m.source_fields||[srcField],expr:m.expr}};
      }else{
        const srcTables=m.source_tables||[];
        const srcFields=m.source_fields||[];
        return{...col,mappingType:'computed',mappingDesc:m.expr||'计算/加工字段',sourceInfo:{tables:srcTables,fields:srcFields,layer:srcLayer,expr:m.expr},rawCode:RCM[tblName]||''};
      }
    }

    // 使用全局字段映射
    const sm=smIdx[col.name];
    if(sm){
      if(sm.is_direct){
        const srcField=sm.source_fields&&sm.source_fields.length?sm.source_fields[0]:col.name;
        const srcTable=sm.source_tables&&sm.source_tables.length?sm.source_tables[0]:'';
        let srcLabel=srcTable||srcField;
        let srcLayer='';
        for(const{node:upNode}of upstreamNodesWithEdge){
          if(upNode.columns&&upNode.columns.find(c=>c.name===srcField)){
            srcLabel=upNode.name;
            srcLayer=upNode.layer;
            break;
          }
        }
        return{...col,mappingType:'direct',mappingDesc:'直接映射',sourceInfo:{table:srcLabel,layer:srcLayer,fields:sm.source_fields||[srcField],expr:sm.expr}};
      }else{
        const srcTables=sm.source_tables||[];
        const srcFields=sm.source_fields||[];
        let srcLayer='';
        for(const{node:upNode}of upstreamNodesWithEdge){
          for(const sf of srcFields){
            if(upNode.columns&&upNode.columns.find(c=>c.name===sf)){
              srcLayer=upNode.layer;
              break;
            }
          }
          if(srcLayer)break;
        }
        return{...col,mappingType:'computed',mappingDesc:sm.expr||'计算/加工字段',sourceInfo:{tables:srcTables,fields:srcFields,layer:srcLayer,expr:sm.expr},rawCode:RCM[tblName]||''};
      }
    }

    // 无脚本映射时，回退到同名字段匹配
    for(const{node:upNode}of upstreamNodesWithEdge){
      if(upNode.columns){
        const match=upNode.columns.find(c=>c.name===col.name);
        if(match){
          return{...col,mappingType:'direct',mappingDesc:'直接映射',sourceInfo:{table:upNode.name,layer:upNode.layer,fields:[col.name]}};
        }
      }
    }

    // 计算字段（未知来源）
    const rc=RCM[tblName]||'';
    return{...col,mappingType:'computed',mappingDesc:'计算/加工字段',sourceInfo:null,rawCode:rc};
  });
}

function enrichFieldInfo(field,tblName,tblRawCode,opts={}){
  const apiDoc=getApiDocForField(tblName,field.name);
  const effectiveComment=(field.comment&&field.comment.trim())?field.comment.trim():(apiDoc||'');
  const formula=opts.formula===false?'':resolveFieldFormula(field,tblRawCode);
  return{...field,apiDoc,effectiveComment,formula};
}

function getApiDocForField(tblName,fieldName){
  const rows=LINGXING_API_FIELD_DOCS[fieldName];
  if(!rows||!rows.length)return'';
  const tbl=(tblName||'').toLowerCase();
  const generic=new Set(['id','name','type','status','date','list','items','msg','total','remark','flag','email']);
  const tokens=tbl.split(/[^a-z0-9]+/).filter(t=>t.length>=3&&!['data','detail','basic','table','temp','tmp','etl','dwd','ods','dws','datasync','dispose'].includes(t));
  const scored=rows.map(row=>{
    const sourceText=(row.desc+' '+(row.sources||[]).map(s=>(s.title||'')+' '+(s.path||'')).join(' ')).toLowerCase();
    let score=0;
    tokens.forEach(t=>{if(sourceText.includes(t))score+=3});
    if(tbl.includes('fba')&&/fba|warehouse|stock|inventory/.test(sourceText))score+=4;
    if(tbl.includes('profit')&&(/profit|finance|settlement/.test(sourceText)||sourceText.includes('\u5229\u6da6')||sourceText.includes('\u8d22\u52a1')))score+=4;
    if(tbl.includes('order')&&(/order/.test(sourceText)||sourceText.includes('\u8ba2\u5355')))score+=4;
    if(tbl.includes('listing')&&/listing/.test(sourceText))score+=4;
    if(tbl.includes('product')&&(/product/.test(sourceText)||sourceText.includes('\u4ea7\u54c1')))score+=3;
    if(tbl.includes('shipment')&&(/shipment/.test(sourceText)||sourceText.includes('\u8d27\u4ef6')||sourceText.includes('\u53d1\u8d27')))score+=3;
    return{row,score};
  }).sort((a,b)=>b.score-a.score);
  let selected=scored.filter(x=>x.score>0).slice(0,2);
  if(!selected.length&&!generic.has(fieldName))selected=scored.slice(0,1);
  if(!selected.length)return'';
  return selected.map(x=>{
    const sources=(x.row.sources||[]).slice(0,2).map(s=>s.title).filter(Boolean).join('?');
    return sources?`${x.row.desc}\uff08\u6765\u6e90\uff1a${sources}\uff09`:x.row.desc;
  }).join('?');
}

function buildTableNameIndex(){
  const idx={};
  for(const node of DATA.nodes){
    const name=getTableName(node);
    const key=name.toLowerCase();
    if(!idx[key])idx[key]=[];
    idx[key].push(node.id);
  }
  return idx;
}

function getUpNodesForNodeId(nodeId){
  return(EM_UP[nodeId]||[]).map(e=>({node:NM[e.source],edge:e})).filter(x=>x.node);
}

function getEnrichedFieldsForNode(nodeId,opts={formula:false}){
  const formula=opts.formula!==false;
  const key=nodeId+'|'+(formula?'formula':'plain');
  if(FIELD_CACHE[key])return FIELD_CACHE[key];
  const node=NM[nodeId];
  if(!node)return[];
  const tblName=getTableName(node);
  const tblRawCode=RCM[tblName]||'';
  const fields=computeFieldMapping(node,getUpNodesForNodeId(nodeId)).map(f=>enrichFieldInfo(f,tblName,tblRawCode,{formula}));
  FIELD_CACHE[key]=fields;
  return fields;
}

const FIELD_INFO_CACHE={};
function getFieldInfo(nodeId,fieldName){
  const key=nodeId+'|'+fieldName;
  if(FIELD_INFO_CACHE[key])return FIELD_INFO_CACHE[key];
  const info=getEnrichedFieldsForNode(nodeId,{formula:false}).find(f=>f.name===fieldName)||null;
  FIELD_INFO_CACHE[key]=info;
  return info;
}

function buildFieldNameIndex(){
  const idx={};
  for(const node of DATA.nodes){
    const tblName=getTableName(node);
    for(const f of getEnrichedFieldsForNode(node.id,{formula:false})){
      const key=normalizeFieldName(f.name);
      if(!idx[key])idx[key]={name:f.name,count:0,occurrences:[]};
      idx[key].count++;
      idx[key].occurrences.push({
        nodeId:node.id,table:tblName,layer:node.layer,fieldName:f.name,type:f.type||'',
        comment:f.effectiveComment||f.comment||'',mappingType:f.mappingType,mappingDesc:f.mappingDesc||'',
        sourceSummary:sourceSummary(f),sourceInfo:f.sourceInfo
      });
    }
  }
  return idx;
}

function getSameFieldGroup(fieldName){
  return FIELD_NAME_INDEX[normalizeFieldName(fieldName)]||null;
}

function collectLineagePaths(rootId,direction='up',maxDepth=2){
  const maxChildren=60;
  const walk=(nodeId,depth,pathIds)=>{
    if(depth>=maxDepth)return[];
    const edges=(direction==='up'?EM_UP[nodeId]:EM_DN[nodeId])||[];
    return edges.slice(0,maxChildren).map(edge=>{
      const nextId=direction==='up'?edge.source:edge.target;
      const node=NM[nextId];
      if(!node)return null;
      if(pathIds.has(nextId))return{id:nextId,node,edge,depth:depth+1,cycle:true,children:[]};
      return{id:nextId,node,edge,depth:depth+1,cycle:false,children:walk(nextId,depth+1,new Set([...pathIds,nextId]))};
    }).filter(Boolean);
  };
  return walk(rootId,0,new Set([rootId]));
}

function renderLineagePathNode(item){
  const indent=item.depth>1?`<div class="path-children">${(item.children||[]).map(renderLineagePathNode).join('')}</div>`:'';
  return`<div>
    <div class="path-node" data-node-id="${escapeAttr(item.id)}">
      <span class="layer-badge ${LC_CLASS[item.node.layer]}">${item.node.layer}</span>${escapeHtml(getTableName(item.node))}
      <span class="edge-type">${escapeHtml(edgeTypeLabel(item.edge&&item.edge.type))}${item.cycle?' · 循环':''}</span>
    </div>
    ${item.cycle?'<div class="path-empty">已形成循环，停止展开</div>':indent}
  </div>`;
}

function renderLineagePathTree(paths,emptyText){
  if(!paths.length)return`<div class="path-empty">${emptyText}</div>`;
  return paths.map(renderLineagePathNode).join('');
}

function countLineagePathNodes(paths){
  return (paths||[]).reduce((sum,item)=>sum+1+countLineagePathNodes(item.children||[]),0);
}

function renderLineagePathBody(nodeId,depth=2){
  const up=collectLineagePaths(nodeId,'up',depth);
  const dn=collectLineagePaths(nodeId,'down',depth);
  const prevDepth=Math.max(1,depth-1);
  const upTotal=countLineagePathNodes(up),dnTotal=countLineagePathNodes(dn);
  const prevUpTotal=depth>1?countLineagePathNodes(collectLineagePaths(nodeId,'up',prevDepth)):0;
  const prevDnTotal=depth>1?countLineagePathNodes(collectLineagePaths(nodeId,'down',prevDepth)):0;
  const added=depth>1?(upTotal+dnTotal-prevUpTotal-prevDnTotal):(upTotal+dnTotal);
  const note=depth>1&&added<=0?`<span class="path-note">${depth}层没有新增路径</span>`:'';
  return`<div class="path-summary">
    <span class="path-current">当前展示 ${depth} 层</span>
    <span>上游 ${upTotal} 个节点</span>
    <span>下游 ${dnTotal} 个节点</span>
    <span>本次新增 ${Math.max(added,0)} 个</span>
    ${note}
  </div>
  <div class="path-tree">
    <div><div class="path-col-title">上游路径</div>${renderLineagePathTree(up,'暂无上游路径')}</div>
    <div><div class="path-col-title">下游路径</div>${renderLineagePathTree(dn,'暂无下游路径')}</div>
  </div>`;
}

function renderLineagePathSection(nodeId){
  return`<div class="lineage-path-section" data-node-id="${escapeAttr(nodeId)}">
    <div class="path-head">
      <div class="path-title">血缘路径</div>
      <div class="path-tools">
        <button type="button" class="mini-btn" data-path-depth="1">1层</button>
        <button type="button" class="mini-btn active" data-path-depth="2">2层</button>
        <button type="button" class="mini-btn" data-path-depth="3">3层</button>
      </div>
    </div>
    <div class="path-body" id="lineagePathBody">${renderLineagePathBody(nodeId,2)}</div>
  </div>`;
}

function setupLineagePathTools(panel,nodeId){
  const body=panel.querySelector('#lineagePathBody');
  panel.querySelectorAll('[data-path-depth]').forEach(btn=>{
    btn.onclick=()=>{
      panel.querySelectorAll('[data-path-depth]').forEach(b=>b.classList.remove('active'));
      btn.classList.add('active');
      body.innerHTML=renderLineagePathBody(nodeId,Number(btn.dataset.pathDepth)||2);
      bindPathNodeClicks(body);
    };
  });
  bindPathNodeClicks(panel);
}

function bindPathNodeClicks(root){
  root.querySelectorAll('.path-node[data-node-id]').forEach(el=>{
    el.onclick=()=>showTable(el.dataset.nodeId);
  });
}

function resolveSourceFieldRefs(nodeId,fieldInfo){
  const si=fieldInfo&&fieldInfo.sourceInfo;
  if(!si)return[];
  const upIds=(EM_UP[nodeId]||[]).map(e=>e.source);
  const fields=(si.fields&&si.fields.length?si.fields:[]).filter(Boolean);
  const tables=[];
  if(si.table)tables.push(si.table);
  if(si.tables&&si.tables.length)tables.push(...si.tables);
  const refs=[];
  const tableNodeIds=tables.flatMap(t=>resolveNodeIdsByTableName(t,upIds));
  if(fields.length){
    const nodeIds=tableNodeIds.length?tableNodeIds:upIds;
    nodeIds.forEach(id=>{
      const node=NM[id];
      fields.forEach(field=>{
        if(node&&node.columns&&node.columns.some(c=>c.name===field))refs.push({nodeId:id,field,confidence:'exact'});
      });
    });
  }else{
    tableNodeIds.forEach(id=>refs.push({nodeId:id,field:'',confidence:'possible'}));
  }
  return refs.slice(0,80);
}

function traceFieldUpstream(nodeId,fieldName,depth=0,visited=new Set()){
  if(depth>=4||visited.has(nodeId+'|'+fieldName))return[];
  visited.add(nodeId+'|'+fieldName);
  const f=getFieldInfo(nodeId,fieldName);
  const refs=resolveSourceFieldRefs(nodeId,f);
  return refs.map(ref=>({nodeId:ref.nodeId,field:ref.field,confidence:ref.confidence,children:ref.field?traceFieldUpstream(ref.nodeId,ref.field,depth+1,new Set(visited)):[]}));
}

function fieldDependsOnSource(targetFieldInfo,sourceNode,sourceFieldName){
  if(!targetFieldInfo||!targetFieldInfo.sourceInfo)return null;
  const si=targetFieldInfo.sourceInfo;
  const tables=[si.table,...(si.tables||[])].filter(Boolean).map(x=>String(x).toLowerCase());
  const fields=(si.fields||[]).map(x=>String(x).toLowerCase());
  const tableMatch=!tables.length||tables.includes(getTableName(sourceNode).toLowerCase());
  if(tableMatch&&fields.includes(String(sourceFieldName).toLowerCase()))return'exact';
  if(tables.includes(getTableName(sourceNode).toLowerCase())&&!fields.length)return'possible';
  return null;
}

function traceFieldDownstream(nodeId,fieldName){
  const sourceNode=NM[nodeId];
  const out=[];
  for(const edge of EM_DN[nodeId]||[]){
    const target=NM[edge.target];
    if(!target)continue;
    for(const f of getEnrichedFieldsForNode(target.id,{formula:false})){
      const conf=fieldDependsOnSource(f,sourceNode,fieldName);
      if(conf)out.push({nodeId:target.id,field:f.name,confidence:conf});
      if(out.length>=120)return out;
    }
  }
  return out;
}

function renderLineageItems(items,emptyText){
  if(!items.length)return`<div class="lineage-empty">${emptyText}</div>`;
  return items.map(item=>{
    const node=NM[item.nodeId];
    const conf=item.confidence==='exact'?'<span class="confidence-exact">精确</span>':'<span class="confidence-possible">可能</span>';
    const child=item.children&&item.children.length?`<div class="path-children">${renderLineageItems(item.children,'')}</div>`:'';
    return`<div><div class="lineage-node" data-node-id="${escapeAttr(item.nodeId)}" data-field="${escapeAttr(item.field||'')}"><span class="layer-badge ${LC_CLASS[node.layer]}">${node.layer}</span>${escapeHtml(getTableName(node))}${item.field?'.'+escapeHtml(item.field):''}${conf}</div>${child}</div>`;
  }).join('');
}

function showFieldLineage(nodeId,fieldName){
  // 高亮当前字段行
  document.querySelectorAll('.field-row').forEach(r=>r.classList.toggle('lineage-active',r.dataset.field===fieldName));

  const drawerPanel=document.getElementById('drawerPanel');
  const drawerTitle=document.getElementById('drawerTitle');
  const drawerBody=document.getElementById('drawerBody');
  if(!drawerPanel||!drawerBody)return;

  const cacheKey=nodeId+'|'+fieldName;
  let up,dn;
  if(LINEAGE_TRACE_CACHE[cacheKey]){
    up=LINEAGE_TRACE_CACHE[cacheKey].up;
    dn=LINEAGE_TRACE_CACHE[cacheKey].dn;
    renderFieldLineageDrawer(drawerPanel,drawerTitle,drawerBody,nodeId,fieldName,up,dn);
    return;
  }

  // 首次计算：先打开抽屉显示loading，异步计算避免阻塞UI
  drawerTitle.textContent=`字段血缘追踪：${fieldName}`;
  drawerBody.innerHTML=`<div class="lineage-grid"><div class="lineage-card"><div class="lineage-empty">正在分析字段血缘...</div></div></div>`;
  drawerPanel.classList.add('open');

  requestAnimationFrame(()=>{
    up=traceFieldUpstream(nodeId,fieldName);
    dn=traceFieldDownstream(nodeId,fieldName);
    LINEAGE_TRACE_CACHE[cacheKey]={up,dn};
    renderFieldLineageDrawer(drawerPanel,drawerTitle,drawerBody,nodeId,fieldName,up,dn);
  });
}

function renderFieldLineageDrawer(drawerPanel,drawerTitle,drawerBody,nodeId,fieldName,up,dn){
  if(!up.length&&!dn.length){
    drawerPanel.classList.remove('open');
    return;
  }
  drawerTitle.textContent=`字段血缘追踪：${fieldName}`;
  drawerBody.innerHTML=`<div class="lineage-grid">
    <div class="lineage-card"><div class="lineage-card-title">上游字段链</div>${renderLineageItems(up,'无明确字段来源')}</div>
    <div class="lineage-card"><div class="lineage-card-title">下游影响字段</div>${renderLineageItems(dn,'暂无下游影响字段')}</div>
  </div>`;
  drawerBody.querySelectorAll('.lineage-node[data-node-id]').forEach(el=>el.onclick=()=>showTable(el.dataset.nodeId,el.dataset.field||''));
}
