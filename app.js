// 뜨개질 손짓 → 니트 작품이 아래 단부터 한 코씩 채워짐
// 카메라 영상은 브라우저 안에서만 처리됨(밖으로 보내지 않음).
const VISION = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.1.0";
const MODEL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

// ── 조절값 ───────────────────────────────────────────────
const COLS = 100, ROWS = 150;      // art.svg 의 코 격자
const CW = 12, CH = 10;            // art.svg 안의 코 한 칸 크기
const VB_W = 1200, VB_H = 1502;    // art.svg viewBox
const RATE = 380;                  // 손을 힘껏 움직일 때 초당 뜨는 코 수 (15000코 ≈ 40초)
const MOVE_MIN = 0.6;              // 두 검지 끝의 상대 움직임(손바닥 길이/초)이 이보다 커야 뜨기 시작
const MOVE_FULL = 2.6;             // 이 정도면 기본 속도(1배, RATE)
const MAX_BOOST = 4;               // 더 빠르게 움직이면 움직임에 비례해 최대 이 배수까지 빨라짐
const TOGETHER = 5.0;              // 두 손목 거리 / 손바닥 길이 가 이보다 작아야 '모은 손'
const SMOOTH = 0.25;               // 움직임 평활(0~1, 클수록 빠르게 반응)
// ────────────────────────────────────────────────────────

const TOTAL = COLS * ROWS;
const artCv = document.getElementById("art");
const actx = artCv.getContext("2d");
const camCv = document.getElementById("cam");
const cctx = camCv.getContext("2d");
const $ = (id) => document.getElementById(id);

let stitches = 0;       // 뜬 코 수(실수)
let intensity = 0;      // 현재 뜨개 배속 (0~MAX_BOOST)
let spaceHeld = false;
let art = null, ghost = null;   // 원본 래스터, 흐린 밑그림

// ── 작품 이미지 준비 ─────────────────────────────────────
async function loadArt() {
  const img = new Image();
  img.src = "art.svg";
  await img.decode();
  const S = 2;                                   // 2배 해상도로 한 번만 래스터화
  art = document.createElement("canvas");
  art.width = VB_W * S; art.height = VB_H * S;
  art.getContext("2d").drawImage(img, 0, 0, art.width, art.height);
  ghost = document.createElement("canvas");
  ghost.width = art.width / 2; ghost.height = art.height / 2;
  const g = ghost.getContext("2d");
  g.filter = "grayscale(1) brightness(0.55) contrast(0.8)";
  g.drawImage(art, 0, 0, ghost.width, ghost.height);
}

function sizeArt() {
  const r = artCv.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  artCv.width = Math.round(r.width * dpr);
  artCv.height = Math.round(r.height * dpr);
  lastDrawn = -1;
}

// 원본(viewBox 좌표) 사각형을 화면 캔버스로 복사
function blit(x, y, w, h) {
  const s = art.width / VB_W, k = artCv.width / VB_W;
  actx.drawImage(art, x * s, y * s, w * s, h * s, x * k, y * k, w * k, h * k);
}

let lastDrawn = -1;
function drawArt(now) {
  if (!art) return;
  const done = Math.min(TOTAL, Math.floor(stitches));
  if (done === lastDrawn && intensity < 0.01) return;
  lastDrawn = done;
  const k = artCv.width / VB_W;

  actx.fillStyle = "#10173a";
  actx.fillRect(0, 0, artCv.width, artCv.height);
  actx.globalAlpha = 0.22;
  actx.drawImage(ghost, 0, 0, artCv.width, artCv.height);
  actx.globalAlpha = 1;

  const fullRows = Math.floor(done / COLS);
  const part = done % COLS;
  if (fullRows > 0) {
    const y0 = (ROWS - fullRows) * CH;
    blit(0, y0, VB_W, VB_H - y0);
  }
  if (fullRows >= ROWS) return;

  // 지금 뜨는 단: 단마다 방향을 바꿔 가며(왼→오, 오→왼) 진행
  const r = ROWS - 1 - fullRows;
  const ltr = fullRows % 2 === 0;
  const y = r * CH;
  if (part > 0) {
    const x0 = ltr ? 0 : (COLS - part) * CW;
    blit(x0, y, part * CW, CH + 2);
  }

  // 바늘: 지금 단 위에 가로로 놓인 대바늘 + 마지막 코 반짝임
  const ny = (y - 1) * k;
  actx.lineCap = "round";
  actx.strokeStyle = "rgba(0,0,0,.35)";
  actx.lineWidth = 6 * k;
  actx.beginPath(); actx.moveTo(10 * k, ny + 2 * k); actx.lineTo((VB_W - 10) * k, ny + 2 * k); actx.stroke();
  actx.strokeStyle = "#e3cfa6";
  actx.lineWidth = 4.5 * k;
  actx.beginPath(); actx.moveTo(10 * k, ny); actx.lineTo((VB_W - 10) * k, ny); actx.stroke();
  actx.strokeStyle = "rgba(255,255,255,.55)";
  actx.lineWidth = 1.2 * k;
  actx.beginPath(); actx.moveTo(14 * k, ny - 1.2 * k); actx.lineTo((VB_W - 14) * k, ny - 1.2 * k); actx.stroke();
  actx.fillStyle = "#c9a46a";
  const knobX = ltr ? (VB_W - 8) * k : 8 * k;
  actx.beginPath(); actx.arc(knobX, ny, 6 * k, 0, Math.PI * 2); actx.fill();

  const cx = (ltr ? part * CW - CW / 2 : (COLS - part) * CW + CW / 2) * k;
  const glow = 0.35 + 0.65 * Math.min(1, intensity);
  const pulse = 1 + 0.25 * Math.sin(now / 90);
  const grd = actx.createRadialGradient(cx, (y + 5) * k, 0, cx, (y + 5) * k, 14 * k * pulse);
  grd.addColorStop(0, `rgba(255,236,190,${0.75 * glow})`);
  grd.addColorStop(1, "rgba(255,236,190,0)");
  actx.fillStyle = grd;
  actx.fillRect(cx - 16 * k, (y - 10) * k, 32 * k, 32 * k);
}

// ── 손짓 판정 ────────────────────────────────────────────
let prevRel = null, prevT = 0, act = 0;

function judge(list, W, H, now) {
  const dt = Math.max(0.001, (now - prevT) / 1000);
  prevT = now;
  if (list.length < 2) {
    prevRel = null;
    act *= 0.85;
    $("handState").textContent = list.length === 1 ? "한 손만 보여요" : "손이 안 보여요";
    return;
  }
  const P = (p) => ({ x: p.x * W, y: p.y * H });
  const hands = list.slice(0, 2).map((lm) => {
    const w = P(lm[0]), m = P(lm[9]), t = P(lm[8]);
    return { w, t, size: Math.hypot(m.x - w.x, m.y - w.y) || 1 };
  }).sort((a, b) => a.w.x - b.w.x);
  const size = (hands[0].size + hands[1].size) / 2;
  const apart = Math.hypot(hands[0].w.x - hands[1].w.x, hands[0].w.y - hands[1].w.y) / size;
  const rel = { x: (hands[1].t.x - hands[0].t.x) / size, y: (hands[1].t.y - hands[0].t.y) / size };

  let speed = 0;
  if (prevRel) speed = Math.hypot(rel.x - prevRel.x, rel.y - prevRel.y) / dt;
  prevRel = rel;
  if (apart > TOGETHER) {
    act *= 0.85;
    $("handState").textContent = "두 손을 더 모아 주세요";
    return;
  }
  const cap = MOVE_MIN + (MOVE_FULL - MOVE_MIN) * MAX_BOOST * 1.2;   // 인식 튐 방지 상한
  act += (Math.min(speed, cap) - act) * SMOOTH;
  $("handState").textContent = act > MOVE_MIN ? `뜨개질 중 ×${Math.max(0.1, intensity).toFixed(1)}` : "두 손 인식됨";
}

// ── 카메라 그리기 ────────────────────────────────────────
function drawCam(video, res, conn) {
  // 카메라 칸(1.9:1)을 꽉 채우도록 영상을 잘라서(cover) 거울처럼 그림
  const W = video.videoWidth, H = video.videoHeight;
  const r = camCv.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cw = Math.round(r.width * dpr), ch = Math.round(r.height * dpr);
  if (camCv.width !== cw || camCv.height !== ch) { camCv.width = cw; camCv.height = ch; }
  const s = Math.max(cw / W, ch / H);
  const ox = (cw - W * s) / 2, oy = (ch - H * s) / 2;
  cctx.save();
  cctx.translate(cw, 0); cctx.scale(-1, 1);
  cctx.drawImage(video, ox, oy, W * s, H * s);
  cctx.restore();
  const X = (p) => cw - (ox + p.x * W * s), Y = (p) => oy + p.y * H * s;
  const u = cw / 640;                                  // 선 굵기 기준
  for (const lm of res.landmarks || []) {
    cctx.strokeStyle = "rgba(246,211,138,.55)";
    cctx.lineWidth = 2 * u;
    for (const c of conn) {
      const a = lm[c.start], b = lm[c.end];
      cctx.beginPath(); cctx.moveTo(X(a), Y(a)); cctx.lineTo(X(b), Y(b)); cctx.stroke();
    }
    // 검지를 대바늘처럼: 검지 뿌리→끝 방향으로 길게
    const a = lm[5], b = lm[8];
    const ex = X(b) + (X(b) - X(a)) * 0.9, ey = Y(b) + (Y(b) - Y(a)) * 0.9;
    cctx.lineCap = "round";
    cctx.strokeStyle = "#e3cfa6";
    cctx.lineWidth = 7 * u;
    cctx.beginPath(); cctx.moveTo(X(a), Y(a)); cctx.lineTo(ex, ey); cctx.stroke();
    cctx.fillStyle = "#fff4d8";
    cctx.beginPath(); cctx.arc(X(b), Y(b), 6 * u, 0, Math.PI * 2); cctx.fill();
  }
}

// ── 메인 루프 ────────────────────────────────────────────
let lastLoop = performance.now();
function tick(now) {
  const dt = Math.min(0.1, (now - lastLoop) / 1000);
  lastLoop = now;
  const fromHands = Math.max(0, Math.min(MAX_BOOST, (act - MOVE_MIN) / (MOVE_FULL - MOVE_MIN)));
  const target = spaceHeld ? 1 : fromHands;
  intensity += (target - intensity) * 0.2;
  if (intensity < 0.005) intensity = 0;
  if (stitches < TOTAL) {
    stitches = Math.min(TOTAL, stitches + intensity * RATE * dt);
    if (stitches >= TOTAL) $("done").hidden = false;
  }
  drawArt(now);
  $("meter").style.transform = `scaleX(${(intensity / MAX_BOOST).toFixed(3)})`;
  $("pct").textContent = `${Math.floor((stitches / TOTAL) * 100)}%`;
  $("guide").classList.toggle("off", stitches > COLS * 2 && stitches < TOTAL);
  requestAnimationFrame(tick);
}

function reset() {
  stitches = 0; lastDrawn = -1;
  $("done").hidden = true;
}

// ── 카메라 + 손 인식 시작 ───────────────────────────────
async function startHands() {
  const msg = $("camMsg");
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" }, audio: false });
  } catch (e) {
    msg.textContent = "카메라를 쓸 수 없어요. 스페이스바로 떠 보세요.";
    return;
  }
  const video = document.createElement("video");
  video.muted = true; video.playsInline = true; video.srcObject = stream;
  await video.play();
  msg.textContent = "손 인식 준비 중…";

  const { FilesetResolver, HandLandmarker } = await import(`${VISION}/vision_bundle.mjs`);
  const fileset = await FilesetResolver.forVisionTasks(`${VISION}/wasm`);
  const make = (delegate) => HandLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: MODEL, delegate },
    runningMode: "VIDEO", numHands: 2,
    minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5,
  });
  let lm;
  try { lm = await make("GPU"); } catch { lm = await make("CPU"); }
  msg.textContent = "";
  window.__knit.ready = true;

  let lastT = -1;
  const loop = () => {
    if (video.readyState >= 2 && video.currentTime !== lastT) {
      lastT = video.currentTime;
      const now = performance.now();
      const res = lm.detectForVideo(video, now);
      judge(res.landmarks || [], video.videoWidth, video.videoHeight, now);
      drawCam(video, res, HandLandmarker.HAND_CONNECTIONS);
    }
    requestAnimationFrame(loop);
  };
  loop();
}

// ── 시작 ─────────────────────────────────────────────────
window.__knit = {
  ready: false,
  set: (p) => { stitches = Math.max(0, Math.min(1, p)) * TOTAL; lastDrawn = -1; },
  get: () => stitches / TOTAL,
};
addEventListener("keydown", (e) => {
  if (e.code === "Space") { spaceHeld = true; e.preventDefault(); }
  if (e.key === "r" || e.key === "R") reset();
});
addEventListener("keyup", (e) => { if (e.code === "Space") spaceHeld = false; });
$("reset").addEventListener("click", (e) => { reset(); e.currentTarget.blur(); });
addEventListener("resize", sizeArt);

await loadArt();
sizeArt();
const p0 = parseFloat(new URLSearchParams(location.search).get("p"));   // 확인용: ?p=0.4
if (p0 > 0) window.__knit.set(p0);
requestAnimationFrame(tick);
startHands();
