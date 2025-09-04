document.addEventListener('DOMContentLoaded', function() {
  const actionButton = document.getElementById('action-button');
  const notification = document.getElementById('notification');
  const aScene = document.querySelector('a-scene');

  let pressTimer, mediaRecorder, recordedChunks = [], isRecording = false, videoElement;

  // Canvas finale per foto/video
  const finalCanvas = document.createElement('canvas');
  const ctx = finalCanvas.getContext('2d');

  // Migliora nitidezza 3D su schermi HiDPI quando il renderer è pronto
  const onSceneLoaded = () => {
    try {
      if (AFRAME.scenes[0] && AFRAME.scenes[0].renderer) {
        AFRAME.scenes[0].renderer.setPixelRatio(window.devicePixelRatio || 1);
      }
    } catch (e) {}
  };
  if (aScene.hasLoaded) onSceneLoaded(); else aScene.addEventListener('loaded', onSceneLoaded);

  window.onerror = function(message, source, lineno, colno) {
    notification.style.display = 'block';
    notification.textContent = `Error: ${message} (${lineno}:${colno})`;
  };

  const findVideoEl = () => document.querySelector('video');

  const createCanvasWithScreenshot = async (aframeCanvas) => {
    let screenshotCanvas = document.querySelector('#screenshotCanvas');
    if (!screenshotCanvas) {
      screenshotCanvas = document.createElement('canvas');
      screenshotCanvas.id = 'screenshotCanvas';
      screenshotCanvas.hidden = true;
      document.body.appendChild(screenshotCanvas);
    }
    screenshotCanvas.width = aframeCanvas.width;
    screenshotCanvas.height = aframeCanvas.height;
    const ctxScreenshot = screenshotCanvas.getContext('2d');
    ctxScreenshot.drawImage(aframeCanvas, 0, 0);
    return screenshotCanvas;
  };

  // ====== Salvataggio: Web Share API + fallback download ======
  async function saveFile(blob, filename) {
    try {
      const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'AR capture', text: 'Scatto AR' });
        return;
      }
    } catch (e) { /* utente ha annullato o share non riuscita -> fallback */ }

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
  }
  // ============================================================

  // Press breve = foto, lunga = video
  const pressDelay = 500;
  actionButton.addEventListener('touchstart', () => { pressTimer = setTimeout(startRecording, pressDelay); });
  actionButton.addEventListener('touchend', () => { clearTimeout(pressTimer); isRecording ? stopRecording() : screenshot(); });
  actionButton.addEventListener('mousedown', () => { pressTimer = setTimeout(startRecording, pressDelay); });
  actionButton.addEventListener('mouseup', () => { clearTimeout(pressTimer); isRecording ? stopRecording() : screenshot(); });

  function stopRecording() {
    if (mediaRecorder && isRecording) {
      mediaRecorder.stop();
      isRecording = false;
      actionButton.classList.remove('recording');
    }
  }

  function drawFrame() {
    ctx.drawImage(videoElement, 0, 0, finalCanvas.width, finalCanvas.height);
    ctx.drawImage(aScene.canvas, 0, 0, finalCanvas.width, finalCanvas.height);
    if (isRecording) requestAnimationFrame(drawFrame);
  }

  async function startRecording() {
    try {
      videoElement = findVideoEl();
      if (!videoElement) throw new Error('AR video stream not found.');

      finalCanvas.width = videoElement.videoWidth || 1280;
      finalCanvas.height = videoElement.videoHeight || 720;

      const stream = finalCanvas.captureStream();
      mediaRecorder = new MediaRecorder(stream);
      recordedChunks = [];

      mediaRecorder.ondataavailable = e => { if (e.data.size > 0) recordedChunks.push(e.data); };
      mediaRecorder.onstop = async () => {
        const blob = new Blob(recordedChunks, { type: 'video/mp4' });
        await saveFile(blob, `ar-video-${Date.now()}.mp4`);
        actionButton.classList.remove('recording');
      };

      isRecording = true;
      actionButton.classList.add('recording');
      drawFrame();
      mediaRecorder.start();
    } catch (error) {
      showNotification(`Error: ${error.message}`);
    }
  }

  function showNotification(message) {
    notification.textContent = message;
    notification.style.display = 'block';
    setTimeout(() => { notification.style.display = 'none'; }, 3000);
  }

  async function screenshot() {
    stopRecording();
    try {
      // 1) Trova video/stream
      videoElement = findVideoEl();
      if (!videoElement || !videoElement.srcObject) throw new Error('Camera stream not found');
      const track = videoElement.srcObject.getVideoTracks()[0];

      // 2) Render una frame del 3D per allineare la posa
      aScene.render(AFRAME.scenes[0].object3D, AFRAME.scenes[0].camera);
      const overlayCanvas = await createCanvasWithScreenshot(aScene.canvas);

      // 3) Prova scatto piena risoluzione con ImageCapture
      let bgBitmap = null;
      if ('ImageCapture' in window) {
        try {
          const ic = new ImageCapture(track);
          const photoBlob = await ic.takePhoto();  // full-res se supportato
          bgBitmap = await createImageBitmap(photoBlob);
        } catch (e) { /* fallback sotto */ }
      }

      // 4) Disegna background (foto piena risoluzione o frame video)
      if (bgBitmap) {
        finalCanvas.width = bgBitmap.width;
        finalCanvas.height = bgBitmap.height;
        ctx.drawImage(bgBitmap, 0, 0);
      } else {
        const vw = videoElement.videoWidth || 1280;
        const vh = videoElement.videoHeight || 720;
        finalCanvas.width = vw; finalCanvas.height = vh;
        ctx.drawImage(videoElement, 0, 0, vw, vh);
      }

      // 5) Sovrapponi overlay 3D scalato alle dimensioni finali
      ctx.drawImage(
        overlayCanvas,
        0, 0, overlayCanvas.width, overlayCanvas.height,
        0, 0, finalCanvas.width, finalCanvas.height
      );

      // 6) Salva con Web Share (Galleria) o download fallback
      const d = new Date();
      const name = `ar-screenshot-${d.getFullYear()}-${d.getMonth()+1}-${d.getDate()}_${d.getHours()}-${d.getMinutes()}-${d.getSeconds()}.png`;
      finalCanvas.toBlob(async (blob) => { await saveFile(blob, name); }, 'image/png');

    } catch (e) {
      console.error('Screenshot creation error:', e);
      showNotification('Error creating screenshot: ' + e.message);
    }
  }
});
