const assert = require('node:assert/strict');
const sharp = require('sharp');
const { findGrid, prepare } = require('../src/puzzles/wordlePixels');
const width = 800, height = 700, channels = 3;
function fixture(marks, light = false) {
    const data = Buffer.alloc(width * height * channels, light ? 255 : 18);
    const colors = light ? { B: [120, 124, 126], Y: [201, 180, 88], G: [106, 170, 100] } : { B: [58, 58, 60], Y: [181, 159, 59], G: [83, 141, 78] };
    function box(x, y, w, h, color) {
        for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
            const offset = (yy * width + xx) * channels;
            color.forEach((value, c) => { data[offset + c] = value; });
        }
    }
    marks.forEach((row, i) => [...row].forEach((mark, j) => {
        box(220 + 65 * j, 100 + 65 * i, 60, 60, colors[mark]);
        box(240 + 65 * j, 120 + 65 * i, 10, 22, [255, 255, 255]); // Letter-shaped hole.
    }));
    return { data, box };
}
(async () => {
    const marks = ['BBBBY', 'GBGBG', 'GBGYG', 'GGBBG', 'GGGGG'];
    for (const light of [false, true]) {
        const { data } = fixture(marks, light);
        assert.deepEqual(findGrid(data, width, height).map(row => row.map(tile => tile.mark).join('')), marks);
        const jpeg = await sharp(data, { raw: { width, height, channels } }).resize({ width: 640 }).jpeg({ quality: 85 }).toBuffer();
        assert.deepEqual((await prepare(jpeg.toString('base64'))).marks, marks, 'JPEG scaling must preserve measured colors');
    }
    // A split desktop may contain same-colored UI controls at the exact same
    // height as the board. They are not additional columns in the Wordle grid.
    for (const left of [35, 435]) {
        for (const light of [false, true]) {
            const split = fixture([], light);
            const colors = light ? { B: [120,124,126], Y: [201,180,88], G: [106,170,100] }
                : { B: [58,58,60], Y: [181,159,59], G: [83,141,78] };
            marks.forEach((row, i) => {
                [...row].forEach((mark, j) => {
                    split.box(left + j * 45, 100 + i * 45, 40, 40, colors[mark]);
                    split.box(left + j * 45 + 14, 110 + i * 45, 8, 18, [255,255,255]);
                });
                split.box(left < 400 ? 640 : 60, 100 + i * 45, 40, 40, colors.B);
            });
            assert.deepEqual(findGrid(split.data, width, height).map(row => row.map(tile => tile.mark).join('')), marks);
            const jpeg = await sharp(split.data, { raw: { width, height, channels } })
                .resize({ width: 640 }).jpeg({ quality: 85 }).toBuffer();
            const prepared = await prepare(jpeg.toString('base64'));
            assert.deepEqual(prepared.marks, marks, 'Split desktop must retain measured colors after scaling');
            const cropped = await sharp(Buffer.from(prepared.data, 'base64')).metadata();
            assert.equal(cropped.width, 900);
            assert(Math.abs(cropped.height - 900) < 30, 'Crop contains only the five-row board, not adjacent app controls');
        }
    }
    const multiple = fixture(['BBBBY']);
    for (let j = 0; j < 5; j++) multiple.box(10 + j * 35, 300, 30, 30, [83,141,78]);
    assert.throws(() => findGrid(multiple.data, width, height), /More than one grid/);
    assert.equal(findGrid(fixture([]).data, width, height), null);
    const jitter = fixture([]);
    [220, 275, 331, 387, 444].forEach(x => jitter.box(x, 100, 51, 51, [83, 141, 78]));
    assert.equal(findGrid(jitter.data, width, height)[0].length, 5, 'Edge jitter must not accumulate across columns');
    const partial = fixture(['BBBBY', 'GBG']);
    assert.throws(() => findGrid(partial.data, width, height), /revealing/);
    // Matching keyboard/control squares below the sixth row or between row
    // positions must not trap a settled board in the "done" retry loop.
    for (const light of [false, true]) {
        for (const completed of [1, 2, 3, 6]) {
            const expected = Array.from({ length: completed }, () => 'BYBGB');
            const desktop = fixture(expected, light);
            const gray = light ? [120,124,126] : [58,58,60];
            desktop.box(220, 490, 60, 60, gray); // Seventh row position: keyboard.
            desktop.box(285, 35, 60, 60, gray); // Earlier cell remains ambiguous.
            if (completed < 6) assert.throws(() => findGrid(desktop.data, width, height), /revealing/);
            desktop.box(285, 35, 60, 60, light ? [255,255,255] : [18,18,18]);
            assert.deepEqual(findGrid(desktop.data, width, height).map(row => row.map(tile => tile.mark).join('')), expected);
            const jpeg = await sharp(desktop.data, { raw: { width, height, channels } })
                .resize({ width: 640 }).jpeg({ quality: 85 }).toBuffer();
            assert.deepEqual((await prepare(jpeg.toString('base64'))).marks, expected);
        }
        const offRow = fixture(['BYBGB'], light);
        offRow.box(220, 195, 60, 60, light ? [120,124,126] : [58,58,60]);
        assert.equal(findGrid(offRow.data, width, height).length, 1);
    }
    const gap = fixture(['BBBBY']);
    // A completed row after a missing row must never be compacted silently.
    for (let j = 0; j < 5; j++) gap.box(220 + 65 * j, 230, 60, 60, [83, 141, 78]);
    assert.throws(() => findGrid(gap.data, width, height), /incomplete/);
    // Optional private regression image: never copy the user's desktop into git.
    if (process.env.WORDLE_SCREENSHOT_PATH) {
        const input = require('node:fs').readFileSync(process.env.WORDLE_SCREENSHOT_PATH);
        for (const size of [2048, 1600, 1280, 800]) {
            const image = await sharp(input).resize({ width: size }).jpeg({ quality: 85 }).toBuffer();
            assert.deepEqual((await prepare(image.toString('base64'))).marks, ['BYBBY'], 'User CRANE split-screen capture');
        }
    }
    console.log('wordlePixels: both standard palettes, JPEG scaling, empty board, partial reveal and missing-row rejection passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
