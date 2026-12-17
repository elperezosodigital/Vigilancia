// Página mínima que reproduce una cámara en vivo por WebRTC usando el go2rtc
// que trae Frigate (/live/webrtc/api/ws). Se carga dentro de un WebView con
// baseUrl = server, así la conexión sale con la cookie de sesión.

export function playerHtml(stream: string, token: string | null, sleepy = false): string {
  const cfg = JSON.stringify({ stream, token });
  const firstMsg = sleepy ? 'Despertando la cámara (puede tardar hasta 20 s)…' : 'Conectando…';
  return `<!DOCTYPE html>
<html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>
  html,body{margin:0;height:100%;background:#000;overflow:hidden}
  video{width:100%;height:100%;object-fit:contain;background:#000}
  #msg{position:absolute;inset:auto 0 16px 0;text-align:center;color:#9aa4b2;font:14px -apple-system,Roboto,sans-serif}
</style></head>
<body>
<video id="v" autoplay muted playsinline></video>
<div id="msg">${firstMsg}</div>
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

  start();
})();
</script>
</body></html>`;
}
