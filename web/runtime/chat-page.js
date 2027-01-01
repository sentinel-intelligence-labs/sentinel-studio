// The chat page people see for a deployed agent: "local" for agents published on this computer (served by Studio at
// /apps/<id>), "server" for server packages (chat.html, served at /). One page for both, so they look and work the same.
// The run streams as JSON lines: progress for the status line, act events for the step list (a step starting, what it
// does, how it ended), then the result. Chats are kept in this browser and listed in the sidebar. The page only allows
// inline scripts and styles, so everything is inlined: scripts holds the chart code, and icons are inline SVG.
const chatPageTemplate=String.raw`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>__TITLE__</title>
<style>
:root{--bg:#fff;--side:#f9f9f9;--ink:#1f2328;--soft:#5d6470;--faint:#8b919b;--line:#e6e8ec;--hover:#ececef;--panel:#f4f4f5;--user:#f1f2f4;--code:#f6f7f9;--field:#fff;--send:#1f2328;--sendInk:#fff;--off:#c9ccd2;--accent:#2f6bf0;--danger:#b4321f;--ok:#1f8a5b;--shadow:0 2px 12px rgba(20,30,50,.07)}
@media(prefers-color-scheme:dark){:root{--bg:#212121;--side:#171717;--ink:#ececec;--soft:#b4b4b4;--faint:#8e8e8e;--line:#3a3a3a;--hover:#2a2a2a;--panel:#2f2f2f;--user:#303030;--code:#1a1a1a;--field:#303030;--send:#ececec;--sendInk:#171717;--off:#4d4d4d;--accent:#7aa2ff;--danger:#ff8a7a;--ok:#4cc38a;--shadow:none}}
*{box-sizing:border-box}
[hidden]{display:none!important}
html,body{height:100%}
body{margin:0;color:var(--ink);background:var(--bg);font:16px/1.65 ui-sans-serif,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;display:flex;overflow:hidden}
button{font:inherit;color:inherit;cursor:pointer;background:none;border:0}
button:disabled{cursor:default;opacity:.45}
svg{width:18px;height:18px;flex:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.icon{display:inline-flex;align-items:center;justify-content:center;padding:8px;border-radius:10px;color:var(--soft);cursor:pointer}
.icon:hover{background:var(--hover);color:var(--ink)}
.mark{width:24px;height:24px;border-radius:7px;background:linear-gradient(135deg,#3b74f5,#7a5cf0);flex:none}
.pill{font-size:12px;color:var(--soft);border:1px solid var(--line);border-radius:999px;padding:0 8px;white-space:nowrap}
/* Sidebar */
#side{width:260px;flex:none;background:var(--side);display:flex;flex-direction:column;padding:8px;font-size:14px;border-right:1px solid var(--line)}
body.sideClosed #side{display:none}
.sideTop{display:flex;align-items:center;gap:8px;padding:4px 2px 10px 8px;min-height:48px}
.sideTop b{font-size:15px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.sideTop .icon{margin-left:auto}
.nav{display:flex;align-items:center;gap:10px;width:100%;padding:8px 10px;border-radius:10px;text-align:left}
.nav:hover:not(:disabled){background:var(--hover)}
#side h2{font-size:12.5px;font-weight:600;color:var(--faint);margin:18px 10px 6px}
#recentsBox{flex:1;overflow-y:auto;min-height:0}
#recents{list-style:none;margin:0;padding:0}
#recents li{display:flex;align-items:center;border-radius:10px}
#recents li:hover,#recents li.current{background:var(--hover)}
#recents .open{flex:1;min-width:0;text-align:left;padding:7px 10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#recents .drop{padding:6px;margin-right:4px;border-radius:8px;color:var(--faint);visibility:hidden;display:inline-flex}
#recents li:hover .drop,#recents li.current .drop{visibility:visible}
#recents .drop:hover{color:var(--danger)}
#recents .drop svg{width:16px;height:16px}
#noChats{color:var(--faint);margin:2px 10px}
.sideFoot{border-top:1px solid var(--line);padding:10px 8px 4px;color:var(--faint);font-size:12.5px;line-height:1.45}
.sideFoot p{margin:0 0 6px}
.sideFoot label{display:flex;gap:6px;align-items:flex-start;color:var(--soft);margin-bottom:6px}
.sideFoot a{color:var(--accent)}
#memoryBox{margin:0 0 8px;color:var(--soft)}#memoryBox summary{cursor:pointer;font-weight:600;padding:2px 0}
#facts{list-style:none;margin:6px 0;padding:0;display:grid;gap:4px}#facts li{display:flex;gap:4px;align-items:center}
#facts input{flex:1;min-width:0;font:inherit;color:var(--ink);background:var(--field);border:1px solid var(--line);border-radius:6px;padding:3px 6px}
#facts button,#forgetAll{font:inherit;color:var(--soft);background:none;border:0;cursor:pointer;padding:2px 4px;border-radius:6px}#facts button:hover,#forgetAll:hover{background:var(--hover);color:var(--ink)}
#shade{display:none}
/* Main column */
#main{flex:1;min-width:0;display:flex;flex-direction:column}
.top{display:flex;align-items:center;gap:6px;padding:8px 12px;min-height:52px}
#openSide,#newTop,#topName{display:none}
body.sideClosed #openSide,body.sideClosed #newTop{display:inline-flex}
body.sideClosed #topName{display:block}
#topName{font-weight:600;margin-left:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#scroll{flex:1;overflow-y:auto}
.thread{max-width:768px;margin:0 auto;padding:0 20px}
#log{padding:8px 20px 28px}
#empty{text-align:center;padding:0 0 26px}
#empty h1{font-size:28px;font-weight:600;letter-spacing:-.01em;margin:0}
#empty p{color:var(--soft);margin:6px 0 0}
/* A new chat puts the greeting and the message box in the middle of the page. */
#main.fresh #scroll{display:flex;flex-direction:column;justify-content:flex-end}
#main.fresh .dock{flex:1}
.dock>.thread{position:relative}
#latest{position:absolute;top:-46px;left:50%;transform:translateX(-50%);width:34px;height:34px;border-radius:50%;border:1px solid var(--line);background:var(--bg);color:var(--ink);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.12);z-index:2;padding:0}
#latest[hidden]{display:none}#latest svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
/* Suggested first messages, under the message box of a new chat. */
#starters{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin:14px 0 0}
#main:not(.fresh) #starters{display:none}
#starters button{border:1px solid var(--line);border-radius:18px;padding:7px 14px;font-size:14px;color:var(--soft);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#starters button:hover{background:var(--hover);color:var(--ink)}
.turn{margin:22px 0}
.turn.user{display:flex;flex-direction:column;align-items:flex-end}
.bubble{background:var(--user);border-radius:20px;padding:10px 16px;max-width:82%;white-space:pre-wrap;overflow-wrap:anywhere}
.files{font-size:13px;color:var(--soft);margin-top:4px}
.shot{display:block;margin:8px 0 4px}.clip{display:block;margin:8px 0 4px;max-width:min(100%,640px);border-radius:12px;border:1px solid var(--line);background:#000}.shot img{display:block;max-width:min(100%,512px);border-radius:12px;border:1px solid var(--line)}
.heard{font-size:13px;color:var(--soft);margin-top:4px;max-width:85%;text-align:right;white-space:pre-wrap}
#talk.rec{color:#c4434c}
#mic.rec{color:#c4434c;gap:4px;font-size:13px;font-variant-numeric:tabular-nums}
.md{overflow-wrap:anywhere}
.md>:first-child{margin-top:0}.md>:last-child{margin-bottom:0}
.md p{margin:0 0 14px}
.md h1,.md h2,.md h3,.md h4{line-height:1.3;margin:24px 0 10px;font-weight:650}
.md h1{font-size:24px}.md h2{font-size:20px}.md h3{font-size:17px}.md h4{font-size:16px}
.md ul,.md ol{margin:0 0 14px;padding-left:26px}.md li{margin:4px 0}
.md a{color:var(--accent);text-decoration:none}.md a:hover{text-decoration:underline}
.md code{font:13.5px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;background:var(--panel);border:1px solid var(--line);border-radius:6px;padding:1px 5px}
.md pre{background:var(--code);border:1px solid var(--line);border-radius:12px;padding:14px 16px;overflow-x:auto;margin:0 0 14px}
.md pre code{background:none;border:0;padding:0;white-space:pre}
.md blockquote{margin:0 0 14px;padding:2px 14px;border-left:3px solid var(--line);color:var(--soft)}
.md hr{border:0;border-top:1px solid var(--line);margin:20px 0}
.md table{overflow-wrap:break-word;border-collapse:collapse;margin:0 0 14px;font-size:14.5px;display:block;overflow-x:auto}
.md th,.md td{border:1px solid var(--line);padding:7px 11px;text-align:left;vertical-align:top}
.md th{background:var(--panel);font-weight:600}
.md .chart{margin:0 0 14px;background:#fff;border-radius:12px;padding:8px;color:#1f2328}
.md .chart svg{width:auto;height:auto;stroke:none;fill:initial;max-width:100%}
/* The steps of a run, above its answer */
.acts{margin:0 0 12px;font-size:14px;color:var(--soft)}
.acts>summary{list-style:none;display:inline-flex;align-items:center;gap:8px;cursor:pointer;padding:4px 10px 4px 6px;border-radius:9px;user-select:none}
.acts>summary::-webkit-details-marker,.act summary::-webkit-details-marker{display:none}
.acts>summary:hover{background:var(--hover);color:var(--ink)}
.acts .chev{transition:transform .15s;width:15px;height:15px}
.acts[open]>summary .chev{transform:rotate(90deg)}
.acts ol{list-style:none;margin:6px 0 0 14px;padding:0 0 0 14px;border-left:1px solid var(--line)}
.act{margin:2px 0}
.act summary{list-style:none;display:flex;align-items:center;gap:8px;padding:3px 6px;border-radius:8px;cursor:pointer}
.act summary:hover{background:var(--hover)}
.act b{font-weight:550;color:var(--ink)}
.act .meta{margin-left:auto;color:var(--faint);font-size:12.5px;font-variant-numeric:tabular-nums}
.act ul{margin:2px 0 6px 32px;padding:0;list-style:none;color:var(--soft);font-size:13.5px}
.act ul li{padding:1px 0;overflow-wrap:anywhere}
.act ul li.thinking{display:flex;align-items:center;gap:6px;color:var(--soft)}.act ul li.thinking svg{width:14px;height:14px}
.act ul li.code{padding:4px 0}
.act li.changes{padding:4px 0}.act li.changes small{color:var(--faint);font-size:12.5px}.act li.changes>div,.act li.changes summary{display:flex;gap:8px;align-items:center;padding:1px 0;cursor:pointer;list-style:none}.act li.changes summary::-webkit-details-marker{display:none}.act li.changes em{font-style:normal;color:var(--faint);font-size:12.5px;margin-left:auto;font-variant-numeric:tabular-nums}
.act li.changes pre{margin:2px 0 6px;padding:6px 8px;border:1px solid var(--line);border-radius:8px;background:var(--code);font:12px/1.45 ui-monospace,Consolas,monospace;overflow:auto;max-height:320px}.act li.changes pre .add{color:var(--ok)}.act li.changes pre .del{color:var(--danger)}
.act li.plan{padding:2px 0 6px}.act li.plan small{color:var(--faint);font-size:12.5px}
.act li.plan ol{margin:2px 0 0;padding:0;border:0}.act li.plan ol li{display:flex;align-items:center;gap:7px}.act li.plan svg{width:13px;height:13px;color:var(--faint)}
.act li.plan li.done{color:var(--faint);text-decoration:line-through}.act li.plan li.done svg{color:var(--ok)}.act li.plan li.now{color:var(--ink)}.act li.plan li.now svg{color:var(--ink)}
/* A run with one agent: its row would repeat the heading, so its activity sits directly under the heading. */
.acts.single .act>details>summary{display:none}
.acts.single .act ul{margin:2px 0 6px 0}
.io{border:1px solid var(--line);border-radius:8px;background:var(--code);margin:0 0 4px;overflow:hidden}
.io>summary{list-style:none;display:flex;align-items:center;gap:8px;padding:5px 8px 5px 9px;cursor:pointer;min-width:0}
.io>summary::-webkit-details-marker{display:none}
.io>summary:hover{background:var(--hover)}
.io .tag{font:11px ui-monospace,Consolas,monospace;color:var(--faint);flex:none}
.io .first{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:12.5px ui-monospace,SFMono-Regular,Consolas,monospace;color:var(--ink)}
.io .more{flex:none;font-size:11.5px;color:var(--faint)}
.io .chev{flex:none;width:13px;height:13px;color:var(--faint);transition:transform .15s}
.io[open] .chev{transform:rotate(90deg)}.io[open] .first,.io[open] .more{visibility:hidden}
.io.out .first{color:var(--soft)}.io.bad .first{color:var(--danger)}
.io pre{margin:0;padding:2px 10px 7px 9px;font:12.5px/1.45 ui-monospace,SFMono-Regular,Consolas,monospace;white-space:pre-wrap;word-break:break-word;max-height:240px;overflow:auto;color:var(--ink)}
.io.out pre{color:var(--soft)}.io.bad pre{color:var(--danger)}
.ask{display:flex;align-items:center;flex-wrap:wrap;gap:8px;border:1px solid var(--line);border-radius:8px;padding:8px 10px;margin:0 0 4px;background:var(--panel);font-size:13px;color:var(--ink)}
.ask span{flex:1;min-width:180px}.ask button{border:1px solid var(--line);background:var(--bg);color:var(--ink);border-radius:7px;padding:5px 12px;font:inherit;cursor:pointer}
.ask button.allow{background:var(--send);color:var(--sendInk);border-color:var(--send)}.ask button:disabled{opacity:.5;cursor:default}
.asked{font-size:12px;color:var(--faint);margin:0 0 4px}
.act ul li.question{padding:4px 0}.act li.question p{margin:0 0 6px;font-weight:550;color:var(--ink);white-space:pre-line}.act li.question p.detail{font-weight:400;color:var(--soft)}.act li.question .choices{display:flex;flex-wrap:wrap;gap:6px;width:100%}.act li.question .choices:empty{display:none}
.act li.question form{display:flex;gap:6px;width:100%}.act li.question input{flex:1;min-width:0;border:1px solid var(--line);border-radius:7px;padding:5px 9px;font:inherit;background:var(--bg);color:var(--ink)}
.act.failed b{color:var(--danger)}
.ok{color:var(--ok)}.bad{color:var(--danger)}
.spin{animation:spin 1s linear infinite;color:var(--accent)}
@keyframes spin{to{transform:rotate(360deg)}}
.shimmer{background:linear-gradient(90deg,var(--soft) 30%,var(--ink) 50%,var(--soft) 70%);background-size:200% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:shine 1.6s linear infinite}
@keyframes shine{to{background-position:-200% 0}}
.tools{display:flex;gap:2px;margin-top:8px}
.tools button{padding:6px;border-radius:8px;color:var(--faint);display:inline-flex}
.tools button:hover:not(:disabled){background:var(--hover);color:var(--ink)}
.tools button.chosen,.tools button.on{color:var(--accent)}
.review{border:1px solid var(--line);border-radius:14px;padding:12px 16px;background:var(--panel);font-size:15px}
.review b{display:block;margin-bottom:2px}
/* Message box */
.dock{display:flex;flex-direction:column;padding:0 0 10px}
.dock .thread{width:100%}
#access{border:1px solid var(--line);border-radius:14px;padding:10px 14px;margin:0 0 10px;font-size:14px;color:var(--soft)}
#access input{width:100%;margin-top:6px;font:inherit;color:inherit;background:var(--field);border:1px solid var(--line);border-radius:10px;padding:8px 11px}
#access a{color:var(--accent)}
#status{font-size:14px;color:var(--danger);margin:0 4px 8px}
#status:empty{display:none}#status.note{color:var(--soft)}
#composer{border:1px solid var(--line);border-radius:28px;padding:8px;box-shadow:var(--shadow);background:var(--field)}
#composer:focus-within{border-color:var(--faint)}
.row{display:flex;align-items:flex-end;gap:4px}
#entry{flex:1;border:0;outline:0;resize:none;font:inherit;line-height:1.5;max-height:40vh;padding:7px 4px;background:none;color:inherit;min-width:0}
#entry::placeholder{color:var(--faint)}
#send{width:36px;height:36px;border-radius:50%;background:var(--send);color:var(--sendInk);display:inline-flex;align-items:center;justify-content:center;flex:none}
#send.wide{width:auto;border-radius:18px;padding:0 16px;font-size:14px;font-weight:600}
#send:disabled{background:var(--off);opacity:1}
#decline{padding:7px 12px;border-radius:18px;color:var(--soft);font-size:14px}
#decline:hover{background:var(--hover);color:var(--ink)}
#chips{display:flex;flex-wrap:wrap;gap:6px;padding:2px 4px 6px}
#chips:empty{display:none}
#tune.on svg{color:var(--accent)}
#tuneDialog{border:1px solid var(--line);border-radius:16px;background:var(--bg);color:var(--ink);padding:14px 18px 16px;width:min(440px,calc(100vw - 32px));box-shadow:0 12px 40px rgba(0,0,0,.2)}
#tuneDialog::backdrop{background:rgba(0,0,0,.35)}
.tuneHead{display:flex;align-items:center;justify-content:space-between;margin:0 0 2px;font-size:16px}.tuneHead .icon{padding:4px}
#tunePanel{font-size:14px;max-height:65vh;overflow-y:auto}
.tuneGroup{margin:8px 0 2px;font-size:12.5px;font-weight:600;color:var(--faint)}
.tuneRow{display:flex;align-items:center;gap:8px;padding:3px 0;color:var(--ink)}.tuneRow label{display:flex;align-items:center;gap:8px;flex:1;min-width:0;cursor:pointer}
.tuneRow small{color:var(--faint);font-size:12.5px}.tuneRow button{display:inline-flex;color:var(--soft);padding:3px;border-radius:6px}.tuneRow button:hover{background:var(--hover);color:var(--ink)}
#tunePanel input[type=text],#tunePanel textarea{width:100%;box-sizing:border-box;font:inherit;font-size:14px;color:var(--ink);background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:6px 9px;margin:4px 0}
#tunePanel textarea{resize:vertical;min-height:90px}
.tuneActions{display:flex;align-items:center;gap:8px;margin-top:6px}.tuneActions .link{color:var(--accent);cursor:pointer;font-size:13.5px}.tuneActions .add{margin-left:auto;border:1px solid var(--line);border-radius:14px;padding:3px 12px}.tuneActions .add:hover{background:var(--hover)}
#addSkill{color:var(--accent);padding:4px 0;font-size:13.5px}
.tuneNote{margin:8px 0 0;font-size:12.5px;color:var(--faint)}.tuneAuto{padding:3px 0;color:var(--soft)}
.sources{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 0}
.sources a{display:inline-flex;align-items:center;gap:6px;max-width:220px;border:1px solid var(--line);border-radius:14px;padding:3px 10px 3px 4px;font-size:12.5px;color:var(--soft);text-decoration:none;background:var(--bg)}
.sources a:hover{background:var(--hover);color:var(--ink)}
.sources a span:last-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sources .n{display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:18px;border-radius:9px;background:var(--panel);font-size:11px;font-weight:600;color:var(--soft)}
.chip{display:inline-flex;align-items:center;gap:6px;background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:4px 6px 4px 10px;font-size:13px;max-width:260px}
.chip img{width:28px;height:28px;object-fit:cover;border-radius:6px;margin-left:-6px;flex:none}
.chip .name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.chip button{display:inline-flex;padding:2px;border-radius:6px;color:var(--faint)}
.fine{text-align:center;font-size:12px;color:var(--faint);margin:auto 0 0;padding-top:10px}
.fine .built{color:var(--faint);text-decoration:none}.fine .built:hover{color:var(--soft);text-decoration:underline}
.logo{width:24px;height:24px;border-radius:7px;object-fit:contain;flex:none}
.logoBig{display:block;width:56px;height:56px;margin:0 auto 14px;border-radius:14px;object-fit:contain}
@media(max-width:760px){
 #side{position:fixed;z-index:5;top:0;bottom:0;left:0;transform:translateX(-100%);transition:transform .2s;display:flex!important}
 body.sideOpen #side{transform:none;box-shadow:0 0 24px rgba(0,0,0,.2)}
 body.sideOpen #shade{display:block;position:fixed;inset:0;z-index:4;background:rgba(0,0,0,.35)}
 #openSide,#newTop{display:inline-flex}
 #topName{display:block}
 .thread{padding:0 12px}#log{padding:8px 12px 20px}#empty h1{font-size:23px}.bubble{max-width:90%}
}
</style></head>
<body data-mode="__MODE__" data-speak="__SPEAK__" data-lang="__UILANG__">
<aside id="side" aria-label="Chats">
 <div class="sideTop">__MARK__<b id="name" translate="no">__NAME__</b><span id="version" class="pill" hidden></span>
 <button id="collapse" class="icon" title="Close sidebar"><svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/></svg></button></div>
 <button id="reset" class="nav"><svg viewBox="0 0 24 24"><path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.4 2.6a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4z"/></svg>New chat</button>
 <button id="tune" class="nav" aria-haspopup="dialog" data-choices="__CHOICES__"__TUNE_HIDDEN__><svg viewBox="0 0 24 24"><path d="M10 5H3"/><path d="M12 19H3"/><path d="M14 3v4"/><path d="M16 17v4"/><path d="M21 12h-9"/><path d="M21 19h-5"/><path d="M21 5h-7"/><path d="M8 10v4"/><path d="M8 12H3"/></svg>Tools and skills</button>
 <div id="recentsBox"><h2>Recents</h2><ul id="recents"></ul><p id="noChats">No chats yet</p></div>
 <div class="sideFoot"><details id="memoryBox" hidden><summary>What the agent remembers</summary><ul id="facts"></ul><button id="forgetAll" type="button">Forget everything</button></details><label id="teamOption" hidden><input type="checkbox" id="remember"> Remember team findings on this computer</label><p id="account" hidden></p><p>Chats are saved in this browser only.</p></div>
</aside>
<div id="shade"></div>
<div id="main" class="fresh">
<header class="top"><button id="openSide" class="icon" title="Open sidebar"><svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/></svg></button>
<button id="newTop" class="icon" title="New chat"><svg viewBox="0 0 24 24"><path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.4 2.6a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4z"/></svg></button><b id="topName" translate="no">__NAME__</b></header>
<main id="scroll"><div id="log" class="thread" aria-live="polite"><div id="empty">__LOGOBIG__<h1 id="greeting"__CUSTOM__>__GREETING__</h1><p id="intro" translate="no"__INTRO_HIDDEN__>__INTRO__</p></div></div></main>
<div class="dock"><div class="thread">
<button id="latest" type="button" title="Go to the latest message" aria-label="Go to the latest message" hidden><svg viewBox="0 0 24 24"><path d="M12 5v14M6 13l6 6 6-6"/></svg></button>
<div id="access" hidden></div>
<div id="status" role="status"></div>
<form id="composer"><div id="chips"></div>
<div class="row"><label class="icon" title="Attach images or PDF files"><svg viewBox="0 0 24 24"><path d="m16 6-8.4 8.6a2 2 0 0 0 2.8 2.8l8.4-8.6a4 4 0 1 0-5.6-5.6l-8.4 8.5a6 6 0 1 0 8.5 8.5L22 12"/></svg><input type="file" id="files" accept="image/png,image/jpeg,image/webp,image/gif,application/pdf" data-accepts="__ACCEPTS__" multiple hidden></label>
<textarea id="entry" rows="1" maxlength="20000" placeholder="Message" aria-label="Message"></textarea>
<button type="button" id="decline" hidden>Decline</button>
<button type="button" id="mic" class="icon" title="Record a voice message" aria-label="Record a voice message" hidden><svg viewBox="0 0 24 24"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><path d="M12 19v3"/></svg></button>
<button type="button" id="talk" class="icon" title="Talk with the agent" aria-label="Talk with the agent" hidden><svg viewBox="0 0 24 24"><path d="M3 11h2v2H3z"/><path d="M7 8h2v8H7z"/><path d="M11 5h2v14h-2z"/><path d="M15 8h2v8h-2z"/><path d="M19 11h2v2h-2z"/></svg></button>
<button id="send" aria-label="Send" disabled><svg viewBox="0 0 24 24"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg></button></div></form>
<div id="starters" translate="no" data-list="__STARTERS__">__STARTER_BUTTONS__</div>
</div><p class="fine"><span id="notice">AI answers can be wrong. Check important information.</span> · <a class="built" href="https://github.com/sentinel-intelligence-labs/sentinel-studio" target="_blank" rel="noopener">Built with Sentinel Studio</a></p></div>
</div>
<dialog id="tuneDialog" aria-labelledby="tuneTitle"><div class="tuneHead"><b id="tuneTitle">Tools and skills</b><button type="button" class="icon" id="tuneClose" title="Close" aria-label="Close"><svg viewBox="0 0 24 24"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button></div><div id="tunePanel"></div></dialog>
<script>
/*SCRIPTS*/
// The page's own words in the designer's language, or the reader's when it is set to follow the browser.
var uiText=(function(){
 if(typeof chatPageText==='undefined'||typeof translatePage!=='function')return null
 var code=pickLanguage(document.body.dataset.lang||'',null,['en'].concat(Object.keys(chatPageText)))
 document.documentElement.lang=code
 return chatPageText[code]?translatePage(chatPageText[code],document.documentElement):null
})()
var MODE=document.body.dataset.mode,by=function(id){return document.getElementById(id)}
var entry=by('entry'),send=by('send'),decline=by('decline'),statusLine=by('status'),log=by('log'),scroller=by('scroll'),remember=by('remember'),main=by('main')
var ICON={
 up:'<svg viewBox="0 0 24 24"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>',
 chev:'<svg class="chev" viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg>',
 check:'<svg class="ok" viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg>',
 x:'<svg class="bad" viewBox="0 0 24 24"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>',
 spin:'<svg class="spin" viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-6.2-8.6"/></svg>',
 copy:'<svg viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
 thumbUp:'<svg viewBox="0 0 24 24"><path d="M7 10v12"/><path d="M15 5.9 14 10h5.8a2 2 0 0 1 2 2.3l-1.4 8A2 2 0 0 1 18.4 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.8a2 2 0 0 0 1.8-1.1L12 2a3.1 3.1 0 0 1 3 3.9z"/></svg>',
 thumbDown:'<svg viewBox="0 0 24 24"><path d="M17 14V2"/><path d="M9 18.1 10 14H4.2a2 2 0 0 1-2-2.3l1.4-8A2 2 0 0 1 5.6 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.8a2 2 0 0 0-1.8 1.1L12 22a3.1 3.1 0 0 1-3-3.9z"/></svg>',
 close:'<svg viewBox="0 0 24 24"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>',
 mic:'<svg viewBox="0 0 24 24"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><path d="M12 19v3"/></svg>',
 stop:'<svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
 speaker:'<svg viewBox="0 0 24 24"><path d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6a1.4 1.4 0 0 1-1 .4H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5z"/><path d="M16 9a5 5 0 0 1 0 6"/><path d="M19.4 18.4a9 9 0 0 0 0-12.8"/></svg>',
 trash:'<svg viewBox="0 0 24 24"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>'
}
var chatAllowed={},info={},session,review,busy=false,attachments=[],token='',current=null,steerRun=null
var filePrefix=MODE==='local'?'/agent-files/':'/files/'
function esc(s){return String(s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}

// ---- Markdown: headings, lists, tables, quotes, code, links, bold and italics. Text is escaped first; links only
// go to http(s) addresses or this agent's shared files.
function inline(text){
 var keep=[]
 var hold=function(html){keep.push(html);return '\u0000'+(keep.length-1)+'\u0000'}
 var out=String(text).replace(/\x60([^\x60\n]+)\x60/g,function(m,c){return hold('<code>'+esc(c)+'</code>')})
 out=out.replace(/\[([^\]\n]+)\]\(((?:https?:\/\/|\/(?:agent-files|files)\/)[^\s)]+)\)/g,function(m,t,u){return hold(link(u,inlinePlain(t)))})
 out=out.replace(/(^|[\s(])(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]'])/g,function(m,pre,u){return pre+hold(link(u,esc(u)))})
 out=esc(out)
 out=out.replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>').replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g,'$1<em>$2</em>').replace(/(^|[^_\w])_([^_\n]+)_(?!\w)/g,'$1<em>$2</em>')
 return out.replace(/\u0000(\d+)\u0000/g,function(m,i){return keep[+i]})
}
function inlinePlain(t){return esc(t).replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>')}
function link(u,label){
 var file=u.indexOf(filePrefix)===0
 // Images the agent created or shared show in the answer, above their download link.
 if(file&&/\.(png|jpe?g|webp|gif)$/i.test(u))return '<a class="shot" href="'+esc(u)+'" target="_blank" rel="noopener"><img src="'+esc(u)+'" alt="" loading="lazy"></a><a href="'+esc(u)+'" download>'+label+'</a>'
 if(file&&/\.mp4$/i.test(u))return '<video class="clip" src="'+esc(u)+'" controls playsinline preload="metadata"></video><a href="'+esc(u)+'" download>'+label+'</a>'
 return '<a href="'+esc(u)+'"'+(file?' download':' target="_blank" rel="noopener noreferrer"')+'>'+label+'</a>'
}
function markdown(text){
 // Files an agent shared arrive as "Download · name → /files/..." lines.
 text=String(text).replace(/^Download · (.+) → (\/(?:agent-files|files)\/[a-f0-9]{32}\/\S+)$/gm,'[Download · $1]($2)')
 var lines=text.replace(/\r/g,'').split('\n'),html=[],i=0
 var isTable=function(k){return /^\s*\|.*\|\s*$/.test(lines[k]||'')&&/^\s*\|?\s*:?-{2,}/.test(lines[k+1]||'')}
 var cells=function(l){return l.trim().replace(/^\||\|$/g,'').split('|').map(function(c){return c.trim()})}
 while(i<lines.length){
  var l=lines[i]
  if(/^\s*\x60\x60\x60/.test(l)){var code=[];i++;while(i<lines.length&&!/^\s*\x60\x60\x60/.test(lines[i]))code.push(lines[i++]);i++;html.push('<pre><code>'+esc(code.join('\n'))+'</code></pre>');continue}
  var h=l.match(/^(#{1,6})\s+(.*)$/)
  if(h){var level=Math.min(4,h[1].length);html.push('<h'+level+'>'+inline(h[2])+'</h'+level+'>');i++;continue}
  if(/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)){html.push('<hr>');i++;continue}
  if(isTable(i)){
   var head=cells(l),rows=[];i+=2
   while(i<lines.length&&/^\s*\|.*\|\s*$/.test(lines[i]))rows.push(cells(lines[i++]))
   html.push('<table><thead><tr>'+head.map(function(c){return '<th>'+inline(c)+'</th>'}).join('')+'</tr></thead><tbody>'+rows.map(function(r){return '<tr>'+r.map(function(c){return '<td>'+inline(c)+'</td>'}).join('')+'</tr>'}).join('')+'</tbody></table>')
   continue
  }
  if(/^\s*>/.test(l)){var q=[];while(i<lines.length&&/^\s*>/.test(lines[i]))q.push(lines[i++].replace(/^\s*>\s?/,''));html.push('<blockquote>'+markdown(q.join('\n'))+'</blockquote>');continue}
  var list=l.match(/^\s*([-*+]|\d+[.)])\s+/)
  if(list){
   var ordered=/\d/.test(list[1]),items=[]
   while(i<lines.length){
    var m=lines[i].match(/^\s*([-*+]|\d+[.)])\s+(.*)$/)
    if(m&&/\d/.test(m[1])===ordered){items.push(m[2]);i++}
    else if(lines[i].trim()&&/^\s{2,}/.test(lines[i])&&items.length){items[items.length-1]+='\n'+lines[i].trim();i++}
    else break
   }
   html.push((ordered?'<ol>':'<ul>')+items.map(function(t){return '<li>'+inline(t).replace(/\n/g,'<br>')+'</li>'}).join('')+(ordered?'</ol>':'</ul>'))
   continue
  }
  if(!l.trim()){i++;continue}
  var para=[]
  while(i<lines.length&&lines[i].trim()&&!/^(#{1,6}\s|\s*\x60\x60\x60|\s*>|\s*([-*+]|\d+[.)])\s)/.test(lines[i])&&!isTable(i))para.push(lines[i++])
  html.push('<p>'+para.map(inline).join('<br>')+'</p>')
 }
 return html.join('')
}
// A step's or tool's name: one that kept Studio's own, such as "Table", in the reader's language; any other as it is.
function named(name){return uiText&&uiText.translate.entry(String(name))||String(name)}
// The message box names the agent. Its name keeps its words, whatever is in it.
function addressed(name){entry.placeholder=(uiText&&uiText.translate.entry('Message {}')||'Message {}').replace(/\{\d*\}/,function(){return name})}
// What Studio wrote itself in it, such as "No matching row.", is translated; any other words stay.
function answerWords(text){return uiText?uiText.translate.answer(text):text}
// An answer with charts shows each chart as SVG between its text parts.
function answerHtml(text){
 text=answerWords(text)
 var parts=typeof answerParts==='function'?answerParts(text):[{text:text}]
 return parts.map(function(p){return p.chart?'<div class="chart">'+chartSvg(p.chart,uiText&&uiText.translate)+'</div>':markdown(p.text)}).join('')
}

// ---- Conversation
// The page stays on the newest message until the reader scrolls up, and again once they scroll back down.
var stuck=true
function nearBottom(){return scroller.scrollHeight-scroller.scrollTop-scroller.clientHeight<40}
function follow(force){if(force)stuck=true;if(stuck)scroller.scrollTop=scroller.scrollHeight;by('latest').hidden=stuck}
scroller.addEventListener('scroll',function(){stuck=nearBottom();by('latest').hidden=stuck},{passive:true})
scroller.addEventListener('wheel',function(e){if(e.deltaY<0&&scroller.scrollHeight>scroller.clientHeight)stuck=false},{passive:true})
scroller.addEventListener('touchmove',function(){stuck=nearBottom()},{passive:true})
// Steps that grow, folds that open and images that load keep the page on the newest line too.
if(window.ResizeObserver)new ResizeObserver(function(){follow()}).observe(log)
by('latest').onclick=function(){follow(true)}
function started(){by('empty').hidden=true;main.classList.remove('fresh')}
// Suggested first messages from the agent's examples: a click sends one, or puts it in the box until the chat can start.
// A server package has them in the page; an agent on this computer sends them with its details, after the share code.
function showStarters(list){
 by('starters').replaceChildren()
 ;(list||[]).forEach(function(text){
  var b=document.createElement('button');b.type='button';b.textContent=text;b.title=text
  b.onclick=function(){entry.value=text;fit();setSend();if(!send.disabled)submit(true);else entry.focus()}
  by('starters').append(b)
 })
}
try{showStarters(JSON.parse(by('starters').dataset.list||'[]'))}catch(e){}
function addUser(text,files,heard){
 started()
 var t=document.createElement('div');t.className='turn user'
 var b=document.createElement('div');b.className='bubble';b.textContent=text||'Voice message';if(text)b.translate=false;t.append(b)
 if(files&&files.length){var f=document.createElement('div');f.className='files';f.textContent='Attached: '+files.join(', ');t.append(f)}
 if(heard)showHeard(heard,t)
 log.append(t);follow(true)
}
// What the agent heard in each voice message or audio file, under the message.
function showHeard(list,t){
 t=t||[].slice.call(log.querySelectorAll('.turn.user')).pop()
 if(!t||!Array.isArray(list))return
 list.forEach(function(h){var p=document.createElement('div');p.className='heard';p.textContent='Heard: “'+String(h.text||'').slice(0,2000)+'”';t.append(p)})
 follow(true)
}
// The assistant's turn: its steps as they happen, then the answer. record keeps what the sidebar's saved chat needs.
function botTurn(){
 started()
 var t=document.createElement('div');t.className='turn bot'
 var acts=document.createElement('details');acts.className='acts'
 acts.innerHTML='<summary>'+ICON.spin+'<span class="label shimmer">Thinking…</span>'+ICON.chev+'</summary><ol></ol>'
 t.append(acts);log.append(t);follow(true)
 var steps={},order=[],begun=Date.now(),record={role:'bot',steps:[]}
 function label(text,cls){var s=acts.querySelector('.label');s.textContent=text;s.className='label'+(cls?' '+cls:'')}
 function head(icon){acts.querySelector('summary').firstElementChild.outerHTML=icon}
 function unthink(step){var li=step.li.querySelector('li.thinking');if(li)li.remove()}
 // The step's list. One that ended empty lost it, and gets it back when a late line arrives.
 function rows(step){
  var list=step.li.querySelector('ul')
  if(!list){list=document.createElement('ul');step.li.querySelector('details').append(list)}
  return list
 }
 function stepEnd(step,status,ms){
  unthink(step)
  // A lone step has no row of its own to open it again, so it stays open; the heading folds the run.
  if(order.length>1)step.li.querySelector('details').open=false
  step.li.classList.remove('running');if(status!=='Done')step.li.classList.add('failed')
  step.li.querySelector('summary').firstElementChild.outerHTML=status==='Done'?ICON.check:ICON.x
  step.saved.status=status;step.saved.ms=ms===undefined?Date.now()-step.start:ms
  step.li.querySelector('.meta').textContent=seconds(step.saved.ms)
  var list=step.li.querySelector('ul');if(list&&!list.children.length)list.remove()
 }
 return {el:t,record:record,
  start:function(e){
   var li=document.createElement('li');li.className='act running'
   // A running step stays open, so what it does shows as it happens; it folds when it ends.
   li.innerHTML='<details open><summary>'+ICON.spin+'<b></b><span class="meta"></span></summary><ul></ul></details>'
   li.querySelector('b').textContent=named(e.name);li.querySelector('b').translate=false
   acts.querySelector('ol').append(li)
   var saved={name:String(e.name),lines:[]};record.steps.push(saved)
   var step={li:li,start:Date.now(),saved:saved};steps[e.id]=step;order.push(step)
   acts.classList.toggle('single',order.length===1)
   if(order.length===2&&!order[0].li.classList.contains('running'))order[0].li.querySelector('details').open=false
   if(order.length>1)label(named(e.name)+'…','shimmer');follow()
  },
  // The model writing: one line in its step that counts the tokens, gone when the step does something.
  think:function(e){
   var step=steps[e.id];if(!step)return
   var text='Thinking'+(e.tokens?' ('+tokensShort(e.tokens)+(e.tokens===1?' token)':' tokens)'):'…')
   // With one agent the heading says it; with several, the step's own line does.
   if(order.length===1){label(text,'shimmer');follow();return}
   var li=step.li.querySelector('li.thinking')
   if(!li){li=document.createElement('li');li.className='thinking';rows(step).append(li)}
   li.innerHTML=ICON.spin+'<span></span>';li.lastChild.textContent=text
   // The open list already shows the count in the step; the summary repeats it only when the list is folded.
   label(acts.open?named(step.saved.name)+'…':text,'shimmer');follow()
  },
  // Code the agent runs: what went in, then what came out.
  code:function(e){
   var step=steps[e.id];if(!step)return
   unthink(step)
   var saved={lang:String(e.lang),text:String(e.text)};if(step.saved.lines.length<60)step.saved.lines.push(saved)
   rows(step).append(codeItem(saved))
   label('Running '+e.lang+' code','shimmer');follow()
  },
  // A command the agent wants to run on the computer it runs on waits here for Allow or Deny.
  ask:function(e){
   var step=steps[e.id];if(!step)return
   // The agent's question: answers to choose from and a box for one's own.
   if(e.shell==='question'||e.shell==='plan'){
    unthink(step)
    var q=document.createElement('li');q.className='question'
    q.innerHTML='<p></p>'+(e.shell==='plan'?'<p class="detail" translate="no"></p>':'')+'<div class="ask" data-ask="'+String(e.ask).replace(/[^a-f0-9]/g,'')+'"><div class="choices"></div><form><input aria-label="Your answer"><button class="allow">Answer</button></form></div>'
    q.querySelector('p').textContent=e.shell==='plan'?'Approve this plan before the agent acts outside its workspace?':String(e.command||'')
    if(e.shell==='plan')q.querySelector('.detail').textContent=String(e.command||'')
    var choices=Array.isArray(e.choices)?e.choices:[],box=q.querySelector('.ask'),input=q.querySelector('input')
    input.placeholder=choices.length?'Or write your own answer':'Your answer'
    var reply=function(text){
     box.querySelectorAll('button,input').forEach(function(x){x.disabled=true})
     fetch(endpoint,{method:'POST',headers:headers(),body:JSON.stringify({action:'approve',ask:e.ask,answer:String(text).slice(0,2000)})}).catch(function(){})
    }
    choices.forEach(function(c){var b=document.createElement('button');b.type='button';b.textContent=c;b.onclick=function(){reply(c)};q.querySelector('.choices').append(b)})
    q.querySelector('form').onsubmit=function(ev){ev.preventDefault();if(input.value.trim())reply(input.value.trim())}
    if(acts.tagName==='DETAILS')acts.open=true;step.li.querySelector('details').open=true
    rows(step).append(q);label('Waiting for your answer','');follow();input.focus()
    return
   }
   var tool=e.shell==='tool',items=step.li.querySelectorAll('li.code'),li=items[items.length-1]
   // An action on a tool (a write, a message, a change) shows what it would do in its own row.
   if(tool||!li){unthink(step);li=codeItem({lang:tool?'Action':String(e.shell||'Command'),text:String(e.command||'')});rows(step).append(li)}
   // Like a step allowed for this chat: allowed at once.
   var rules=current&&(chatAllowed[current.id]=chatAllowed[current.id]||[])
   if(e.rule&&rules&&rules.indexOf(e.rule)>=0){
    fetch(endpoint,{method:'POST',headers:headers(),body:JSON.stringify({action:'approve',ask:e.ask,allow:true})}).catch(function(){})
    var auto=document.createElement('div');auto.className='asked';auto.textContent='Allowed for this chat';li.append(auto);return
   }
   var box=document.createElement('div');box.className='ask';box.dataset.ask=e.ask
   box.innerHTML='<span></span><button class="allow">Allow</button>'+(e.rule&&rules?'<button class="chat">Allow for this chat</button>':'')+'<button>Deny</button>'
   box.firstChild.textContent=tool?'Allow this action?':e.shell==='computer'?'Let the agent use this computer?':e.shell==='browser'?'Allow this in the agent\'s browser?':e.background?'Run this in the background on the computer this agent runs on?':'Run this on the computer this agent runs on?'
   box.querySelectorAll('button').forEach(function(b){b.onclick=function(){
     box.querySelectorAll('button').forEach(function(x){x.disabled=true})
     if(b.classList.contains('chat'))rules.push(e.rule)
     fetch(endpoint,{method:'POST',headers:headers(),body:JSON.stringify({action:'approve',ask:e.ask,allow:b.classList.contains('allow')||b.classList.contains('chat')})}).catch(function(){})
   }})
   if(acts.tagName==='DETAILS')acts.open=true;step.li.querySelector('details').open=true
   li.append(box);label(tool?'Waiting for you to allow an action':e.shell==='computer'?'Waiting for you to allow using the computer':e.shell==='browser'?'Waiting for you to allow a step':'Waiting for you to allow a command','');follow()
  },
  asked:function(e){
   var box=document.querySelector('.ask[data-ask="'+String(e.ask).replace(/[^a-f0-9]/g,'')+'"]');if(!box)return
   var note=document.createElement('div');note.className='asked';note.textContent=typeof e.answer==='string'?e.answer:e.allow?'Allowed':'Denied'
   box.replaceWith(note)
  },
  out:function(e){
   var step=steps[e.id];if(!step)return
   var tool=e.shell==='tool',items=step.li.querySelectorAll('li.code'),li=items[items.length-1]
   // An action on a tool (a write, a message, a change) shows what it would do in its own row.
   if(tool||!li){unthink(step);li=codeItem({lang:tool?'Action':String(e.shell||'Command'),text:String(e.command||'')});rows(step).append(li)}
   var saved=step.saved.lines.filter(function(x){return typeof x==='object'}).pop();if(saved){saved.out=String(e.text);saved.error=!!e.error}
   li.append(ioBlock('OUT',e.text,e.error));follow()
  },
  // What the task changed in its workspace: each file with the lines added and removed; a click shows the changes.
  changes:function(e){
   var step=steps[e.id];if(!step)return
   var list=(e.files||[]).slice(0,40);step.saved.changes=list
   var li=document.createElement('li');li.className='changes'
   li.innerHTML='<small></small>';li.firstChild.textContent='Changed files · '+list.length
   list.forEach(function(f){
    var row=document.createElement(f.diff?'details':'div'),stat=f.code?'written by code':f.created?'new · '+f.added+(f.added===1?' line':' lines'):'+'+f.added+' −'+f.removed
    row.innerHTML=f.diff?'<summary><span translate="no"></span><em></em></summary><pre></pre>':'<span translate="no"></span><em></em>'
    row.querySelector('span').textContent=f.name;row.querySelector('em').textContent=stat
    if(f.diff)String(f.diff).split('\n').forEach(function(l,i){var s=document.createElement('span');s.className=l[0]==='+'?'add':l[0]==='-'?'del':'';s.textContent=(i?'\n':'')+l;row.querySelector('pre').append(s)})
    li.append(row)
   })
   rows(step).append(li);follow()
  },
  // The agent's plan: one checklist at the top of its step, changed in place as steps are done.
  plan:function(e){
   var step=steps[e.id];if(!step)return
   var list=(e.steps||[]).filter(function(s){return s&&s.title}).slice(0,20);step.saved.plan=list
   var li=step.li.querySelector('li.plan')
   if(!li){li=document.createElement('li');li.className='plan';rows(step).prepend(li)}
   var done=list.filter(function(s){return s.status==='done'}).length
   li.innerHTML='<small></small><ol></ol>';li.firstChild.textContent='Plan · '+done+' of '+list.length+' done'
   list.forEach(function(s){var item=document.createElement('li');item.className=s.status==='done'?'done':s.status==='in_progress'?'now':'';item.innerHTML=s.status==='done'?ICON.check:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/>'+(s.status==='in_progress'?'<circle cx="12" cy="12" r="3" fill="currentColor"/>':'')+'</svg>';item.append(document.createTextNode(s.title));li.lastChild.append(item)})
   follow()
  },
  line:function(e){
   var step=steps[e.id];if(!step)return
   unthink(step)
   if(step.saved.lines.length<60)step.saved.lines.push(String(e.text))
   var li=document.createElement('li');li.textContent=e.text;rows(step).append(li)
   if(step.li.classList.contains('running'))label(String(e.text).slice(0,90),'shimmer')
   follow()
  },
  end:function(e,ms){if(steps[e.id])stepEnd(steps[e.id],e.status,ms)},
  progress:function(text){if(!order.length)label(text.slice(0,90),'shimmer')},
  // When the run ends the list folds to one line, as in Claude.
  done:function(failed,ms){
   order.forEach(function(step){if(step.li.classList.contains('running'))stepEnd(step,'Stopped')})
   var n=order.length
   record.ms=ms===undefined?Date.now()-begun:ms;record.failed=failed
   head(failed?ICON.x:ICON.check)
   if(!n||n===1&&!order[0].saved.lines.length&&!failed){acts.remove();return}
   label(n===1?(failed?'Stopped after ':'Worked for ')+seconds(record.ms):(failed?'Stopped after ':'')+n+' steps · '+seconds(record.ms))
   acts.open=false
  }
 }
}
// A saved assistant turn, drawn again when a chat is opened from the sidebar.
function replayBot(saved){
 var turn=botTurn()
 ;(saved.steps||[]).forEach(function(s,i){turn.start({id:i,name:s.name});if(s.plan)turn.plan({id:i,steps:s.plan});(s.lines||[]).forEach(function(l){if(typeof l==='string')turn.line({id:i,text:l});else{turn.code({id:i,lang:l.lang,text:l.text});if(l.out!=null)turn.out({id:i,text:l.out,error:l.error})}});if(s.changes)turn.changes({id:i,files:s.changes});turn.end({id:i,status:s.status||'Done'},s.ms||0)})
 turn.done(!!saved.failed,saved.ms||0)
 turn.record.text=saved.text;turn.record.turn=saved.turn;turn.record.rating=saved.rating
 if(typeof saved.text==='string')showAnswer(turn)
 return turn.record
}
function tokensShort(n){return n<1000?String(n):(n/1000).toFixed(1).replace(/\.0$/,'')+'k'}
// Code and its output show their first line; a click opens all of it.
function ioBlock(kind,text,bad){
 var box=document.createElement('details');box.className='io'+(kind==='OUT'?' out':'')+(bad?' bad':'')
 var all=String(text).replace(/\s+$/,'').replace(/^\s*\n/,'')||'(no output)',lines=all.split('\n')
 box.innerHTML='<summary><span class="tag"></span><code class="first"></code><span class="more"></span>'+ICON.chev+'</summary><pre></pre>'
 box.querySelector('.tag').textContent=kind==='OUT'?'Output':kind
 box.querySelector('.first').textContent=lines[0]
 if(lines.length>1)box.querySelector('.more').textContent='+'+(lines.length-1)+(lines.length===2?' line':' lines')
 box.querySelector('pre').textContent=all
 return box
}
function codeItem(saved){
 var li=document.createElement('li');li.className='code'
 li.append(ioBlock(saved.lang,saved.text))
 return li
}
function seconds(ms){return ms<1000?ms+' ms':ms<60000?(ms/1000).toFixed(1)+' s':Math.floor(ms/60000)+' min '+Math.round(ms%60000/1000)+' s'}
// Spoken answers: the device's own voices, or speech the agent's server makes. One answer plays at a time.
var speech=(function(){try{return JSON.parse(document.body.dataset.speak||'null')}catch(e){return null}})(),playing=null
function stopSpeaking(){
 if(window.speechSynthesis)speechSynthesis.cancel()
 if(playing){playing.pause();playing=null}
 document.querySelectorAll('button[data-speak].on').forEach(function(b){b.classList.remove('on');b.innerHTML=ICON.speaker;b.title='Read aloud'})
}
// onEnd runs once when the answer has been read, or could not be.
async function speakAnswer(text,button,onEnd){
 var again=button.classList.contains('on');stopSpeaking();if(again)return
 var finish=function(){if(onEnd){var f=onEnd;onEnd=null;f()}}
 var words=speakableText(answerWords(text));if(!words){finish();return}
 button.classList.add('on');button.innerHTML=ICON.stop;button.title='Stop reading'
 var done=function(){if(button.classList.contains('on')){button.classList.remove('on');button.innerHTML=ICON.speaker;button.title='Read aloud'}finish()}
 // Without a speech setting (live voice), the device's own voices read the answer.
 if(!speech||speech.engine==='device'){
  if(!window.speechSynthesis){statusLine.textContent='This browser cannot read aloud.';done();return}
  // Browsers stop long utterances part way, so the text is spoken a few sentences at a time.
  var chunks=[],part=''
  ;(words.match(/[^.!?\n]+[.!?]*\s*|\n/g)||[words]).forEach(function(p){if((part+p).length>220&&part){chunks.push(part);part=p}else part+=p})
  if(part.trim())chunks.push(part)
  chunks.forEach(function(c,i){var u=new SpeechSynthesisUtterance(c);if(i===chunks.length-1){u.onend=done;u.onerror=done}speechSynthesis.speak(u)})
  return
 }
 try{
  var res=await fetch(MODE==='local'?endpoint:'/speak',{method:'POST',headers:headers(),body:JSON.stringify(MODE==='local'?{action:'speak',revision:info.revision,text:words}:{text:words})})
  if(!res.ok){var e=await res.json().catch(function(){return {}});throw Error(e.error||'Could not read the answer aloud.')}
  var url=URL.createObjectURL(await res.blob()),audio=new Audio(url)
  if(!button.classList.contains('on')){URL.revokeObjectURL(url);return}
  playing=audio
  audio.onended=audio.onerror=function(){URL.revokeObjectURL(url);if(playing===audio)playing=null;done()}
  await audio.play()
 }catch(e){statusLine.textContent=e.message==='Failed to fetch'?'Could not reach the agent.':e.message;done()}
}
function showAnswer(turn){
 var record=turn.record,parts=answerSources(record.text),text=parts.text
 var md=document.createElement('div');md.className='md';md.translate=false;md.innerHTML=answerHtml(text);turn.el.append(md)
 // Where the facts came from: numbered links to the pages, as AI search answers show them.
 if(parts.sources.length){
  var list=document.createElement('div');list.className='sources'
  parts.sources.forEach(function(s,i){
   var a=document.createElement('a');a.href=s.url;a.target='_blank';a.rel='noopener noreferrer';a.title=s.title+'\n'+s.url
   var n=document.createElement('span');n.className='n';n.textContent=String(i+1)
   // The site names each source; when one site gives several, their page titles tell them apart.
   var site=function(u){try{return new URL(u).hostname.replace(/^www\./,'')}catch(e){return u}}
   var host=document.createElement('span');host.textContent=parts.sources.filter(function(x){return site(x.url)===site(s.url)}).length>1?s.title:site(s.url)
   a.append(n,host);list.append(a)
  })
  turn.el.append(list)
  text+='\n\nSources:\n'+parts.sources.map(function(s,i){return '['+(i+1)+'] '+s.title+' - '+s.url}).join('\n')
 }
 var tools=document.createElement('div');tools.className='tools'
 var copy=document.createElement('button');copy.type='button';copy.title='Copy';copy.innerHTML=ICON.copy
 copy.onclick=function(){navigator.clipboard&&navigator.clipboard.writeText(text).then(function(){copy.innerHTML=ICON.check;setTimeout(function(){copy.innerHTML=ICON.copy},1500)})}
 tools.append(copy)
 if(speech){
  var say=document.createElement('button');say.type='button';say.title='Read aloud';say.dataset.speak='';say.innerHTML=ICON.speaker
  say.onclick=function(){speakAnswer(record.text,say)}
  tools.append(say);turn.say=say
 }
 // A server package records feedback on each answer.
 if(MODE==='server'&&record.turn)[['up','Helpful',ICON.thumbUp],['down','Not helpful',ICON.thumbDown]].forEach(function(r){
  var b=document.createElement('button');b.type='button';b.title=r[1];b.innerHTML=r[2];b.dataset.rate=r[0]
  if(record.rating){b.disabled=true;if(record.rating===r[0])b.classList.add('chosen')}
  b.onclick=function(){
   tools.querySelectorAll('button[data-rate]').forEach(function(x){x.disabled=true});b.classList.add('chosen')
   record.rating=r[0];store()
   fetch('/feedback',{method:'POST',headers:headers(),body:JSON.stringify({turn:record.turn,rating:r[0]})}).catch(function(){})
  }
  tools.append(b)
 })
 turn.el.append(tools);follow()
}
function showReview(turn,data){
 var card=document.createElement('div');card.className='review'
 var b=document.createElement('b');b.textContent=(data.name||'Review')+' needs your review'
 var p=document.createElement('div');p.textContent=(data.prompt||'')+(data.action?' Edit the message below if needed, then choose Send or Don’t send. The review expires in 10 minutes.':' Edit the draft below if needed, then approve or decline. The review expires in 10 minutes.')
 card.append(b,p);turn.el.append(card);follow(true)
}

// ---- Saved chats: kept in this browser's storage, newest first, at most 50.
var chatsKey='chats:'+(MODE==='local'?location.pathname:location.host)
function loadChats(){try{var list=JSON.parse(localStorage.getItem(chatsKey)||'[]');return Array.isArray(list)?list:[]}catch(e){return []}}
function saveChats(list){
 for(var keep=50;keep>0;keep=Math.floor(keep/2)){try{localStorage.setItem(chatsKey,JSON.stringify(list.slice(0,keep)));return}catch(e){}}
}
function store(){
 if(!current||!current.turns.length)return
 current.session=session;current.updated=Date.now()
 saveChats([current].concat(loadChats().filter(function(c){return c.id!==current.id})))
 showRecents()
}
function showRecents(){
 var list=loadChats(),box=by('recents');box.replaceChildren()
 by('noChats').hidden=list.length>0
 list.forEach(function(chat){
  var li=document.createElement('li');if(current&&chat.id===current.id)li.className='current'
  var open=document.createElement('button');open.className='open';open.translate=!chat.title;open.textContent=chat.title||'Chat';open.title=chat.title||''
  open.onclick=function(){openChat(chat.id)}
  var drop=document.createElement('button');drop.className='drop';drop.title='Delete chat';drop.innerHTML=ICON.trash
  drop.onclick=function(){
   if(busy)return
   saveChats(loadChats().filter(function(c){return c.id!==chat.id}))
   if(current&&current.id===chat.id)clearChat();else showRecents()
  }
  li.append(open,drop);box.append(li)
 })
}
function clearChat(){
 session=undefined;review=undefined;current=null;attachments=[];showChips();entry.value='';fit();entry.maxLength=20000
 log.querySelectorAll('.turn').forEach(function(t){t.remove()})
 by('empty').hidden=false;main.classList.add('fresh');statusLine.textContent='';fit();setSend();showRecents()
}
function openChat(id){
 if(busy)return
 var chat=loadChats().find(function(c){return c.id===id});if(!chat)return
 clearChat();current=chat;session=chat.session
 chat.turns=(chat.turns||[]).map(function(t){if(t.role==='user'){addUser(t.text,t.files,t.heard);return t}return replayBot(t)})
 showRecents();closeSide();follow(true);entry.focus()
}
function newId(){return Date.now().toString(36)+Math.random().toString(36).slice(2,8)}

// ---- Sidebar: a column on wide screens, a drawer on phones.
var narrow=window.matchMedia('(max-width:760px)')
function closeSide(){document.body.classList.remove('sideOpen')}
by('openSide').onclick=function(){if(narrow.matches)document.body.classList.add('sideOpen');else{document.body.classList.remove('sideClosed');localStorage.removeItem('chat:side')}}
by('collapse').onclick=function(){if(narrow.matches)closeSide();else{document.body.classList.add('sideClosed');localStorage.setItem('chat:side','closed')}}
by('shade').onclick=closeSide
if(localStorage.getItem('chat:side')==='closed')document.body.classList.add('sideClosed')

// ---- Composer
function fit(){entry.style.height='auto';entry.style.height=Math.min(entry.scrollHeight,window.innerHeight*.4)+'px'}
// Whether the review that waits is a message to send.
var sending=false
function setSend(){
 // While an autonomous agent works, a written message is added to its task.
 if(busy&&steerRun){send.classList.add('wide');send.textContent='Add to task';send.setAttribute('aria-label','Add to task');decline.hidden=true;send.disabled=!entry.value.trim();return}
 var accept=sending?'Send':'Approve and continue'
 send.classList.toggle('wide',!!review);send.innerHTML=review?accept:ICON.up
 send.setAttribute('aria-label',review?accept:'Send')
 decline.hidden=!review;decline.textContent=sending?'Don’t send':'Decline'
 send.disabled=busy||!ready()||!!recorder||(!review&&!entry.value.trim()&&!attachments.some(function(a){return kindOf(a.type)==='audio'}))
}
function ready(){return MODE==='local'?info.status==='Live':!!(token||info.sso)}
entry.oninput=function(){fit();setSend()}
entry.onkeydown=function(e){if(!review&&e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();submit(true)}}
by('composer').onsubmit=function(e){e.preventDefault();submit(true)}
decline.onclick=function(){submit(false)}
function showChips(){
 var box=by('chips');box.replaceChildren()
 attachments.forEach(function(a,i){
  var c=document.createElement('span');c.className='chip';c.title=a.name
  if(/^image\//.test(a.type)){var img=document.createElement('img');img.src='data:'+a.type+';base64,'+a.data;img.alt='';c.append(img)}
  var n=document.createElement('span');n.className='name';n.textContent=a.name;c.append(n)
  var x=document.createElement('button');x.type='button';x.title='Remove';x.innerHTML=ICON.close;x.onclick=function(){attachments.splice(i,1);showChips();setSend()}
  c.append(x);box.append(c)
 })
}
// Files sent with the next message, as the agent's Chat input allows: images and PDF files (up to four, 10 MB in all),
// and files such as CSV or Excel (up to ten in all, 25 MB). The server checks the
// same. They come from the paperclip, a paste into the message (such as a copy from the Snipping Tool) or a drop.
var accepts=['images','pdf'],kindNames={images:'images',pdf:'PDF files',files:'files such as CSV or Excel',audio:'audio'}
function kindOf(type){return /^image\/(png|jpeg|webp|gif)$/.test(type)?'images':type==='application/pdf'?'pdf':/^audio\//.test(type)?'audio':'files'}
function setAccepts(list){
 accepts=['images','pdf','files','audio'].filter(function(k){return list.indexOf(k)>=0})
 var input=by('files'),clip=input.parentNode,names=accepts.map(function(k){return kindNames[k]})
 clip.style.display=accepts.length?'':'none'
 input.accept=accepts.indexOf('files')>=0?'':[accepts.indexOf('images')>=0?'image/png,image/jpeg,image/webp,image/gif,video/*':'',accepts.indexOf('pdf')>=0?'application/pdf':'',accepts.indexOf('audio')>=0?'audio/*':''].filter(Boolean).join(',')
 clip.title='Attach '+(names.length>1?names.slice(0,-1).join(', ')+' or '+names[names.length-1]:names[0])
 // Recording needs a microphone and a secure page (https, or this computer).
 by('mic').hidden=accepts.indexOf('audio')<0||!(navigator.mediaDevices&&window.MediaRecorder)
 by('talk').hidden=by('mic').hidden||!(window.AudioContext||window.webkitAudioContext)
}
try{setAccepts(JSON.parse(by('files').dataset.accepts))}catch(e){}
async function addFiles(list){
 var size=function(l){return l.reduce(function(n,a){return n+a.size},0)}
 for(var f of list){
  // A video becomes contact sheets of its frames and its soundtrack, when the agent reads images.
  if(/^video\//.test(f.type)&&accepts.indexOf('images')>=0){
   var room=4-attachments.filter(function(a){return ['images','pdf'].indexOf(kindOf(a.type))>=0}).length
   if(room<1){statusLine.textContent='Attach up to four images or PDF files; a video takes one for each minute and a half.';continue}
   try{
    statusLine.textContent='Preparing '+f.name+'…'
    var parts=await videoParts(f,room,accepts.indexOf('audio')>=0&&attachments.filter(function(a){return kindOf(a.type)==='audio'}).length<3)
    statusLine.textContent='';await addFiles(parts.sheets.concat(parts.sound?[parts.sound]:[]))
   }catch(e){statusLine.textContent=e.message}
   continue
  }
  var kind=kindOf(f.type),visual=attachments.filter(function(a){return ['images','pdf'].indexOf(kindOf(a.type))>=0}),sounds=attachments.filter(function(a){return kindOf(a.type)==='audio'})
  if(accepts.indexOf(kind)>=0&&kind==='audio'){
   if(sounds.length>=3){statusLine.textContent='Attach up to three audio files or voice messages.';continue}
   try{statusLine.textContent='Preparing '+f.name+'…';f=await audioToWav(f);statusLine.textContent=''}catch(e){statusLine.textContent=e.message;continue}
   if(size(sounds)+f.size>20e6){statusLine.textContent=f.name+' is too long: audio is limited to 20 MB in all, about ten minutes.';continue}
  }
  if(accepts.indexOf(kind)<0){statusLine.textContent=accepts.length?f.name+': this agent accepts text, '+accepts.map(function(k){return kindNames[k]}).join(' and ')+'.':'This agent accepts text only.';continue}
  if(['images','pdf'].indexOf(kind)>=0&&visual.length>=4){statusLine.textContent='Attach up to four images or PDF files.';continue}
  if(['images','pdf'].indexOf(kind)>=0&&size(visual)+f.size>10e6){statusLine.textContent=f.name+' is too large: images and PDF files are limited to 10 MB in all.';continue}
  if(attachments.length>=10){statusLine.textContent='Attach up to ten files.';break}
  if(size(attachments)+f.size>25e6){statusLine.textContent=f.name+' is too large: attachments are limited to 25 MB in all.';continue}
  var data=await new Promise(function(ok,no){var r=new FileReader();r.onload=function(){ok(String(r.result).split(',')[1]||'')};r.onerror=no;r.readAsDataURL(f)})
  attachments.push({name:f.name,type:f.type,size:f.size,data:data})
 }
 showChips();setSend()
}
by('files').onchange=async function(e){await addFiles(e.target.files);e.target.value='';entry.focus()}
// A voice message: the microphone records until pressed again (ten minutes at most), then joins the message as audio.
var recorder=null
by('mic').onclick=async function(){
 if(recorder){recorder.stop();return}
 var stream
 try{stream=await navigator.mediaDevices.getUserMedia({audio:true})}catch(e){statusLine.textContent='Allow the microphone in your browser to record a voice message.';return}
 var chunks=[],began=Date.now(),mic=by('mic'),tick
 recorder=new MediaRecorder(stream)
 recorder.ondataavailable=function(e){if(e.data.size)chunks.push(e.data)}
 recorder.onstop=async function(){
  clearInterval(tick);stream.getTracks().forEach(function(t){t.stop()})
  var type=recorder.mimeType||'audio/webm';recorder=null
  mic.classList.remove('rec');mic.innerHTML=ICON.mic;mic.title=mic.getAttribute('aria-label')
  var d=new Date(),stamp=[d.getHours(),d.getMinutes(),d.getSeconds()].map(function(n){return String(n).padStart(2,'0')}).join('')
  await addFiles([new File(chunks,'Voice message '+stamp+'.webm',{type:type.split(';')[0]})]);setSend();entry.focus()
 }
 recorder.start()
 mic.classList.add('rec');mic.title='Stop recording'
 var show=function(){var s=Math.floor((Date.now()-began)/1000);mic.innerHTML=ICON.stop+'<span>'+Math.floor(s/60)+':'+String(s%60).padStart(2,'0')+'</span>';if(s>=600&&recorder)recorder.stop()}
 show();tick=setInterval(show,500);setSend()
}
// Live voice: press Talk and speak. The page listens, sends when you stop speaking, reads the answer aloud and listens
// again; speaking over the answer stops it. Press Talk again, or Escape, to end. The room's own noise sets how loud
// speech must be.
var live=null
function liveNote(text){statusLine.textContent=text;statusLine.className='note'}
async function liveStart(){
 var stream
 try{stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}})}catch(e){statusLine.textContent='Allow the microphone in your browser to talk with the agent.';return}
 var ctx=new (window.AudioContext||window.webkitAudioContext)(),meter=ctx.createAnalyser(),samples=new Float32Array(1024)
 meter.fftSize=1024;ctx.createMediaStreamSource(stream).connect(meter)
 live={stream:stream,ctx:ctx,floor:0.005,timer:null,rec:null,state:'',
  level:function(){meter.getFloatTimeDomainData(samples);var s=0;for(var i=0;i<samples.length;i++)s+=samples[i]*samples[i];return Math.sqrt(s/samples.length)}}
 var b=by('talk');b.classList.add('rec');b.title='End the conversation';b.setAttribute('aria-pressed','true')
 liveListen()
}
function liveStop(note){
 if(!live)return
 clearInterval(live.timer)
 if(live.rec&&live.rec.state!=='inactive'){live.rec.onstop=null;live.rec.stop()}
 live.stream.getTracks().forEach(function(t){t.stop()});live.ctx.close();live=null
 stopSpeaking()
 var b=by('talk');b.classList.remove('rec');b.title=b.getAttribute('aria-label');b.setAttribute('aria-pressed','false')
 statusLine.textContent=note||'';statusLine.className=note?'note':''
}
function liveListen(){
 if(!live)return
 clearInterval(live.timer)
 live.state='listening';liveNote('Listening…')
 var chunks=[],rec=new MediaRecorder(live.stream),voiced=0,quiet=0,began=Date.now()
 live.rec=rec
 rec.ondataavailable=function(e){if(e.data.size)chunks.push(e.data)}
 rec.onstop=async function(){
  if(!live)return
  live.state='thinking';liveNote('Thinking…')
  await addFiles([new File(chunks,'Voice message.webm',{type:(rec.mimeType||'audio/webm').split(';')[0]})])
  if(live)submit()
 }
 rec.start(250)
 live.timer=setInterval(function(){
  var v=live.level(),loud=Math.max(0.015,live.floor*3)
  if(v>loud){voiced+=100;quiet=0}else{if(!voiced)live.floor=live.floor*0.9+v*0.1;else quiet+=100}
  // A short sound is not speech; a pause of a second and a bit ends what was said.
  if(voiced>=300&&(quiet>=1200||Date.now()-began>120000)){clearInterval(live.timer);rec.stop()}
  else if(!voiced&&Date.now()-began>30000){clearInterval(live.timer);rec.onstop=null;rec.stop();liveListen()}
 },100)
}
function liveSpeak(turn){
 if(!live)return
 if(!speakableText(turn.record.text))return liveListen()
 live.state='speaking';liveNote('Speaking… talk to interrupt.')
 var loud=0
 // Agents without a speech setting have no Read aloud button; live voice reads with the device's voices.
 speakAnswer(turn.record.text,turn.say||document.createElement('button'),function(){if(live&&live.state==='speaking')liveListen()})
 clearInterval(live.timer)
 live.timer=setInterval(function(){
  if(live.level()>Math.max(0.04,live.floor*6)){loud+=100;if(loud>=400){live.state='';stopSpeaking();liveListen()}}else loud=0
 },100)
}
by('talk').onclick=function(){if(live)liveStop();else liveStart()}
document.addEventListener('keydown',function(e){if(e.key==='Escape'&&live)liveStop()})
entry.addEventListener('paste',function(e){var list=pastedImages(e.clipboardData);if(list.length){e.preventDefault();addFiles(list)}})
by('composer').addEventListener('dragover',function(e){if(e.dataTransfer&&[].indexOf.call(e.dataTransfer.types,'Files')>=0)e.preventDefault()})
by('composer').addEventListener('drop',function(e){if(e.dataTransfer&&e.dataTransfer.files.length){e.preventDefault();addFiles(e.dataTransfer.files)}})

// ---- Talking to the agent
function headers(){
 var h={'Content-Type':'application/json'}
 if(MODE==='local'&&location.hash.length>1)h['X-Share-Code']=location.hash.slice(1)
 if(MODE==='server'&&token)h.Authorization='Bearer '+token
 return h
}
var endpoint=MODE==='local'?location.pathname:'/chat'
async function post(body){
 var res=await fetch(endpoint,{method:'POST',headers:headers(),body:JSON.stringify(body)})
 var data=await res.json()
 if(!res.ok)throw Error(data.error)
 return data
}
// A run streams its progress and steps, then the result.
async function run(body,turn){
 var res=await fetch(endpoint,{method:'POST',headers:headers(),body:JSON.stringify(Object.assign({},body,{stream:true})),redirect:'error'})
 if(!(res.headers.get('content-type')||'').includes('ndjson')){var d=await res.json();if(!res.ok)throw Object.assign(Error(d.error||'The run stopped early. Try again.'),{status:res.status});return d}
 var reader=res.body.pipeThrough(new TextDecoderStream()).getReader(),buffer='',data
 var take=function(line){
  var part=JSON.parse(line)
  if(part.act==='start')turn.start(part);else if(part.act==='line')turn.line(part);else if(part.act==='end')turn.end(part)
  else if(part.act==='think')turn.think(part);else if(part.act==='code')turn.code(part);else if(part.act==='out')turn.out(part)
  else if(part.act==='plan')turn.plan(part)
  else if(part.act==='changes')turn.changes(part)
  else if(part.act==='ask')turn.ask(part);else if(part.act==='asked')turn.asked(part)
  else if(part.act==='run'){steerRun=part.run;entry.disabled=false;setSend()}
  // The result carries what was heard too, so it is recognised first.
  else if(part.answer!==undefined||part.review||part.error)data=part
  else if(part.heard)heardNow(part.heard)
  else if(part.progress)turn.progress(part.progress);else if(!part.step)data=part
 }
 for(;;){
  var r=await reader.read()
  if(r.done)break
  buffer+=r.value
  var lines=buffer.split('\n');buffer=lines.pop()
  lines.filter(function(l){return l.trim()}).forEach(take)
 }
 if(buffer.trim())take(buffer)
 if(!data||data.error)throw Error(data&&data.error||'The run stopped early. Try again.')
 return data
}
var storageKey='team:'+location.pathname,heardNow=function(){}
// What the agent remembers about this person: kept in this browser and sent with each message. A reply carries the new
// list when the agent learns or drops a fact, and the person can correct or remove each one in the sidebar.
var memoryKey='memory:'+location.pathname,facts=[]
try{facts=JSON.parse(localStorage.getItem(memoryKey)||'[]').filter(function(f){return typeof f==='string'}).slice(-30)}catch(e){}
function saveFacts(list){
 facts=list.map(function(f){return String(f).trim().slice(0,200)}).filter(Boolean).slice(-30)
 try{localStorage.setItem(memoryKey,JSON.stringify(facts))}catch(e){}
 showFacts()
}
function showFacts(){
 var list=by('facts');by('memoryBox').hidden=!facts.length;list.replaceChildren()
 facts.forEach(function(f,i){
  var li=document.createElement('li'),input=document.createElement('input'),x=document.createElement('button')
  input.value=f;input.maxLength=200;input.setAttribute('aria-label','Remembered fact')
  input.onchange=function(){var next=facts.slice();next[i]=input.value;saveFacts(next)}
  x.type='button';x.title='Forget this';x.setAttribute('aria-label','Forget this');x.textContent='×'
  x.onclick=function(){saveFacts(facts.filter(function(_,j){return j!==i}))}
  li.append(input,x);list.append(li)
 })
}
by('forgetAll').onclick=function(){saveFacts([])}
// ---- Tools and skills. An agent set to let people change them lists its tools and skills here: each person can switch
// them off and add skills of their own, which are instructions only. Kept in this browser and sent with each message.
var closeIcon='<svg viewBox="0 0 24 24" width="16" height="16"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>'
var tune=by('tune'),tunePanel=by('tunePanel'),tuneDialog=by('tuneDialog'),offered=null,choicesKey='choices:'+location.pathname,choices={off:[],skills:[]},writing=false
try{offered=JSON.parse(tune.dataset.choices||'null')}catch(e){}
try{
 var keptChoices=JSON.parse(localStorage.getItem(choicesKey)||'null')
 if(keptChoices){
  choices.off=(keptChoices.off||[]).filter(function(id){return typeof id==='string'})
  choices.skills=(keptChoices.skills||[]).filter(function(s){return s&&typeof s.name==='string'&&typeof s.guide==='string'}).slice(0,8).map(function(s){return s.off?{name:s.name,guide:s.guide,off:true}:{name:s.name,guide:s.guide}})
 }
}catch(e){}
function chosen(){
 if(!offered)return null
 var ids=offered.tools.concat(offered.skills).map(function(p){return p.id}),off=choices.off.filter(function(id){return ids.indexOf(id)>=0})
 var mine=choices.skills.filter(function(s){return !s.off}).map(function(s){return {name:s.name,guide:s.guide}})
 return off.length||mine.length?{off:off,skills:mine}:null
}
function saveChoices(){try{localStorage.setItem(choicesKey,JSON.stringify(choices))}catch(e){};tune.classList.toggle('on',!!chosen());showTune()}
// A SKILL.md file: its name and description from the front matter, its text as the instructions.
function skillFile(text,file){
 var m=String(text).match(/^---\s*\n([\s\S]*?)\n---\s*\n?/),meta=m?m[1]:'',body=(m?text.slice(m[0].length):text).trim()
 var field=function(k){var f=meta.match(new RegExp('^'+k+':\\s*(.+)$','m'));return f?f[1].trim().replace(/^["']|["']$/g,''):''}
 var desc=field('description')
 return {name:(field('name')||file.replace(/\.md$/i,'').replace(/^SKILL$/i,'My skill')).slice(0,60),guide:((desc?desc+'\n\n':'')+body).slice(0,24000)}
}
function showTune(){
 if(!tuneDialog.open)return
 var row=function(p,on){return '<div class="tuneRow"><label><input type="checkbox" data-id="'+esc(p.id)+'"'+(on?' checked':'')+'><span'+(p.capability?'':' translate="no"')+'>'+esc(p.capability?p.name:named(p.name))+'</span></label></div>'}
 var mine=choices.skills.map(function(s,i){return '<div class="tuneRow"><label><input type="checkbox" data-own="'+i+'"'+(s.off?'':' checked')+'><span translate="no">'+esc(s.name)+'</span><small>Yours</small></label><button type="button" data-drop="'+i+'" title="Remove" aria-label="Remove">'+closeIcon+'</button></div>'}).join('')
 tunePanel.innerHTML=
  (offered.tools.length?'<p class="tuneGroup">Tools</p>'+offered.tools.map(function(p){return row(p,choices.off.indexOf(p.id)<0)}).join(''):'')+
  '<p class="tuneGroup">Skills</p>'+offered.skills.map(function(p){return row(p,choices.off.indexOf(p.id)<0)}).join('')+mine+
  (writing?'<input type="text" id="skillName" maxlength="60" placeholder="Name"><textarea id="skillGuide" maxlength="24000" placeholder="Instructions, such as how to write or what to check"></textarea><div class="tuneActions"><label class="link">Upload SKILL.md<input type="file" id="skillUpload" accept=".md,text/markdown,text/plain" hidden></label><button type="button" class="add" id="skillAdd">Add</button></div>':
   choices.skills.length<8?'<button type="button" id="addSkill">+ Add a skill</button>':'')+
  '<p class="tuneNote">Only for your chats in this browser.</p>'+
  // Automations the builder set: shown so people know, changed only by the builder.
  (offered.automations&&offered.automations.length?'<p class="tuneGroup">Runs by itself</p>'+offered.automations.map(function(t){return '<div class="tuneAuto">'+esc(t)+'</div>'}).join('')+'<p class="tuneNote">Set by whoever published this agent.</p>':'')
 tunePanel.querySelectorAll('[data-id]').forEach(function(box){box.onchange=function(){
  var id=box.dataset.id;choices.off=choices.off.filter(function(x){return x!==id});if(!box.checked)choices.off.push(id);saveChoices()}})
 tunePanel.querySelectorAll('[data-own]').forEach(function(box){box.onchange=function(){var s=choices.skills[+box.dataset.own];if(box.checked)delete s.off;else s.off=true;saveChoices()}})
 tunePanel.querySelectorAll('[data-drop]').forEach(function(b){b.onclick=function(){choices.skills.splice(+b.dataset.drop,1);saveChoices()}})
 if(by('addSkill'))by('addSkill').onclick=function(){writing=true;showTune();by('skillName').focus()}
 if(by('skillAdd')){
  by('skillAdd').onclick=function(){
   var name=by('skillName').value.trim(),guide=by('skillGuide').value.trim()
   if(!name)return by('skillName').focus()
   if(!guide)return by('skillGuide').focus()
   choices.skills.push({name:name,guide:guide});writing=false;saveChoices()
  }
  by('skillUpload').onchange=async function(e){
   var f=e.target.files[0];if(!f)return
   if(f.size>200000){statusLine.textContent='Choose a SKILL.md file of up to 200 KB.';return}
   var s=skillFile(await f.text(),f.name);by('skillName').value=s.name;by('skillGuide').value=s.guide
  }
 }
}
if(offered){
 tune.hidden=false;tune.classList.toggle('on',!!chosen())
 // A window of its own; Escape, the close button or a click beside it closes it.
 tune.onclick=function(){closeSide();writing=false;tuneDialog.showModal();showTune()}
 by('tuneClose').onclick=function(){tuneDialog.close()}
 tuneDialog.onclick=function(e){if(e.target===tuneDialog)tuneDialog.close()}
}
// A message for the task the agent is working on: it reads it at its next step.
async function steerAgent(message){
 send.disabled=true
 try{
  var res=await fetch(endpoint,{method:'POST',headers:headers(),body:JSON.stringify({action:'steer',run:steerRun,text:message})})
  var d=await res.json().catch(function(){return {}})
  if(!res.ok)throw Error(d.error||'The message could not be added.')
  entry.value='';fit()
  statusLine.textContent='Added to the task: '+message.slice(0,200);statusLine.className='note'
 }catch(e){statusLine.textContent=e.message==='Failed to fetch'?'Could not reach the agent.':e.message;statusLine.className=''}
 setSend()
}
// A draft to approve reads in the reader's language too; approved unchanged, it goes on as the agent wrote it. A
// message an Action step sends shows exactly what goes out.
var draftShown='',draftText=''
async function submit(ok){
 var message=entry.value.trim()
 if(busy&&steerRun&&message)return steerAgent(message)
 if(busy||send.disabled&&ok)return
 if(!review&&!message&&!attachments.some(function(a){return kindOf(a.type)==='audio'}))return
 busy=true;statusLine.textContent='';statusLine.className='';setSend();entry.disabled=by('reset').disabled=by('newTop').disabled=remember.disabled=true
 var files=attachments.map(function(a){return a.name})
 if(!current)current={id:newId(),title:(message||'Voice message').replace(/\s+/g,' ').slice(0,60),turns:[]}
 // The message moves into the conversation at once; it comes back to the composer if the run fails.
 if(!review){addUser(message,files);entry.value='';fit();current.turns.push({role:'user',text:message,files:files});store()}
 var turn=botTurn(),body
 if(review)body={review:review,approved:ok,text:message===draftShown?draftText:message}
 else{body={message:message,session:session};try{body.zone=Intl.DateTimeFormat().resolvedOptions().timeZone}catch(e){};if(facts.length)body.memory=facts;var mineNow=chosen();if(mineNow)body.choices=mineNow;if(attachments.length)body.attachments=attachments.map(function(a){return {name:a.name,type:a.type,data:a.data}})}
 if(MODE==='local'){body.revision=info.revision;body.remember=remember.checked}
 var wasReview=review,heardShown=false
 heardNow=function(list){heardShown=true;showHeard(list);var rec=current.turns.filter(function(t){return t.role==='user'}).pop();if(rec)rec.heard=list;store()}
 try{
  var data=await run(body,turn)
  if(data.heard&&!heardShown)heardNow(data.heard)
  turn.done(false)
  entry.value='';attachments=[];showChips()
  if(data.review){review=data.review;sending=!!data.action;draftText=data.draft||'';entry.value=data.action?draftText:answerWords(draftText);draftShown=entry.value.trim();entry.maxLength=250000;showReview(turn,data);liveStop('The agent needs your review below.')}
  else{
   review=undefined;entry.maxLength=20000;session=data.session
   turn.record.text=data.answer;if(MODE==='server'&&data.turn)turn.record.turn=data.turn
   if(Array.isArray(data.memory)){saveFacts(data.memory);statusLine.textContent='Memory updated. See what the agent remembers in the sidebar.';statusLine.className='note';setTimeout(function(){if(statusLine.className==='note'){statusLine.textContent='';statusLine.className=''}},6000)}
   showAnswer(turn);current.turns.push(turn.record)
   // A voice message gets a spoken answer when the agent is set to answer aloud.
   if(live&&live.state==='thinking')liveSpeak(turn)
   else if(speech&&speech.auto&&turn.say&&body.attachments&&body.attachments.some(function(a){return kindOf(a.type)==='audio'}))speakAnswer(turn.record.text,turn.say)
   if(MODE==='local'&&remember.checked&&session)localStorage.setItem(storageKey,JSON.stringify({session:session,revision:info.revision}))
  }
 }catch(e){
  turn.done(true);current.turns.push(turn.record)
  statusLine.textContent=e.message==='Failed to fetch'?'Could not reach the agent.':e.message
  if(!wasReview&&!entry.value)entry.value=message
  if(wasReview&&(!e.status||[409,502].includes(e.status))){review=undefined;entry.value=''}
  // In a live conversation the error stays on screen for a moment, then the page listens again.
  if(live){var said=statusLine.textContent;live.state='';setTimeout(function(){if(live&&!busy){liveListen();if(said)statusLine.textContent=said+' · Listening…'}},2500)}
 }finally{busy=false;steerRun=null;store();entry.disabled=by('reset').disabled=by('newTop').disabled=remember.disabled=false;fit();setSend();entry.focus()}
}
async function forgetTeam(){
 if(session&&info.teamMemory)await post({action:'forgetTeam',session:session,revision:info.revision})
 localStorage.removeItem(storageKey);session=undefined
}
remember.onchange=async function(){if(!remember.checked)try{await forgetTeam()}catch(e){statusLine.textContent=e.message}}
by('reset').onclick=by('newTop').onclick=async function(){
 if(busy)return
 try{if(MODE==='local'&&info.teamMemory)await forgetTeam()}catch(e){statusLine.textContent=e.message;return}
 clearChat();closeSide();entry.focus()
}

// ---- Start
send.innerHTML=ICON.up
showRecents()
showFacts()
if(MODE==='preview'){setSend()}
else if(MODE==='local'){
 post({action:'info'}).then(function(data){
  info=data;by('name').textContent=by('topName').textContent=document.title=data.name
  by('version').hidden=false;by('version').textContent=(data.status==='Live'?'':data.status+' · ')+'v'+data.version
  addressed(data.name)
  if(Array.isArray(data.accepts))setAccepts(data.accepts)
  if(Array.isArray(data.starters))showStarters(data.starters.filter(function(t){return typeof t==='string'}).slice(0,3))
  if(data.teamMemory){
   by('teamOption').hidden=false
   try{
    var stored=JSON.parse(localStorage.getItem(storageKey)||'null')
    if(stored&&stored.revision===data.revision){session=stored.session;remember.checked=true;statusLine.textContent='Using saved team findings. New chat clears them.'}
   }catch(e){remember.disabled=true}
  }
  if(data.papers&&!by('greeting').hasAttribute('data-custom')){by('greeting').textContent='What would you like to research?';entry.placeholder='Ask a research question';by('notice').textContent='Search terms go to OpenAlex and, if needed, Crossref. Use public topics only.'}
  if(data.status!=='Live')statusLine.textContent='This agent is paused.'
  setSend();entry.focus()
 }).catch(function(e){statusLine.textContent=e.message})
}else{
 // A server package asks for a chat token, or uses the sign-in session when single sign-on is set up.
 var access=by('access');access.hidden=false
 access.innerHTML='<label>Chat token <input id="token" type="password" autocomplete="off" placeholder="Ask the server owner for a chat token"></label>'
 by('notice').textContent='Messages are processed by this server’s AI providers and online tools. AI answers can be wrong.'
 by('token').oninput=function(e){token=e.target.value.trim();session=undefined;review=undefined;setSend()}
 addressed(by('name').textContent)
 fetch('/auth/me').then(function(r){return r.json()}).then(function(me){
  if(!me.sso)return
  info.sso=!!me.user
  if(me.user){
   access.hidden=true
   var account=by('account');account.hidden=false;account.append('Signed in as '+me.user+' · ')
   var out=document.createElement('a');out.href='/logout';out.textContent='Sign out';account.append(out)
  }else{access.replaceChildren();var a=document.createElement('a');a.href='/login';a.textContent='Sign in with your work account to chat';access.append(a)}
  setSend()
 }).catch(function(){})
 setSend();entry.focus()
}
</script></body></html>`

// Source lines an autonomous agent's answer ends with ("Source · title → address"), taken out of the text so the chat
// can show them as links under the answer. Used by the chat page and the Studio test panel.
function answerSources(text){
 var sources=[],keep=[]
 String(text==null?'':text).split('\n').forEach(function(line){
  var m=/^Source · (.+) → (https?:\/\/[^\s<>"']+)$/.exec(line)
  if(m&&sources.length<6)sources.push({title:m[1],url:m[2]});else if(!m)keep.push(line)
 })
 return {text:keep.join('\n').replace(/\s+$/,''),sources:sources}
}
// Images in a paste, such as a copy from the Snipping Tool, as files with a readable name. Used by the chat page and the
// Studio test panel.
// Any recording or audio file the browser can play, as 16 kHz mono WAV: what Whisper reads without converting, and
// small enough for ten minutes in 20 MB. Used by the chat page and Studio's Test panel alike.
async function audioToWav(file){
 var Context=window.AudioContext||window.webkitAudioContext,context=new Context(),audio
 try{audio=await context.decodeAudioData(await file.arrayBuffer())}
 catch(e){throw Error(file.name+' could not be played. Attach MP3, M4A, WAV, OGG, FLAC or WebM audio.')}
 finally{context.close()}
 if(audio.duration>600)throw Error(file.name+' is longer than ten minutes. Shorten it, or split it into parts.')
 var rate=16000,offline=new OfflineAudioContext(1,Math.max(1,Math.ceil(audio.duration*rate)),rate),source=offline.createBufferSource()
 source.buffer=audio;source.connect(offline.destination);source.start()
 var pcm=(await offline.startRendering()).getChannelData(0),out=new DataView(new ArrayBuffer(44+pcm.length*2))
 var text=function(at,s){for(var i=0;i<s.length;i++)out.setUint8(at+i,s.charCodeAt(i))}
 text(0,'RIFF');out.setUint32(4,36+pcm.length*2,true);text(8,'WAVEfmt ');out.setUint32(16,16,true);out.setUint16(20,1,true);out.setUint16(22,1,true)
 out.setUint32(24,rate,true);out.setUint32(28,rate*2,true);out.setUint16(32,2,true);out.setUint16(34,16,true);text(36,'data');out.setUint32(40,pcm.length*2,true)
 for(var i=0;i<pcm.length;i++){var v=Math.max(-1,Math.min(1,pcm[i]));out.setInt16(44+i*2,v<0?v*0x8000:v*0x7fff,true)}
 return new File([out.buffer],file.name.replace(/\.[^.]+$/,'')+'.wav',{type:'audio/wav'})
}
// A video as what any model that sees images can take: contact sheets of nine frames each, spread over the video and
// marked with their time, and the soundtrack as 16 kHz WAV for transcription. room is how many sheets fit (a sheet
// covers about a minute and a half); sound is false when the agent takes no audio or the video has none. Used by the
// chat page and Studio's Test panel alike.
async function videoParts(file,room,sound){
 var bad=file.name+' could not be played. Attach MP4, WebM or MOV video.'
 if(file.size>500e6)throw Error(file.name+' is larger than 500 MB. Shorten it, or split it into parts.')
 var url=URL.createObjectURL(file),video=document.createElement('video')
 video.muted=true;video.preload='auto';video.playsInline=true
 var wait=function(name){return new Promise(function(ok,no){
  var done=function(e){video.removeEventListener(name,done);video.removeEventListener('error',fail);ok(e)}
  var fail=function(){video.removeEventListener(name,done);no(Error(bad))}
  video.addEventListener(name,done);video.addEventListener('error',fail)})}
 try{
  var ready=wait('loadeddata');video.src=url;await ready
  // A recording made in a browser may not state its length until the player looks for its end.
  if(video.duration===Infinity){var end=wait('seeked');video.currentTime=1e7;await end}
  var length=video.duration
  if(!isFinite(length)||length<=0||!video.videoWidth)throw Error(bad)
  if(length>600)throw Error(file.name+' is longer than ten minutes. Shorten it, or split it into parts.')
  var count=Math.max(1,Math.min(room,Math.ceil(length/90))),frames=count*9,stem=file.name.replace(/\.[^.]+$/,'')
  var scale=Math.min(1,512/video.videoWidth,512/video.videoHeight),w=Math.round(video.videoWidth*scale),h=Math.round(video.videoHeight*scale)
  var clock=function(t){t=Math.floor(t);return Math.floor(t/60)+':'+String(t%60).padStart(2,'0')},sheets=[]
  for(var s=0;s<count;s++){
   var canvas=document.createElement('canvas'),g=canvas.getContext('2d'),first=0,last=0
   canvas.width=w*3;canvas.height=h*3;g.fillStyle='#000';g.fillRect(0,0,canvas.width,canvas.height)
   g.font='bold '+Math.max(14,Math.round(h/12))+'px sans-serif';g.textBaseline='top'
   for(var i=0;i<9;i++){
    var at=Math.min(length-0.05,length*(s*9+i+0.5)/frames),seek=wait('seeked')
    video.currentTime=Math.max(0,at);await seek
    var x=(i%3)*w,y=Math.floor(i/3)*h,label=clock(at),pad=Math.round(h/40)+2
    g.drawImage(video,x,y,w,h)
    var tw=g.measureText(label).width,th=Math.max(14,Math.round(h/12))
    g.fillStyle='rgba(0,0,0,.7)';g.fillRect(x+pad,y+pad,tw+pad*2,th+pad*2);g.fillStyle='#fff';g.fillText(label,x+pad*2,y+pad*2)
    if(i===0)first=at;last=at
   }
   var blob=await new Promise(function(ok){canvas.toBlob(ok,'image/jpeg',0.82)})
   sheets.push(new File([blob],stem+' · frames '+clock(first)+'–'+clock(last)+'.jpg',{type:'image/jpeg'}))
  }
  var audio=null
  if(sound)try{var wav=await audioToWav(file);audio=new File([wav],stem+' · sound.wav',{type:'audio/wav'})}catch(e){}
  return {sheets:sheets,sound:audio,seconds:length}
 }finally{video.removeAttribute('src');video.load();URL.revokeObjectURL(url)}
}
function pastedImages(data){
 var list=[],stamp=new Date().toTimeString().slice(0,8).replace(/:/g,''),items=(data&&data.items)||[]
 for(var i=0;i<items.length;i++){
  var item=items[i];if(item.kind!=='file'||!/^image\/(png|jpeg|webp|gif)$/.test(item.type))continue
  var f=item.getAsFile();if(!f)continue
  list.push(new File([f],'Pasted image '+stamp+(list.length?'-'+(list.length+1):'')+'.'+f.type.split('/')[1].replace('jpeg','jpg'),{type:f.type}))
 }
 return list
}
// Up to three suggested first messages: the examples and sample question the builder wrote for people to see. Test
// questions stay out, as they may hold private details.
function chatStarters(project){
 // Suggested questions the builder chose in the chat page design come first.
 if(Array.isArray(project?.page?.starters)&&project.page.starters.length)return project.page.starters.filter(t=>typeof t==='string'&&t.trim()).map(t=>t.trim().slice(0,200)).slice(0,1)
 const seen=new Set()
 return [...(Array.isArray(project?.examples)?project.examples:[]),project?.sample]
   .map(t=>typeof t==='string'?t.trim():'').filter(t=>t&&t.length<=200&&!/^(?:what can you help me with|hello)[?!. ]*$/i.test(t)&&!seen.has(t)&&seen.add(t)).slice(0,1)
}
// design is the builder's chat page design (pageDesign): title, logo, greeting, intro line, language and light or dark.
// "preview" is the same page for the Studio preview, without a connection.
// speech: speechSettings(project), or null when answers are not read aloud.
// choices: createWorkflow.adjustable(project), the tools and skills people may change, or null; with automations, the
// automationNotes people see but cannot change.
function chatPage(mode,scripts='',name='Agent',starters=[],accepts=['images','pdf'],design={},speech=null,choices=null){
 const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
 const d=design||{}
 const title=typeof d.title==='string'&&d.title.trim()?d.title.trim().slice(0,60):name
 const logo=typeof d.logo==='string'&&/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(d.logo)?d.logo:''
 const greeting=typeof d.greeting==='string'&&d.greeting.trim()?d.greeting.trim().slice(0,80):''
 const intro=typeof d.intro==='string'&&d.intro.trim()?d.intro.trim().slice(0,240):''
 // The page's language: one the designer chose, or '' to follow each reader's browser. The page carries the
 // translations it may need and translates what it draws; a chosen language is also written into the page itself.
 const i18n=typeof translatePage==='function'?{pickLanguage,textTranslator,translatePage,uiLanguages}:require('./i18n')
 const catalogs=typeof chatPageText==='object'?chatPageText:i18n.chatPageText
 const language=typeof d.language==='string'&&Object.hasOwn(i18n.uiLanguages,d.language)?d.language:''
 const shown=language||(mode==='preview'?i18n.pickLanguage('',null,Object.keys(i18n.uiLanguages)):'en')
 const carried=language?(catalogs[language]?{[language]:catalogs[language]}:{}):catalogs
 const tr=catalogs[shown]?i18n.textTranslator(catalogs[shown]):()=>null
 const say=s=>tr(s)??s
 // The preview only shows the page, so it has no script.
 let page=mode==='preview'?chatPageTemplate.replace(/<script>[\s\S]*<\/script>/,''):chatPageTemplate
 if(shown!=='en'){
   const at=page.indexOf('<body'),end=page.indexOf('<script>',at)<0?page.length:page.indexOf('<script>',at)
   page=page.slice(0,at)+page.slice(at,end).replace(/>([^<>]+)</g,(m,t)=>'>'+say(t)+'<')
     .replace(/\b(placeholder|title|aria-label)="([^"]*)"/g,(m,a,t)=>a+'="'+say(t)+'"')+page.slice(end)
   page=page.replace('<html lang="en">','<html lang="'+shown+'">')
 }
 if(d.theme==='light')page=page.replace('@media(prefers-color-scheme:dark){','@media not all{')
 if(d.theme==='dark')page=page.replace('@media(prefers-color-scheme:dark){','@media all{')
 return page.replace('__MODE__',['server','preview'].includes(mode)?mode:'local').replace('__TITLE__',esc(title)).replace(/__NAME__/g,()=>esc(title))
   .replace('__MARK__',()=>logo?'<img class="logo" src="'+logo+'" alt="">':'<span class="mark" aria-hidden="true"></span>')
   .replace('__LOGOBIG__',()=>logo?'<img class="logoBig" src="'+logo+'" alt="">':'')
   .replace('__CUSTOM__',greeting?' data-custom translate="no"':'').replace('__GREETING__',()=>esc(greeting||say('How can I help?')))
   .replace('__INTRO_HIDDEN__',intro?'':' hidden').replace('__INTRO__',()=>esc(intro))
   .replace('__STARTERS__',()=>esc(JSON.stringify(starters))).replace('__STARTER_BUTTONS__',()=>starters.map(t=>'<button type="button" title="'+esc(t)+'">'+esc(t)+'</button>').join(''))
   .replace('__ACCEPTS__',()=>esc(JSON.stringify(accepts))).replace('__CHOICES__',()=>choices?esc(JSON.stringify({tools:choices.tools||[],skills:choices.skills||[],...(choices.automations?.length?{automations:choices.automations}:{})})):'').replace('__TUNE_HIDDEN__',choices&&mode==='preview'?'':' hidden').replace('__UILANG__',language)
   .replace('__SPEAK__',()=>speech?esc(JSON.stringify({engine:speech.engine==='OpenAI'?'server':'device',auto:!!speech.auto})):'')
   .replace('/*SCRIPTS*/',()=>scripts+'\n'+(Object.keys(carried).length?[i18n.pickLanguage,i18n.textTranslator,i18n.answerTranslator,i18n.translatePage].join('\n')+'\nvar chatPageText='+JSON.stringify(carried).replace(/</g,'\\u003c')+'\n':'')+pastedImages.toString()+'\n'+answerSources.toString()+'\n'+audioToWav.toString()+'\n'+videoParts.toString()+'\n'+(typeof speakableText==='function'?speakableText:require('./attachments').speakableText).toString())
}
if(typeof module!=='undefined')module.exports={chatPage,pastedImages,chatStarters,answerSources,audioToWav}
