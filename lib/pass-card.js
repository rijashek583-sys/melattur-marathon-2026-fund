// 1080 x 1440 Digital Runner Pass Canvas Generator for Melattur Marathon 2026
// Recreates the approved blue & orange pass template with dynamic runner data & scannable QR code.

(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.MarathonPassCard = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  const WIDTH = 1080;
  const HEIGHT = 1440;

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function fitText(ctx, text, maxWidth, startSize, minSize, weight = "800", italic = false) {
    let size = startSize;
    while (size >= minSize) {
      ctx.font = `${italic ? "italic " : ""}${weight} ${size}px Inter, system-ui, -apple-system, sans-serif`;
      if (ctx.measureText(text).width <= maxWidth) break;
      size -= 2;
    }
    return size;
  }

  function wrapLines(ctx, text, maxWidth, maxLines = 2) {
    const words = String(text || "").trim().split(/\s+/);
    const lines = [];
    let current = "";
    for (const w of words) {
      const test = current ? `${current} ${w}` : w;
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        if (current) lines.push(current);
        current = w;
        if (lines.length === maxLines - 1) break;
      }
    }
    if (current && lines.length < maxLines) lines.push(current);
    return lines;
  }

  function drawBackgroundAndTrack(ctx) {
    // Deep blue athletic gradient
    const bg = ctx.createLinearGradient(0, 0, 0, HEIGHT);
    bg.addColorStop(0, "#0059D6");
    bg.addColorStop(0.45, "#003594");
    bg.addColorStop(1, "#00164A");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // Subtle skyline & cable-stayed bridge silhouette
    ctx.fillStyle = "rgba(0, 22, 74, 0.55)";
    // Skyline blocks on right
    const buildings = [
      [580, 420, 46, 220], [635, 390, 54, 250], [700, 450, 42, 190],
      [752, 360, 62, 280], [824, 430, 50, 210], [884, 380, 58, 260], [952, 440, 70, 200]
    ];
    buildings.forEach(([bx, by, bw, bh]) => ctx.fillRect(bx, by, bw, bh));

    // Bridge towers on left
    ctx.fillRect(92, 410, 18, 220);
    ctx.fillRect(195, 430, 16, 200);
    ctx.strokeStyle = "rgba(56, 130, 246, 0.35)";
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      ctx.beginPath(); ctx.moveTo(101, 415); ctx.lineTo(15 + i * 28, 590); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(203, 435); ctx.lineTo(140 + i * 26, 595); ctx.stroke();
    }

    // Perspective running track
    ctx.fillStyle = "#001F6B";
    ctx.beginPath();
    ctx.moveTo(0, 720);
    ctx.lineTo(290, 635);
    ctx.lineTo(660, 1080);
    ctx.lineTo(0, 1140);
    ctx.closePath();
    ctx.fill();

    // Glowing orange lane stripes
    ctx.strokeStyle = "#F97316";
    ctx.lineWidth = 10;
    ctx.beginPath(); ctx.moveTo(245, 645); ctx.lineTo(190, 1060); ctx.stroke();
    ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(270, 645); ctx.lineTo(440, 1045); ctx.stroke();

    // Stylized runner silhouette on track
    ctx.save();
    ctx.translate(180, 395);
    ctx.fillStyle = "#041133";
    // Head
    ctx.beginPath(); ctx.arc(92, 28, 34, 0, Math.PI * 2); ctx.fill();
    // Torso
    ctx.beginPath();
    ctx.moveTo(72, 65); ctx.lineTo(138, 82); ctx.lineTo(122, 220); ctx.lineTo(54, 210);
    ctx.closePath(); ctx.fill();
    // Left arm forward
    ctx.beginPath(); ctx.moveTo(72, 74); ctx.lineTo(14, 152); ctx.lineTo(36, 170); ctx.lineTo(86, 104); ctx.closePath(); ctx.fill();
    // Right arm back
    ctx.beginPath(); ctx.moveTo(132, 86); ctx.lineTo(175, 165); ctx.lineTo(150, 182); ctx.lineTo(116, 114); ctx.closePath(); ctx.fill();
    // Back leg
    ctx.beginPath(); ctx.moveTo(64, 206); ctx.lineTo(106, 214); ctx.lineTo(96, 395); ctx.lineTo(56, 395); ctx.closePath(); ctx.fill();
    // Raised foreground leg + iconic orange shoe sole
    ctx.beginPath(); ctx.moveTo(108, 206); ctx.lineTo(195, 250); ctx.lineTo(170, 320); ctx.lineTo(95, 250); ctx.closePath(); ctx.fill();
    // Orange shoe highlight
    ctx.fillStyle = "#F97316";
    roundRect(ctx, 175, 196, 86, 165, 36);
    ctx.fill();
    ctx.fillStyle = "#041133";
    roundRect(ctx, 188, 210, 60, 136, 26);
    ctx.fill();
    ctx.strokeStyle = "#F97316";
    ctx.lineWidth = 4;
    for (let g = 0; g < 4; g++) {
      ctx.beginPath(); ctx.moveTo(192, 238 + g * 26); ctx.lineTo(244, 238 + g * 26); ctx.stroke();
    }
    ctx.restore();
  }

  function drawHeader(ctx, eventInfo) {
    // Top mountain + runner emblem
    ctx.save();
    ctx.strokeStyle = "#FFFFFF";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(415, 76); ctx.lineTo(465, 38); ctx.lineTo(505, 62); ctx.lineTo(552, 26); ctx.lineTo(595, 64);
    ctx.stroke();
    ctx.strokeStyle = "#F97316";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(400, 82); ctx.quadraticCurveTo(540, 56, 675, 84);
    ctx.stroke();
    ctx.restore();

    // Title
    ctx.textAlign = "center";
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "italic 900 72px Inter, system-ui, sans-serif";
    ctx.fillText("MELATTUR", WIDTH / 2, 160);

    const wMar = ctx.measureText("MARATHON ").width;
    const wYr = ctx.measureText("2026").width;
    const totalW = wMar + wYr;
    const startX = (WIDTH - totalW) / 2;
    ctx.textAlign = "left";
    ctx.fillStyle = "#FFFFFF";
    ctx.fillText("MARATHON ", startX, 236);
    ctx.fillStyle = "#F97316";
    ctx.fillText("2026", startX + wMar, 236);

    // Tagline with orange side bars
    ctx.textAlign = "center";
    ctx.fillStyle = "#E2E8F0";
    ctx.font = "700 23px Inter, system-ui, sans-serif";
    ctx.fillText(eventInfo.tagline || "RUN FOR A DRUG FREE TOMORROW", WIDTH / 2, 284);
    ctx.fillStyle = "#F97316";
    ctx.fillRect(102, 274, 118, 6);
    ctx.fillRect(WIDTH - 220, 274, 118, 6);
  }

  function drawQrMatrix(ctx, url, x, y, size, qrLib) {
    // White box with orange border
    ctx.fillStyle = "#FFFFFF";
    roundRect(ctx, x, y, size, size, 24);
    ctx.fill();
    ctx.lineWidth = 7;
    ctx.strokeStyle = "#F97316";
    ctx.stroke();

    if (typeof qrLib === "function") {
      const qr = qrLib(0, "M");
      qr.addData(url);
      qr.make();
      const count = qr.getModuleCount();
      const pad = 22;
      const cell = (size - pad * 2) / count;
      ctx.fillStyle = "#0D1B3E";
      for (let r = 0; r < count; r++) {
        for (let c = 0; c < count; c++) {
          if (qr.isDark(r, c)) {
            ctx.fillRect(
              Math.floor(x + pad + c * cell),
              Math.floor(y + pad + r * cell),
              Math.ceil(cell),
              Math.ceil(cell)
            );
          }
        }
      }
    }

    // SCAN TO VERIFY pill
    ctx.fillStyle = "#F97316";
    roundRect(ctx, x + 22, y + size - 20, size - 44, 42, 10);
    ctx.fill();
    ctx.fillStyle = "#FFFFFF";
    ctx.textAlign = "center";
    ctx.font = "800 21px Inter, system-ui, sans-serif";
    ctx.fillText("SCAN TO VERIFY", x + size / 2, y + size + 8);
  }

  function renderToCanvas(canvas, runner, eventInfo, verifyUrl, qrLib) {
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const ctx = canvas.getContext("2d");

    drawBackgroundAndTrack(ctx);
    drawHeader(ctx, eventInfo);

    // Right Column Layout (x = 505 to 1015)
    const rx = 505;
    const rw = 510;

    // Slanted Orange Banner: OFFICIAL RUNNER PASS
    ctx.save();
    ctx.fillStyle = "#F97316";
    ctx.beginPath();
    ctx.moveTo(rx + 28, 355);
    ctx.lineTo(rx + rw - 16, 338);
    ctx.lineTo(rx + rw - 28, 450);
    ctx.lineTo(rx + 16, 468);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#FFFFFF";
    ctx.textAlign = "center";
    ctx.font = "italic 800 34px Inter, system-ui, sans-serif";
    ctx.fillText("OFFICIAL", rx + rw / 2, 398);
    ctx.font = "italic 900 38px Inter, system-ui, sans-serif";
    ctx.fillText("RUNNER PASS", rx + rw / 2, 442);
    ctx.restore();

    // White BIB Card
    ctx.fillStyle = "#FFFFFF";
    roundRect(ctx, rx + 8, 488, rw - 16, 260, 28);
    ctx.fill();

    ctx.textAlign = "center";
    ctx.fillStyle = "#0D1B3E";
    ctx.font = "800 22px Inter, system-ui, sans-serif";
    ctx.fillText("BIB NUMBER", rx + rw / 2, 526);

    const bibText = String(runner.bibNumber || "000");
    const bibSize = fitText(ctx, bibText, rw - 70, 152, 86, "900", false);
    ctx.fillStyle = "#0D1B3E";
    ctx.font = `900 ${bibSize}px Inter, system-ui, sans-serif`;
    ctx.fillText(bibText, rx + rw / 2, 654);

    // Category orange pill
    ctx.fillStyle = "#F97316";
    roundRect(ctx, rx + 34, 678, rw - 68, 52, 12);
    ctx.fill();
    const catText = String(runner.category || "OPEN RUN").toUpperCase();
    const catSize = fitText(ctx, catText, rw - 96, 28, 17, "800", false);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `800 ${catSize}px Inter, system-ui, sans-serif`;
    ctx.fillText(catText, rx + rw / 2, 713);

    // Participant Name
    ctx.textAlign = "left";
    ctx.fillStyle = "#93C5FD";
    ctx.font = "700 20px Inter, system-ui, sans-serif";
    ctx.fillText("PARTICIPANT", rx + 18, 795);

    const nameText = String(runner.name || "RUNNER").toUpperCase();
    let nameSize = fitText(ctx, nameText, rw - 32, 54, 30, "900", false);
    ctx.font = `900 ${nameSize}px Inter, system-ui, sans-serif`;
    const nameLines = wrapLines(ctx, nameText, rw - 32, 2);
    ctx.fillStyle = "#FFFFFF";
    nameLines.forEach((ln, idx) => {
      ctx.fillText(ln, rx + 18, 848 + idx * (nameSize + 6));
    });

    const afterNameY = 848 + (nameLines.length - 1) * (nameSize + 6) + 22;
    ctx.strokeStyle = "rgba(147, 197, 253, 0.45)";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(rx + 18, afterNameY); ctx.lineTo(rx + rw - 16, afterNameY); ctx.stroke();

    // Jersey Size (+ Optional Team/Club hidden if empty)
    const jY = afterNameY + 34;
    ctx.fillStyle = "#93C5FD";
    ctx.font = "700 20px Inter, system-ui, sans-serif";
    ctx.fillText("JERSEY SIZE", rx + 18, jY);
    ctx.fillStyle = "#F97316";
    ctx.font = "900 62px Inter, system-ui, sans-serif";
    ctx.fillText(String(runner.jerseySize || "—"), rx + 18, jY + 62);

    if (runner.team && String(runner.team).trim()) {
      const teamX = rx + 200;
      ctx.fillStyle = "#93C5FD";
      ctx.font = "700 18px Inter, system-ui, sans-serif";
      ctx.fillText("TEAM / CLUB", teamX, jY);
      const tText = String(runner.team).trim().toUpperCase();
      const tSize = fitText(ctx, tText, rw - 216, 26, 16, "800", false);
      ctx.fillStyle = "#FFFFFF";
      ctx.font = `800 ${tSize}px Inter, system-ui, sans-serif`;
      const tLines = wrapLines(ctx, tText, rw - 216, 2);
      tLines.forEach((ln, i) => ctx.fillText(ln, teamX, jY + 36 + i * (tSize + 4)));
    }

    // Bottom Left Event Details
    const evX = 68;
    const evY = 1098;
    ctx.textAlign = "left";
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "800 32px Inter, system-ui, sans-serif";
    ctx.fillText(eventInfo.date || "SUNDAY, 20 DECEMBER 2026", evX + 52, evY);
    ctx.font = "600 26px Inter, system-ui, sans-serif";
    ctx.fillStyle = "#E2E8F0";
    ctx.fillText(eventInfo.reportingTime || "Reporting: 6:30 AM", evX + 52, evY + 60);
    ctx.fillText(eventInfo.flagOffTime || "Flag-off: 7:00 AM onwards", evX + 52, evY + 114);
    ctx.fillText(eventInfo.venue || "Melattur, Malappuram, Kerala", evX + 52, evY + 168);

    // Orange icons for event details
    ctx.fillStyle = "#F97316";
    ctx.fillRect(evX, evY - 26, 30, 30); // calendar
    ctx.beginPath(); ctx.arc(evX + 15, evY + 51, 15, 0, Math.PI * 2); ctx.fill(); // clock
    ctx.fillRect(evX + 4, evY + 94, 24, 20); // flag
    ctx.beginPath(); ctx.arc(evX + 15, evY + 156, 13, 0, Math.PI * 2); ctx.fill(); // pin

    // Vertical divider
    ctx.strokeStyle = "rgba(147, 197, 253, 0.35)";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(695, 1065); ctx.lineTo(695, 1300); ctx.stroke();

    // QR Code Box
    drawQrMatrix(ctx, verifyUrl, 742, 1048, 256, qrLib);

    // Footer Website Bar
    ctx.fillStyle = "#041133";
    ctx.fillRect(0, 1345, WIDTH, 95);
    ctx.fillStyle = "#F97316";
    ctx.fillRect(72, 1390, 210, 4);
    ctx.fillRect(WIDTH - 282, 1390, 210, 4);
    ctx.fillStyle = "#FFFFFF";
    ctx.textAlign = "center";
    ctx.font = "700 28px Inter, system-ui, sans-serif";
    ctx.fillText(eventInfo.website || "mm26.sanshouofficial.com", WIDTH / 2, 1400);

    return canvas;
  }

  return { WIDTH, HEIGHT, renderToCanvas };
});
