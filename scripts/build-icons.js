#!/usr/bin/env node
/**
 * Generate the OpenCookie icon PNG files.
 * Drawn with node-canvas per the design spec, with size-adaptive detail:
 *   - 16px: omit cookie stroke and lens glare (too small to read)
 *   - 32px: omit lens glare
 *   - 48/128px: full detail
 *
 * Usage: node scripts/build-icons.js
 */
'use strict';

const { createCanvas } = require('canvas');
const fs = require('fs');
const path = require('path');

const ICON_DIR = path.join(__dirname, '..', 'icons');
const SIZES = [16, 32, 48, 128];

/**
 * Draw the OpenCookie icon on the given canvas.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} size - pixel size (drives the size-adaptive detail)
 */
function drawIcon(ctx, size) {
  const scale = size / 96;
  ctx.save();
  ctx.scale(scale, scale);

  // --- Cookie ---
  // 16px omits the stroke (too thin to read)
  const cookieGrad = ctx.createLinearGradient(0, 0, 96, 96);
  cookieGrad.addColorStop(0, '#E8C97A');
  cookieGrad.addColorStop(1, '#C4943A');
  ctx.beginPath();
  ctx.arc(42, 48, 36, 0, Math.PI * 2);
  ctx.fillStyle = cookieGrad;
  ctx.fill();
  if (size >= 32) {
    ctx.strokeStyle = '#B8860B';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // --- Chocolate chips ---
  const chips = [[28, 38, 4], [50, 34, 3.5], [38, 58, 4], [55, 52, 3]];
  ctx.fillStyle = '#8B6914';
  for (const [cx, cy, r] of chips) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // --- Magnifying glass lens ---
  ctx.beginPath();
  ctx.arc(66, 62, 14, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(59,130,246,0.15)';
  ctx.fill();
  const lensGrad = ctx.createLinearGradient(0, 0, 96, 96);
  lensGrad.addColorStop(0, '#3b82f6');
  lensGrad.addColorStop(1, '#1d4ed8');
  ctx.beginPath();
  ctx.arc(66, 62, 14, 0, Math.PI * 2);
  ctx.strokeStyle = lensGrad;
  ctx.lineWidth = 3.5;
  ctx.stroke();

  // --- Lens glare (48px+ only) ---
  if (size >= 48) {
    ctx.beginPath();
    ctx.moveTo(58, 56);
    ctx.quadraticCurveTo(62, 52, 66, 56);
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // --- Handle ---
  ctx.beginPath();
  ctx.moveTo(76, 72);
  ctx.lineTo(88, 84);
  ctx.strokeStyle = lensGrad;
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.restore();
}

// Ensure the output directory exists
fs.mkdirSync(ICON_DIR, { recursive: true });

// Generate a PNG for each size
for (const size of SIZES) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  drawIcon(ctx, size);

  const buf = canvas.toBuffer('image/png');
  const outPath = path.join(ICON_DIR, `icon${size}.png`);
  fs.writeFileSync(outPath, buf);
  console.log(`✓ icon${size}.png (${buf.length} bytes)`);
}

console.log('\nDone. All icons generated.');
