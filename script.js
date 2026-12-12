const textEl = document.getElementById("qr-text");
const realtimeEl = document.getElementById("realtime");
const fgColorEl = document.getElementById("fg-color");
const fgHexEl = document.getElementById("fg-hex");
const bgColorEl = document.getElementById("bg-color");
const bgHexEl = document.getElementById("bg-hex");
const sizeEl = document.getElementById("qr-size");
const sizeTagEl = document.getElementById("size-tag");
const frameEl = document.getElementById("qr-frame");
const canvas = document.getElementById("qr-canvas");
const emptyMsg = document.getElementById("empty-msg");
const toastEl = document.getElementById("toast");

function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    setTimeout(() => toastEl.classList.remove("show"), 2500);
}

function makeQRMatrix(text) {
    const bytes = new TextEncoder().encode(text);
    const caps = [17, 32, 53, 78, 106, 134];
    const eccLens = [7, 10, 15, 20, 26, 36];

    let ver = caps.findIndex(c => bytes.length <= c) + 1;
    if (ver === 0) return null;

    const dataCap = caps[ver - 1];
    const eccLen = eccLens[ver - 1];
    const size = ver * 4 + 17;

    const bits = [0, 1, 0, 0];
    for (let i = 7; i >= 0; i--) bits.push((bytes.length >> i) & 1);
    bytes.forEach(b => {
        for (let i = 7; i >= 0; i--) bits.push((b >> i) & 1);
    });
    for (let i = 0; i < 4 && bits.length < dataCap * 8; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    const codewords = [];
    for (let i = 0; i < bits.length; i += 8) {
        let val = 0;
        for (let j = 0; j < 8; j++) val = (val << 1) | bits[i + j];
        codewords.push(val);
    }
    const pads = [0xec, 0x11];
    while (codewords.length < dataCap) codewords.push(pads[codewords.length % 2]);

    const exp = new Uint8Array(256), log = new Uint8Array(256);
    for (let i = 0, x = 1; i < 255; i++) {
        exp[i] = x; log[x] = i;
        x = (x << 1) ^ (x & 128 ? 0x11d : 0);
    }
    const mul = (a, b) => (a && b) ? exp[(log[a] + log[b]) % 255] : 0;

    let poly = [1];
    for (let i = 0; i < eccLen; i++) {
        const next = new Array(poly.length + 1).fill(0);
        for (let j = 0; j < poly.length; j++) {
            next[j] ^= poly[j];
            next[j + 1] ^= mul(poly[j], exp[i]);
        }
        poly = next;
    }

    const rs = new Array(eccLen).fill(0);
    codewords.forEach(b => {
        const f = b ^ rs.shift();
        rs.push(0);
        for (let j = 0; j < eccLen; j++) rs[j] ^= mul(poly[j + 1], f);
    });
    const allBytes = codewords.concat(rs);

    const grid = Array.from({ length: size }, () => new Array(size).fill(0));
    const used = Array.from({ length: size }, () => new Array(size).fill(false));

    const set = (r, c, v) => {
        if (r >= 0 && r < size && c >= 0 && c < size) {
            grid[r][c] = v; used[r][c] = true;
        }
    };

    const finder = (tr, tc) => {
        for (let r = -1; r <= 7; r++) {
            for (let c = -1; c <= 7; c++) {
                const dark = r >= 0 && r <= 6 && c >= 0 && c <= 6 &&
                    (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
                set(tr + r, tc + c, dark ? 1 : 0);
            }
        }
    };
    finder(0, 0); finder(0, size - 7); finder(size - 7, 0);

    if (ver >= 2) {
        const ac = size - 7;
        for (let r = -2; r <= 2; r++) {
            for (let c = -2; c <= 2; c++) {
                set(ac + r, ac + c, Math.abs(r) === 2 || Math.abs(c) === 2 || (!r && !c) ? 1 : 0);
            }
        }
    }

    for (let i = 8; i < size - 8; i++) {
        if (!used[6][i]) set(6, i, i % 2 === 0 ? 1 : 0);
        if (!used[i][6]) set(i, 6, i % 2 === 0 ? 1 : 0);
    }
    set(size - 8, 8, 1);

    for (let i = 0; i < 9; i++) { used[8][i] = true; used[i][8] = true; }
    for (let i = 0; i < 8; i++) { used[8][size - 1 - i] = true; used[size - 1 - i][8] = true; }

    const allBits = [];
    allBytes.forEach(b => { for (let i = 7; i >= 0; i--) allBits.push((b >> i) & 1); });

    let idx = 0, up = true;
    for (let col = size - 1; col > 0; col -= 2) {
        if (col === 6) col = 5;
        for (let s = 0; s < size; s++) {
            const r = up ? size - 1 - s : s;
            for (let off = 0; off < 2; off++) {
                const c = col - off;
                if (!used[r][c]) {
                    const bit = idx < allBits.length ? allBits[idx++] : 0;
                    grid[r][c] = ((r + c) % 2 === 0) ? bit ^ 1 : bit;
                }
            }
        }
        up = !up;
    }

    const fmt = 0x77c4;
    const fCoords = [
        [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
        [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]
    ];
    for (let i = 0; i < 15; i++) {
        const bit = (fmt >> (14 - i)) & 1;
        grid[fCoords[i][0]][fCoords[i][1]] = bit;
        if (i < 8) grid[8][size - 1 - i] = bit;
        else grid[size - 7 + (i - 8)][8] = bit;
    }

    return grid;
}

function drawQR() {
    const text = textEl.value.trim();
    const size = parseInt(sizeEl.value);
    const fg = fgColorEl.value;
    const bg = bgColorEl.value;

    sizeTagEl.textContent = size + " x " + size + " px";

    if (!text) {
        canvas.style.display = "none";
        emptyMsg.style.display = "flex";
        frameEl.style.backgroundColor = "#ffffff";
        return;
    }

    const matrix = makeQRMatrix(text);
    if (!matrix) {
        showToast("Text is too long!");
        return;
    }

    canvas.style.display = "block";
    emptyMsg.style.display = "none";
    canvas.width = size;
    canvas.height = size;

    const ctx = canvas.getContext("2d");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);
    frameEl.style.backgroundColor = bg;

    const modules = matrix.length;
    const quiet = 4;
    const total = modules + quiet * 2;
    const cell = Math.floor(size / total);
    const pad = Math.floor((size - cell * modules) / 2);

    ctx.fillStyle = fg;
    for (let r = 0; r < modules; r++) {
        for (let c = 0; c < modules; c++) {
            if (matrix[r][c] === 1) {
                ctx.fillRect(pad + c * cell, pad + r * cell, cell, cell);
            }
        }
    }
}

fgColorEl.addEventListener("input", () => {
    fgHexEl.value = fgColorEl.value.toUpperCase();
    if (realtimeEl.checked) drawQR();
});
fgHexEl.addEventListener("input", () => {
    if (/^#[0-9A-Fa-f]{6}$/.test(fgHexEl.value)) {
        fgColorEl.value = fgHexEl.value;
        if (realtimeEl.checked) drawQR();
    }
});

bgColorEl.addEventListener("input", () => {
    bgHexEl.value = bgColorEl.value.toUpperCase();
    if (realtimeEl.checked) drawQR();
});
bgHexEl.addEventListener("input", () => {
    if (/^#[0-9A-Fa-f]{6}$/.test(bgHexEl.value)) {
        bgColorEl.value = bgHexEl.value;
        if (realtimeEl.checked) drawQR();
    }
});

document.querySelectorAll(".preset-btn").forEach(btn => {
    btn.addEventListener("click", () => {
        fgColorEl.value = btn.dataset.fg;
        fgHexEl.value = btn.dataset.fg.toUpperCase();
        bgColorEl.value = btn.dataset.bg;
        bgHexEl.value = btn.dataset.bg.toUpperCase();
        drawQR();
    });
});

textEl.addEventListener("input", () => { if (realtimeEl.checked) drawQR(); });
sizeEl.addEventListener("change", () => { if (realtimeEl.checked) drawQR(); });

document.getElementById("generate-btn").addEventListener("click", () => {
    drawQR();
    showToast("QR Updated");
});

document.getElementById("clear-btn").addEventListener("click", () => {
    textEl.value = "";
    drawQR();
});

document.getElementById("download-btn").addEventListener("click", () => {
    if (!textEl.value.trim()) return;
    const a = document.createElement("a");
    a.download = "qrcode.png";
    a.href = canvas.toDataURL("image/png");
    a.click();
    showToast("Downloaded PNG");
});

drawQR();