"use strict";
const chapters = JSON.parse(document.getElementById("library").textContent);
const all = Object.values(chapters).sort((a,b) => a.id.localeCompare(b.id));
const byId = new Map(all.flatMap(c => c.points.map(p => [p.id,p])));
const chapterOf = new Map(all.flatMap(c => c.points.map(p => [p.id,c])));
const $ = id => document.getElementById(id);
const e = s => String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const key = "ai-product-knowledge.digested.v1";
let done = new Set(), active = "", term = "", state = "", checked = "", limit = 50, openCh = "", spy = null;
let messageTimer, firstAtlas = true;

/* 阅读顺序：按每章正文里出现的先后排，章与章首尾相接 */
const position = (c,p) => Number(String(c.body.anchors[p.id]).slice(1));
for (const c of all) {
  c.order = c.points.slice().sort((a,b) => position(c,a)-position(c,b));
  c.quizCount = (c.quiz.html.match(/<details class="qa"/g) || []).length;
}
const reading = all.flatMap(c => c.order);
const pointHref = p => { const c = chapterOf.get(p.id); return "#"+c.id+"/body/"+c.body.anchors[p.id]; };

function notice(s) {
  $("message").textContent = s;
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => $("message").textContent = "", 6000);
}
function decodeSet(raw) {
  if (!raw || raw.version !== 1 || !Array.isArray(raw.points) ||
      raw.points.some(x => typeof x !== "string" || !/^\d{2}(?:\.\d+)+$/.test(x))) {
    throw Error("勾选文件格式有误");
  }
  return new Set(raw.points);
}
try {
  const previous = localStorage.getItem(key);
  if (previous) done = decodeSet(JSON.parse(previous));
} catch { notice("未能读取原有勾选，可以从备份导入。"); }
function save() {
  try { localStorage.setItem(key, JSON.stringify({version:1,points:[...done]})); return true; }
  catch { notice("浏览器无法保存勾选，请在关闭前导出。"); return false; }
}
const digested = c => c.points.filter(p => done.has(p.id)).length;
const count = c => "已消化 " + digested(c) + "/" + c.points.length;
const nextUp = list => list.find(p => !done.has(p.id));
function box(p, text="已消化") {
  return '<label class="check"><input type="checkbox" data-point="'+e(p.id)+'" aria-label="'+e(p.id+" "+p.name+" 已消化")+'" '+(done.has(p.id)?"checked":"")+'>'+e(text)+'</label>';
}
function fits(id) {
  return (!state || byId.get(id)?.status === state) && (!checked || (byId.has(id) && done.has(id) === (checked === "yes")));
}

/* ---------- 首页：七章总图 ---------- */
function home() {
  const quizzes = all.reduce((n,c) => n+c.quizCount, 0);
  const stat = (n,t) => '<div class="stat"><b>'+n+'</b><span>'+t+'</span></div>';
  $("main").innerHTML = '<section class="hero"><div class="hero-text"><h1>AI 产品知识库</h1><div class="stats">'+stat(all.length,"章")+stat(byId.size,"知识点")+stat(quizzes,"面试题")+'</div></div><div class="overall" id="overall"></div></section>'+
    '<div class="filters" role="search"><input id="query" type="search" aria-label="全库搜索" placeholder="搜索知识点、正文和面试题" value="'+e(term)+'"><div class="chipbar" id="chipbar"></div></div><div id="results"></div>';
  $("query").addEventListener("input", event => { term = event.target.value; limit = 50; results(); });
  $("chipbar").addEventListener("click", ev => {
    const b = ev.target.closest(".chip");
    if (!b) return;
    checked = b.dataset.v;
    limit = 50; results();
  });
  firstAtlas = true;
  results();
}
/* 筛选：阅读进度做成可点的标签，数字随勾选实时变 */
function chips() {
  const ids = [...byId.keys()], n = ids.filter(x => done.has(x)).length;
  const chip = (f, v, t, k, cur) => '<button type="button" class="chip" data-f="'+f+'" data-v="'+v+'" aria-pressed="'+(cur===v)+'">'+t+(k==null?"":'<small>'+k+'</small>')+'</button>';
  $("chipbar").innerHTML = '<div class="chips" role="group" aria-label="按进度筛选"><span class="chips-label">进度</span>'+chip("progress","","全部",null,checked)+chip("progress","yes","已消化",n,checked)+chip("progress","no","未消化",ids.length-n,checked)+'</div>';
}
function overall() {
  const n = [...byId.keys()].filter(x => done.has(x)).length, next = nextUp(reading);
  $("overall").innerHTML = '<div class="overall-num"><span>学习进度</span><span><b>'+n+'</b> / '+byId.size+'</span></div><progress max="'+byId.size+'" value="'+n+'"></progress>'+
    (next ? '<a class="continue" href="'+pointHref(next)+'"><small>接着读</small><span><span class="num">'+e(next.id)+'</span> '+e(next.name)+'</span><i aria-hidden="true">→</i></a>' : '<span class="continue">全部已消化</span>');
}
function chapterCard(c) {
  const about = c.about || "包括 "+c.order.slice(0,3).map(p=>p.name).join("、")+" 等";
  const open = openCh === c.id, d = digested(c);
  return '<article class="ch-card'+(open?" open":"")+(d===c.points.length?" finished":"")+'">'+
    '<button class="ch-open" type="button" data-ch="'+c.id+'" aria-haspopup="dialog" title="查看本章全部知识点">'+
      '<span class="ch-top"><span class="ch-no">'+c.id+'</span><span class="ch-name">'+e(c.name)+'</span><span class="chev" aria-hidden="true"></span></span>'+
      aboutHtml(about)+
      '<span class="facts">'+c.points.length+' 个知识点</span>'+
      '<span class="prog"><progress max="'+c.points.length+'" value="'+d+'"></progress><span>'+count(c)+'</span></span>'+
    '</button>'+
    '<nav class="ch-links" aria-label="'+e(c.name)+'"><a href="#'+c.id+'/body">读正文</a><a href="#'+c.id+'/quiz">面试题 '+c.quizCount+'</a><a href="#'+c.id+'/map">知识地图</a></nav></article>';
}
function aboutHtml(text) {
  // 章节简介.md 的三行：定义／涵盖：／目标：，各占一行
  if (text.includes("\n")) return text.split("\n").map(line => {
    const m = /^(涵盖|目标)：(.*)$/.exec(line);
    if (!m) return '<span class="about-def">'+e(line)+'</span>';
    return '<span class="'+(m[1]==="目标"?"goal":"about")+'"><b>'+m[1]+'</b>'+e(m[2])+'</span>';
  }).join("");
  // 单句简介：“学完能……”单独起一行，只换排版不改字
  const i = text.indexOf("学完能");
  if (i <= 0) return '<span class="about">'+e(text)+'</span>';
  return '<span class="about">'+e(text.slice(0,i))+'</span><span class="goal">'+e(text.slice(i))+'</span>';
}
function pointRow(p) {
  return '<li class="point'+(done.has(p.id)?" is-done":"")+'"><span class="num">'+e(p.id)+'</span><div class="description"><a href="'+pointHref(p)+'">'+e(p.name)+'</a>'+
    (p.brief?'<p>'+e(p.brief)+'</p>':'')+'</div>'+box(p)+'</li>';
}
/* 章节知识点：从右侧滑出的面板，不挤动页面；右上角关闭、点面板外、按 Esc 都能收回 */
function drawerHtml(c) {
  const next = nextUp(c.order), d = digested(c);
  const def = (c.about || "").split(/\n/)[0];
  return '<div class="drawer-inner"><header class="drawer-head">'+
    '<div class="drawer-top"><span class="ch-no">'+c.id+'</span><h2 id="drawer-title">'+e(c.name)+'</h2><button class="drawer-close" type="button" autofocus title="关闭（Esc）">关闭<span aria-hidden="true">✕</span></button></div>'+
    (def?'<p class="drawer-def">'+e(def)+'</p>':'')+
    '<div class="drawer-prog"><progress max="'+c.points.length+'" value="'+d+'"></progress><span>'+count(c)+'</span></div>'+
    '<div class="drawer-actions">'+(next?'<a class="act primary" href="'+pointHref(next)+'">接着读 '+e(next.id)+' →</a>':'<span class="act done">本章已全部消化</span>')+
      '<a class="act" href="#'+c.id+'/body">读正文</a><a class="act" href="#'+c.id+'/quiz">面试题 '+c.quizCount+'</a><a class="act" href="#'+c.id+'/map">知识地图</a></div>'+
    '</header><p class="drawer-sub">按正文顺序 · '+c.points.length+' 个知识点</p><ol class="plist">'+c.order.map(pointRow).join("")+'</ol></div>';
}
function openDrawer(c) {
  const d = $("drawer");
  const keep = d.open ? d.querySelector(".drawer-inner")?.scrollTop : 0;
  d.innerHTML = drawerHtml(c);
  if (!d.open) { d.classList.remove("closing"); d.showModal(); }
  else d.querySelector(".drawer-inner").scrollTop = keep;
}
function closeDrawer(instant) {
  const d = $("drawer");
  if (!d.open || d.classList.contains("closing")) return;
  if (instant || matchMedia("(prefers-reduced-motion: reduce)").matches) { d.close(); return; }
  d.classList.add("closing");
  setTimeout(() => { d.close(); d.classList.remove("closing"); }, 200);
}
$("drawer").addEventListener("cancel", ev => { ev.preventDefault(); closeDrawer(); });
$("drawer").addEventListener("click", ev => {
  if (ev.target === $("drawer") || ev.target.closest(".drawer-close")) closeDrawer();
});
$("drawer").addEventListener("close", () => {
  if (!location.hash.startsWith("#home/")) return;
  const id = openCh;
  history.replaceState(null, "", "#home");
  openCh = "";
  document.querySelectorAll(".ch-card.open").forEach(x => x.classList.remove("open"));
  document.querySelector('.ch-open[data-ch="'+id+'"]')?.focus({preventScroll:true});
});
function atlas() {
  $("results").innerHTML = '<div class="grid'+(firstAtlas?" intro":"")+'" id="grid">'+all.map(chapterCard).join("")+'</div>';
  firstAtlas = false;
}
function shelf(c, points) {
  return '<section class="panel shelf"><header class="panel-head"><h2><a href="#'+c.id+'/body"><span class="num">'+c.id+'</span> '+e(c.name)+'</a><small>符合 '+points.length+' 个</small></h2></header><ol class="plist">'+points.map(pointRow).join("")+'</ol></section>';
}
function snippet(value, i, length) {
  const s = Math.max(0,i-30), end = Math.min(value.length,i+length+56);
  return (s?"…":"")+e(value.slice(s,i))+"<mark>"+e(value.slice(i,i+length))+"</mark>"+e(value.slice(i+length,end))+(end<value.length?"…":"");
}
function results() {
  if (!$("results")) return;
  overall();
  chips();
  const needle = term.trim().toLowerCase();
  if (!needle && !state && !checked) { atlas(); return; }
  if (!needle) {
    const groups = all.map(c => [c, c.order.filter(p => fits(p.id))]).filter(x => x[1].length);
    const n = groups.reduce((s,x) => s+x[1].length, 0);
    $("results").innerHTML = '<p class="result-note" role="status">'+(n?'筛出 '+n+' 个知识点':'没有符合筛选条件的知识点。')+'<button type="button" id="reset">清除筛选，回到总图</button></p>'+groups.map(([c,ps]) => shelf(c,ps)).join("");
    $("reset").onclick = () => { checked = ""; results(); };
    return;
  }
  let total = 0;
  const hits = [];
  function hit(c, tab, anchor, group, excerpt) {
    total++;
    if (total<=limit) hits.push('<li><small>'+e(c.id+" "+c.name+" · "+(tab==="quiz"?"面试题":"正文"))+'</small><br><a href="#'+c.id+'/'+tab+'/'+anchor+'">'+e(group || c.name)+'</a>'+(excerpt?'<p>'+excerpt+'</p>':'')+'</li>');
  }
  for (const c of all) {
    for (const p of c.points) {
      const value = [p.id,p.name,p.brief].join(" "), i = value.toLowerCase().indexOf(needle);
      if (fits(p.id) && i>=0) hit(c,"body",c.body.anchors[p.id],p.id+" "+p.name,snippet(value,i,needle.length));
    }
    for (const tab of ["body","quiz"]) {
      for (const [id,value,section,point,question] of c[tab].search) {
        if (!fits(point)) continue;
        const i = value.toLowerCase().indexOf(needle);
        if (i >= 0) hit(c,tab,id,question || section,question?"":snippet(value,i,needle.length));
      }
    }
  }
  $("results").innerHTML = '<p class="result-note" role="status">'+(total?'找到 '+total+' 处匹配':'没有匹配内容，试试更短的词或调整筛选。')+'</p><ol class="hits">'+hits.join("")+'</ol>'+(total>limit?'<button id="more">显示更多结果</button>':'');
  if ($("more")) $("more").onclick = () => {limit += 50; results();};
}

/* ---------- 章节页：目录、上一个下一个、放大看图 ---------- */
function tocTree(c, tab) {
  const groups = [];
  for (const [level,title,id] of c[tab].toc) {
    if (level < 2 || level > 3 || /^自测/.test(title)) continue;
    // 面试题页：二级标题当分组名，每个知识点的题组直接平铺
    if (tab === "quiz") groups.push({id, title, kids:[], label: level === 2});
    else if (level === 2 || !groups.length) groups.push({id, title, kids:[]});
    else groups.at(-1).kids.push({id, title});
  }
  const mark = t => { const m = /^(\d{2}(?:\.\d+)+)/.exec(t); return m && byId.has(m[1]) ? ' data-point="'+m[1]+'"'+(done.has(m[1])?' data-done':'') : ""; };
  return groups.map(g => '<div class="tg'+(g.label?" label":"")+'" data-a="'+g.id+'"><a class="t2" data-a="'+g.id+'"'+mark(g.title)+' href="#'+c.id+'/'+tab+'/'+g.id+'">'+e(g.title)+'</a>'+
    (g.kids.length?'<div class="kids">'+g.kids.map(k => '<a class="t3" data-a="'+k.id+'"'+mark(k.title)+' href="#'+c.id+'/'+tab+'/'+k.id+'">'+e(k.title)+'</a>').join("")+'</div>':'')+'</div>').join("");
}
function pointLink(p, dir, c) {
  const other = chapterOf.get(p.id) !== c;
  return '<a class="pn-'+dir+'" href="'+pointHref(p)+'"><small>'+(dir==="prev"?"‹ 上一个":"下一个 ›")+(other?"（"+(dir==="prev"?"回到":"进入")+" "+chapterOf.get(p.id).id+" 章）":"")+'</small><span><span class="num">'+e(p.id)+'</span> '+e(p.name)+'</span></a>';
}
function addPrevNext(c, doc) {
  for (const p of c.order) {
    const h = $(c.body.anchors[p.id]);
    if (!h) continue;
    let end = (h.closest(".point-head") || h).nextElementSibling;
    while (end && !(/^H[12]$/.test(end.tagName) || end.classList.contains("point-head"))) end = end.nextElementSibling;
    const i = reading.indexOf(p), prev = reading[i-1], next = reading[i+1];
    const nav = '<nav class="pn" aria-label="'+e(p.id)+' 读完去哪">'+(prev?pointLink(prev,"prev",c):'<span></span>')+
      '<div class="pn-mid">'+box(p,"读完了，标为已消化")+'</div>'+(next?pointLink(next,"next",c):'<span></span>')+'</nav>';
    if (end) end.insertAdjacentHTML("beforebegin", nav); else doc.insertAdjacentHTML("beforeend", nav);
  }
}
function addZoom(doc) {
  const wide = [...doc.querySelectorAll("pre, .tw")].filter(x => x.scrollWidth > x.clientWidth + 4);
  for (const x of wide) x.insertAdjacentHTML("beforebegin", '<button class="zoom-btn" type="button">'+(x.tagName==="PRE"?"⤢ 放大看全部":"⤢ 放大看全表")+'</button>');
}
function chapter(c,tab) {
  const tabs = [["body","正文"],["quiz","面试题"],["map","知识地图"]];
  let inside;
  if (tab==="map") {
    inside = '<iframe class="map" title="'+e(c.name)+'知识地图" src="'+e(c.mapfile)+'"></iframe>';
  } else {
    inside = '<div class="layout"><aside class="toc" id="toc"><button class="toc-toggle" id="toc-toggle" type="button" aria-expanded="false" aria-controls="toc-nav"><span>目录</span><b id="toc-current"></b></button>'+
      '<nav id="toc-nav" aria-label="本页目录">'+tocTree(c,tab)+'</nav></aside><article class="doc" id="doc">'+c[tab].html+'</article></div>';
  }
  $("main").innerHTML = '<div class="ch-head" id="ch-head"><a class="crumb" href="#home/'+c.id+'" title="回到总览">‹ 总览</a><h1><span class="num">'+c.id+'</span> '+e(c.name)+'</h1>'+
    '<nav class="tabs" aria-label="章节内容">'+tabs.map(([id,t])=>'<a href="#'+c.id+'/'+id+'" '+(tab===id?'aria-current="page"':'')+'>'+t+(id==="quiz"?' <small>'+c.quizCount+'</small>':'')+'</a>').join("")+'</nav>'+
    '<span class="count" id="chapter-count">'+count(c)+'</span><div class="read-progress" aria-hidden="true"><i id="read-bar"></i></div></div>'+inside+
    (tab==="map"?'':'<div class="float-tools" id="float-tools">'+(tab==="body"?'<button type="button" id="go-prev" title="上一个知识点（键盘 ←）">‹ 上一个</button>':'')+
      '<button type="button" id="go-top" title="回到本页顶部">↑ 顶部</button>'+(tab==="body"?'<button type="button" id="go-next" title="下一个知识点（键盘 →）">下一个 ›</button>':'')+'</div>');
  spy = null;
  setHeadHeight();
  if (tab==="map") return;
  const doc = $("doc");
  for (const p of c.points) {
    const h = $(c[tab].anchors[p.id]);
    if (!h) continue;
    // 知识点标题：编号做成标签，“已消化”放到标题行右侧（只改排版，不改字）
    h.innerHTML = h.innerHTML.replace(/^(\d{2}(?:\.\d+)+)(\s*)/, '<span class="pt-no">$1</span>$2');
    const head = document.createElement("div");
    head.className = "point-head";
    h.before(head);
    head.append(h);
    head.insertAdjacentHTML("beforeend", pill(p));
  }
  if (tab==="body") addPrevNext(c, doc);
  if (tab==="quiz") doc.insertAdjacentHTML("afterbegin", '<div class="quiz-tools"><span>本章 '+c.quizCount+' 道题，点题目看答案</span><button type="button" data-qa="open">全部展开</button><button type="button" data-qa="close">全部收起</button></div>');
  addZoom(doc);
  $("toc-nav").insertAdjacentHTML("afterbegin", '<input type="search" id="toc-filter" placeholder="'+(tab==="quiz"?"筛选题组":"筛选本章小节")+'" aria-label="筛选目录">');
  const links = [...$("toc-nav").querySelectorAll("a[data-a]")];
  spy = {marks: links.map(a => ({a, el:$(a.dataset.a), g:a.closest(".tg")})).filter(m => m.el), current:null, chapter:c, tab};
  $("toc-toggle").onclick = () => setTocOpen(!$("toc").classList.contains("open"));
  $("toc-nav").addEventListener("click", ev => { if (ev.target.closest("a")) setTocOpen(false); });
  $("toc-filter").addEventListener("input", ev => filterToc(ev.target.value));
  $("go-top").onclick = () => window.scrollTo({top:0, behavior:"smooth"});
  if ($("go-prev")) { $("go-prev").onclick = () => stepPoint(-1); $("go-next").onclick = () => stepPoint(1); }
}
function pill(p) {
  return '<label class="check pill"><input type="checkbox" data-point="'+e(p.id)+'" aria-label="'+e(p.id+" "+p.name+" 已消化")+'" '+(done.has(p.id)?"checked":"")+'><span class="off">标为已消化</span><span class="on">已消化</span></label>';
}
function filterToc(q) {
  const needle = q.trim().toLowerCase();
  for (const g of document.querySelectorAll("#toc-nav .tg")) {
    const own = g.querySelector(".t2").textContent.toLowerCase().includes(needle);
    let kidHit = false;
    for (const k of g.querySelectorAll(".t3")) {
      const hit = !needle || k.textContent.toLowerCase().includes(needle);
      k.hidden = !!needle && !hit && !own;
      kidHit ||= !!needle && hit;
    }
    g.hidden = !!needle && !own && !kidHit;
    g.classList.toggle("filtering", kidHit);
  }
}
function setHeadHeight() {
  const h = $("ch-head")?.offsetHeight || 0;
  document.documentElement.style.setProperty("--head-h", h + "px");
}
const headLine = () => ($("ch-head")?.offsetHeight || 0) + (innerWidth > 900 ? 90 : 110);
/* 当前读到的知识点：标题已滚过阅读线的最后一个 */
function currentPoint() {
  const c = spy?.chapter;
  if (!c) return -1;
  let cur = -1;
  c.order.forEach((p,i) => { const h = $(c.body.anchors[p.id]); if (h && h.getBoundingClientRect().top <= headLine()+4) cur = i; });
  return cur;
}
function stepPoint(dir) {
  const c = spy?.chapter;
  if (!c || spy.tab !== "body") return;
  const i = currentPoint();
  const target = dir > 0 ? (i < 0 ? c.order[0] : reading[reading.indexOf(c.order[i]) + 1]) : (i <= 0 ? reading[reading.indexOf(c.order[0]) - 1] : c.order[i-1]);
  if (target) location.hash = pointHref(target);
}
function setTocOpen(open) {
  $("toc")?.classList.toggle("open", open);
  $("toc-toggle")?.setAttribute("aria-expanded", open);
}
/* 窄屏目录是浮层：点目录以外的地方、按 Esc 都会收起 */
document.addEventListener("click", ev => {
  if ($("toc")?.classList.contains("open") && !ev.target.closest("#toc-toggle, #toc-nav")) setTocOpen(false);
});
addEventListener("keydown", ev => { if (ev.key === "Escape") setTocOpen(false); });
function updateProgress() {
  const bar = $("read-bar");
  if (bar) {
    const room = document.documentElement.scrollHeight - innerHeight;
    bar.style.width = (room > 0 ? Math.min(100, scrollY / room * 100) : 0).toFixed(1) + "%";
  }
  $("float-tools")?.classList.toggle("show", scrollY > 500);
}
function updateSpy() {
  updateProgress();
  if (!spy || !spy.marks.length) return;
  const line = headLine();
  let lo = 0, hi = spy.marks.length-1, cur = 0;
  while (lo <= hi) {
    const mid = (lo+hi) >> 1;
    if (spy.marks[mid].el.getBoundingClientRect().top <= line) { cur = mid; lo = mid+1; } else hi = mid-1;
  }
  const m = spy.marks[cur];
  if (spy.current === m) return;
  spy.current = m;
  document.querySelectorAll("#toc-nav .current, #toc-nav .here").forEach(x => x.classList.remove("current","here"));
  m.g.classList.add("current");
  m.a.classList.add("here");
  $("toc-current").textContent = m.g.querySelector(".t2").textContent;
  const nav = $("toc-nav"), nr = nav.getBoundingClientRect(), target = m.g.querySelector(".t2"), lr = target.getBoundingClientRect();
  if (nav.scrollHeight > nav.clientHeight && (lr.top < nr.top || lr.bottom > nr.bottom - 40)) nav.scrollTop += lr.top - nr.top - 24;
}
let spyFrame = 0;
addEventListener("scroll", () => { if (!spyFrame) spyFrame = requestAnimationFrame(() => { spyFrame = 0; updateSpy(); }); }, {passive:true});
addEventListener("resize", () => {
  setHeadHeight();
  if (spy) { spy.current = null; updateSpy(); }
});
/* 键盘：← → 上一个、下一个知识点（输入框里、按着修饰键、放大层打开时不触发） */
addEventListener("keydown", ev => {
  if (ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey || $("zoom").open) return;
  if (ev.target.closest?.("input, textarea, select, [contenteditable]")) return;
  if (ev.key === "ArrowRight") { stepPoint(1); }
  else if (ev.key === "ArrowLeft") { stepPoint(-1); }
});

function openZoom(button) {
  const source = button.nextElementSibling;
  if (!source) return;
  const copy = source.cloneNode(true);
  copy.removeAttribute("id");
  copy.querySelectorAll("[id]").forEach(x => x.removeAttribute("id"));
  $("zoom-body").replaceChildren(copy);
  $("zoom-title").textContent = source.tagName === "PRE" ? "放大看全部（仍太宽时可左右滚动）" : "放大看全表";
  $("zoom").showModal();
  if (source.tagName === "PRE") {
    copy.style.fontSize = "15px";
    const room = $("zoom-body").clientWidth - 8, width = copy.scrollWidth;
    if (width > room) copy.style.fontSize = Math.max(10, 15*room/width).toFixed(1) + "px";
  }
}
$("zoom-close").onclick = () => $("zoom").close();
$("zoom").addEventListener("click", ev => { if (ev.target === $("zoom")) $("zoom").close(); });

/* ---------- 路由 ---------- */
function route() {
  if ($("zoom").open) $("zoom").close();
  if ($("drawer").open && !location.hash.startsWith("#home/")) closeDrawer(true);
  setTocOpen(false);
  const [part="home",tab="",anchor=""] = location.hash.slice(1).split("/");
  if (part==="main") { $("main").focus(); return; }
  if (part==="source") {
    const file = decodeURIComponent(tab);
    active = "source"; spy = null;
    document.documentElement.style.setProperty("--head-h", "0px");
    $("main").innerHTML = '<a class="crumb" href="#home">‹ 总览</a><h1>引用原件</h1><p>'+e(file)+'</p><p>该文件在本页收录范围之外。</p><a href="'+e("../"+file.split("/").map(encodeURIComponent).join("/"))+'">打开本地原件</a>';
    window.scrollTo(0,0); return;
  }
  const c = Object.hasOwn(chapters,part)?chapters[part]:null;
  const view = tab || "body";
  if (!c || !["body","quiz","map"].includes(view)) {
    const wasHome = active === "home";
    openCh = Object.hasOwn(chapters,tab) ? tab : "";
    active = "home"; spy = null; document.title = "AI 产品知识库";
    document.documentElement.style.setProperty("--head-h", "0px");
    if (!wasHome) { home(); window.scrollTo(0,0); } else results();
    if (openCh) openDrawer(chapters[openCh]); else closeDrawer();
    return;
  }
  const next = c.id+"/"+view;
  if (active!==next) {chapter(c,view); active=next;}
  document.title = c.name+" · AI 产品知识库";
  document.querySelector(".located")?.classList.remove("located");
  const a = anchor && decodeURIComponent(anchor);
  const dest = a && ($(a) || $(c[view]?.anchors?.[a]) || $(c[view]?.toc?.find(t=>t[1]===a)?.[2]));
  if (dest) {
    for (let d = dest.closest("details"); d; d = d.parentElement?.closest("details")) d.open = true;
    const mark = dest.closest(".point-head") || dest;
    void mark.offsetWidth;   // 重新触发淡出高亮
    mark.classList.add("located"); mark.scrollIntoView({block:"start"});
  } else window.scrollTo(0,0);
  if (spy) { spy.current = null; updateSpy(); }
}
$("main").addEventListener("click", ev => {
  const opener = ev.target.closest(".ch-open");
  if (opener) { location.hash = "#home/"+opener.dataset.ch; return; }
  const zoom = ev.target.closest(".zoom-btn");
  if (zoom) openZoom(zoom);
  const qa = ev.target.closest("[data-qa]");
  if (qa) document.querySelectorAll("#doc details.qa").forEach(d => d.open = qa.dataset.qa === "open");
});
document.addEventListener("change", event => {
  const id = event.target.dataset?.point;
  if (!byId.has(id)) return;
  if (event.target.checked) done.add(id); else done.delete(id);
  save();
  document.querySelectorAll('input[data-point="'+id+'"]').forEach(x => x.checked = event.target.checked);
  if (active==="home") {
    results();
    const inDrawer = $("drawer").open;
    if (inDrawer && openCh) openDrawer(chapters[openCh]);
    (inDrawer ? $("drawer") : document).querySelector('input[data-point="'+id+'"]')?.focus({preventScroll:true});
  } else {
    if ($("chapter-count")) $("chapter-count").textContent = count(chapters[active.split("/")[0]]);
    document.querySelectorAll('#toc-nav a[data-point="'+id+'"]').forEach(x => x.toggleAttribute("data-done", done.has(id)));
  }
});
$("export").onclick = () => {
  const data = JSON.stringify({version:1,points:[...done].sort()},null,2);
  const url = URL.createObjectURL(new Blob([data],{type:"application/json"}));
  const link=document.createElement("a"); link.href=url; link.download="知识库-已消化.json";
  link.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
};
$("import").onclick = () => $("file").click();
$("file").onchange = async event => {
  const file=event.target.files[0]; if (!file) return;
  try {
    const imported=decodeSet(JSON.parse((await file.text()).replace(/^﻿/,"")));
    for (const id of imported) done.add(id);
    const saved=save(); active=""; route();
    if (saved) notice("已合并勾选，当前已消化 "+[...byId.keys()].filter(x=>done.has(x)).length+" 个知识点。");
  } catch {notice("导入失败，请选择本页导出的 JSON 勾选文件。");}
  event.target.value="";
};
addEventListener("storage",event=>{
  if (event.key!==key) return;
  try {done=event.newValue?decodeSet(JSON.parse(event.newValue)):new Set();active="";route();} catch {}
});
addEventListener("hashchange",route);
route();
