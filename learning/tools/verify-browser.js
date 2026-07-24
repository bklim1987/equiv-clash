const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const root = path.resolve(__dirname, '..');
const target = pathToFileURL(path.join(root, '等值交易战-先备教学.html')).href;
const out = path.join(root, 'output', 'playwright');
fs.mkdirSync(out, { recursive: true });

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function touchTap(cdp, x, y) {
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x, y, radiusX: 4, radiusY: 4, force: 1 }]
  });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await new Promise(resolve => setTimeout(resolve, 100));
}

async function touchDrag(cdp, from, to, steps = 10) {
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: from.x, y: from.y, radiusX: 4, radiusY: 4, force: 1 }]
  });
  for (let step = 1; step <= steps; step += 1) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{
        x: from.x + (to.x - from.x) * step / steps,
        y: from.y + (to.y - from.y) * step / steps,
        radiusX: 4,
        radiusY: 4,
        force: 1
      }]
    });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await new Promise(resolve => setTimeout(resolve, 140));
}

async function penEvent(cdp, type, x, y, buttons, force, button = 'none') {
  await cdp.send('Input.dispatchMouseEvent', {
    type,
    x,
    y,
    buttons,
    force,
    button,
    pointerType: 'pen',
    clickCount: type === 'mousePressed' || type === 'mouseReleased' ? 1 : 0
  });
}

async function inkBounds(page) {
  return page.locator('#annotationCanvas').evaluate(canvas => {
    const image = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    let count = 0;
    let minX = canvas.width;
    let maxX = -1;
    let minY = canvas.height;
    let maxY = -1;
    for (let y = 0; y < canvas.height; y += 1) {
      for (let x = 0; x < canvas.width; x += 1) {
        if (image.data[(y * canvas.width + x) * 4 + 3] === 0) continue;
        count += 1;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }
    return {
      count,
      width: count ? maxX - minX + 1 : 0,
      height: count ? maxY - minY + 1 : 0
    };
  });
}

async function screenshotPage(page, number, suffix = '') {
  await page.waitForTimeout(260);
  await page.screenshot({ path: path.join(out, `page-${number}${suffix}.png`) });
}

(async () => {
  const browser = await chromium.launch({
    headless: true,
    channel: process.platform === 'win32' ? 'chrome' : undefined
  });
  const errors = [];

  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1.5
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(target);

  assert(await page.title() === '等值侦察训练营', 'Unexpected document title');
  assert(await page.locator('.page').count() === 5, 'Expected five teaching pages');
  assert(await page.locator('#heroBoard i.filled').count() === 40, 'Cover hundred-grid should show 40 filled cells');
  await screenshotPage(page, 1);

  await page.locator('#p1Choices button[data-answer="same"]').click();
  assert((await page.locator('#p1Feedback').textContent()).includes('滑杆验证'), 'Prediction feedback should defer proof to the slider');

  await page.locator('#pageDots button:nth-child(2)').click();
  const pageTwoBox = await page.locator('.equivalence-layout').boundingBox();
  assert(pageTwoBox.y >= 0 && pageTwoBox.y + pageTwoBox.height <= 800, 'Page 2 content overflows target viewport');
  assert(await page.locator('#hundredBoard i.filled').count() === 40, 'Default slider state should fill 40 cells');
  assert(await page.locator('#percentValue').textContent() === '40%', '40 percent readout incorrect');
  assert(await page.locator('#decimalHundredth').textContent() === '0.40', '40 decimal hundredths incorrect');
  assert(await page.locator('#decimalSimple').textContent() === '0.4', '40 simplified decimal incorrect');
  assert(await page.locator('#fractionReducedN').textContent() === '2', '40/100 numerator reduction incorrect');
  assert(await page.locator('#fractionReducedD').textContent() === '5', '40/100 denominator reduction incorrect');

  const percentBoxBefore = await page.locator('[data-representation="percent"]').boundingBox();
  await page.locator('[data-toggle="percent"]').click();
  assert(await page.locator('[data-representation="percent"]').evaluate(card => card.classList.contains('masked')), 'Percentage mask failed');
  const percentBoxAfter = await page.locator('[data-representation="percent"]').boundingBox();
  assert(Math.abs(percentBoxBefore.width - percentBoxAfter.width) < 1 && Math.abs(percentBoxBefore.height - percentBoxAfter.height) < 1, 'Masking should not change card geometry');
  await page.locator('#showAllRepresentations').click();
  assert(!await page.locator('[data-representation="percent"]').evaluate(card => card.classList.contains('masked')), 'Show-all failed');

  const expectedStates = [
    { value: 25, cells: 25, percent: '25%', hundredth: '0.25', reduced: ['1', '4'] },
    { value: 30, cells: 30, percent: '30%', hundredth: '0.30', simple: '0.3', reduced: ['3', '10'] },
    { value: 37, cells: 37, percent: '37%', hundredth: '0.37', reduced: null },
    { value: 100, cells: 100, percent: '100%', hundredth: '1.00', whole: '1' },
    { value: 0, cells: 0, percent: '0%', hundredth: '0.00', whole: '0' }
  ];
  for (const state of expectedStates) {
    await page.locator('#valueSlider').fill(String(state.value));
    assert(await page.locator('#hundredBoard i.filled').count() === state.cells, `Hundred-grid mismatch at ${state.value}`);
    assert(await page.locator('#percentValue').textContent() === state.percent, `Percent mismatch at ${state.value}`);
    assert(await page.locator('#decimalHundredth').textContent() === state.hundredth, `Decimal mismatch at ${state.value}`);
    if (state.simple) assert(await page.locator('#decimalSimple').textContent() === state.simple, `Simplified decimal mismatch at ${state.value}`);
    if (state.reduced) {
      assert(await page.locator('#fractionReducedN').textContent() === state.reduced[0], `Reduced numerator mismatch at ${state.value}`);
      assert(await page.locator('#fractionReducedD').textContent() === state.reduced[1], `Reduced denominator mismatch at ${state.value}`);
    }
    if (state.whole !== undefined) assert(await page.locator('#fractionWhole').textContent() === state.whole, `Whole fraction mismatch at ${state.value}`);
  }
  await page.locator('.game-values button[data-value="75"]').click();
  assert(await page.locator('#valueSlider').inputValue() === '75', 'Game-value shortcut did not set 75');
  assert(await page.locator('#fractionReducedN').textContent() === '3' && await page.locator('#fractionReducedD').textContent() === '4', '75/100 should reduce to 3/4');

  const sliderBox = await page.locator('#valueSlider').boundingBox();
  await page.mouse.move(sliderBox.x + sliderBox.width * .2, sliderBox.y + sliderBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(sliderBox.x + sliderBox.width * .65, sliderBox.y + sliderBox.height / 2, { steps: 8 });
  await page.mouse.up();
  const mouseSliderValue = Number(await page.locator('#valueSlider').inputValue());
  assert(mouseSliderValue >= 60 && mouseSliderValue <= 70, `Mouse slider drag did not update value: ${mouseSliderValue}`);
  await screenshotPage(page, 2);

  await page.locator('#pageDots button:nth-child(3)').click();
  await page.locator('#pairButtons button[data-left="25"]').click();
  assert(await page.locator('#complementBoard i.selected-part').count() === 25, 'Selected complement cells incorrect');
  assert(await page.locator('#complementBoard i.partner-part').count() === 75, 'Partner complement cells incorrect');
  assert(await page.locator('#leftHundredCount').textContent() === '25', 'Left stacked fraction numerator incorrect');
  assert(await page.locator('#rightHundredCount').textContent() === '75', 'Right stacked fraction numerator incorrect');
  assert(await page.locator('.thinking-note').count() === 0, 'Removed relationship note is still present');
  await page.locator('#pairButtons button[data-left="40"]').click();
  assert(await page.locator('#pairRightCard').textContent() === '60%', 'Right addend should start at 60%');
  await page.locator('#pairRightCard').click();
  assert(await page.locator('#pairRightCard .stacked-fraction span').allTextContents().then(parts => parts.join('/')) === '3/5', '60% should cycle to 3/5');
  await page.locator('#pairRightCard').click();
  assert(await page.locator('#pairRightCard').textContent() === '0.6', '3/5 should cycle to 0.6');
  await page.locator('#pairRightCard').click();
  assert(await page.locator('#pairRightCard').textContent() === '60%', '0.6 should cycle back to 60%');
  await screenshotPage(page, 3);

  await page.locator('#pageDots button:nth-child(4)').click();
  const hand = page.locator('#handCards button');
  assert(await page.locator('.rule-demo:not([hidden])').count() === 0, 'No collision animation should appear before the player chooses a card');
  await hand.nth(0).click();
  assert(await page.locator('#collisionResult').evaluate(element => element.classList.contains('good')), 'Equivalent collision should be classified as equivalence');
  assert(await page.locator('.rule-card[data-outcome="equivalent"].revealed .rule-demo.play:not([hidden])').count() === 1, 'Equivalent answer should reveal only the cancel animation');
  await hand.nth(1).click();
  assert(await page.locator('#collisionResult').evaluate(element => element.classList.contains('gold')), 'Complement collision should create gold rebound');
  assert(await page.locator('.rule-card[data-outcome="complement"].revealed .rule-demo.play:not([hidden])').count() === 1, 'Complement answer should reveal only the rebound animation');
  await hand.nth(2).click();
  assert(await page.locator('#collisionResult').evaluate(element => element.classList.contains('warn')), 'Invalid collision should pass through');
  assert(await page.locator('.rule-card[data-outcome="miss"].revealed .rule-demo.play:not([hidden])').count() === 1, 'Neither answer should reveal only the pass-through animation');
  assert(await page.locator('.rule-demo:not([hidden])').count() === 1, 'Only one collision animation should be visible at a time');
  assert(await page.locator('.rule-demo').count() === 3, 'Three animated rule demonstrations should be present');
  await screenshotPage(page, 4);

  await page.locator('#pageDots button:nth-child(5)').click();
  await page.locator('#stripOptions button:nth-child(2)').click();
  assert(await page.locator('#stripUnknown').textContent() === '0.7', '1 - 0.3 should equal 0.7');
  await page.locator('#nextStrip').click();
  await page.locator('#stripOptions button:nth-child(2)').click();
  assert(await page.locator('#stripUnknown').textContent() === '0.75', '1 - 0.25 should equal 0.75');
  await page.locator('#nextStrip').click();
  await page.locator('#stripOptions button:nth-child(1)').click();
  assert(await page.locator('#stripUnknown').textContent() === '0.2', '1 - 0.8 should equal 0.2');
  assert(await page.locator('#readySeal').evaluate(element => element.classList.contains('complete')), 'Completion seal should appear after three correct armor-removal questions');
  await screenshotPage(page, 5);

  // Mouse and stylus annotation verification.
  assert(await page.locator('#annotationPalette').evaluate(element => element.classList.contains('collapsed')), 'Annotation palette should start collapsed');
  assert(await page.locator('#annotationCanvas').evaluate(canvas => canvas.style.pointerEvents === 'none'), 'Collapsed palette must pass through');

  const paletteHandle = await page.locator('#paletteHandle').boundingBox();
  const paletteBeforeHover = await page.locator('#annotationPalette').boundingBox();
  await penEvent(cdp, 'mousePressed', paletteHandle.x + paletteHandle.width / 2, paletteHandle.y + paletteHandle.height / 2, 1, .5, 'left');
  await penEvent(cdp, 'mouseMoved', paletteHandle.x - 150, paletteHandle.y + 70, 0, 0);
  const paletteAfterHover = await page.locator('#annotationPalette').boundingBox();
  assert(Math.abs(paletteAfterHover.x - paletteBeforeHover.x) < 2 && Math.abs(paletteAfterHover.y - paletteBeforeHover.y) < 2, 'Stylus hover moved the palette');
  await penEvent(cdp, 'mouseReleased', paletteHandle.x - 150, paletteHandle.y + 70, 0, 0, 'left');

  await page.locator('#paletteHandle').click();
  assert(!await page.locator('#annotationPalette').evaluate(element => element.classList.contains('collapsed')), 'Mouse palette expansion failed');
  await page.locator('#penBtn').click();
  await page.mouse.move(470, 280);
  assert(await page.locator('#toolCursor').evaluate(element => element.classList.contains('visible') && element.classList.contains('pen')), 'Pen cursor indicator should be visible on mouse hover');
  await page.mouse.down();
  await page.mouse.move(670, 360, { steps: 2 });
  assert(await page.locator('#toolCursor').evaluate(element => element.classList.contains('visible')), 'Pen cursor indicator disappeared during mouse contact');
  await page.mouse.up();
  assert(await page.evaluate(() => window.__equivalenceLesson.annotation.getMarks('5').length) === 1, 'Mouse pen should create one stroke');

  await page.locator('#eraserBtn').click();
  await page.mouse.click(300, 200);
  assert(await page.evaluate(() => window.__equivalenceLesson.annotation.getMarks('5').length) === 1, 'Eraser outside radius removed a stroke');
  await page.mouse.click(570, 320);
  assert(await page.evaluate(() => window.__equivalenceLesson.annotation.getMarks('5').length) === 0, 'Segment midpoint erasing failed');

  await page.locator('#penBtn').click();
  await penEvent(cdp, 'mousePressed', 460, 250, 1, .5, 'left');
  await penEvent(cdp, 'mouseMoved', 470, 260, 1, .5);
  const penPointsBeforeHover = await page.evaluate(() => window.__equivalenceLesson.annotation.getMarks('5')[0].length);
  await penEvent(cdp, 'mouseMoved', 830, 260, 0, 0);
  const penPointsAfterHover = await page.evaluate(() => window.__equivalenceLesson.annotation.getMarks('5')[0].length);
  assert(penPointsAfterHover === penPointsBeforeHover, 'Stylus hover extended a stroke');
  assert(await page.locator('#toolCursor').evaluate(element => element.classList.contains('visible')), 'Tool indicator should follow stylus hover');
  await penEvent(cdp, 'mouseReleased', 830, 260, 0, 0, 'left');

  await page.evaluate(() => {
    const canvas = document.querySelector('#annotationCanvas');
    canvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 777, pointerType: 'pen', button: 0, buttons: 1, pressure: .5, clientX: 520, clientY: 300, isPrimary: true }));
    canvas.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 777, pointerType: 'pen', buttons: 0, pressure: 0, clientX: 520, clientY: 300, isPrimary: true }));
    canvas.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 777, pointerType: 'pen', buttons: 1, pressure: .5, clientX: 900, clientY: 300, isPrimary: true }));
  });
  const cancelStroke = await page.evaluate(() => window.__equivalenceLesson.annotation.getMarks('5').at(-1));
  assert(cancelStroke.length === 1, 'pointercancel did not stop the active stroke');

  await page.locator('#clearBtn').click();
  assert((await inkBounds(page)).count === 0, 'Clear-all annotation failed');

  await page.locator('#penBtn').click();
  await page.mouse.move(420, 250);
  await page.mouse.down();
  await page.mouse.move(620, 350, { steps: 4 });
  await page.mouse.up();
  const marksBeforeResize = await page.evaluate(() => window.__equivalenceLesson.annotation.getMarks('5').length);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.waitForTimeout(180);
  assert(await page.evaluate(() => window.__equivalenceLesson.annotation.getMarks('5').length) === marksBeforeResize, 'Resize lost normalized marks');
  assert((await inkBounds(page)).count > 0, 'Resize failed to redraw annotation');
  await page.locator('#clearBtn').click();
  await page.locator('#paletteHandle').click();
  assert(await page.locator('#annotationPalette').evaluate(element => element.classList.contains('collapsed')), 'Mouse palette collapse failed');
  assert(await page.locator('#annotationCanvas').evaluate(canvas => canvas.style.pointerEvents === 'none'), 'Mouse collapse did not restore pass-through');

  // Actual Touch Events at classroom size: navigation, slider drag, palette, pen, eraser, clear, and pass-through.
  const touchContext = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    deviceScaleFactor: 1.5,
    hasTouch: true
  });
  const touchPage = await touchContext.newPage();
  touchPage.on('console', message => {
    if (message.type() === 'error') errors.push(`touch:${message.text()}`);
  });
  touchPage.on('pageerror', error => errors.push(`touch:${error.message}`));
  await touchPage.goto(target);
  const touchCdp = await touchContext.newCDPSession(touchPage);

  const dot2 = await touchPage.locator('#pageDots button:nth-child(2)').boundingBox();
  await touchTap(touchCdp, dot2.x + dot2.width / 2, dot2.y + dot2.height / 2);
  assert(await touchPage.locator('#pageNow').textContent() === '2', 'Touch navigation failed');

  const touchSlider = await touchPage.locator('#valueSlider').boundingBox();
  await touchDrag(
    touchCdp,
    { x: touchSlider.x + touchSlider.width * .15, y: touchSlider.y + touchSlider.height / 2 },
    { x: touchSlider.x + touchSlider.width * .78, y: touchSlider.y + touchSlider.height / 2 }
  );
  const touchSliderValue = Number(await touchPage.locator('#valueSlider').inputValue());
  assert(touchSliderValue >= 75 && touchSliderValue <= 81, `Actual touch slider drag failed: ${touchSliderValue}`);
  assert(await touchPage.locator('#hundredBoard i.filled').count() === touchSliderValue, 'Touch slider did not synchronize hundred-grid');

  const touchHandle = await touchPage.locator('#paletteHandle').boundingBox();
  const oldPalette = await touchPage.locator('#annotationPalette').boundingBox();
  await touchDrag(
    touchCdp,
    { x: touchHandle.x + touchHandle.width / 2, y: touchHandle.y + touchHandle.height / 2 },
    { x: touchHandle.x - 170, y: touchHandle.y + 85 }
  );
  const newPalette = await touchPage.locator('#annotationPalette').boundingBox();
  assert(Math.abs(newPalette.x - oldPalette.x) > 90, 'Touch palette movement failed');
  assert(await touchPage.locator('#annotationPalette').evaluate(element => element.classList.contains('collapsed')), 'Dragging palette should not expand it');

  const movedHandle = await touchPage.locator('#paletteHandle').boundingBox();
  await touchTap(touchCdp, movedHandle.x + movedHandle.width / 2, movedHandle.y + movedHandle.height / 2);
  assert(!await touchPage.locator('#annotationPalette').evaluate(element => element.classList.contains('collapsed')), 'Touch palette expansion failed');
  const touchPen = await touchPage.locator('#penBtn').boundingBox();
  await touchTap(touchCdp, touchPen.x + touchPen.width / 2, touchPen.y + touchPen.height / 2);
  await touchDrag(touchCdp, { x: 430, y: 230 }, { x: 650, y: 345 });
  assert(await touchPage.evaluate(() => window.__equivalenceLesson.annotation.getMarks('2').length) === 1, 'Actual touch pen failed');
  assert(!await touchPage.locator('#toolCursor').evaluate(element => element.classList.contains('visible')), 'Tool cursor should be hidden for finger touch');

  const touchEraser = await touchPage.locator('#eraserBtn').boundingBox();
  await touchTap(touchCdp, touchEraser.x + touchEraser.width / 2, touchEraser.y + touchEraser.height / 2);
  await touchTap(touchCdp, 540, 288);
  assert(await touchPage.evaluate(() => window.__equivalenceLesson.annotation.getMarks('2').length) === 0, 'Touch stroke eraser failed');

  const touchClear = await touchPage.locator('#clearBtn').boundingBox();
  await touchTap(touchCdp, touchClear.x + touchClear.width / 2, touchClear.y + touchClear.height / 2);
  const expandedHandle = await touchPage.locator('#paletteHandle').boundingBox();
  await touchTap(touchCdp, expandedHandle.x + expandedHandle.width / 2, expandedHandle.y + expandedHandle.height / 2);
  assert(await touchPage.locator('#annotationPalette').evaluate(element => element.classList.contains('collapsed')), 'Touch palette collapse failed');
  assert(await touchPage.locator('#annotationCanvas').evaluate(canvas => canvas.style.pointerEvents === 'none'), 'Touch collapse did not restore pass-through');
  const dot3 = await touchPage.locator('#pageDots button:nth-child(3)').boundingBox();
  await touchTap(touchCdp, dot3.x + dot3.width / 2, dot3.y + dot3.height / 2);
  assert(await touchPage.locator('#pageNow').textContent() === '3', 'Underlying navigation failed after touch annotation was disabled');
  const rightAddend = await touchPage.locator('#pairRightCard').boundingBox();
  await touchTap(touchCdp, rightAddend.x + rightAddend.width / 2, rightAddend.y + rightAddend.height / 2);
  assert(await touchPage.locator('#pairRightCard .stacked-fraction span').allTextContents().then(parts => parts.join('/')) === '3/5', 'Touch addend cycle to fraction failed');
  await touchTap(touchCdp, rightAddend.x + rightAddend.width / 2, rightAddend.y + rightAddend.height / 2);
  assert(await touchPage.locator('#pairRightCard').textContent() === '0.6', 'Touch addend cycle to decimal failed');
  await touchTap(touchCdp, rightAddend.x + rightAddend.width / 2, rightAddend.y + rightAddend.height / 2);
  assert(await touchPage.locator('#pairRightCard').textContent() === '60%', 'Touch addend cycle back to percent failed');
  await touchPage.screenshot({ path: path.join(out, 'touch-page-3.png') });

  assert(errors.length === 0, `Browser errors: ${errors.join(' | ')}`);
  await touchContext.close();
  await context.close();
  await browser.close();
  console.log('PASS: math states, five-page flow, mouse, actual Touch Events, stylus hover/contact, annotation lifecycle, resize, and 1280x800@1.5/1366x768@1.5 layouts.');
})().catch(error => {
  console.error(error.stack || error);
  process.exit(1);
});
