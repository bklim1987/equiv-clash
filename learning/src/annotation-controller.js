(function attachVitAnnotationController(global) {
  'use strict';

  function createVitAnnotationController(options) {
    const config = options || {};
    const canvas = typeof config.canvas === 'string'
      ? document.querySelector(config.canvas)
      : config.canvas;
    if (!canvas) throw new Error('createVitAnnotationController requires a canvas');

    const ctx = canvas.getContext('2d');
    const marksByPage = new Map();
    const getPageKey = config.getPageKey || (() => 'default');
    const touchFallback = config.touchFallback !== false;
    const penColor = config.penColor || '#d83c34';
    const penWidth = config.penWidth || 4;
    const eraserRadius = config.eraserRadius ?? Math.max(8, penWidth / 2 + 6);
    const cursorIndicator = typeof config.cursorIndicator === 'string'
      ? document.querySelector(config.cursorIndicator)
      : config.cursorIndicator;
    const cursorHotspots = config.cursorHotspots || {};
    const originalCanvasCursor = canvas.style.cursor;
    const listeners = [];

    let tool = 'off';
    let drawing = false;
    let currentStroke = null;
    let activePointerId = null;
    let activeTouchId = null;

    function listen(target, type, handler, settings) {
      target.addEventListener(type, handler, settings);
      listeners.push(() => target.removeEventListener(type, handler, settings));
    }

    function pageMarks(pageKey = getPageKey()) {
      const key = String(pageKey);
      if (!marksByPage.has(key)) marksByPage.set(key, []);
      return marksByPage.get(key);
    }

    function canvasRect() {
      return canvas.getBoundingClientRect();
    }

    function normalizedPoint(clientX, clientY) {
      const rect = canvasRect();
      return {
        x: (clientX - rect.left) / Math.max(1, rect.width),
        y: (clientY - rect.top) / Math.max(1, rect.height)
      };
    }

    function localPoint(clientX, clientY) {
      const rect = canvasRect();
      return { x: clientX - rect.left, y: clientY - rect.top };
    }

    function distanceToSegment(point, start, end) {
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const lengthSquared = dx * dx + dy * dy;
      if (!lengthSquared) return Math.hypot(point.x - start.x, point.y - start.y);
      const position = Math.max(0, Math.min(1,
        ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared
      ));
      return Math.hypot(
        point.x - (start.x + position * dx),
        point.y - (start.y + position * dy)
      );
    }

    function distanceToStroke(stroke, point, rect) {
      if (!stroke.length) return Infinity;
      const toPixels = value => ({ x: value.x * rect.width, y: value.y * rect.height });
      if (stroke.length === 1) {
        const onlyPoint = toPixels(stroke[0]);
        return Math.hypot(point.x - onlyPoint.x, point.y - onlyPoint.y);
      }
      let nearest = Infinity;
      for (let index = 1; index < stroke.length; index += 1) {
        nearest = Math.min(nearest, distanceToSegment(
          point,
          toPixels(stroke[index - 1]),
          toPixels(stroke[index])
        ));
      }
      return nearest;
    }

    function hideCursorIndicator() {
      if (!cursorIndicator) return;
      cursorIndicator.classList.remove('visible', 'pen', 'eraser');
    }

    function updateCursorIndicator(event) {
      if (!cursorIndicator || tool === 'off' || event.pointerType === 'touch') {
        hideCursorIndicator();
        return;
      }
      const hotspot = cursorHotspots[tool] || { x: 0, y: 0 };
      cursorIndicator.classList.remove('pen', 'eraser');
      cursorIndicator.classList.add('visible', tool);
      cursorIndicator.style.transform = 'translate('
        + (event.clientX - hotspot.x) + 'px,'
        + (event.clientY - hotspot.y) + 'px)';
    }

    function redraw() {
      const rect = canvasRect();
      ctx.clearRect(0, 0, rect.width, rect.height);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = penColor;
      ctx.fillStyle = penColor;
      ctx.lineWidth = penWidth;

      pageMarks().forEach(stroke => {
        if (!stroke.length) return;
        if (stroke.length === 1) {
          ctx.beginPath();
          ctx.arc(stroke[0].x * rect.width, stroke[0].y * rect.height, penWidth / 2, 0, Math.PI * 2);
          ctx.fill();
          return;
        }
        ctx.beginPath();
        ctx.moveTo(stroke[0].x * rect.width, stroke[0].y * rect.height);
        stroke.slice(1).forEach(point => ctx.lineTo(point.x * rect.width, point.y * rect.height));
        ctx.stroke();
      });
    }

    function resize() {
      const rect = canvasRect();
      const dpr = Math.max(1, global.devicePixelRatio || 1);
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      redraw();
    }

    function eraseAt(clientX, clientY) {
      const rect = canvasRect();
      const target = localPoint(clientX, clientY);
      let bestStroke = -1;
      let bestDistance = eraserRadius;

      pageMarks().forEach((stroke, strokeIndex) => {
        const distance = distanceToStroke(stroke, target, rect);
        if (distance <= bestDistance) {
          bestDistance = distance;
          bestStroke = strokeIndex;
        }
      });

      if (bestStroke >= 0) {
        pageMarks().splice(bestStroke, 1);
        redraw();
      }
    }

    function begin(clientX, clientY) {
      if (tool === 'eraser') {
        drawing = true;
        eraseAt(clientX, clientY);
        return;
      }
      if (tool !== 'pen') return;
      drawing = true;
      currentStroke = [normalizedPoint(clientX, clientY)];
      pageMarks().push(currentStroke);
      redraw();
    }

    function move(clientX, clientY) {
      if (!drawing) return;
      if (tool === 'eraser') {
        eraseAt(clientX, clientY);
        return;
      }
      if (!currentStroke) return;
      currentStroke.push(normalizedPoint(clientX, clientY));
      redraw();
    }

    function finishStroke() {
      drawing = false;
      currentStroke = null;
    }

    function endPointer(event) {
      if (activePointerId === null) return;
      if (event && typeof event.pointerId === 'number' && event.pointerId !== activePointerId) return;
      const pointerId = activePointerId;
      activePointerId = null;
      finishStroke();
      if (canvas.hasPointerCapture && canvas.hasPointerCapture(pointerId)) {
        try { canvas.releasePointerCapture(pointerId); } catch (_) {}
      }
    }

    function endTouch() {
      if (activeTouchId === null) return;
      activeTouchId = null;
      finishStroke();
    }

    function pointerDown(event) {
      if (touchFallback && event.pointerType === 'touch') {
        hideCursorIndicator();
        return;
      }
      updateCursorIndicator(event);
      const primaryContact = (event.buttons & 1) === 1;
      const penHasPressure = event.pointerType !== 'pen' || event.pressure > 0;
      if (tool === 'off' || event.button !== 0 || event.isPrimary === false
        || activePointerId !== null || !primaryContact || !penHasPressure) return;
      event.preventDefault();
      activePointerId = event.pointerId;
      begin(event.clientX, event.clientY);
      try { canvas.setPointerCapture(event.pointerId); } catch (_) {}
    }

    function pointerMove(event) {
      if (touchFallback && event.pointerType === 'touch') {
        hideCursorIndicator();
        return;
      }
      updateCursorIndicator(event);
      if (!drawing || event.pointerId !== activePointerId) return;
      const primaryContact = (event.buttons & 1) === 1;
      const penHasPressure = event.pointerType !== 'pen' || event.pressure > 0;
      if (!primaryContact || !penHasPressure) {
        endPointer(event);
        return;
      }
      event.preventDefault();
      move(event.clientX, event.clientY);
    }

    function pointerEnd(event) {
      if (touchFallback && event.pointerType === 'touch') return;
      updateCursorIndicator(event);
      endPointer(event);
    }

    function pointerCancel(event) {
      if (touchFallback && event.pointerType === 'touch') return;
      hideCursorIndicator();
      endPointer(event);
    }

    function pointerCaptureLost(event) {
      const interrupted = activePointerId !== null && event.pointerId === activePointerId;
      endPointer(event);
      if (interrupted) hideCursorIndicator();
    }

    function findTouch(list, identifier) {
      return Array.from(list || []).find(touch => touch.identifier === identifier);
    }

    function touchStart(event) {
      if (!touchFallback || tool === 'off' || activeTouchId !== null || activePointerId !== null) return;
      hideCursorIndicator();
      const touch = event.changedTouches[0];
      if (!touch) return;
      activeTouchId = touch.identifier;
      begin(touch.clientX, touch.clientY);
      event.preventDefault();
    }

    function touchMove(event) {
      if (!touchFallback || activeTouchId === null || !drawing) return;
      const touch = findTouch(event.touches, activeTouchId) || findTouch(event.changedTouches, activeTouchId);
      if (!touch) return;
      move(touch.clientX, touch.clientY);
      event.preventDefault();
    }

    function touchEnd(event) {
      if (!touchFallback || activeTouchId === null) return;
      if (findTouch(event.changedTouches, activeTouchId)) endTouch();
      event.preventDefault();
    }

    function interruptAll() {
      endPointer();
      endTouch();
      hideCursorIndicator();
    }

    function setTool(nextTool) {
      if (!['off', 'pen', 'eraser'].includes(nextTool)) throw new Error(`Unsupported annotation tool: ${nextTool}`);
      interruptAll();
      tool = nextTool;
      canvas.style.pointerEvents = tool === 'off' ? 'none' : 'auto';
      if (cursorIndicator) canvas.style.cursor = tool === 'off' ? originalCanvasCursor : 'none';
      if (typeof config.onToolChange === 'function') config.onToolChange(tool);
    }

    function clear(pageKey = getPageKey()) {
      marksByPage.set(String(pageKey), []);
      if (String(pageKey) === String(getPageKey())) redraw();
    }

    function destroy() {
      interruptAll();
      canvas.style.cursor = originalCanvasCursor;
      listeners.splice(0).forEach(remove => remove());
    }

    canvas.style.touchAction = 'none';
    if (cursorIndicator) cursorIndicator.style.pointerEvents = 'none';
    listen(canvas, 'pointerdown', pointerDown);
    listen(canvas, 'pointermove', pointerMove);
    listen(canvas, 'pointerenter', updateCursorIndicator);
    listen(canvas, 'pointerleave', () => {
      if (activePointerId === null) hideCursorIndicator();
    });
    listen(canvas, 'pointerup', pointerEnd);
    listen(canvas, 'pointercancel', pointerCancel);
    listen(canvas, 'lostpointercapture', pointerCaptureLost);
    listen(global, 'pointerup', event => {
      if (!touchFallback || event.pointerType !== 'touch') endPointer(event);
    }, true);
    listen(global, 'blur', interruptAll);

    if (touchFallback) {
      const touchSettings = { passive: false };
      listen(canvas, 'touchstart', touchStart, touchSettings);
      listen(canvas, 'touchmove', touchMove, touchSettings);
      listen(canvas, 'touchend', touchEnd, touchSettings);
      listen(canvas, 'touchcancel', touchEnd, touchSettings);
    }

    setTool(config.initialTool || 'off');
    resize();

    return {
      clear,
      destroy,
      getMarks: pageKey => pageMarks(pageKey),
      getTool: () => tool,
      redraw,
      resize,
      setTool
    };
  }

  global.createVitAnnotationController = createVitAnnotationController;

  function createVitMovablePaletteController(options) {
    const config = options || {};
    const palette = typeof config.palette === 'string' ? document.querySelector(config.palette) : config.palette;
    const handle = typeof config.handle === 'string' ? document.querySelector(config.handle) : config.handle;
    if (!palette || !handle) throw new Error('createVitMovablePaletteController requires palette and handle elements');

    const collapsedClass = config.collapsedClass || 'collapsed';
    const touchFallback = config.touchFallback !== false;
    const dragThreshold = config.dragThreshold || 6;
    const listeners = [];
    let collapsed = config.initialCollapsed !== false;
    let drag = null;
    let activePointerId = null;
    let activeTouchId = null;

    function listen(target, type, handler, settings) {
      target.addEventListener(type, handler, settings);
      listeners.push(() => target.removeEventListener(type, handler, settings));
    }

    function setCollapsed(next) {
      collapsed = Boolean(next);
      palette.classList.toggle(collapsedClass, collapsed);
      handle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      if (collapsed && typeof config.onCollapse === 'function') config.onCollapse();
      if (typeof config.onCollapsedChange === 'function') config.onCollapsedChange(collapsed);
    }

    function begin(clientX, clientY) {
      const rect = palette.getBoundingClientRect();
      drag = {
        dx: clientX - rect.left,
        dy: clientY - rect.top,
        startX: clientX,
        startY: clientY,
        moved: false
      };
    }

    function move(clientX, clientY) {
      if (!drag) return;
      if (Math.hypot(clientX - drag.startX, clientY - drag.startY) > dragThreshold) drag.moved = true;
      if (!drag.moved) return;
      const left = Math.max(4, Math.min(global.innerWidth - palette.offsetWidth - 4, clientX - drag.dx));
      const top = Math.max(4, Math.min(global.innerHeight - palette.offsetHeight - 4, clientY - drag.dy));
      palette.style.left = `${left}px`;
      palette.style.top = `${top}px`;
      palette.style.right = 'auto';
      palette.style.bottom = 'auto';
    }

    function finish(allowToggle) {
      if (!drag) return;
      const moved = drag.moved;
      drag = null;
      if (allowToggle && !moved) setCollapsed(!collapsed);
    }

    function endPointer(event, allowToggle) {
      if (activePointerId === null) return;
      if (event && typeof event.pointerId === 'number' && event.pointerId !== activePointerId) return;
      const pointerId = activePointerId;
      activePointerId = null;
      finish(allowToggle);
      if (handle.hasPointerCapture && handle.hasPointerCapture(pointerId)) {
        try { handle.releasePointerCapture(pointerId); } catch (_) {}
      }
    }

    function pointerDown(event) {
      if (touchFallback && event.pointerType === 'touch') return;
      if (event.button !== 0 || event.isPrimary === false || activePointerId !== null || activeTouchId !== null) return;
      activePointerId = event.pointerId;
      begin(event.clientX, event.clientY);
      try { handle.setPointerCapture(event.pointerId); } catch (_) {}
      event.preventDefault();
    }

    function pointerMove(event) {
      if (touchFallback && event.pointerType === 'touch') return;
      if (event.pointerId !== activePointerId || !drag) return;
      const primaryContact = (event.buttons & 1) === 1;
      const penHasPressure = event.pointerType !== 'pen' || event.pressure > 0;
      if (!primaryContact || !penHasPressure) {
        endPointer(event, false);
        return;
      }
      move(event.clientX, event.clientY);
      event.preventDefault();
    }

    function findTouch(list, identifier) {
      return Array.from(list || []).find(touch => touch.identifier === identifier);
    }

    function touchStart(event) {
      if (!touchFallback || activeTouchId !== null || activePointerId !== null) return;
      const touch = event.changedTouches[0];
      if (!touch) return;
      activeTouchId = touch.identifier;
      begin(touch.clientX, touch.clientY);
      event.preventDefault();
    }

    function touchMove(event) {
      if (!touchFallback || activeTouchId === null || !drag) return;
      const touch = findTouch(event.touches, activeTouchId) || findTouch(event.changedTouches, activeTouchId);
      if (!touch) return;
      move(touch.clientX, touch.clientY);
      event.preventDefault();
    }

    function touchEnd(event, allowToggle) {
      if (!touchFallback || activeTouchId === null) return;
      if (!findTouch(event.changedTouches, activeTouchId)) return;
      activeTouchId = null;
      finish(allowToggle);
      event.preventDefault();
    }

    function interrupt() {
      endPointer(null, false);
      if (activeTouchId !== null) {
        activeTouchId = null;
        finish(false);
      }
    }

    function keepInViewport() {
      const rect = palette.getBoundingClientRect();
      if (!palette.style.left && !palette.style.top) return;
      palette.style.left = `${Math.max(4, Math.min(global.innerWidth - rect.width - 4, rect.left))}px`;
      palette.style.top = `${Math.max(4, Math.min(global.innerHeight - rect.height - 4, rect.top))}px`;
    }

    listen(handle, 'pointerdown', pointerDown);
    listen(global, 'pointermove', pointerMove);
    listen(global, 'pointerup', event => {
      if (!touchFallback || event.pointerType !== 'touch') endPointer(event, true);
    }, true);
    listen(handle, 'pointercancel', event => endPointer(event, false));
    listen(handle, 'lostpointercapture', event => endPointer(event, false));
    listen(global, 'blur', interrupt);
    listen(global, 'resize', keepInViewport);
    listen(handle, 'keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      setCollapsed(!collapsed);
    });

    if (touchFallback) {
      const touchSettings = { passive: false };
      listen(handle, 'touchstart', touchStart, touchSettings);
      listen(handle, 'touchmove', touchMove, touchSettings);
      listen(handle, 'touchend', event => touchEnd(event, true), touchSettings);
      listen(handle, 'touchcancel', event => touchEnd(event, false), touchSettings);
    }

    setCollapsed(collapsed);

    return {
      destroy() {
        interrupt();
        listeners.splice(0).forEach(remove => remove());
      },
      isCollapsed: () => collapsed,
      setCollapsed
    };
  }

  global.createVitMovablePaletteController = createVitMovablePaletteController;
})(window);
