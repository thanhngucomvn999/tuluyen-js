// ==== MODULE HEADER ====
// MODULE: 14-answer-ui.js
// Hiện đáp án lên panel
// ------------------------------------------------------------
// Render ô chọn đáp án / ô nhập để người dùng xem & sửa tay.
// Gọi từ 18-pipeline.js
// ==== END MODULE HEADER ====
    // ==========================================
    // 8. GIAO DIỆN NHẬP ĐÁP ÁN
    // ==========================================
    function renderAnswerInput(data, kind) {
        answerInputContainer.innerHTML = '';
        manualDirty = false;
        const opts = getOptions(data);

        if (kind === 'text') {
            answerInputContainer.innerHTML = `<input type="text" id="input-text-answer" placeholder="Nhập đáp án..." style="width: 100%; padding: 8px; border: 1px solid #ccc; border-radius: 4px; box-sizing: border-box;">`;
            return;
        }

        if (kind === 'truefalse') {
            let html = `<div style="max-height: 200px; overflow-y: auto; border: 1px solid #ccc; padding: 5px; border-radius: 4px; background: #fff;">`;
            opts.forEach((opt, index) => {
                html += `
                <div style="margin-bottom: 8px; font-size: 12px; border-bottom: 1px dashed #eee; padding-bottom: 5px;">
                    <div style="margin-bottom: 4px;">${String.fromCharCode(65 + index)}) ${esc(optionContent(opt))}</div>
                    <select id="select-tf-${opt.idOption}" style="width: 100%; padding: 4px; border-radius: 3px; border: 1px solid #ccc;">
                        <option value="true">Đúng</option>
                        <option value="false">Sai</option>
                    </select>
                </div>`;
            });
            html += `</div>`;
            answerInputContainer.innerHTML = html;
            return;
        }

        answerInputContainer.innerHTML = `<select id="select-option-answer" style="width: 100%; padding: 8px; border: 1px solid #ccc; border-radius: 4px;">${
            opts.map((o, i) => `<option value="${o.idOption}">${String.fromCharCode(65 + i)} — ID ${o.idOption}: ${esc(optionContent(o).slice(0, 60))}</option>`).join('')
        }</select>`;
    }

