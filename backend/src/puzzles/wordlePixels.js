// Standard Wordle tile palettes only. This measures pixels, not model output.
const palettes = [
    ['G', 83, 141, 78], ['G', 106, 170, 100],
    ['Y', 181, 159, 59], ['Y', 201, 180, 88],
    ['B', 58, 58, 60], ['B', 120, 124, 126],
];
function findGrid(data, width, height, channels = 3, diagnostics = {}) {
    const labels = new Uint8Array(width * height);
    for (let i = 0; i < labels.length; i++) {
        const offset = i * channels;
        const match = palettes.find(([, r, g, b]) => Math.abs(data[offset] - r) <= 16 && Math.abs(data[offset + 1] - g) <= 16 && Math.abs(data[offset + 2] - b) <= 16);
        if (match) labels[i] = { B: 1, Y: 2, G: 3 }[match[0]];
    }
    const queue = new Int32Array(width * height), tiles = [];
    for (let start = 0; start < labels.length; start++) {
        const color = labels[start];
        if (!color) continue;
        let head = 0, tail = 1, count = 0, left = width, right = 0, top = height, bottom = 0;
        queue[0] = start; labels[start] = 0;
        while (head < tail) {
            const pixel = queue[head++], x = pixel % width, y = Math.floor(pixel / width);
            count++; left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
            for (const next of [x > 0 ? pixel - 1 : -1, x < width - 1 ? pixel + 1 : -1, y > 0 ? pixel - width : -1, y < height - 1 ? pixel + width : -1]) {
                if (next >= 0 && labels[next] === color) { labels[next] = 0; queue[tail++] = next; }
            }
        }
        const w = right - left + 1, h = bottom - top + 1;
        if (w >= 18 && h >= 18 && w <= 240 && h <= 240 && w / h > 0.85 && w / h < 1.15 && count / (w * h) > 0.65)
            tiles.push({ left, top, width: w, height: h, mark: ['', 'B', 'Y', 'G'][color] });
    }
    // Find local five-tile runs rather than requiring every square at the
    // same screen height to belong to Wordle. A neighboring Atlas window can
    // contain matching gray squares without being part of the game board.
    diagnostics.tileCandidates = tiles.length;
    const rows = [];
    const tolerance = 4;
    const sameSize = (a, b) => Math.abs(a.width - b.width) < tolerance && Math.abs(a.height - b.height) < tolerance;
    const sorted = tiles.sort((a, b) => a.top - b.top || a.left - b.left);
    for (const first of sorted) {
        const peers = sorted.filter(tile => tile.left >= first.left && sameSize(first, tile)
            && Math.abs(tile.top - first.top) <= Math.max(3, first.height * 0.1));
        for (const last of peers) {
            const step = (last.left - first.left) / 4;
            if (step <= first.width || step >= first.width * 1.4) continue;
            const row = [first];
            for (let column = 1; column < 5; column++) {
                const matches = peers.filter(tile => Math.abs(tile.left - first.left - column * step) < tolerance);
                if (matches.length !== 1) break;
                row.push(matches[0]);
            }
            if (row.length === 5 && !rows.some(existing => existing.every((tile, i) => tile === row[i]))) rows.push(row);
        }
    }
    diagnostics.completedRows = rows.length;
    if (!rows.length) return null;
    rows.sort((a, b) => a[0].top - b[0].top);
    const first = rows[0], size = first[0].height;
    if (rows.length > 6 || rows.some((row, i) => row.some((tile, j) => Math.abs(tile.left - first[j].left) > 3 || !sameSize(tile, first[j]))
        || (i > 0 && (row[0].top - rows[i - 1][0].top < size || row[0].top - rows[i - 1][0].top > size * 1.4))))
        throw new Error('More than one grid or an incomplete grid is visible. Show one settled Wordle board.');
    const used = new Set(rows.flat());
    // A column match alone is not a board cell: keyboard keys and desktop
    // controls can share both its color and size in a half-screen layout.
    // Use measured row spacing (or column spacing for a single square row)
    // and require an actual cell position in the six-row board.
    const rowStep = rows.length > 1
        ? (rows.at(-1)[0].top - first[0].top) / (rows.length - 1)
        : (first[4].left - first[0].left) / 4;
    const rowTolerance = Math.max(3, size * 0.1);
    const partialTiles = tiles.filter(tile => {
        const rowIndex = Math.round((tile.top - first[0].top) / rowStep);
        return !used.has(tile) && sameSize(tile, first[0])
            && first.some(column => Math.abs(tile.left - column.left) < tolerance)
            // Include earlier partial rows, so a hidden first row is not
            // silently discarded when the next row is fully visible.
            && rowIndex >= -(6 - rows.length) && rowIndex <= 5
            && Math.abs(tile.top - first[0].top - rowIndex * rowStep) <= rowTolerance;
    });
    diagnostics.partialTiles = partialTiles.length;
    if (partialTiles.length)
        throw new Error('Some Wordle tiles are still revealing or obscured. Wait for the row to settle and say “done”.');

    return rows;
}

async function prepare(data) {
    const sharp = require('sharp');
    const input = Buffer.from(data, 'base64');
    const { data: pixels, info } = await sharp(input, { limitInputPixels: 4096 * 4096 }).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
    const diagnostics = { reader: 'local-grid-v3', width: info.width, height: info.height,
        image: require('node:crypto').createHash('sha256').update(data).digest('hex').slice(0, 12) };
    let rows;
    try {
        rows = findGrid(pixels, info.width, info.height, info.channels, diagnostics);
        diagnostics.status = rows ? 'measured' : 'not_found';
    } catch (error) {
        diagnostics.status = 'rejected';
        throw error;
    } finally {
        // Match this hash to ScreenCapture without retaining pixels or chat text.
        console.log('[WordlePixels] ' + JSON.stringify(diagnostics));
    }
    if (!rows) return null;
    const first = rows[0][0], last = rows.at(-1)[4];
    const region = { left: first.left, top: first.top, width: last.left + last.width - first.left, height: last.top + last.height - first.top };
    const image = await sharp(input).extract(region).resize({ width: 900 }).png().toBuffer();
    return { marks: rows.map(row => row.map(tile => tile.mark).join('')), data: image.toString('base64') };
}
module.exports = { findGrid, prepare };
