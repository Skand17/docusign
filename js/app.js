/* ============================================================
   Document Signer — Main Application Logic
   ============================================================ */

(function () {
    'use strict';

    // ===== State =====
    const state = {
        file: null,
        fileType: null,       // 'pdf' | 'docx'
        pdfDoc: null,
        pdfBytes: null,
        currentPage: 1,
        totalPages: 1,
        scale: 1.5,
        signatureDataURL: null,
        placingSignature: false,
        signatures: [],
        drawColor: '#000000',
        drawSize: 2,
        selectedFont: "'Dancing Script', cursive",
    };

    // ===== DOM Elements =====
    const $ = (sel) => document.querySelector(sel);
    const $$ = (sel) => document.querySelectorAll(sel);

    const uploadScreen = $('#uploadScreen');
    const editorScreen = $('#editorScreen');
    const dropZone = $('#dropZone');
    const fileInput = $('#fileInput');
    const fileName = $('#fileName');
    const pdfCanvas = $('#pdfCanvas');
    const pdfCtx = pdfCanvas.getContext('2d');
    const docxViewer = $('#docxViewer');
    const documentViewer = $('#documentViewer');
    const viewerContainer = $('#viewerContainer');
    const pageInfo = $('#pageInfo');
    const placementHint = $('#placementHint');
    const signatureModal = $('#signatureModal');
    const signatureCanvas = $('#signatureCanvas');
    const sigCtx = signatureCanvas.getContext('2d');
    const signatureText = $('#signatureText');
    const typedPreview = $('#typedPreview');
    const sigUploadZone = $('#sigUploadZone');
    const sigImageInput = $('#sigImageInput');
    const sigImagePreview = $('#sigImagePreview');
    const uploadedSigImage = $('#uploadedSigImage');
    const toast = $('#toast');

    // ===== Theme Toggle =====
    $('#themeToggle').addEventListener('click', () => {
        const html = document.documentElement;
        const current = html.getAttribute('data-theme');
        html.setAttribute('data-theme', current === 'light' ? 'dark' : 'light');
    });

    // ===== File Upload =====
    dropZone.addEventListener('click', () => fileInput.click());

    dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropZone.classList.add('dragover');
    });

    dropZone.addEventListener('dragleave', () => {
        dropZone.classList.remove('dragover');
    });

    dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropZone.classList.remove('dragover');
        const file = e.dataTransfer.files[0];
        if (file) handleFileUpload(file);
    });

    fileInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (file) handleFileUpload(file);
    });

    $('#btnNewFile').addEventListener('click', resetToUpload);

    function handleFileUpload(file) {
        const ext = file.name.split('.').pop().toLowerCase();
        if (!['pdf', 'doc', 'docx'].includes(ext)) {
            showToast('Unsupported file type. Please use PDF, DOC, or DOCX.');
            return;
        }

        state.file = file;
        state.fileType = ext === 'pdf' ? 'pdf' : 'docx';
        fileName.textContent = file.name;

        // Clear existing signatures
        state.signatures.forEach(s => s.el.remove());
        state.signatures = [];

        const reader = new FileReader();
        reader.onload = (e) => {
            const arrayBuffer = e.target.result;
            if (state.fileType === 'pdf') {
                state.pdfBytes = new Uint8Array(arrayBuffer.slice(0));
                loadPDF(arrayBuffer);
            } else {
                loadDOCX(arrayBuffer);
            }
        };
        reader.readAsArrayBuffer(file);
    }

    function resetToUpload() {
        uploadScreen.classList.remove('hidden');
        editorScreen.classList.add('hidden');
        state.file = null;
        state.pdfDoc = null;
        state.pdfBytes = null;
        state.signatures.forEach(s => s.el.remove());
        state.signatures = [];
        fileInput.value = '';
    }

    // ===== PDF Rendering =====
    async function loadPDF(arrayBuffer) {
        try {
            state.pdfDoc = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
            state.totalPages = state.pdfDoc.numPages;
            state.currentPage = 1;

            pdfCanvas.classList.remove('hidden');
            docxViewer.classList.add('hidden');

            uploadScreen.classList.add('hidden');
            editorScreen.classList.remove('hidden');
            updatePageControls();
            await renderPage(state.currentPage);
        } catch (err) {
            showToast('Failed to load PDF. The file may be corrupted.');
            console.error(err);
        }
    }

    async function renderPage(pageNum) {
        const page = await state.pdfDoc.getPage(pageNum);
        const viewport = page.getViewport({ scale: state.scale });

        pdfCanvas.width = viewport.width;
        pdfCanvas.height = viewport.height;

        await page.render({
            canvasContext: pdfCtx,
            viewport: viewport,
        }).promise;

        updatePageControls();
    }

    function updatePageControls() {
        pageInfo.textContent = `Page ${state.currentPage} / ${state.totalPages}`;
        $('#btnPrevPage').disabled = state.currentPage <= 1;
        $('#btnNextPage').disabled = state.currentPage >= state.totalPages;

        // Show/hide page controls for DOCX
        const show = state.fileType === 'pdf';
        $('#btnPrevPage').style.display = show ? '' : 'none';
        $('#btnNextPage').style.display = show ? '' : 'none';
        pageInfo.style.display = show ? '' : 'none';
    }

    $('#btnPrevPage').addEventListener('click', async () => {
        if (state.currentPage > 1) {
            state.currentPage--;
            await renderPage(state.currentPage);
        }
    });

    $('#btnNextPage').addEventListener('click', async () => {
        if (state.currentPage < state.totalPages) {
            state.currentPage++;
            await renderPage(state.currentPage);
        }
    });

    // ===== DOCX Rendering =====
    async function loadDOCX(arrayBuffer) {
        try {
            const result = await mammoth.convertToHtml({ arrayBuffer });
            docxViewer.innerHTML = result.value;

            pdfCanvas.classList.add('hidden');
            docxViewer.classList.remove('hidden');

            uploadScreen.classList.add('hidden');
            editorScreen.classList.remove('hidden');
            updatePageControls();
        } catch (err) {
            showToast('Failed to load document. Please try a DOCX file.');
            console.error(err);
        }
    }

    // ===== Signature Modal =====
    $('#btnAddSignature').addEventListener('click', openSignatureModal);
    $('#btnCloseModal').addEventListener('click', closeSignatureModal);
    $('#btnCancelSig').addEventListener('click', closeSignatureModal);
    signatureModal.querySelector('.modal-backdrop').addEventListener('click', closeSignatureModal);

    function openSignatureModal() {
        signatureModal.classList.remove('hidden');
        resizeSignatureCanvas();
        clearSignaturePad();
    }

    function closeSignatureModal() {
        signatureModal.classList.add('hidden');
        state.placingSignature = false;
        placementHint.classList.add('hidden');
    }

    // Tab switching
    $$('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const tab = btn.dataset.tab;
            $$('.tab-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            $$('.tab-panel').forEach(p => p.classList.add('hidden'));
            $(`#tab${tab.charAt(0).toUpperCase() + tab.slice(1)}`).classList.remove('hidden');
        });
    });

    // ===== Draw Signature =====
    let drawing = false;
    let lastX = 0, lastY = 0;

    function resizeSignatureCanvas() {
        const wrapper = signatureCanvas.parentElement;
        const rect = wrapper.getBoundingClientRect();
        signatureCanvas.width = rect.width;
        signatureCanvas.height = 200;
    }

    function getCanvasPos(e) {
        const rect = signatureCanvas.getBoundingClientRect();
        const touch = e.touches ? e.touches[0] : e;
        return {
            x: (touch.clientX - rect.left) * (signatureCanvas.width / rect.width),
            y: (touch.clientY - rect.top) * (signatureCanvas.height / rect.height),
        };
    }

    signatureCanvas.addEventListener('mousedown', startDraw);
    signatureCanvas.addEventListener('mousemove', draw);
    signatureCanvas.addEventListener('mouseup', stopDraw);
    signatureCanvas.addEventListener('mouseleave', stopDraw);
    signatureCanvas.addEventListener('touchstart', (e) => { e.preventDefault(); startDraw(e); });
    signatureCanvas.addEventListener('touchmove', (e) => { e.preventDefault(); draw(e); });
    signatureCanvas.addEventListener('touchend', stopDraw);

    function startDraw(e) {
        drawing = true;
        const pos = getCanvasPos(e);
        lastX = pos.x;
        lastY = pos.y;
    }

    function draw(e) {
        if (!drawing) return;
        const pos = getCanvasPos(e);
        sigCtx.beginPath();
        sigCtx.moveTo(lastX, lastY);
        sigCtx.lineTo(pos.x, pos.y);
        sigCtx.strokeStyle = state.drawColor;
        sigCtx.lineWidth = state.drawSize;
        sigCtx.lineCap = 'round';
        sigCtx.lineJoin = 'round';
        sigCtx.stroke();
        lastX = pos.x;
        lastY = pos.y;
    }

    function stopDraw() {
        drawing = false;
    }

    function clearSignaturePad() {
        sigCtx.clearRect(0, 0, signatureCanvas.width, signatureCanvas.height);
    }

    $('#btnClearPad').addEventListener('click', clearSignaturePad);

    // Color picker
    $$('.color-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            $$('.color-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            state.drawColor = btn.dataset.color;
        });
    });

    // Stroke size
    $('#strokeSize').addEventListener('input', (e) => {
        state.drawSize = parseInt(e.target.value);
    });

    // ===== Type Signature =====
    signatureText.addEventListener('input', () => {
        typedPreview.textContent = signatureText.value;
    });

    $$('.font-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            $$('.font-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            state.selectedFont = btn.dataset.font;
            typedPreview.style.fontFamily = state.selectedFont;
        });
    });

    // ===== Upload Signature Image =====
    sigUploadZone.addEventListener('click', () => sigImageInput.click());
    sigImageInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
            uploadedSigImage.src = ev.target.result;
            sigUploadZone.classList.add('hidden');
            sigImagePreview.classList.remove('hidden');
        };
        reader.readAsDataURL(file);
    });

    // ===== Confirm Signature =====
    $('#btnConfirmSig').addEventListener('click', () => {
        const activeTab = $('.tab-btn.active').dataset.tab;

        if (activeTab === 'draw') {
            const dataURL = getDrawnSignatureDataURL();
            if (!dataURL) {
                showToast('Please draw your signature first.');
                return;
            }
            state.signatureDataURL = dataURL;
        } else if (activeTab === 'type') {
            const text = signatureText.value.trim();
            if (!text) {
                showToast('Please type your name.');
                return;
            }
            state.signatureDataURL = getTypedSignatureDataURL(text);
        } else if (activeTab === 'upload') {
            if (!uploadedSigImage.src || uploadedSigImage.src === '') {
                showToast('Please upload a signature image.');
                return;
            }
            state.signatureDataURL = uploadedSigImage.src;
        }

        closeSignatureModal();
        state.placingSignature = true;
        placementHint.classList.remove('hidden');
    });

    function getDrawnSignatureDataURL() {
        const imgData = sigCtx.getImageData(0, 0, signatureCanvas.width, signatureCanvas.height);
        const pixels = imgData.data;
        let minX = signatureCanvas.width, minY = signatureCanvas.height, maxX = 0, maxY = 0;
        let hasContent = false;

        for (let y = 0; y < signatureCanvas.height; y++) {
            for (let x = 0; x < signatureCanvas.width; x++) {
                const i = (y * signatureCanvas.width + x) * 4;
                if (pixels[i + 3] > 10) {
                    hasContent = true;
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                }
            }
        }

        if (!hasContent) return null;

        const pad = 10;
        minX = Math.max(0, minX - pad);
        minY = Math.max(0, minY - pad);
        maxX = Math.min(signatureCanvas.width, maxX + pad);
        maxY = Math.min(signatureCanvas.height, maxY + pad);

        const cropW = maxX - minX;
        const cropH = maxY - minY;
        const tempCanvas = document.createElement('canvas');
        tempCanvas.width = cropW;
        tempCanvas.height = cropH;
        const tempCtx = tempCanvas.getContext('2d');
        tempCtx.drawImage(signatureCanvas, minX, minY, cropW, cropH, 0, 0, cropW, cropH);

        return tempCanvas.toDataURL('image/png');
    }

    function getTypedSignatureDataURL(text) {
        const tempCanvas = document.createElement('canvas');
        const tempCtx = tempCanvas.getContext('2d');
        const fontSize = 48;
        tempCtx.font = `${fontSize}px ${state.selectedFont}`;
        const metrics = tempCtx.measureText(text);
        const width = metrics.width + 20;
        const height = fontSize + 20;

        tempCanvas.width = width;
        tempCanvas.height = height;

        tempCtx.font = `${fontSize}px ${state.selectedFont}`;
        tempCtx.fillStyle = '#000000';
        tempCtx.textBaseline = 'middle';
        tempCtx.fillText(text, 10, height / 2);

        return tempCanvas.toDataURL('image/png');
    }

    // ===== Place Signature on Document =====
    documentViewer.addEventListener('click', (e) => {
        if (!state.placingSignature || !state.signatureDataURL) return;

        const rect = documentViewer.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;

        createSignatureOverlay(x, y, state.signatureDataURL);
        state.placingSignature = false;
        placementHint.classList.add('hidden');
        showToast('Signature placed! Drag to reposition.');
    });

    function createSignatureOverlay(x, y, dataURL) {
        const overlay = document.createElement('div');
        overlay.className = 'signature-overlay';

        const img = document.createElement('img');
        img.src = dataURL;
        img.draggable = false;

        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'sig-delete';
        deleteBtn.innerHTML = '&times;';
        deleteBtn.title = 'Remove signature';

        const resizeHandle = document.createElement('div');
        resizeHandle.className = 'sig-resize';

        overlay.appendChild(img);
        overlay.appendChild(deleteBtn);
        overlay.appendChild(resizeHandle);

        // Default size
        const sigWidth = 180;
        const sigHeight = 60;
        overlay.style.width = sigWidth + 'px';
        overlay.style.height = sigHeight + 'px';
        overlay.style.left = (x - sigWidth / 2) + 'px';
        overlay.style.top = (y - sigHeight / 2) + 'px';

        documentViewer.appendChild(overlay);

        const sigData = { el: overlay, dataURL };
        state.signatures.push(sigData);

        // Drag functionality
        makeDraggable(overlay);

        // Resize functionality
        makeResizable(overlay, resizeHandle);

        // Delete
        deleteBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            overlay.remove();
            state.signatures = state.signatures.filter(s => s.el !== overlay);
        });
    }

    function makeDraggable(el) {
        let isDragging = false;
        let startX, startY, origLeft, origTop;

        el.addEventListener('mousedown', onDown);
        el.addEventListener('touchstart', onDown, { passive: false });

        function onDown(e) {
            if (e.target.classList.contains('sig-delete') || e.target.classList.contains('sig-resize')) return;
            e.preventDefault();
            e.stopPropagation();
            isDragging = true;
            el.classList.add('active');

            const touch = e.touches ? e.touches[0] : e;
            startX = touch.clientX;
            startY = touch.clientY;
            origLeft = parseInt(el.style.left) || 0;
            origTop = parseInt(el.style.top) || 0;

            document.addEventListener('mousemove', onMove);
            document.addEventListener('mouseup', onUp);
            document.addEventListener('touchmove', onMove, { passive: false });
            document.addEventListener('touchend', onUp);
        }

        function onMove(e) {
            if (!isDragging) return;
            e.preventDefault();
            const touch = e.touches ? e.touches[0] : e;
            const dx = touch.clientX - startX;
            const dy = touch.clientY - startY;
            el.style.left = (origLeft + dx) + 'px';
            el.style.top = (origTop + dy) + 'px';
        }

        function onUp() {
            isDragging = false;
            el.classList.remove('active');
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onUp);
            document.removeEventListener('touchmove', onMove);
            document.removeEventListener('touchend', onUp);
        }
    }

    function makeResizable(el, handle) {
        let isResizing = false;
        let startX, startY, startW, startH;

        handle.addEventListener('mousedown', onDown);
        handle.addEventListener('touchstart', onDown, { passive: false });

        function onDown(e) {
            e.preventDefault();
            e.stopPropagation();
            isResizing = true;

            const touch = e.touches ? e.touches[0] : e;
            startX = touch.clientX;
            startY = touch.clientY;
            startW = el.offsetWidth;
            startH = el.offsetHeight;

            document.addEventListener('mousemove', onMove);
            document.addEventListener('mouseup', onUp);
            document.addEventListener('touchmove', onMove, { passive: false });
            document.addEventListener('touchend', onUp);
        }

        function onMove(e) {
            if (!isResizing) return;
            e.preventDefault();
            const touch = e.touches ? e.touches[0] : e;
            const dx = touch.clientX - startX;
            const dy = touch.clientY - startY;
            const newW = Math.max(50, startW + dx);
            const newH = Math.max(20, startH + dy);
            el.style.width = newW + 'px';
            el.style.height = newH + 'px';
        }

        function onUp() {
            isResizing = false;
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onUp);
            document.removeEventListener('touchmove', onMove);
            document.removeEventListener('touchend', onUp);
        }
    }

    // ===== Download Signed PDF =====
    $('#btnDownload').addEventListener('click', downloadSigned);

    async function downloadSigned() {
        if (state.signatures.length === 0) {
            showToast('Please add at least one signature before downloading.');
            return;
        }

        if (state.fileType === 'pdf') {
            await downloadSignedPDF();
        } else {
            downloadSignedDOCX();
        }
    }

    async function downloadSignedPDF() {
        try {
            showToast('Generating signed PDF...');

            const pdfDoc = await PDFLib.PDFDocument.load(state.pdfBytes);
            const pages = pdfDoc.getPages();
            const page = pages[state.currentPage - 1];
            const { width: pageWidth, height: pageHeight } = page.getSize();

            // Get viewer dimensions to compute ratios
            const canvasRect = pdfCanvas.getBoundingClientRect();
            const scaleX = pageWidth / canvasRect.width;
            const scaleY = pageHeight / canvasRect.height;

            for (const sig of state.signatures) {
                const el = sig.el;
                const left = parseInt(el.style.left) || 0;
                const top = parseInt(el.style.top) || 0;
                const w = el.offsetWidth;
                const h = el.offsetHeight;

                // Convert screen coords to PDF coords (PDF origin is bottom-left)
                const pdfX = left * scaleX;
                const pdfY = pageHeight - (top + h) * scaleY;
                const pdfW = w * scaleX;
                const pdfH = h * scaleY;

                const sigImageBytes = await fetch(sig.dataURL).then(r => r.arrayBuffer());
                let sigImage;
                if (sig.dataURL.includes('image/png')) {
                    sigImage = await pdfDoc.embedPng(sigImageBytes);
                } else {
                    sigImage = await pdfDoc.embedJpg(sigImageBytes);
                }

                page.drawImage(sigImage, {
                    x: pdfX,
                    y: pdfY,
                    width: pdfW,
                    height: pdfH,
                });
            }

            const signedBytes = await pdfDoc.save();
            const blob = new Blob([signedBytes], { type: 'application/pdf' });
            triggerDownload(blob, state.file.name.replace(/\.pdf$/i, '_signed.pdf'));
            showToast('Signed PDF downloaded!');
        } catch (err) {
            showToast('Error generating signed PDF. Check console for details.');
            console.error(err);
        }
    }

    function downloadSignedDOCX() {
        // For DOCX, capture the entire viewer as a canvas and export as PDF-like image
        // Using a simpler approach: render to a canvas and download as image
        showToast('Generating signed document...');

        const viewer = documentViewer;
        const viewerRect = viewer.getBoundingClientRect();
        const tempCanvas = document.createElement('canvas');
        const dpr = window.devicePixelRatio || 1;
        tempCanvas.width = viewerRect.width * dpr;
        tempCanvas.height = viewerRect.height * dpr;
        const ctx = tempCanvas.getContext('2d');
        ctx.scale(dpr, dpr);

        // Draw white background
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, viewerRect.width, viewerRect.height);

        // Use the print/save approach for DOCX
        // Since we can't easily create a PDF from HTML+overlays in vanilla JS,
        // we'll open a print dialog which allows "Save as PDF"
        const printWindow = window.open('', '_blank');
        const sigHtml = state.signatures.map(sig => {
            const el = sig.el;
            return `<img src="${sig.dataURL}" style="position:absolute;left:${el.style.left};top:${el.style.top};width:${el.style.width};height:${el.style.height};">`;
        }).join('');

        printWindow.document.write(`
            <!DOCTYPE html>
            <html>
            <head><title>${state.file.name} - Signed</title>
            <style>
                body { font-family: 'Inter', sans-serif; padding: 2rem; position: relative; }
                img { position: absolute; }
            </style>
            </head>
            <body>
                ${docxViewer.innerHTML}
                ${sigHtml}
                <script>window.onload = function() { window.print(); }<\/script>
            </body>
            </html>
        `);
        printWindow.document.close();
        showToast('Print dialog opened. Choose "Save as PDF" to download.');
    }

    function triggerDownload(blob, filename) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    // ===== Toast =====
    function showToast(message) {
        toast.textContent = message;
        toast.classList.remove('hidden');
        clearTimeout(showToast._timer);
        showToast._timer = setTimeout(() => {
            toast.classList.add('hidden');
        }, 3000);
    }

    // ===== Window Resize =====
    window.addEventListener('resize', () => {
        if (signatureModal && !signatureModal.classList.contains('hidden')) {
            resizeSignatureCanvas();
        }
    });

})();
