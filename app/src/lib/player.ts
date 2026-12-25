// Página mínima que reproduce una cámara en vivo por WebRTC usando el go2rtc
// que trae Frigate (/live/webrtc/api/ws). Se carga dentro de un WebView con
// baseUrl = server, así la conexión sale con la cookie de sesión.

export function playerHtml(stream: string, token: string | null, sleepy = false): string {
  const cfg = JSON.stringify({ stream, token });
  const firstMsg = sleepy ? 'Conectando con la cámara (puede tardar hasta 20 s)…' : 'Conectando…';
  return `<!DOCTYPE html>
<html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>
  html,body{margin:0;height:100%;background:#000;overflow:hidden}
  video{width:100%;height:100%;object-fit:contain;background:#000;transform-origin:0 0;touch-action:none}
  #pip{position:absolute;top:10px;right:10px;display:none;padding:7px 10px;border-radius:8px;border:0;
       background:rgba(0,0,0,.55);color:#F7F4EC;font:600 13px -apple-system,Roboto,sans-serif}
  #zoom{position:absolute;top:10px;left:10px;display:none;padding:5px 9px;border-radius:8px;
        background:rgba(0,0,0,.55);color:#F7F4EC;font:600 12px -apple-system,Roboto,sans-serif}
  #msg{position:absolute;inset:auto 0 16px 0;text-align:center;color:#9aa4b2;font:14px -apple-system,Roboto,sans-serif}
</style></head>
<body>
<video id="v" autoplay muted playsinline></video>
<div id="msg">${firstMsg}</div>
<button id="pip">Ventana flotante</button>
<div id="zoom"></div>
<script>
(function(){
  var cfg = ${cfg};
  if (cfg.token) {
    document.cookie = 'frigate_token=' + cfg.token + '; path=/; secure; samesite=lax';
  }
  var video = document.getElementById('v');
  var msg = document.getElementById('msg');
  var retry = 0, ws, pc, attempt = 0;

  function say(t){ msg.textContent = t || ''; }
  function post(type, extra){
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify({type:type, extra:extra||null}));
  }

  function start(){
    var my = ++attempt;
    var proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(proto + '//' + location.host + '/live/webrtc/api/ws?src=' + encodeURIComponent(cfg.stream));
    pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    pc.addTransceiver('video', { direction: 'recvonly' });
    pc.addTransceiver('audio', { direction: 'recvonly' });
    pc.ontrack = function(e){
      if (video.srcObject !== e.streams[0]) video.srcObject = e.streams[0];
    };
    pc.onicecandidate = function(e){
      if (e.candidate && ws.readyState === 1) ws.send(JSON.stringify({type:'webrtc/candidate', value:e.candidate.candidate}));
    };
    pc.onconnectionstatechange = function(){
      if (pc.connectionState === 'connected') { say(''); retry = 0; post('playing'); }
      if (my === attempt && (pc.connectionState === 'failed' || pc.connectionState === 'disconnected')) restart();
    };
    ws.onopen = function(){
      pc.createOffer().then(function(offer){
        return pc.setLocalDescription(offer).then(function(){
          ws.send(JSON.stringify({type:'webrtc/offer', value: offer.sdp}));
        });
      });
    };
    ws.onmessage = function(ev){
      var m = JSON.parse(ev.data);
      if (m.type === 'webrtc/answer') pc.setRemoteDescription({type:'answer', sdp:m.value});
      else if (m.type === 'webrtc/candidate') pc.addIceCandidate({candidate:m.value, sdpMid:'0'}).catch(function(){});
      else if (m.type === 'error') { say('Error: ' + m.value); post('error', m.value); }
    };
    ws.onclose = function(ev){ if (my === attempt && pc.connectionState !== 'connected') restart(ev.code); };
  }

  function restart(code){
    attempt++;
    try { ws && ws.close(); } catch(e) {}
    try { pc && pc.close(); } catch(e) {}
    retry++;
    if (code === 1008 || retry > 6) { say('No se pudo conectar con la cámara'); post('failed'); return; }
    say('Reconectando…');
    setTimeout(start, Math.min(1000 * retry, 5000));
  }

  // Zoom con dos dedos, mover con un dedo cuando hay zoom y doble toque para volver.
  var scale = 1, tx = 0, ty = 0, startDist = 0, startScale = 1, last = null, lastTap = 0;
  var zoomLabel = document.getElementById('zoom');
  function apply(){
    var w = video.clientWidth, h = video.clientHeight;
    tx = Math.min(0, Math.max(w - w * scale, tx));
    ty = Math.min(0, Math.max(h - h * scale, ty));
    video.style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + scale + ')';
    zoomLabel.style.display = scale > 1.05 ? 'block' : 'none';
    zoomLabel.textContent = scale.toFixed(1) + '×';
  }
  function dist(t){ var dx = t[0].clientX - t[1].clientX, dy = t[0].clientY - t[1].clientY; return Math.sqrt(dx*dx + dy*dy); }
  document.addEventListener('touchstart', function(e){
    if (e.touches.length === 2) { startDist = dist(e.touches); startScale = scale; last = null; }
    else if (e.touches.length === 1) {
      var now = Date.now();
      if (now - lastTap < 300) { scale = 1; tx = ty = 0; apply(); }
      lastTap = now;
      last = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    }
  }, { passive: true });
  document.addEventListener('touchmove', function(e){
    if (e.touches.length === 2 && startDist) {
      var mx = (e.touches[0].clientX + e.touches[1].clientX) / 2, my = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      var next = Math.min(6, Math.max(1, startScale * dist(e.touches) / startDist));
      tx = mx - (mx - tx) * (next / scale); ty = my - (my - ty) * (next / scale);
      scale = next; apply();
    } else if (e.touches.length === 1 && last && scale > 1) {
      tx += e.touches[0].clientX - last.x; ty += e.touches[0].clientY - last.y;
      last = { x: e.touches[0].clientX, y: e.touches[0].clientY }; apply();
    }
  }, { passive: true });
  document.addEventListener('touchend', function(e){ if (e.touches.length < 2) startDist = 0; }, { passive: true });

  // Ventana flotante (para seguir viendo mientras se usa otra app), si el teléfono la permite.
  var pip = document.getElementById('pip');
  if (document.pictureInPictureEnabled || video.webkitSupportsPresentationMode) {
    pip.style.display = 'block';
    pip.onclick = function(){
      if (video.webkitSupportsPresentationMode && video.webkitSupportsPresentationMode('picture-in-picture')) {
        video.webkitSetPresentationMode('picture-in-picture');
      } else if (video.requestPictureInPicture) {
        video.requestPictureInPicture().catch(function(){ say('Este teléfono no permite ventana flotante aquí'); });
      }
    };
  }

  start();
})();
</script>
</body></html>`;
}
