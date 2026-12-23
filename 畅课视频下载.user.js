// ==UserScript==
// @name         畅课视频下载
// @namespace    https://tronclass.video/
// @version      1.1.0
// @description  畅课（一网畅学/TronClass）直播回放视频下载：在回放详情页右下角列出该场次各机位视频，一键下载 mp4
// @author       畅课视频下载
// @match        https://*/*
// @grant        GM_xmlhttpRequest
// @grant        GM_download
// @connect      *
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    const PANEL_ID = 'tc-video-dl-panel';
    const LS_POS = 'tcvd_panel_pos';
    const LS_COLLAPSE = 'tcvd_panel_collapsed';
    const DEBUG = false;
    let panel = null;
    let lastKey = '';

    function log() {
        if (DEBUG) console.log.apply(console, ['[畅课视频下载]'].concat([].slice.call(arguments)));
    }

    function removePanel() {
        if (panel) {
            try { panel.remove(); } catch (e) { }
            panel = null;
        }
        lastKey = '';
    }

    // 匹配：.../live-activities#/活动ID/detail
    function matchActivity() {
        const m = (location.pathname + location.hash).match(/\/live-activities#\/(\d+)\/detail/);
        return m ? m[1] : null;
    }

    function safeName(s) {
        return String(s || 'video').replace(/[\\/:*?"<>|\r\n\t]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80) || 'video';
    }

    // 备用方案：用 GM_xmlhttpRequest 拿 blob 再触发浏览器保存
    function downloadByBlob(v, name, btn) {
        btn.textContent = '备用下载…';
        GM_xmlhttpRequest({
            method: 'GET',
            url: v.url,
            responseType: 'blob',
            headers: { 'Referer': location.origin + '/' },
            onprogress: function (e) {
                if (e.lengthComputable && e.total) {
                    btn.textContent = Math.round(e.loaded / e.total * 100) + '%';
                }
            },
            onload: function (r) {
                if (r.status >= 200 && r.status < 300 && r.response) {
                    const a = document.createElement('a');
                    a.href = URL.createObjectURL(r.response);
                    a.download = name;
                    a.style.display = 'none';
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    setTimeout(function () { URL.revokeObjectURL(a.href); }, 120000);
                    btn.textContent = '完成';
                } else {
                    btn.textContent = '失败 ' + r.status;
                }
                btn.disabled = false;
            },
            onerror: function () {
                btn.textContent = '网络错误';
                btn.disabled = false;
            },
            ontimeout: function () {
                btn.textContent = '超时';
                btn.disabled = false;
            }
        });
    }

    // 首选：GM_download 直接交给浏览器下载（流式写盘，内存占用小）
    function startDownload(v, name, btn, onStarted) {
        btn.disabled = true;
        btn.textContent = '准备…';
        try {
            GM_download({
                url: v.url,
                name: name,
                headers: { 'Referer': location.origin + '/' },
                onprogress: function (e) {
                    if (e.lengthComputable && e.total) {
                        btn.textContent = Math.round(e.loaded / e.total * 100) + '%';
                    } else {
                        btn.textContent = '下载中';
                    }
                },
                onload: function () {
                    btn.textContent = '完成';
                    btn.disabled = false;
                },
                onerror: function (err) {
                    log('GM_download error', err);
                    downloadByBlob(v, name, btn);
                },
                ontimeout: function () {
                    downloadByBlob(v, name, btn);
                }
            });
            if (onStarted) setTimeout(onStarted, 300);
        } catch (e) {
            downloadByBlob(v, name, btn);
        }
    }

    async function run() {
        const activityId = matchActivity();
        if (!activityId) { removePanel(); return; }
        if (panel && lastKey === activityId) return;

        removePanel();
        lastKey = activityId;

        panel = document.createElement('div');
        panel.id = PANEL_ID;
        panel.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;width:304px;max-height:60vh;overflow:hidden;display:flex;flex-direction:column;background:#fff;color:#222;border:1px solid #d0d7de;border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.18);font:12px/1.5 -apple-system,"Microsoft YaHei",sans-serif;text-align:left;';

        const header = document.createElement('div');
        header.title = '按住可拖动位置，点击可折叠/展开';
        header.style.cssText = 'flex:none;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;background:#2da44e;color:#fff;border-radius:10px 10px 0 0;font-weight:600;cursor:move;user-select:none;white-space:nowrap;';
        const title = document.createElement('span');
        title.textContent = '畅课视频下载 · ' + activityId;
        const toggle = document.createElement('span');
        toggle.textContent = '－';
        toggle.style.cssText = 'flex:none;padding:0 4px;';
        header.appendChild(title);
        header.appendChild(toggle);

        const body = document.createElement('div');
        body.style.cssText = 'flex:1;overflow:auto;padding:6px 10px;';
        const status = document.createElement('div');
        status.style.cssText = 'color:#666;font-size:12px;margin-bottom:4px;';
        status.textContent = '正在获取回放视频列表…';
        body.appendChild(status);

        panel.appendChild(header);
        panel.appendChild(body);
        document.documentElement.appendChild(panel);

        // 恢复上次位置
        try {
            const p = JSON.parse(localStorage.getItem(LS_POS) || 'null');
            if (p && typeof p.left === 'number' && typeof p.top === 'number') {
                panel.style.left = Math.max(0, Math.min(p.left, innerWidth - 80)) + 'px';
                panel.style.top = Math.max(0, Math.min(p.top, innerHeight - 40)) + 'px';
                panel.style.right = 'auto';
                panel.style.bottom = 'auto';
            }
        } catch (e) { }

        let collapsed = false;
        function setCollapsed(v) {
            collapsed = !!v;
            body.style.display = collapsed ? 'none' : 'block';
            panel.style.width = collapsed ? 'auto' : '304px';
            toggle.textContent = collapsed ? '＋' : '－';
            try { localStorage.setItem(LS_COLLAPSE, collapsed ? '1' : '0'); } catch (e) { }
        }
        try { if (localStorage.getItem(LS_COLLAPSE) === '1') setCollapsed(true); } catch (e) { }

        // 拖动 + 点击折叠（移动小于 4px 视为点击）
        let downInfo = null;
        header.addEventListener('mousedown', function (e) {
            if (e.button !== 0) return;
            const r = panel.getBoundingClientRect();
            downInfo = { x: e.clientX, y: e.clientY, left: r.left, top: r.top, moved: false };
            e.preventDefault();
        });
        document.addEventListener('mousemove', function (e) {
            if (!downInfo) return;
            const dx = e.clientX - downInfo.x, dy = e.clientY - downInfo.y;
            if (!downInfo.moved && Math.sqrt(dx * dx + dy * dy) < 4) return;
            downInfo.moved = true;
            let nx = downInfo.left + dx, ny = downInfo.top + dy;
            nx = Math.max(0, Math.min(nx, innerWidth - 80));
            ny = Math.max(0, Math.min(ny, innerHeight - 36));
            panel.style.left = nx + 'px';
            panel.style.top = ny + 'px';
            panel.style.right = 'auto';
            panel.style.bottom = 'auto';
        });
        document.addEventListener('mouseup', function () {
            if (!downInfo) return;
            const moved = downInfo.moved;
            downInfo = null;
            if (!moved) {
                setCollapsed(!collapsed);
            } else {
                try { localStorage.setItem(LS_POS, JSON.stringify({ left: panel.offsetLeft, top: panel.offsetTop })); } catch (e) { }
            }
        });

        try {
            const res = await fetch(location.origin + '/api/activities/' + activityId, { credentials: 'include' });
            if (!res.ok) {
                status.textContent = '接口返回 HTTP ' + res.status + '（可能登录已过期或该页面不支持）';
                return;
            }
            const j = await res.json();
            const d = (j.data && j.data.external_live_detail) || j.external_live_detail || {};
            const vids = (d.replay_videos || []).filter(function (v) { return v && v.url; });
            const actTitle = j.title || d.name || ('activity_' + activityId);

            if (!vids.length) {
                status.textContent = '没有找到回放视频（可能直播尚未结束、还没有生成回放，或老师未开放回放）';
                return;
            }

            status.textContent = '共 ' + vids.length + ' 个机位，点击下载：';
            vids.forEach(function (v, i) {
                const row = document.createElement('div');
                row.style.cssText = 'display:flex;align-items:center;gap:6px;padding:4px 0;border-top:1px solid #f0f0f0;';

                const nameDiv = document.createElement('div');
                nameDiv.style.cssText = 'flex:1;word-break:break-all;font-size:12px;';
                nameDiv.textContent = (i + 1) + '. [' + (v.camera_type || '未知') + '] ' + (v.camera_id || '');

                const open = document.createElement('a');
                open.textContent = '打开';
                open.href = v.url;
                open.target = '_blank';
                open.rel = 'noopener';
                open.title = '在新标签页打开视频（可右键另存）';
                open.style.cssText = 'flex:none;font-size:12px;color:#0969da;text-decoration:underline;';

                const btn = document.createElement('button');
                btn.textContent = '下载';
                btn.style.cssText = 'flex:none;padding:1px 9px;border:1px solid #2da44e;border-radius:6px;background:#2da44e;color:#fff;cursor:pointer;font-size:12px;';

                const fileName = safeName(actTitle + '_' + (v.camera_type || ('cam' + i)) + '_' + (v.camera_id || i)) + '.mp4';
                btn.addEventListener('click', function (ev) {
                    ev.preventDefault();
                    ev.stopPropagation();
                    // 开始下载后自动折叠面板，避免挡住视频
                    startDownload(v, fileName, btn, function () { setCollapsed(true); });
                });

                row.appendChild(nameDiv);
                row.appendChild(open);
                row.appendChild(btn);
                body.appendChild(row);
            });

            const tip = document.createElement('div');
            tip.style.cssText = 'margin-top:6px;color:#999;font-size:11px;';
            tip.textContent = '提示：下载到浏览器默认下载目录；若被暂停/拦截，到 chrome://downloads 点继续或“保留”。点击标题栏可折叠，按住标题栏可拖动。';
            body.appendChild(tip);
        } catch (e) {
            status.textContent = '获取视频列表失败：' + e.message;
        }
    }

    window.addEventListener('hashchange', function () { setTimeout(run, 400); });
    window.addEventListener('popstate', function () { setTimeout(run, 400); });
    setTimeout(run, 700);
})();
