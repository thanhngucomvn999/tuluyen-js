// ==== MODULE HEADER ====
// MODULE: 04-ui-panel.js
// Giao diện panel
// ------------------------------------------------------------
// HTML + CSS của panel 6 tab, các thẻ, bảng log, kéo/thu gọn panel.
// Tạo ra #zaka-panel và các phần tử mà 05-dom-refs.js tham chiếu.
// ==== END MODULE HEADER ====
    // ==========================================
    // 1. GIAO DIỆN (UI)
    // ==========================================
    const panel = document.createElement('div');
    panel.style.cssText = `
        position: fixed; top: 64px; right: 18px; width: 380px; max-width: calc(100vw - 20px);
        background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 14px;
        box-shadow: 0 18px 44px rgba(15,23,42,.18), 0 2px 8px rgba(15,23,42,.06); z-index: 99999;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
        font-size: 12px; line-height: 1.45; color: #0f172a; overflow: hidden;
        display: flex; flex-direction: column;
    `;

    // CSS dùng chung — gom 1 lần, dùng class thay vì inline style (nhẹ DOM, đổi giao diện nhanh)
    if (!document.getElementById('zaka-ui-style')) {
        const st = document.createElement('style');
        st.id = 'zaka-ui-style';
        st.textContent = `
            /* ===== V12.0 — giao diện sạch: nền sáng, viền mảnh, chữ rõ ===== */
            #zaka-panel .zhead{background:linear-gradient(135deg,#4f46e5 0%,#6366f1 100%);color:#fff;padding:10px 12px;display:flex;align-items:center;gap:8px;cursor:move;user-select:none}
            #zaka-panel .zhead .zt{flex:1;min-width:0;font-size:12px;font-weight:700;letter-spacing:.2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
            #zaka-panel .zhead .zver{font:700 9px/1 -apple-system,"Segoe UI",Arial;background:rgba(255,255,255,.2);border-radius:20px;padding:2px 7px;margin-left:6px;vertical-align:1px}
            #zaka-panel .zhead button{background:rgba(255,255,255,.16);color:#fff;border:0;border-radius:7px;width:26px;height:24px;cursor:pointer;font-weight:700;font-size:14px;line-height:1}
            #zaka-panel .zhead button:hover{background:rgba(255,255,255,.32)}

            #ztabs{display:flex;gap:2px;padding:6px 6px 0;background:#fff;border-bottom:1px solid #e2e8f0}
            #zaka-panel .ztab{flex:1;padding:7px 2px;border:0;border-radius:8px 8px 0 0;background:transparent;color:#64748b;font:600 10px/1.2 -apple-system,"Segoe UI",Arial;cursor:pointer;white-space:nowrap;transition:background .15s,color .15s}
            #zaka-panel .ztab:hover{background:#f1f5f9;color:#334155}
            #zaka-panel .ztab.on{background:#eef2ff;color:#4f46e5;box-shadow:inset 0 -2px 0 #4f46e5}
            #zaka-panel .zpane{display:none}
            #zaka-panel .zpane.on{display:block}

            #zaka-panel .zb{width:100%;padding:8px;border:0;border-radius:9px;color:#fff;background:#64748b;font:600 11.5px/1.25 -apple-system,"Segoe UI",Arial;cursor:pointer;transition:filter .15s,transform .05s,background .15s}
            #zaka-panel .zb:hover:not(:disabled){filter:brightness(1.07)}
            #zaka-panel .zb:active:not(:disabled){transform:translateY(1px)}
            #zaka-panel .zb:disabled{opacity:.45;cursor:not-allowed}
            #zaka-panel .b-pri{background:#4f46e5}
            #zaka-panel .b-ok{background:#059669}
            #zaka-panel .b-info{background:#0891b2}
            #zaka-panel .b-warn{background:#d97706}
            #zaka-panel .b-danger{background:#dc2626}
            #zaka-panel .b-dark{background:#334155}
            #zaka-panel .b-alt{background:#7c3aed}
            #zaka-panel .b-ghost{background:#f1f5f9;color:#334155;border:1px solid #e2e8f0}
            #zaka-panel .b-ghost:hover:not(:disabled){background:#e2e8f0}

            #zaka-panel .zg{display:flex;gap:6px;margin-bottom:6px}
            #zaka-panel .zg>.zb{flex:1}
            #zaka-panel .zcard{background:#fff;border:1px solid #e2e8f0;border-radius:11px;padding:10px;margin-bottom:8px;box-shadow:0 1px 2px rgba(15,23,42,.04)}
            #zaka-panel .zcard>b{display:block;font-size:11.5px;font-weight:700;color:#0f172a;margin-bottom:2px}
            #zaka-panel .zcard-info{background:#f5f7ff;border-color:#dbe3fe}
            #zaka-panel .zcard-warn{background:#fffbeb;border-color:#fde68a}

            #zaka-panel .zmt{display:block;margin:8px 0 3px;font-size:11px;font-weight:600;color:#334155}
            #zaka-panel .zlbl{font-size:11px;font-weight:600;color:#475569;margin-bottom:4px}
            #zaka-panel .zrow{display:flex;align-items:center;gap:6px;justify-content:space-between;margin-bottom:5px}
            #zaka-panel .zsub{font-size:11.5px;color:#334155;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
            #zaka-panel .zqid{font-size:9px;color:#94a3b8;max-width:48%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
            #zaka-panel .zsmall{font-size:10.5px;color:#64748b;justify-content:flex-start;flex-wrap:wrap;gap:4px}
            #zaka-panel .zchips{display:flex;gap:5px;align-items:center;margin-bottom:7px;flex-wrap:wrap}
            #zaka-panel .zchip{background:#f1f5f9;color:#475569;border:1px solid #e2e8f0;border-radius:20px;padding:2px 8px;font:600 10px/1.5 -apple-system,"Segoe UI",Arial;cursor:default}
            #zaka-panel .zchip.h-ok{background:#ecfdf5;color:#047857;border-color:#a7f3d0}
            #zaka-panel .zchip.h-warn{background:#fffbeb;color:#b45309;border-color:#fcd34d}
            #zaka-panel .zchip.h-err{background:#fef2f2;color:#b91c1c;border-color:#fecaca}
            #zaka-panel .zlink{margin-left:auto;background:none;border:0;color:#4f46e5;font:700 10px -apple-system,"Segoe UI",Arial;cursor:pointer;padding:0}
            #zaka-panel .zmode{flex:1;padding:8px 6px;border:1.5px solid #e2e8f0;border-radius:10px;cursor:pointer;font:700 11px/1.3 -apple-system,"Segoe UI",Arial;background:#fff;color:#475569;transition:border-color .15s,background .15s,color .15s}
            #zaka-panel .zmode:hover{border-color:#c7d2fe}
            #zaka-panel .zmode.on{background:#4f46e5;color:#fff;border-color:#4f46e5}
            #zaka-panel .zmode span{font-weight:400;font-size:9px;opacity:.85}
            #zaka-panel .zgrid{display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:10px;color:#475569}
            #zaka-panel .zgrid label{display:block}
            #zaka-panel .znum{width:100%;padding:4px 5px;border:1px solid #cbd5e1;border-radius:7px;font-size:11px;margin-top:2px}

            #zaka-panel input:not([type="checkbox"]):not([type="radio"]):not([type="file"]),
            #zaka-panel select,#zaka-panel textarea{background:#fff;border:1px solid #cbd5e1!important;border-radius:8px!important;padding:6px 7px!important;font:11.5px -apple-system,"Segoe UI",Arial;color:#0f172a;outline:none;transition:border-color .15s,box-shadow .15s}
            #zaka-panel input:focus,#zaka-panel select:focus,#zaka-panel textarea:focus{border-color:#818cf8!important;box-shadow:0 0 0 3px rgba(99,102,241,.14)}

            #zaka-panel .zlist{max-height:220px;overflow:auto;border:1px solid #e2e8f0;border-radius:9px;background:#fff}
            #zaka-panel .zitem{padding:6px 8px;border-bottom:1px solid #f1f5f9;cursor:pointer;font-size:11px;line-height:1.35}
            #zaka-panel .zitem:hover{background:#f8fafc}
            #zaka-panel .zitem.sel{background:#eef2ff;box-shadow:inset 3px 0 0 #4f46e5}
            #zaka-panel .zitem .t{color:#1e293b;word-break:break-word}
            #zaka-panel .zmitem{display:flex;align-items:center;gap:5px;padding:4px 6px;border-bottom:1px solid #f1f5f9;font-size:11px}
            #zaka-panel .zmitem.off{opacity:.45}
            #zaka-panel .zmn{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#1e293b}
            #zaka-panel .zmb{font-size:8px;font-weight:700;color:#fff;background:#4f46e5;border-radius:4px;padding:1px 4px;white-space:nowrap}
            #zaka-panel .zmb.warn{background:#d97706}
            #zaka-panel .zmico{background:#fff;border:1px solid #e2e8f0;border-radius:6px;font:10px -apple-system,"Segoe UI",Arial;padding:1px 4px;cursor:pointer;color:#475569}
            #zaka-panel .zmico:hover{background:#eef2ff;border-color:#c7d2fe}
            #zaka-panel .zbadge{display:inline-block;padding:0 4px;border-radius:4px;font-size:9px;font-weight:700;color:#fff;margin-right:4px}
            #zaka-panel .zmuted{font-size:10px;color:#94a3b8;line-height:1.4}
            #zaka-panel .zstats{display:flex;gap:5px;flex-wrap:wrap;font-size:10px;color:#475569;margin-top:3px}
            #zaka-panel .zstat{background:#f1f5f9;border-radius:6px;padding:2px 6px}
            #zaka-panel .zlogline{padding:2px 0;border-bottom:1px solid #f8fafc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font:10px Consolas,Menlo,monospace}
            #zaka-panel details>summary{cursor:pointer;font-size:11px;font-weight:600;color:#334155;outline:none}
            #zaka-panel code{background:#f1f5f9;border-radius:4px;padding:0 3px;font-size:9.5px}

            /* ===== báo cáo kiểm tra ===== */
            #zaka-panel .zdg{display:flex;gap:7px;padding:6px 8px;border-bottom:1px solid #f1f5f9;font-size:10.5px;line-height:1.4}
            #zaka-panel .zdg:last-child{border-bottom:0}
            #zaka-panel .zdg .d{width:7px;height:7px;border-radius:50%;margin-top:5px;flex:none;background:#cbd5e1}
            #zaka-panel .zdg.ok .d{background:#10b981}
            #zaka-panel .zdg.warn .d{background:#f59e0b}
            #zaka-panel .zdg.err .d{background:#ef4444}
            #zaka-panel .zdg .n{font-weight:700;color:#0f172a}
            #zaka-panel .zdg .v{color:#475569;word-break:break-word}
            #zaka-panel .zdg .f{color:#94a3b8;font-size:9.5px;margin-top:2px}

            /* ===== thanh trạng thái ===== */
            #zaka-panel .zstat-bar{border-top:1px solid #e2e8f0;padding:6px 10px;background:#fff}
            #zaka-panel .zstat-bar #status-msg{font-size:11px;text-align:center;color:#334155;word-wrap:break-word;min-height:14px}
            #zaka-panel .zstat-bar #status-sub{font-size:10px;text-align:center;color:#94a3b8;word-wrap:break-word;min-height:12px}
        `;
        document.head.appendChild(st);
    }
    panel.id = 'zaka-panel';

    panel.innerHTML = `
        <div id="drag-header" class="zhead">
            <span class="zt">⚡ ONLUYEN AI TOOL<span class="zver">V13.0</span></span>
            <button id="zmin" title="Thu gọn / mở rộng">–</button>
        </div>
        <div id="ztabs">
            <button class="ztab on" data-tab="run">📊 Tổng</button>
            <button class="ztab" data-tab="config">⚙ Cấu hình</button>
            <button class="ztab" data-tab="model">🤖 Model</button>
            <button class="ztab" data-tab="import">📥 Import</button>
            <button class="ztab" data-tab="tool">🧰 Tool</button>
            <button class="ztab" data-tab="log">📋 Log</button>
        </div>
        <div id="zbody" style="padding:9px;overflow-y:auto;max-height:74vh;">

            <!-- ============ TAB 1: TỔNG QUAN ============ -->
            <div class="zpane on" data-pane="run">
                <div class="zrow">
                    <div class="zsub">Môn: <b id="display-subject" style="color:#0056b3;">Đang tải...</b></div>
                    <div id="display-qid" class="zqid">—</div>
                </div>

                <div class="zchips">
                    <span class="zchip" id="chip-src">📥 API JSON</span>
                    <span class="zchip" id="chip-send">🖱 Bấm màn hình</span>
                    <span class="zchip" id="chip-health" title="Bấm để kiểm tra hệ thống">🩺 Chưa kiểm tra</span>
                    <button class="zlink" id="chip-cfg">Đổi ›</button>
                </div>

                <button id="btn-auto" class="zb" style="padding:10px;font-size:12.5px;margin-bottom:8px;background:${autoMode ? '#059669' : '#64748b'};">
                    ${autoMode ? '⏸ Tự động: BẬT (bấm để tắt)' : '▶ Tự động: TẮT (bấm để bật)'}
                </button>

                <div class="zrow zsmall">
                    <span>Quét</span>
                    <input type="number" id="cfg-scan" value="3" min="1" max="30" style="width:42px;padding:2px;border:1px solid #ccc;border-radius:3px;">
                    <span>giây · chờ sau khi gửi</span>
                    <input type="number" id="cfg-delay" value="0" min="0" max="30" style="width:38px;padding:2px;border:1px solid #ccc;border-radius:3px;">
                    <span>giây</span>
                </div>

                <button id="btn-import" class="zb b-info" style="padding:9px;font-size:12px;margin-bottom:7px;">📥 Tải &amp; Phân Tích (Bước 1)</button>

                <div id="answer-section" style="display:none;">
                    <div style="font-weight:bold;margin-bottom:5px;font-size:12px;">Trả lời thủ công (tuỳ chọn):</div>
                    <div id="answer-input-container" style="margin-bottom:8px;"></div>
                    <button id="btn-advance" class="zb b-danger" style="padding:10px;font-size:13px;margin-bottom:5px;">🚀 Giải &amp; Chuyển Câu</button>
                    <div id="advance-hint" class="zmuted" style="text-align:center;">Tự giải → nộp đáp án → Next (khoá thì Bỏ qua)</div>
                </div>

                <div id="zstats" class="zstats"></div>

                <details class="zcard" style="margin-top:7px;padding:5px 7px;">
                    <summary>📋 Log gần đây <span id="log-preview-count" class="zmuted" style="font-weight:normal;"></span></summary>
                    <div id="log-preview" style="margin-top:4px;"></div>
                </details>
            </div>

            <!-- ============ TAB 2: CẤU HÌNH ============ -->
            <div class="zpane" data-pane="config">
                <div class="zcard zcard-info" style="border-color:#b9d2f7;">
                    <div class="zlbl">① Nguồn câu hỏi</div>
                    <div class="zg" style="margin-bottom:7px;">
                        <button id="src-api" class="zmode">📥 API JSON<br><span>import câu hỏi</span></button>
                        <button id="src-ocr" class="zmode">📸 CHỤP MÀN HÌNH<br><span>đọc chữ → AI</span></button>
                    </div>
                    <div class="zlbl">② Cách nộp đáp án</div>
                    <div class="zg" style="margin-bottom:6px;">
                        <button id="send-click" class="zmode">🖱 BẤM MÀN HÌNH<br><span>tool tự quét &amp; bấm</span></button>
                        <button id="send-api" class="zmode">📡 REQUEST API<br><span>không cần nút web</span></button>
                    </div>
                    <div id="mode-hint" style="font-size:10px;color:#64748b;line-height:1.45;background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:6px 7px;"></div>
                </div>

                <div class="zcard">
                    <b>③ Chuyển câu</b>
                    <select id="cfg-advance" style="width:100%;margin:5px 0 0;padding:4px;border:1px solid #ccc;border-radius:3px;font-size:12px;">
                        <option value="auto">Tự động: Next / TRẢ LỜI trước, khoá thì Bỏ qua</option>
                        <option value="next">Luôn bấm CÂU TIẾP THEO</option>
                        <option value="skip">Luôn bấm BỎ QUA</option>
                    </select>
                    <div class="zmuted" style="margin-top:4px;">Câu điền đáp án: web không có BỎ QUA — tool tự chọn nút phù hợp.</div>
                </div>

                <div class="zcard">
                    <b>④ Câu trả lời ngắn (chế độ 📸 chụp màn hình)</b>
                    <select id="cfg-ocr-text" style="width:100%;margin-top:6px;">
                        <option value="json">📡 Gửi JSON (giống web) — khuyến nghị</option>
                        <option value="dom">🖱 Điền ô web + bấm TRẢ LỜI</option>
                    </select>
                    <div class="zmuted" style="margin-top:5px;">
                        Gửi JSON gửi đúng payload web dùng: 1 ô → <code>["đáp án"]</code>, nhiều ô → mỗi ô một phần tử. Không cần gõ vào ô, không phụ thuộc nút web.<br>
                        Tool luôn kiểm tra lại với server; JSON không nhận mới tự điền ô.
                    </div>
                </div>

                <div class="zcard zcard-warn" style="border-color:#e6d9a2;">
                    <b style="color:#7a5b00;">⏱ THỜI GIAN CHO MODEL FREE</b>
                    <select id="cfg-preset" style="width:100%;padding:4px;border:1px solid #ccc;border-radius:3px;font-size:11px;margin:5px 0;">
                        <option value="fast">⚡ Nhanh: 20s/model · 32s tổng · 0.9s · 2s</option>
                        <option value="balanced">⚖️ Cân bằng: 30s · 45s · 1.2s · 2.5s (khuyến nghị)</option>
                        <option value="stable">🛡 Ổn định: 45s · 70s · 2s · 4s</option>
                        <option value="custom">✍️ Tuỳ chỉnh (sửa ô bên dưới)</option>
                    </select>
                    <div class="zgrid">
                        <label>Chờ 1 model (giây)<input id="cfg-t-ai" type="number" min="5" max="180" step="1" class="znum"></label>
                        <label>Tổng chờ AI (giây)<input id="cfg-t-budget" type="number" min="8" max="300" step="1" class="znum"></label>
                        <label>Bắn thêm model (ms)<input id="cfg-t-hedge" type="number" min="300" max="20000" step="100" class="znum"></label>
                        <label>Chờ web sau bấm (ms)<input id="cfg-t-click" type="number" min="800" max="30000" step="100" class="znum"></label>
                        <label>Model song song (1-4)<input id="cfg-t-par" type="number" min="1" max="4" step="1" class="znum"></label>
                    </div>
                    <label style="display:flex;align-items:flex-start;gap:5px;font-size:10px;color:#5a4a00;margin-top:6px;cursor:pointer;">
                        <input id="cfg-t-auto" type="checkbox" style="margin:2px 0 0;cursor:pointer;">
                        <span>Tự co giãn theo model <b>(lite 0.7× · flash 1× · pro 1.8×)</b></span>
                    </label>
                    <div class="zmuted" style="color:#8a7a30;margin-top:4px;">Giảm "Chờ 1 model" + tăng song song = nhanh hơn nhưng tốn quota free.</div>
                </div>
            </div>

            <!-- ============ TAB 3: MODEL AI ============ -->
            <div class="zpane" data-pane="model">
                <div class="zcard">
                    <b>🔑 Gemini API Key</b>
                    <input type="password" id="cfg-key" placeholder="Dán API key..." style="width:100%;padding:5px;margin:5px 0 0;border:1px solid #ccc;border-radius:3px;font-size:12px;">
                    <b class="zmt">Model chính (tuỳ chọn)</b>
                    <input type="text" id="cfg-model" placeholder="trống = dùng thứ tự list bên dưới" style="width:100%;padding:5px;border:1px solid #ccc;border-radius:3px;font-size:12px;">
                </div>

                <div class="zcard">
                    <b>📄 Import list model (.txt)</b>
                    <div class="zmuted" style="margin:3px 0 5px;">Mỗi dòng 1 model, ví dụ <code>gemini-2.5-flash-lite</code>. Dòng <code>#</code> là ghi chú. Tự lưu.</div>
                    <div class="zg">
                        <button id="mdl-file-btn" class="zb b-ok">📄 File .txt</button>
                        <button id="mdl-paste-btn" class="zb b-warn">📋 Dán list</button>
                    </div>
                    <label style="display:flex;align-items:center;gap:4px;font-size:10px;color:#41586f;margin-top:5px;cursor:pointer;">
                        <input type="checkbox" id="mdl-replace" checked style="margin:0;cursor:pointer;">
                        Thay thế list cũ (bỏ tick = thêm vào list đang có)
                    </label>
                    <input id="mdl-file" type="file" accept=".txt,text/plain" multiple style="display:none;">
                    <div id="mdl-paste-wrap" style="display:none;margin-top:5px;">
                        <textarea id="mdl-paste" placeholder="gemini-3.5-flash-lite&#10;gemini-2.5-flash-lite&#10;..." style="width:100%;height:72px;font-size:11px;padding:5px;border:1px solid #ccc;border-radius:4px;"></textarea>
                        <div class="zg" style="margin-top:5px;">
                            <button id="mdl-paste-ok" class="zb b-ok">Nhập</button>
                            <button id="mdl-paste-cancel" class="zb b-ghost">Huỷ</button>
                        </div>
                    </div>
                    <div id="mdl-msg" class="zmuted" style="margin-top:4px;"></div>
                </div>

                <div class="zcard" style="padding:6px;">
                    <div class="zrow" style="margin-bottom:5px;">
                        <b>🤖 Danh sách model</b>
                        <span id="mdl-count" class="zmuted">0</span>
                    </div>
                    <div id="mdl-list" class="zlist" style="max-height:200px;"></div>
                    <div class="zg" style="margin-top:6px;">
                        <button id="btn-testmodel" class="zb b-warn">🧪 Test tất cả</button>
                        <button id="mdl-export" class="zb b-dark">💾 Xuất .txt</button>
                    </div>
                    <div class="zg">
                        <button id="mdl-reset" class="zb b-ghost" style="color:#212529;">↺ Mặc định</button>
                        <button id="mdl-clear" class="zb b-ghost" style="color:#212529;">🗑 Xoá hết</button>
                    </div>
                    <div class="zmuted">Thứ tự trên = thứ tự thử. Tick = bật. Hết quota tự khoá đúng thời gian Google báo.</div>
                </div>
            </div>

            <!-- ============ TAB 4: IMPORT CÂU HỎI ============ -->
            <div class="zpane" data-pane="import">
                <div class="zcard">
                    <b>📥 IMPORT CÂU HỎI</b>
                    <div class="zmuted" style="margin:3px 0 6px;">Chọn 1 nguồn — mọi nguồn đều đổ vào cùng 1 danh sách bên dưới.</div>
                    <div class="zg">
                        <button id="imp-api" class="zb b-pri">📡 API trang</button>
                        <button id="imp-page" class="zb b-alt">🗂 Dữ liệu trang</button>
                    </div>
                    <div class="zg">
                        <button id="imp-file-btn" class="zb b-ok">📄 File .json</button>
                        <button id="imp-paste-btn" class="zb b-warn">📋 Dán JSON</button>
                    </div>
                    <div class="zg">
                        <button id="imp-ocr" class="zb b-info">📸 Chụp màn hình (OCR)</button>
                    </div>
                    <input id="imp-file" type="file" accept=".json,application/json,text/plain" multiple style="display:none;">
                    <div id="imp-paste-wrap" style="display:none;margin-top:6px;">
                        <textarea id="imp-paste" placeholder="Dán JSON (1 câu, mảng câu hỏi, hoặc nguyên payload API)..." style="width:100%;height:80px;font-size:11px;padding:5px;border:1px solid #ccc;border-radius:4px;"></textarea>
                        <div class="zg" style="margin-top:5px;">
                            <button id="imp-paste-ok" class="zb b-ok">Nhập</button>
                            <button id="imp-paste-cancel" class="zb b-ghost">Huỷ</button>
                        </div>
                    </div>
                    <div id="imp-msg" class="zmuted" style="margin-top:5px;"></div>
                </div>

                <div class="zcard">
                    <div style="display:flex;gap:6px;align-items:center;">
                        <input id="imp-search" type="text" placeholder="Tìm trong danh sách..." style="flex:1;padding:4px 6px;border:1px solid #ccc;border-radius:4px;font-size:11px;">
                        <span id="imp-count" class="zmuted">0 câu</span>
                    </div>
                    <div id="imp-list" class="zlist" style="margin-top:6px;"></div>
                    <div id="imp-detail" class="zmuted" style="margin-top:5px;">Chưa chọn câu nào.</div>
                    <div class="zg" style="margin-top:6px;">
                        <button id="imp-solve" class="zb b-danger">🤖 Giải câu chọn</button>
                        <button id="imp-submit" class="zb b-pri" disabled>📤 Nộp lên web</button>
                    </div>
                    <div class="zg">
                        <button id="imp-copy" class="zb b-dark">📋 Copy đáp án</button>
                        <button id="imp-export" class="zb b-ghost">💾 Xuất JSON</button>
                    </div>
                    <div class="zg">
                        <button id="imp-del" class="zb b-ghost">🗑 Xoá câu chọn</button>
                        <button id="imp-clear" class="zb b-ghost">🧹 Xoá tất cả</button>
                    </div>
                </div>

                <div id="download-section" class="zcard" style="display:none;">
                    <div class="zmuted" style="margin-bottom:5px;">Đã import câu đang mở! Tải về:</div>
                    <div class="zg">
                        <button id="btn-download-raw" class="zb b-info">Raw JSON</button>
                        <button id="btn-download-clean" class="zb b-ghost">Clean JSON</button>
                    </div>
                </div>
            </div>

            <!-- ============ TAB 5: CÔNG CỤ ============ -->
            <div class="zpane" data-pane="tool">
                <div class="zcard">
                    <div class="zrow" style="margin-bottom:4px;">
                        <b>🩺 Kiểm tra hệ thống</b>
                        <span id="diag-sum" class="zmuted">chưa chạy</span>
                    </div>
                    <div class="zg" style="margin-top:4px;margin-bottom:0;">
                        <button id="btn-diag" class="zb b-pri">🩺 Chạy kiểm tra</button>
                        <button id="btn-diag-copy" class="zb b-ghost">📋 Copy</button>
                    </div>
                    <div id="diag-out" class="zlist" style="max-height:250px;display:none;margin-top:7px;"></div>
                    <div id="diag-hint" class="zmuted" style="margin-top:5px;">Quét: token · problemId · Gemini key · model · đọc màn hình · dạng câu · ô nhập · nút nộp · payload so với payload thật của web. Mục nào lỗi sẽ ghi cách sửa.</div>
                </div>

                <div class="zcard">
                    <b>KIỂM TRA / SỬA LỖI</b>
                    <div class="zg" style="margin-top:6px;">
                        <button id="btn-check" class="zb b-ghost">🔍 Đã nộp chưa?</button>
                        <button id="btn-unstick" class="zb b-ok">🔧 Gỡ kẹt</button>
                    </div>
                    <div class="zg">
                        <button id="btn-inspect" class="zb b-warn">🔎 Soi nút chuyển câu</button>
                        <button id="btn-payload" class="zb b-info">📡 Payload Đúng/Sai</button>
                    </div>
                    <div class="zg">
                        <button id="btn-scan" class="zb b-alt">📸 Soi màn hình (OCR)</button>
                    </div>
                    <div class="zmuted">Câu điền đáp án: chế độ chụp màn hình mặc định gửi JSON (giống web); nếu JSON không nhận mới điền ô rồi bấm TRẢ LỜI.</div>
                </div>
            </div>

            <!-- ============ TAB 6: LOG ============ -->
            <div class="zpane" data-pane="log">
                <button id="btn-logs" class="zb b-dark" style="padding:9px;margin-bottom:8px;">📋 Mở bảng Logs chi tiết (kéo thả)</button>
                <div class="zcard" style="padding:6px 8px;">
                    <div style="display:flex;justify-content:space-between;font-size:10px;color:#6c757d;margin-bottom:3px;">
                        <span>Dòng mới nhất</span><span id="log-preview-count2"></span>
                    </div>
                    <div id="log-preview2" style="max-height:190px;overflow:hidden;"></div>
                </div>
            </div>

        </div>
        <div class="zstat-bar">
            <div id="status-msg"></div>
            <div id="status-sub"></div>
        </div>
    `;
    document.body.appendChild(panel);

    // ===== Bảng logs =====
    logPanelEl = document.createElement('div');
    logPanelEl.id = 'log-panel';
    logPanelEl.style.cssText = `
        position: fixed; left: 16px; bottom: 16px; width: 700px; max-width: 92vw;
        height: 460px; max-height: 80vh; background: #fff; border: 2px solid #343a40;
        border-radius: 8px; box-shadow: 0 8px 24px rgba(0,0,0,0.28); z-index: 100000;
        font-family: Consolas, Menlo, monospace; font-size: 12px; display: none;
        flex-direction: column; overflow: hidden;
    `;
    logPanelEl.innerHTML = `
        <div id="log-drag" title="Giữ chuột và kéo để di chuyển · đúp chuột để về góc mặc định" style="background:#343a40;color:#fff;padding:8px 10px;display:flex;align-items:center;gap:8px;cursor:move;user-select:none;">
            <span style="font-weight:bold;font-family:Arial;">⠿ 📋 LOGS CHI TIẾT</span>
            <span id="log-count" style="font-size:11px;color:#adb5bd;font-family:Arial;">0 dòng</span>
            <span style="flex:1"></span>
            <button id="log-copy" style="background:#495057;color:#fff;border:none;border-radius:3px;padding:4px 8px;cursor:pointer;font-size:11px;">Copy</button>
            <button id="log-export" style="background:#495057;color:#fff;border:none;border-radius:3px;padding:4px 8px;cursor:pointer;font-size:11px;">Tải .txt</button>
            <button id="log-clear" style="background:#a71d2a;color:#fff;border:none;border-radius:3px;padding:4px 8px;cursor:pointer;font-size:11px;">Xoá</button>
            <button id="log-close" style="background:#dc3545;color:#fff;border:none;border-radius:3px;padding:4px 8px;cursor:pointer;font-size:11px;font-weight:bold;">✕</button>
        </div>
        <div style="display:flex;gap:6px;padding:6px 8px;background:#f8f9fa;border-bottom:1px solid #ddd;align-items:center;flex-wrap:wrap;font-family:Arial;">
            <button class="log-flt" data-flt="ALL" style="padding:3px 8px;border:1px solid #ccc;border-radius:3px;background:#fff;cursor:pointer;font-size:11px;">Tất cả</button>
            <button class="log-flt" data-flt="ERR" style="padding:3px 8px;border:1px solid #ccc;border-radius:3px;background:#fff;cursor:pointer;font-size:11px;">Lỗi</button>
            <button class="log-flt" data-flt="AI" style="padding:3px 8px;border:1px solid #ccc;border-radius:3px;background:#fff;cursor:pointer;font-size:11px;">AI</button>
            <button class="log-flt" data-flt="API" style="padding:3px 8px;border:1px solid #ccc;border-radius:3px;background:#fff;cursor:pointer;font-size:11px;">API</button>
            <button class="log-flt" data-flt="OCR" style="padding:3px 8px;border:1px solid #ccc;border-radius:3px;background:#fff;cursor:pointer;font-size:11px;">📸 OCR</button>
            <button class="log-flt" data-flt="SEND" style="padding:3px 8px;border:1px solid #ccc;border-radius:3px;background:#fff;cursor:pointer;font-size:11px;">Nộp bài</button>
            <button class="log-flt" data-flt="NEXT" style="padding:3px 8px;border:1px solid #ccc;border-radius:3px;background:#fff;cursor:pointer;font-size:11px;">Chuyển câu</button>
            <input id="log-search" type="text" placeholder="Lọc theo từ khoá..." style="flex:1;min-width:120px;padding:3px 6px;border:1px solid #ccc;border-radius:3px;font-size:11px;box-sizing:border-box;">
        </div>
        <div id="log-body-wrap" style="flex:1;overflow:auto;background:#fff;">
            <table style="width:100%;border-collapse:collapse;table-layout:fixed;">
                <colgroup><col style="width:42px"><col style="width:74px"><col style="width:38px"><col style="width:56px"><col style="width:58px"><col></colgroup>
                <thead>
                    <tr style="position:sticky;top:0;background:#e9ecef;z-index:2;">
                        <th style="padding:3px 4px;text-align:left;font-size:10px;color:#495057;">#</th>
                        <th style="padding:3px 4px;text-align:left;font-size:10px;color:#495057;">Giờ</th>
                        <th style="padding:3px 4px;text-align:left;font-size:10px;color:#495057;">Lvl</th>
                        <th style="padding:3px 4px;text-align:left;font-size:10px;color:#495057;">Tag</th>
                        <th style="padding:3px 4px;text-align:right;font-size:10px;color:#495057;" title="Thời gian so với dòng trước">Δt</th>
                        <th style="padding:3px 4px;text-align:left;font-size:10px;color:#495057;">Nội dung</th>
                    </tr>
                </thead>
                <tbody id="log-body"></tbody>
            </table>
        </div>
        <div style="border-top:1px solid #ddd;background:#f8f9fa;padding:6px 8px;max-height:130px;overflow:auto;">
            <div style="font-size:10px;color:#868e96;font-family:Arial;margin-bottom:3px;">Chi tiết dòng được chọn (bấm vào 1 dòng ở trên):</div>
            <pre id="log-detail" style="margin:0;white-space:pre-wrap;word-break:break-word;font-size:11px;color:#212529;font-family:Consolas,Menlo,monospace;">—</pre>
        </div>
        <div id="log-resize" title="Kéo để đổi kích thước" style="position:absolute;right:0;bottom:0;width:18px;height:18px;cursor:nwse-resize;background:linear-gradient(135deg,rgba(0,0,0,0) 48%,#868e96 48%);"></div>
    `;
    document.body.appendChild(logPanelEl);

    logBodyEl = document.getElementById('log-body');
    logDetailEl = document.getElementById('log-detail');
    logCountEl = document.getElementById('log-count');

    logBodyEl.addEventListener('click', (e) => {
        const tr = e.target.closest('tr[data-logid]');
        if (!tr) return;
        const id = Number(tr.dataset.logid);
        logSelectedId = id;
        const entry = LOGS.find(x => x.id === id);
        if (entry && logDetailEl) {
            logDetailEl.innerText = `#${entry.id}  ${fmtTime(entry.t)}  [${entry.level}] [${entry.tag}]\n${entry.msg}` +
                (entry.meta !== null ? `\n\n${fmtMeta(entry.meta)}` : '');
        }
        renderLogs();
    });

    document.querySelectorAll('.log-flt').forEach(btn => {
        btn.addEventListener('click', () => {
            logFilter = btn.dataset.flt;
            document.querySelectorAll('.log-flt').forEach(b => {
                const on = b.dataset.flt === logFilter;
                b.style.background = on ? '#0056b3' : '#fff';
                b.style.color = on ? '#fff' : '#212529';
                b.style.borderColor = on ? '#0056b3' : '#ccc';
            });
            renderLogs();
        });
    });

    document.getElementById('log-search').addEventListener('input', (e) => {
        logQuery = e.target.value.trim();
        renderLogs();
    });

    document.getElementById('log-close').addEventListener('click', () => toggleLogPanel(false));
    document.getElementById('log-clear').addEventListener('click', () => {
        LOGS.length = 0; errCount = 0; logSelectedId = null;
        if (logDetailEl) logDetailEl.innerText = '—';
        log('INFO', 'LOG', 'Đã xoá toàn bộ log');
        renderLogs();
    });
    document.getElementById('log-copy').addEventListener('click', async () => {
        const txt = logToText() || '(trống)';
        try {
            if (typeof GM_setClipboard === 'function') GM_setClipboard(txt, 'text');
            else await navigator.clipboard.writeText(txt);
            setStatus('📋 Đã copy log vào clipboard.');
        } catch (err) {
            const ta = document.createElement('textarea');
            ta.value = txt; document.body.appendChild(ta); ta.select();
            try { document.execCommand('copy'); } catch (e) { /* ignore */ }
            document.body.removeChild(ta);
            setStatus('📋 Đã copy log.');
        }
    });
    document.getElementById('log-export').addEventListener('click', () => {
        const d = new Date();
        const name = `onluyen_logs_${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}_${pad2(d.getHours())}${pad2(d.getMinutes())}.txt`;
        const blob = new Blob([logToText() || '(trống)'], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = name;
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        URL.revokeObjectURL(url);
        log('INFO', 'LOG', `Đã tải file log: ${name}`);
    });

    // Kéo thả panel chính
    const dragHeader = document.getElementById('drag-header');
    let isDragging = false, offsetX = 0, offsetY = 0;
    dragHeader.addEventListener('mousedown', (e) => {
        isDragging = true;
        offsetX = e.clientX - panel.getBoundingClientRect().left;
        offsetY = e.clientY - panel.getBoundingClientRect().top;
    });
    document.addEventListener('mousemove', (e) => {
        if (isDragging) {
            panel.style.left = (e.clientX - offsetX) + 'px';
            panel.style.top = (e.clientY - offsetY) + 'px';
            panel.style.right = 'auto';
        }
    });
    document.addEventListener('mouseup', () => { isDragging = false; });

    // ===== Bảng log: kéo di chuyển + kéo góc để đổi kích thước =====
    (function initLogWindow() {
        const head = document.getElementById('log-drag');
        const grip = document.getElementById('log-resize');
        try {
            const saved = JSON.parse(localStorage.getItem(LS_LOG_GEOM) || 'null');
            if (saved && Number.isFinite(saved.left)) {
                logPanelEl.style.left = saved.left + 'px';
                logPanelEl.style.top = saved.top + 'px';
                logPanelEl.style.bottom = 'auto';
                if (saved.w) logPanelEl.style.width = saved.w + 'px';
                if (saved.h) logPanelEl.style.height = saved.h + 'px';
            }
        } catch (e) { /* ignore */ }

        let drag = null, resizing = null;
        if (head) {
            head.addEventListener('mousedown', (e) => {
                if (e.target.closest('button') || e.target.closest('select')) return;
                const r = logPanelEl.getBoundingClientRect();
                drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
                logPanelEl.style.bottom = 'auto';
                e.preventDefault();
            });
        }
        if (grip) {
            grip.addEventListener('mousedown', (e) => {
                const r = logPanelEl.getBoundingClientRect();
                resizing = { x: e.clientX, y: e.clientY, w: r.width, h: r.height };
                e.preventDefault();
                e.stopPropagation();
            });
        }
        document.addEventListener('mousemove', (e) => {
            if (drag) {
                const left = Math.min(Math.max(e.clientX - drag.dx, 0), Math.max(0, window.innerWidth - 140));
                const top = Math.min(Math.max(e.clientY - drag.dy, 0), Math.max(0, window.innerHeight - 60));
                logPanelEl.style.left = left + 'px';
                logPanelEl.style.top = top + 'px';
            } else if (resizing) {
                const w = Math.min(Math.max(380, resizing.w + (e.clientX - resizing.x)), window.innerWidth - 20);
                const h = Math.min(Math.max(180, resizing.h + (e.clientY - resizing.y)), window.innerHeight - 20);
                logPanelEl.style.width = w + 'px';
                logPanelEl.style.height = h + 'px';
            }
        });
        document.addEventListener('mouseup', () => {
            if (!drag && !resizing) return;
            drag = null; resizing = null;
            try {
                localStorage.setItem(LS_LOG_GEOM, JSON.stringify({
                    left: parseInt(logPanelEl.style.left, 10) || 0,
                    top: parseInt(logPanelEl.style.top, 10) || 0,
                    w: logPanelEl.offsetWidth, h: logPanelEl.offsetHeight
                }));
            } catch (e) { /* ignore */ }
        });
        if (head) head.addEventListener('dblclick', () => {
            logPanelEl.style.left = '16px';
            logPanelEl.style.top = 'auto';
            logPanelEl.style.bottom = '16px';
            logPanelEl.style.width = '700px';
            logPanelEl.style.height = '460px';
            try { localStorage.removeItem(LS_LOG_GEOM); } catch (e) { /* ignore */ }
        });
    })();

