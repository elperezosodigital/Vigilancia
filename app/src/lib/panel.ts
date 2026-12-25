// Panel con todas las cámaras en vivo, en una sola página (un solo WebView).
// Cada cámara se conecta por WebRTC solo mientras su cuadro está a la vista: al
// salir de la pantalla no queda ninguna conexión, así el server no trabaja de más
// y las cámaras de otras casas no gastan internet.

export type PanelCamera = { label: string; stream: string; backup?: string; open: string };

type PanelOptions = {
  token: string | null;
  columns: number;
  cameras: PanelCamera[];
  externals: { id: string; label: string }[];
};

// El texto va dentro de <script>: "<" se escapa para que un nombre no pueda cerrarlo.
const safeJson = (v: unknown) =>
  JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

export function panelHtml(opts: PanelOptions): string {
  return `<!DOCTYPE html>
<html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>
  *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
  html,body{margin:0;background:#012A22;color:#F7F4EC;font:600 13px -apple-system,Roboto,sans-serif}
  #g{display:grid;gap:8px;padding:4px 8px 24px;grid-template-columns:repeat(${Math.max(1, Math.floor(opts.columns))},minmax(0,1fr))}
  .c{position:relative;aspect-ratio:16/9;border-radius:10px;overflow:hidden;background:#03463A}
  .c video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0}
  .c.on video{opacity:1}
  .m{position:absolute;inset:0 8px 26px;display:flex;align-items:center;justify-content:center;text-align:center;color:#A7C2B5;font-size:12px}
  .c.on .m{display:none}
  .l{position:absolute;left:0;right:0;bottom:0;display:flex;align-items:center;gap:6px;padding:5px 8px;background:rgba(0,0,0,.55)}
  .l span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .d{flex:none;width:7px;height:7px;border-radius:4px;background:#E9B949}
  .on .d{background:#5EE08A}.bad .d{background:#FF6B6B}.ext .d{background:#A7C2B5}.ext .m{color:#5EE08A;font-size:13px}
</style></head>
<body><div id="g"></div>
<script>
(function(){
  var cfg = ${safeJson(opts)};
  if (cfg.token) document.cookie = 'frigate_token=' + cfg.token + '; path=/; secure; samesite=lax';
  var MAX_DIALS = 4;       // cuántas cámaras se conectan a la vez, para no golpear al server
  var SLOT_MS = 6000;      // una cámara que no contesta deja pasar a las demás, y sigue probando
  var DIAL_MS = 25000;     // las de otras casas pueden tardar en contestar
  var HIDE_MS = 4000;      // margen para no cortar mientras se desliza
  var dialing = 0, queue = [], grid = document.getElementById('g');

  function post(m){ if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(m)); }
  function cell(label, text, cls){
    var el = document.createElement('div'); el.className = 'c ' + (cls || '');
    var m = document.createElement('div'); m.className = 'm'; m.textContent = text;
    var l = document.createElement('div'); l.className = 'l';
    var d = document.createElement('i'); d.className = 'd';
    var s = document.createElement('span'); s.textContent = label;
    l.appendChild(d); l.appendChild(s); el.appendChild(m); el.appendChild(l); grid.appendChild(el);
    return { el: el, msg: m };
  }

  function pump(){
    while (dialing < MAX_DIALS && queue.length) queue.shift().dial();
  }

  function Cam(c){
    var ui = cell(c.label, 'Conectando…'), self = this;
    var video = document.createElement('video');
    video.muted = true; video.autoplay = true; video.playsInline = true;
    video.setAttribute('muted', ''); video.setAttribute('playsinline', '');
    ui.el.insertBefore(video, ui.msg);
    ui.el.onclick = function(){ post({ type: 'open', name: c.open }); };
    var ws, pc, visible = false, busy = false, fails = 0, run = 0, retryT, hideT, dialT, slotT, lastTime = 0, still = 0;
    this.el = ui.el;

    function settle(){ if (busy) { busy = false; dialing--; clearTimeout(slotT); pump(); } }
    function close(){
      run++;
      clearTimeout(retryT); clearTimeout(dialT);
      var i = queue.indexOf(self); if (i >= 0) queue.splice(i, 1);
      try { if (ws) ws.close(); } catch (e) {}
      try { if (pc) pc.close(); } catch (e) {}
      ws = pc = null; video.srcObject = null; ui.el.classList.remove('on');
      settle();
    }
    function enqueue(){ if (visible && queue.indexOf(self) < 0 && !pc) { queue.push(self); pump(); } }
    function fail(){
      close(); fails++;
      if (fails >= 2) { ui.el.classList.add('bad'); ui.msg.textContent = 'Sin señal · reintentando'; }
      if (visible) retryT = setTimeout(enqueue, Math.min(5000 * fails, 60000));
    }
    this.dial = function(){
      var my = ++run; busy = true; dialing++; lastTime = 0; still = 0;
      slotT = setTimeout(settle, SLOT_MS);
      dialT = setTimeout(function(){ if (my === run) fail(); }, DIAL_MS);
      // Si el canal chico no contesta, un intento de por medio prueba con el grande.
      var stream = fails % 2 && c.backup ? c.backup : c.stream;
      ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/live/webrtc/api/ws?src=' + encodeURIComponent(stream));
      pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
      var sock = ws, peer = pc;
      peer.addTransceiver('video', { direction: 'recvonly' });
      peer.ontrack = function(e){ if (my === run) { video.srcObject = e.streams[0] || new MediaStream([e.track]); video.play().catch(function(){}); } };
      peer.onicecandidate = function(e){ if (e.candidate && sock.readyState === 1) sock.send(JSON.stringify({ type: 'webrtc/candidate', value: e.candidate.candidate })); };
      peer.onconnectionstatechange = function(){ if (my === run && peer.connectionState === 'failed') fail(); };
      sock.onopen = function(){
        peer.createOffer().then(function(o){ return peer.setLocalDescription(o).then(function(){ sock.send(JSON.stringify({ type: 'webrtc/offer', value: o.sdp })); }); })
          .catch(function(){ if (my === run) fail(); });
      };
      sock.onmessage = function(ev){
        if (my !== run) return;
        var m; try { m = JSON.parse(ev.data); } catch (e) { return; }
        if (m.type === 'webrtc/answer') peer.setRemoteDescription({ type: 'answer', sdp: m.value }).catch(function(){ if (my === run) fail(); });
        else if (m.type === 'webrtc/candidate') peer.addIceCandidate({ candidate: m.value, sdpMid: '0' }).catch(function(){});
        else if (m.type === 'error') fail();
      };
      sock.onclose = function(){ if (my === run && peer.connectionState !== 'connected') fail(); };
    };
    // Cada 2 segundos: ¿llegan cuadros? Recién ahí se muestra como "en vivo".
    setInterval(function(){
      if (!pc) return;
      if (video.currentTime > lastTime && video.videoWidth) {
        lastTime = video.currentTime; still = 0;
        if (!ui.el.classList.contains('on')) { ui.el.classList.add('on'); ui.el.classList.remove('bad'); ui.msg.textContent = 'Conectando…'; fails = 0; clearTimeout(dialT); settle(); }
      } else if (ui.el.classList.contains('on') && ++still >= 8) fail();
    }, 2000);
    this.show = function(v){
      clearTimeout(hideT);
      if (v) { if (!visible) { visible = true; enqueue(); } }
      else if (visible) hideT = setTimeout(function(){ visible = false; close(); }, HIDE_MS);
    };
  }

  var cams = cfg.cameras.map(function(c){ return new Cam(c); });
  cfg.externals.forEach(function(x){
    cell(x.label, 'Abrir app Eufy ↗', 'ext').el.onclick = function(){ post({ type: 'external', id: x.id }); };
  });
  if (!cams.length && !cfg.externals.length) grid.textContent = 'No hay cámaras en esta locación.';
  var io = new IntersectionObserver(function(entries){
    entries.forEach(function(e){ cams.forEach(function(c){ if (c.el === e.target) c.show(e.isIntersecting); }); });
  }, { rootMargin: '40px' });
  cams.forEach(function(c){ io.observe(c.el); });
})();
</script>
</body></html>`;
}
