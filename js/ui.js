function buildTree(){
  const body=document.getElementById('treeBody');
  let html='';
  LAYERS.forEach((layer,li)=>{
    const nodes=DATA.nodes.filter(n=>n.layer===layer).sort((a,b)=>(a.name||a.id).localeCompare(b.name||b.id));
    const defaultOpen=li>=2; // DWS和ETL默认展开
    html+=`<div class="tree-group">
      <div class="tree-group-header" onclick="toggleGroup(this)">
        <span class="arrow ${defaultOpen?'open':''}">▶</span>
        <span class="layer-badge ${LC_CLASS[layer]}">${layer}</span>
        <span class="count">${nodes.length}</span>
      </div>
      <div class="tree-group-body ${defaultOpen?'open':''}">`;
    nodes.forEach(n=>{
      html+=`<div class="tree-item" data-id="${n.id}" onclick="selectTreeItem(this,'${n.id}')">${n.name||n.id}</div>`;
    });
    html+=`</div></div>`;
  });
  html+=renderFavoritePanel();
  body.innerHTML=html;
  setupSidebarUtilityEvents();
}

function toggleGroup(header){
  header.querySelector('.arrow').classList.toggle('open');
  header.nextElementSibling.classList.toggle('open');
}

function selectTreeItem(el,nodeId){
  document.querySelectorAll('.tree-item').forEach(i=>i.classList.remove('active'));
  el.classList.add('active');
  showTable(nodeId);
}

function createNavigationHistory(limit=80){
  const backStack=[];
  const forwardStack=[];
  const normalize=state=>({
    nodeId:String((state&&state.nodeId)||''),
    focusField:String((state&&state.focusField)||''),
    scrollTop:Math.max(0,Number((state&&state.scrollTop)||0))
  });
  const samePlace=(a,b)=>a&&b&&a.nodeId===b.nodeId&&a.focusField===b.focusField;
  return{
    visit(state){
      const item=normalize(state);
      if(!item.nodeId)return;
      if(samePlace(backStack[backStack.length-1],item))backStack[backStack.length-1]=item;
      else backStack.push(item);
      if(backStack.length>limit)backStack.shift();
      forwardStack.length=0;
    },
    back(currentState){
      if(!backStack.length)return null;
      const current=normalize(currentState);
      if(current.nodeId)forwardStack.push(current);
      return backStack.pop();
    },
    forward(currentState){
      if(!forwardStack.length)return null;
      const current=normalize(currentState);
      if(current.nodeId)backStack.push(current);
      return forwardStack.pop();
    },
    canBack(){return backStack.length>0},
    canForward(){return forwardStack.length>0},
    counts(){return{back:backStack.length,forward:forwardStack.length}}
  };
}

const NAV_HISTORY=createNavigationHistory();

function getCurrentFocusField(){
  const active=document.querySelector('.field-row.lineage-active,.field-row.focused');
  return active?active.dataset.field||'':'';
}

function captureNavigationState(){
  const panel=document.getElementById('detailPanel');
  return{nodeId:currentTableId||'',focusField:getCurrentFocusField(),scrollTop:panel?panel.scrollTop:0};
}

function renderNavigationBar(){
  const counts=NAV_HISTORY.counts();
  return`<div class="nav-history">
    <button type="button" class="nav-history-btn" data-nav-action="back" ${NAV_HISTORY.canBack()?'':'disabled'} title="返回上一个位置 (Alt+←)">← 返回</button>
    <button type="button" class="nav-history-btn" data-nav-action="forward" ${NAV_HISTORY.canForward()?'':'disabled'} title="前进到下一个位置 (Alt+→)">前进 →</button>
    <span class="nav-history-count">已记录 ${counts.back} 个位置</span>
  </div>`;
}

function setupNavigationTools(panel){
  panel.querySelectorAll('[data-nav-action]').forEach(btn=>{
    btn.onclick=()=>{
      navigateHistory(btn.dataset.navAction);
    };
  });
}

function navigateHistory(action){
  const current=captureNavigationState();
  const target=action==='back'?NAV_HISTORY.back(current):NAV_HISTORY.forward(current);
  if(target)showTable(target.nodeId,target.focusField,{record:false,restoreScroll:target.scrollTop});
}

document.addEventListener('keydown',e=>{
  if(!e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
  if(e.key==='ArrowLeft'){
    e.preventDefault();
    navigateHistory('back');
  }else if(e.key==='ArrowRight'){
    e.preventDefault();
    navigateHistory('forward');
  }
});

function showTable(nodeId,focusField='',opts={}){
  const node=NM[nodeId];if(!node)return;
  const panel=document.getElementById('detailPanel');
  if(opts.record!==false&&currentTableId&&currentTableId!==nodeId){
    NAV_HISTORY.visit(captureNavigationState());
  }
  currentTableId=nodeId;

  // 切换表时关闭同名字段对比抽屉
  const drawerPanel=document.getElementById('drawerPanel');
  if(drawerPanel)drawerPanel.classList.remove('open');

  const upEdges=(EM_UP[nodeId]||[]);
  const dnEdges=(EM_DN[nodeId]||[]);
  const upNodes=upEdges.map(e=>({node:NM[e.source],edge:e})).filter(x=>x.node);
  const dnNodes=dnEdges.map(e=>({node:NM[e.target],edge:e})).filter(x=>x.node);

  const tblName=node.name||node.id.split(':')[1];
  const tblRawCode=RCM[tblName]||'';
  const fieldsWithMapping=computeFieldMapping(node,upNodes).map(f=>enrichFieldInfo(f,tblName,tblRawCode));

  const directCnt=fieldsWithMapping.filter(f=>f.mappingType==='direct').length;
  const computedCnt=fieldsWithMapping.filter(f=>f.mappingType==='computed').length;
  const systemCnt=fieldsWithMapping.filter(f=>f.mappingType==='system').length;
  const c=LC[node.layer]||'#888';
  addRecentTable(nodeId);

  const tableComment=getTableComment(node);
  let html=`<div class="detail-content">${renderNavigationBar()}`;
  html+=`<div class="breadcrumb"><span class="bc-link" onclick="showLayerView('${node.layer}')">${node.layer}\u5c42</span> / <span>${escapeHtml(tblName)}</span></div>`;
  html+=`<div class="detail-title" style="color:${c}">${escapeHtml(tblName)}</div>`;
  if(tableComment)html+=`<div class="detail-comment">${escapeHtml(tableComment)}</div>`;
  html+=`<div class="detail-meta">
    <span class="meta-item"><span class="layer-badge ${LC_CLASS[node.layer]}" style="font-size:10px;padding:2px 8px">${node.layer}</span></span>
    <span class="meta-item">\u{1F4CA} ${node.columnCount}\u5b57\u6bb5</span>
    <span class="meta-item" style="color:#34d399">\u2191 ${upNodes.length}\u4e0a\u6e38</span>
    <span class="meta-item" style="color:#f87171">\u2193 ${dnNodes.length}\u4e0b\u6e38</span>
    <span class="meta-item" style="color:#34d399">\u76f4\u63a5\u6620\u5c04 ${directCnt}</span>
    <span class="meta-item" style="color:#f87171">\u8ba1\u7b97\u5b57\u6bb5 ${computedCnt}</span>
    <span class="meta-item" style="color:#fbbf24">\u7cfb\u7edf\u5b57\u6bb5 ${systemCnt}</span>
  </div>`;
  const profile=getTableProfile(node,upNodes,dnNodes,fieldsWithMapping,tblRawCode);
  html+=renderTableProfile(profile,nodeId);
  html+=renderLineagePathSection(nodeId);

  if(upNodes.length){
    html+=`<div class="section">
      <div class="section-title">\u4e0a\u6e38\u8868 <span class="cnt">(${upNodes.length})</span></div>
      <div class="flow-cards">`;
    upNodes.forEach(({node:n,edge:e})=>{
      const edgeType=e?e.type:'';
      const typeLabel=edgeType==='main'?'\u4e3b\u6e90':edgeType==='join'?'\u5173\u8054':'SQL';
      const typeCls=edgeType==='main'?'fc-type-main':edgeType==='join'?'fc-type-join':'fc-type-sql';
      html+=`<div class="flow-card" onclick="showTable('${escapeJs(n.id)}')">
        <span class="fc-layer ${LC_CLASS[n.layer]}">${n.layer}</span>
        <span class="fc-name">${escapeHtml(n.name||n.id)}</span>
        <span class="fc-type ${typeCls}">${typeLabel}</span>
      </div>`;
    });
    html+=`</div></div>`;
  }

  if(fieldsWithMapping.length){
    html+=`<div class="section">
      <div class="section-title">\u5b57\u6bb5\u6620\u5c04 <span class="cnt">(${fieldsWithMapping.length})</span></div>
      ${renderSqlHelper(tblName)}
      <div class="field-tools">
        <input type="text" id="fieldSearch" placeholder="\u5728\u5f53\u524d\u8868\u4e2d\u641c\u7d22\u5b57\u6bb5 / \u6ce8\u91ca / \u6765\u6e90 / \u516c\u5f0f..." autocomplete="off">
        <button class="field-filter active" data-map="all">\u5168\u90e8 ${fieldsWithMapping.length}</button>
        <button class="field-filter" data-map="direct">\u76f4\u63a5 ${directCnt}</button>
        <button class="field-filter" data-map="computed">\u8ba1\u7b97 ${computedCnt}</button>
        <button class="field-filter" data-map="system">\u7cfb\u7edf ${systemCnt}</button>
      </div>
      <div class="field-empty" id="fieldEmpty">\u5f53\u524d\u7b5b\u9009\u6ca1\u6709\u5339\u914d\u5b57\u6bb5</div>
      <table class="field-table">
        <thead><tr><th style="width:34px"></th><th style="width:170px">\u5b57\u6bb5\u540d</th><th style="width:90px">\u7c7b\u578b</th><th style="width:76px">\u6620\u5c04\u65b9\u5f0f</th><th>\u6765\u6e90 / \u6ce8\u91ca / \u8868\u8fbe\u5f0f</th></tr></thead>
        <tbody>`;
    fieldsWithMapping.forEach(f=>{html+=renderFieldRow(f,tblName)});
    html+=`</tbody></table></div>`;
  }

  if(tblRawCode&&tblRawCode.length>50){
    html+=`<div class="section">
      <div class="section-title">\u5b8c\u6574\u52a0\u5de5\u4ee3\u7801</div>
      <div class="code-block"><div class="code-block-title">raw_code</div>${escapeHtml(tblRawCode)}</div>
    </div>`;
  }

  if(dnNodes.length){
    html+=`<div class="section">
      <div class="section-title">\u4e0b\u6e38\u8868 <span class="cnt">(${dnNodes.length})</span></div>
      <div class="flow-cards">`;
    dnNodes.forEach(({node:n,edge:e})=>{
      const edgeType=e?e.type:'';
      const typeLabel=edgeType==='main'?'\u4e3b\u6e90':edgeType==='join'?'\u5173\u8054':'SQL';
      const typeCls=edgeType==='main'?'fc-type-main':edgeType==='join'?'fc-type-join':'fc-type-sql';
      html+=`<div class="flow-card" onclick="showTable('${escapeJs(n.id)}')">
        <span class="fc-layer ${LC_CLASS[n.layer]}">${n.layer}</span>
        <span class="fc-name">${escapeHtml(n.name||n.id)}</span>
        <span class="fc-type ${typeCls}">${typeLabel}</span>
      </div>`;
    });
    html+=`</div></div>`;
  }

  html+=`</div>`;
  panel.innerHTML=html;
  panel.scrollTop=0;

  document.querySelectorAll('.tree-item').forEach(i=>i.classList.remove('active'));
  const treeItem=document.querySelector(`.tree-item[data-id="${cssEscape(nodeId)}"]`);
  if(treeItem){
    treeItem.classList.add('active');
    const group=treeItem.closest('.tree-group');
    if(group&&!group.querySelector('.arrow.open')){
      group.querySelector('.arrow').classList.add('open');
      group.querySelector('.tree-group-body').classList.add('open');
    }
  }
  setupFieldTools(panel,focusField,nodeId,tblName);
  setupLineagePathTools(panel,nodeId);
  setupTableProfileTools(panel,nodeId);
  setupNavigationTools(panel);
  if(typeof opts.restoreScroll==='number'){
    requestAnimationFrame(()=>{panel.scrollTop=opts.restoreScroll});
  }
}

function showLayerView(layer){
  // 点击面包屑层级名时，展开该层级组并滚动到顶部
  const groups=document.querySelectorAll('.tree-group');
  groups.forEach(g=>{
    const badge=g.querySelector('.layer-badge');
    if(badge&&badge.textContent===layer){
      const arrow=g.querySelector('.arrow');
      const body=g.querySelector('.tree-group-body');
      if(!arrow.classList.contains('open')){
        arrow.classList.add('open');
        body.classList.add('open');
      }
      g.scrollIntoView({behavior:'smooth',block:'start'});
    }
  });
}

// ====== 字段映射计算（完整保留原逻辑） ======

function renderQualitySummary(q){
  const issues=(q&&q.issues)||[];
  if(!issues.length)return`<div class="quality-summary"><span class="quality-pill">质量提示：暂无明显问题</span></div>`;
  return`<div class="quality-summary">${issues.map(x=>`<span class="quality-pill ${/缺来源|类型|孤立/.test(x)?'bad':'warn'}">${escapeHtml(x)}</span>`).join('')}</div>`;
}

function renderTableProfile(profile,nodeId){
  const fav=isFavoriteTable(nodeId);
  return`<div class="table-profile">
    <div class="profile-head">
      <div class="profile-title">表画像</div>
      <div class="profile-actions">
        <button type="button" class="mini-btn ${fav?'active':''}" data-profile-action="favorite">${fav?'取消收藏':'收藏表'}</button>
      </div>
    </div>
    <div class="profile-grid">
      <div class="profile-cell"><div class="profile-label">业务域</div><div class="profile-value">${escapeHtml(profile.domain)}</div></div>
      <div class="profile-cell"><div class="profile-label">表类型</div><div class="profile-value">${escapeHtml(profile.type)}</div></div>
      <div class="profile-cell"><div class="profile-label">数据粒度</div><div class="profile-value">${escapeHtml(profile.granularity)}</div></div>
      <div class="profile-cell"><div class="profile-label">血缘概况</div><div class="profile-value">↑ ${profile.upstream} / ↓ ${profile.downstream}</div></div>
      <div class="profile-cell"><div class="profile-label">字段构成</div><div class="profile-value">直映 ${profile.direct} · 计算 ${profile.computed} · 系统 ${profile.system}</div></div>
      <div class="profile-cell"><div class="profile-label">加工代码</div><div class="profile-value">${profile.hasRawCode?'有 raw_code':'暂无 raw_code'}</div></div>
      <div class="profile-cell"><div class="profile-label">推荐用途</div><div class="profile-value">${escapeHtml(profile.type==='报表结果'?'看结果/对口径':profile.type==='汇总宽表'?'做分析汇总':profile.type==='清洗明细'?'查明细来源':'追溯原始数据')}</div></div>
      <div class="profile-cell"><div class="profile-label">字段数</div><div class="profile-value">${profile.fieldCount}</div></div>
      ${profile.tableComment?`<div class="profile-cell profile-cell-wide"><div class="profile-label">表说明</div><div class="profile-value">${escapeHtml(profile.tableComment)}</div></div>`:''}
    </div>
    <div class="profile-tags"><span class="profile-tag">${escapeHtml(profile.layer)}层</span><span class="profile-tag">${escapeHtml(profile.domain)}</span><span class="profile-tag">${escapeHtml(profile.type)}</span><span class="profile-tag">${escapeHtml(profile.granularity)}</span></div>
    ${renderQualitySummary(profile.quality)}
  </div>`;
}

function renderTableLinkList(ids,emptyText){
  if(!ids.length)return`<div class="favorite-empty">${emptyText}</div>`;
  return`<div class="favorite-list">${ids.map(id=>`<div class="favorite-item" data-node-id="${escapeAttr(id)}">${escapeHtml(getTableName(NM[id]))}</div>`).join('')}</div>`;
}

function renderFavoritePanel(){
  return`<div class="favorite-panel">
    <div class="favorite-title">我的收藏</div>${renderTableLinkList(getFavoriteTables(),'暂无收藏')}
    <div class="favorite-title">最近查看</div>${renderTableLinkList(loadJsonStore(LS_RECENTS,[]).filter(id=>NM[id]),'暂无最近查看')}
  </div>`;
}

function updateFavoritePanel(){
  const panel=document.querySelector('.favorite-panel');
  if(panel)panel.outerHTML=renderFavoritePanel();
  setupSidebarUtilityEvents();
}

function setupSidebarUtilityEvents(){
  document.querySelectorAll('.favorite-item[data-node-id]').forEach(el=>{
    el.onclick=()=>showTable(el.dataset.nodeId);
  });
}

function edgeTypeLabel(type){
  return type==='main'?'主源':type==='join'?'关联':'SQL加工';
}

function renderSameFieldBadge(fieldName){
  const group=getSameFieldGroup(fieldName);
  if(!group||group.count<=1)return'';
  return`<button type="button" class="same-badge" data-same-field="${escapeAttr(fieldName)}">\u540c\u540d ${group.count}</button>`;
}

function sameAdviceTags(occ,currentNodeId,currentField){
  const tags=[];
  const currentNode=NM[currentNodeId];
  const neighbor=new Set([...(EM_UP[currentNodeId]||[]).map(e=>e.source),...(EM_DN[currentNodeId]||[]).map(e=>e.target)]);
  if(occ.nodeId===currentNodeId)tags.push('当前字段');
  if(neighbor.has(occ.nodeId))tags.push('血缘相关');
  if(occ.mappingType==='direct')tags.push('直映');
  if(currentField&&String(occ.type||'').toLowerCase()===String(currentField.type||'').toLowerCase())tags.push('类型一致');
  if(SYS_FIELDS.has(normalizeFieldName(occ.fieldName)))tags.push('泛字段');
  return tags.length?tags:['可参考'];
}

function renderSameFieldCompare(fieldName,currentNodeId){
  const group=getSameFieldGroup(fieldName);
  if(!group)return'<div class="lineage-empty">暂无同名字段</div>';
  const currentField=getFieldInfo(currentNodeId,fieldName);
  const rows=group.occurrences.slice().sort((a,b)=>{
    if(a.nodeId===currentNodeId)return-1;
    if(b.nodeId===currentNodeId)return 1;
    return LAYERS.indexOf(a.layer)-LAYERS.indexOf(b.layer);
  }).slice(0,80);
  return`<table class="same-table"><thead><tr><th>建议</th><th>层级</th><th>表</th><th>类型</th><th>注释</th><th>映射</th><th>来源摘要</th></tr></thead><tbody>
    ${rows.map(occ=>`<tr data-node-id="${escapeAttr(occ.nodeId)}" data-field="${escapeAttr(occ.fieldName)}">
      <td>${sameAdviceTags(occ,currentNodeId,currentField).map(t=>`<span class="advice-tag">${escapeHtml(t)}</span>`).join('')}</td>
      <td><span class="layer-badge ${LC_CLASS[occ.layer]}">${occ.layer}</span></td>
      <td><span class="src-table">${escapeHtml(occ.table)}</span><div class="src-field">${escapeHtml(occ.fieldName)}</div></td>
      <td>${escapeHtml(occ.type||'')}</td>
      <td>${escapeHtml(occ.comment||'')}</td>
      <td>${escapeHtml(occ.mappingType||'')}</td>
      <td>${escapeHtml(occ.sourceSummary||'')}</td>
    </tr>`).join('')}
  </tbody></table>${group.count>80?'<div class="lineage-empty">仅展示前 80 条</div>':''}`;
}

function showSameFieldCompare(fieldName,currentNodeId){
  const drawerPanel=document.getElementById('drawerPanel');
  const drawerTitle=document.getElementById('drawerTitle');
  const drawerBody=document.getElementById('drawerBody');
  if(!drawerPanel||!drawerBody)return;

  const group=getSameFieldGroup(fieldName);
  drawerTitle.textContent=`同名字段对比：${fieldName}${group?`（${group.count}处）`:''}`;
  drawerBody.innerHTML=`<div class="same-field-body">${renderSameFieldCompare(fieldName,currentNodeId)}</div>`;

  drawerBody.querySelectorAll('tr[data-node-id]').forEach(row=>{
    row.onclick=()=>showTable(row.dataset.nodeId,row.dataset.field);
  });

  drawerPanel.classList.add('open');
}

function renderSqlHelper(tblName){
  return`<div class="sql-helper" data-table="${escapeAttr(tblName)}">
    <div class="sql-helper-head">
      <div><span class="sql-helper-title">SQL\u67e5\u8be2\u6a21\u677f</span><span class="sql-count" id="sqlSelectCount">\u5df2\u9009 0 \u4e2a\u5b57\u6bb5</span></div>
      <div class="sql-actions">
        <button type="button" class="sql-action" data-sql-action="copy-sql" disabled>\u590d\u5236SQL</button>
        <button type="button" class="sql-action" data-sql-action="copy-table">\u590d\u5236\u8868\u540d</button>
        <button type="button" class="sql-action" data-sql-action="select-visible">\u5168\u9009\u5f53\u524d\u7b5b\u9009</button>
        <button type="button" class="sql-action" data-sql-action="clear">\u6e05\u7a7a\u9009\u62e9</button>
      </div>
    </div>
    <pre class="sql-preview empty" id="sqlPreview">\u52fe\u9009\u5b57\u6bb5\u540e\u751f\u6210 SELECT \u67e5\u8be2 SQL</pre>
    <div class="sql-status" id="sqlCopyStatus"></div>
  </div>`;
}

function renderFieldRow(f,tblName){
  const tagHtml=f.mappingType==='direct'?'<span class="tag-direct">\u76f4\u63a5</span>':f.mappingType==='system'?'<span class="tag-system">\u7cfb\u7edf</span>':'<span class="tag-computed">\u8ba1\u7b97</span>';
  const body=[renderSourceHtml(f),renderCommentHtml(f),renderFormulaBox(f)].filter(Boolean).join('');
  const searchText=normalizeSearchText([f.name,f.type,f.mappingType,f.mappingDesc,f.comment,f.effectiveComment,f.apiDoc,sourceSummary(f),f.formula].filter(Boolean).join(' '));
  return`<tr class="field-row" data-field="${escapeAttr(f.name)}" data-map="${escapeAttr(f.mappingType)}" data-search="${escapeAttr(searchText)}">
    <td class="col-select"><input type="checkbox" class="field-select" data-field="${escapeAttr(f.name)}" aria-label="\u9009\u62e9\u5b57\u6bb5 ${escapeAttr(f.name)}"></td>
    <td class="col-name"><span class="field-name-wrap"><span>${escapeHtml(f.name)}</span>${renderSameFieldBadge(f.name)}</span></td>
    <td class="col-type">${escapeHtml(f.type||'')}</td>
    <td>${tagHtml}</td>
    <td>${body||'<span style="color:#64748b">\u6682\u65e0\u6765\u6e90\u8bf4\u660e</span>'}</td>
  </tr>`;
}

function renderSourceHtml(f){
  if(f.mappingType==='direct'&&f.sourceInfo){
    const si=f.sourceInfo;
    const tblLabel=si.layer?`${si.layer}.${si.table}`:(si.table||'');
    const fldLabel=si.fields&&si.fields.length?si.fields.join(', '):(f.name||'');
    return`<div class="source-info">&lt;- <span class="src-table">${escapeHtml(tblLabel)}</span>.<span class="src-field">${escapeHtml(fldLabel)}</span></div>`;
  }
  if(f.mappingType==='computed'&&f.sourceInfo){
    const si=f.sourceInfo;
    if(si.fields&&si.fields.length){
      const tblLabel=si.layer?`${si.layer}.${si.table||((si.tables&&si.tables.length)?si.tables.join(', '):'')}`:((si.tables&&si.tables.length)?si.tables.join(', '):'');
      return`<div class="source-info">\u6765\u6e90: <span class="src-table">${escapeHtml(tblLabel)}</span>.<span class="src-field">${escapeHtml(si.fields.join(', '))}</span></div>`;
    }
  }
  if(f.mappingType==='system')return`<div class="source-info" style="color:#fbbf24">${escapeHtml(f.mappingDesc||'\u7cfb\u7edf\u5b57\u6bb5')}</div>`;
  if(f.mappingType==='computed')return`<div class="source-info">\u6765\u6e90: \u52a0\u5de5\u4ee3\u7801\u63a8\u65ad</div>`;
  return'';
}

function renderCommentHtml(f){
  const parts=[];
  if(f.comment&&f.comment.trim())parts.push(`<div class="comment-info">\u6ce8\u91ca: ${escapeHtml(f.comment.trim())}</div>`);
  if(f.apiDoc&&f.apiDoc!==f.comment)parts.push(`<div class="api-info">\u9886\u661fAPI: ${escapeHtml(f.apiDoc)}</div>`);
  if(!parts.length&&f.effectiveComment)parts.push(`<div class="comment-info">\u8bf4\u660e: ${escapeHtml(f.effectiveComment)}</div>`);
  return parts.join('');
}

function renderFormulaBox(f){
  if(f.mappingType!=='computed'||!f.formula)return'';
  return`<div class="formula-box collapsed">
    <div class="formula-head"><span>\u8ba1\u7b97\u516c\u5f0f / \u52a0\u5de5\u7247\u6bb5</span><button type="button" class="formula-toggle">\u5c55\u5f00</button></div>
    <code class="formula-body">${escapeHtml(f.formula)}</code>
  </div>`;
}

function sourceSummary(f){
  if(f.mappingType==='system')return f.mappingDesc||'\u7cfb\u7edf\u5b57\u6bb5';
  const si=f.sourceInfo;
  if(!si)return f.mappingType==='computed'?'\u52a0\u5de5\u4ee3\u7801\u63a8\u65ad':'';
  const fields=si.fields&&si.fields.length?si.fields.join(', '):'';
  if(f.mappingType==='direct')return`<- ${[si.layer,si.table].filter(Boolean).join('.')}.${fields||f.name}`;
  const tables=si.table||((si.tables&&si.tables.length)?si.tables.join(', '):'');
  if(!tables&&!fields)return'\u52a0\u5de5\u4ee3\u7801\u63a8\u65ad';
  return`\u6765\u6e90: ${[si.layer,tables].filter(Boolean).join('.')}.${fields}`;
}

function setupTableProfileTools(panel,nodeId){
  const btn=panel.querySelector('[data-profile-action="favorite"]');
  if(!btn)return;
  const refresh=()=>{
    const fav=isFavoriteTable(nodeId);
    btn.classList.toggle('active',fav);
    btn.textContent=fav?'取消收藏':'收藏表';
  };
  btn.onclick=()=>{
    toggleFavoriteTable(nodeId);
    refresh();
    updateFavoritePanel();
  };
  refresh();
}

function setupFieldTools(panel,focusField,nodeId=currentTableId,tblName=''){
  const input=panel.querySelector('#fieldSearch');
  const rows=[...panel.querySelectorAll('.field-row')];
  const empty=panel.querySelector('#fieldEmpty');
  const selection=getTableSelection(nodeId);
  const preview=panel.querySelector('#sqlPreview');
  const countEl=panel.querySelector('#sqlSelectCount');
  const statusEl=panel.querySelector('#sqlCopyStatus');
  const copySqlBtn=panel.querySelector('[data-sql-action="copy-sql"]');
  let activeMap='all';
  const showSqlStatus=(msg,isErr=false)=>{
    if(!statusEl)return;
    statusEl.textContent=msg||'';
    statusEl.classList.toggle('err',!!isErr);
    clearTimeout(showSqlStatus.timer);
    if(msg)showSqlStatus.timer=setTimeout(()=>{statusEl.textContent='';statusEl.classList.remove('err')},2200);
  };
  const setRowSelected=(row,checked)=>{
    const field=row.dataset.field;
    const cb=row.querySelector('.field-select');
    if(cb)cb.checked=checked;
    row.classList.toggle('selected',checked);
    if(checked)selection.add(field);
    else selection.delete(field);
  };
  const selectedFields=()=>rows.filter(row=>selection.has(row.dataset.field)).map(row=>row.dataset.field);
  const updateSqlPanel=()=>{
    const fields=selectedFields();
    const sql=generateSelectSql(tblName,fields,NM[nodeId]);
    if(countEl)countEl.textContent=`\u5df2\u9009 ${fields.length} \u4e2a\u5b57\u6bb5`;
    if(preview){
      preview.textContent=sql||'\u52fe\u9009\u5b57\u6bb5\u540e\u751f\u6210 SELECT \u67e5\u8be2 SQL';
      preview.dataset.sql=sql;
      preview.classList.toggle('empty',!sql);
    }
    if(copySqlBtn)copySqlBtn.disabled=!sql;
  };
  rows.forEach(row=>setRowSelected(row,selection.has(row.dataset.field)));
  const apply=()=>{
    const q=normalizeSearchText(input?input.value:'');
    let visible=0,firstMatch=null;
    rows.forEach(row=>{
      const mapOk=activeMap==='all'||row.dataset.map===activeMap;
      const qOk=!q||(row.dataset.search||'').includes(q);
      const show=mapOk; // 映射类型筛选控制显示/隐藏
      row.classList.toggle('hide',!show);
      // 搜索词只高亮+定位，不隐藏其他字段
      row.classList.toggle('highlight-match',show&&qOk&&!!q);
      if(show&&qOk&&!!q&&!firstMatch)firstMatch=row;
      if(show)visible++;
    });
    if(empty)empty.classList.toggle('show',visible===0);
    if(firstMatch)firstMatch.scrollIntoView({behavior:'smooth',block:'center'});
  };
  rows.forEach(row=>{
    const cb=row.querySelector('.field-select');
    if(cb){
      cb.onchange=()=>{
        setRowSelected(row,cb.checked);
        updateSqlPanel();
      };
    }
    row.onclick=e=>{
      if(e.target.closest('input,button,a,.formula-toggle,.sql-helper,.same-badge'))return;
      showFieldLineage(nodeId,row.dataset.field);
    };
  });
  panel.querySelectorAll('.same-badge[data-same-field]').forEach(btn=>{
    btn.onclick=e=>{
      e.stopPropagation();
      showSameFieldCompare(btn.dataset.sameField,nodeId);
    };
  });
  panel.querySelectorAll('[data-sql-action]').forEach(btn=>{
    btn.onclick=async()=>{
      const action=btn.dataset.sqlAction;
      if(action==='select-visible'){
        let added=0;
        rows.forEach(row=>{
          if(row.classList.contains('hide'))return;
          if(!selection.has(row.dataset.field))added++;
          setRowSelected(row,true);
        });
        updateSqlPanel();
        showSqlStatus(added?`\u5df2\u9009\u62e9 ${added} \u4e2a\u5f53\u524d\u53ef\u89c1\u5b57\u6bb5`:'\u5f53\u524d\u7b5b\u9009\u4e0b\u6ca1\u6709\u65b0\u589e\u5b57\u6bb5');
      }else if(action==='clear'){
        selection.clear();
        rows.forEach(row=>setRowSelected(row,false));
        updateSqlPanel();
        showSqlStatus('\u5df2\u6e05\u7a7a\u5b57\u6bb5\u9009\u62e9');
      }else if(action==='copy-table'){
        try{
          await copyTextToClipboard(formatSqlTableName(tblName,NM[nodeId]));
          showSqlStatus('\u8868\u540d\u5df2\u590d\u5236');
        }catch(err){
          showSqlStatus('\u590d\u5236\u5931\u8d25\uff0c\u8bf7\u624b\u52a8\u590d\u5236',true);
        }
      }else if(action==='copy-sql'){
        const sql=preview&&preview.dataset.sql||'';
        if(!sql){showSqlStatus('\u8bf7\u5148\u9009\u62e9\u5b57\u6bb5',true);return}
        try{
          await copyTextToClipboard(sql);
          showSqlStatus('SQL\u5df2\u590d\u5236');
        }catch(err){
          showSqlStatus('\u590d\u5236\u5931\u8d25\uff0c\u8bf7\u624b\u52a8\u590d\u5236',true);
        }
      }
    };
  });
  panel.querySelectorAll('.field-filter').forEach(btn=>{
    btn.onclick=()=>{
      panel.querySelectorAll('.field-filter').forEach(b=>b.classList.remove('active'));
      btn.classList.add('active');
      activeMap=btn.dataset.map||'all';
      apply();
    };
  });
  panel.querySelectorAll('.formula-toggle').forEach(btn=>{
    btn.onclick=()=>{
      const box=btn.closest('.formula-box');
      const collapsed=box.classList.toggle('collapsed');
      btn.textContent=collapsed?'\u5c55\u5f00':'\u6536\u8d77';
    };
  });
  if(input)input.oninput=apply;
  updateSqlPanel();
  if(focusField&&input){
    input.value=focusField;
    apply();
    const row=rows.find(r=>r.dataset.field===focusField);
    if(row){
      row.classList.add('focused');
      row.scrollIntoView({behavior:'smooth',block:'center'});
      showFieldLineage(nodeId,focusField);
    }
  }else apply();
}
