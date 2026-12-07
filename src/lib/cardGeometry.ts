import * as THREE from "three";
import pc from "polygon-clipping";
import type { MultiPolygon, Polygon, Ring } from "polygon-clipping";
import qrcode from "qrcode-generator";
import * as opentype from "opentype.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import latinUrl from "@fontsource/roboto/files/roboto-latin-700-normal.woff?url";
import cyrUrl from "@fontsource/roboto/files/roboto-cyrillic-700-normal.woff?url";

/* ----------------------------- ПАРАМЕТРЫ ----------------------------- */
export interface Params {
  // содержимое
  line1: string;
  line2: string;
  phone: string;
  qrMode: "phone" | "custom" | "off";
  qrCustom: string;
  // карточка
  cardW: number;
  cardH: number;
  baseT: number;
  relief: number; // глубина вставки / высота рельефа
  cornerR: number;
  qrSize: number;
  gapQr: number;
  gapLines: number;
  mode: "flat" | "raised";
  separate: boolean;
  // подставка
  stand: boolean;
  standTilt: number;
  openAngle: number;
  tailLen: number;
  legW: number;
  legT: number;
  legGap: number;
  hingePos: number;
  barrelR: number;
  pinR: number;
  pinClear: number;
  lugClear: number;
  axial: number;
  lugW: number;
  legPrint: "flat" | "edge";
}

export const DEFAULTS: Params = {
  line1: "ПОЗВОНИ",
  line2: "ЕСЛИ МЕШАЕТ",
  phone: "8 911 702-08-09",
  qrMode: "phone",
  qrCustom: "",
  cardW: 125,
  cardH: 56,
  baseT: 2,
  relief: 0.4, // было 0.8 — уменьшено вдвое
  cornerR: 5,
  qrSize: 40,
  gapQr: 7,
  gapLines: 4,
  mode: "flat",
  separate: true,
  stand: true,
  standTilt: 20,
  openAngle: 38,
  tailLen: 7,
  legW: 50,
  legT: 2,
  legGap: 0.5,
  hingePos: 0.72,
  barrelR: 2.5,
  pinR: 0.875,
  pinClear: 0.25,
  lugClear: 0.1,
  axial: 0.4,
  lugW: 3,
  legPrint: "flat",
};

export function qrPayload(p: Params): string {
  if (p.qrMode === "custom") return p.qrCustom.trim();
  const raw = p.phone.trim();
  const digits = raw.replace(/[^\d]/g, "");
  if (!digits) return "";
  return "tel:" + (raw.startsWith("+") ? "+" : "") + digits;
}

/* ------------------------------ ШРИФТЫ ------------------------------- */
export interface Fonts {
  latin: opentype.Font;
  cyr: opentype.Font;
}

let fontsPromise: Promise<Fonts> | null = null;
export function loadFonts(): Promise<Fonts> {
  if (!fontsPromise) {
    const load = async (u: string) => {
      const buf = await (await fetch(u)).arrayBuffer();
      return opentype.parse(buf);
    };
    fontsPromise = Promise.all([load(latinUrl), load(cyrUrl)]).then(([latin, cyr]) => ({ latin, cyr }));
  }
  return fontsPromise;
}

/* --------------------------- 2D-ГЕОМЕТРИЯ ---------------------------- */
type Pt = [number, number];
type Geom = Polygon | MultiPolygon;

function ringArea(r: Pt[]): number {
  let a = 0;
  for (let i = 0; i < r.length; i++) {
    const [x1, y1] = r[i];
    const [x2, y2] = r[(i + 1) % r.length];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}

const closeRing = (r: Pt[]): Ring => [...r, r[0]];

function bboxMP(mp: MultiPolygon) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const poly of mp) for (const ring of poly) for (const [x, y] of ring) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

function mapMP(mp: MultiPolygon, f: (x: number, y: number) => Pt): MultiPolygon {
  return mp.map((poly) => poly.map((ring) => ring.map(([x, y]) => f(x, y))));
}

/** Текст -> MultiPolygon (размер шрифта 10, левый нижний угол в 0,0). */
function textToMP(text: string, fonts: Fonts): MultiPolygon | null {
  const size = 10;
  const contours: Pt[][] = [];
  let x = 0;
  for (const ch of text) {
    const font = /[\u0400-\u04FF]/.test(ch) ? fonts.cyr : fonts.latin;
    const glyph = font.charToGlyph(ch);
    const path = glyph.getPath(x, 0, size);
    let cur: Pt[] = [];
    // last хранится в системе "y вниз" (как отдаёт opentype)
    let lx = 0, ly = 0;
    const flush = () => {
      if (cur.length > 2) contours.push(cur);
      cur = [];
    };
    for (const c of path.commands) {
      if (c.type === "M") {
        flush();
        lx = c.x; ly = c.y;
        cur.push([lx, -ly]);
      } else if (c.type === "L") {
        lx = c.x; ly = c.y;
        cur.push([lx, -ly]);
      } else if (c.type === "Q") {
        for (let i = 1; i <= 8; i++) {
          const t = i / 8, u = 1 - t;
          cur.push([
            u * u * lx + 2 * u * t * c.x1 + t * t * c.x,
            -(u * u * ly + 2 * u * t * c.y1 + t * t * c.y),
          ]);
        }
        lx = c.x; ly = c.y;
      } else if (c.type === "C") {
        for (let i = 1; i <= 8; i++) {
          const t = i / 8, u = 1 - t;
          cur.push([
            u * u * u * lx + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x,
            -(u * u * u * ly + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t * t * t * c.y),
          ]);
        }
        lx = c.x; ly = c.y;
      } else if (c.type === "Z") {
        flush();
      }
    }
    flush();
    x += ((glyph.advanceWidth ?? 0) * size) / font.unitsPerEm;
  }
  if (!contours.length) return null;

  // внешние контуры и дырки определяются по знаку площади
  let big = contours[0];
  for (const c of contours) if (Math.abs(ringArea(c)) > Math.abs(ringArea(big))) big = c;
  const outerSign = Math.sign(ringArea(big));
  const outers: Polygon[] = [];
  const holes: Polygon[] = [];
  for (const c of contours) {
    (Math.sign(ringArea(c)) === outerSign ? outers : holes).push([closeRing(c)]);
  }
  let mp = pc.union(outers[0], ...outers.slice(1));
  if (holes.length) mp = pc.difference(mp, ...holes);
  const bb = bboxMP(mp);
  return mapMP(mp, (px, py) => [px - bb.x0, py - bb.y0]);
}

function rectPoly(x0: number, y0: number, x1: number, y1: number): Polygon {
  return [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]];
}

function circlePoly(cx: number, cy: number, r: number, n = 48): Polygon {
  const pts: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return [closeRing(pts)];
}

function roundedRect(w: number, h: number, r: number): Polygon {
  r = Math.max(0, Math.min(r, w / 2 - 0.01, h / 2 - 0.01));
  if (r < 0.01) return rectPoly(0, 0, w, h);
  const pts: Pt[] = [];
  const corners: [number, number, number][] = [
    [w - r, r, -90],
    [w - r, h - r, 0],
    [r, h - r, 90],
    [r, r, 180],
  ];
  for (const [cx, cy, a0] of corners) {
    for (let i = 0; i <= 12; i++) {
      const a = ((a0 + (i / 12) * 90) * Math.PI) / 180;
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  }
  return [closeRing(pts)];
}

function toShapes(mp: MultiPolygon): THREE.Shape[] {
  const out: THREE.Shape[] = [];
  for (const poly of mp) {
    const conv = (ring: Ring) => ring.slice(0, -1).map(([x, y]) => new THREE.Vector2(x, y));
    const shape = new THREE.Shape(conv(poly[0]));
    for (let i = 1; i < poly.length; i++) shape.holes.push(new THREE.Path(conv(poly[i])));
    out.push(shape);
  }
  return out;
}

function extrude(mp: MultiPolygon, z0: number, depth: number): THREE.BufferGeometry | null {
  if (!mp.length || depth <= 0) return null;
  const g = new THREE.ExtrudeGeometry(toShapes(mp), { depth, bevelEnabled: false, curveSegments: 1 });
  g.translate(0, 0, z0);
  return g;
}

/** Профиль в плоскости (y,z) выдавливается вдоль оси X. */
function extrudeAlongX(mp: MultiPolygon, x0: number, len: number): THREE.BufferGeometry | null {
  const g = extrude(mp, 0, len);
  if (!g) return null;
  g.applyMatrix4(
    new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0))
  );
  g.translate(x0, 0, 0);
  return g;
}

function merge(list: (THREE.BufferGeometry | null)[]): THREE.BufferGeometry | null {
  const gs = list
    .filter((g): g is THREE.BufferGeometry => !!g)
    .map((g) => {
      const n = g.index ? g.toNonIndexed() : g;
      n.deleteAttribute("uv");
      return n;
    });
  if (!gs.length) return null;
  return gs.length === 1 ? gs[0] : mergeGeometries(gs, false);
}

/* ------------------------------- МОДЕЛЬ ------------------------------ */
export interface Model {
  base: THREE.BufferGeometry;
  insert: THREE.BufferGeometry | null;
  leg: THREE.BufferGeometry | null;
  pin: THREE.BufferGeometry | null;
  HY: number;
  HC: number;
  info: { legLen: number; pinLen: number; qrModules: number; qrData: string };
  errors: string[];
  warnings: string[];
}

export function buildModel(p: Params, fonts: Fonts): Model {
  const errors: string[] = [];
  const warnings: string[] = [];
  const info = { legLen: 0, pinLen: 0, qrModules: 0, qrData: "" };

  const baseT = p.baseT;
  const relief = Math.max(0.1, Math.min(p.relief, baseT - 0.3));
  if (p.mode === "flat" && baseT - relief < 0.6) {
    warnings.push("Для режима «заподлицо» основа под вставкой тоньше 0.6 мм — уменьшите глубину или увеличьте толщину.");
  }

  const qrSize = Math.max(10, Math.min(p.qrSize, p.cardH - 6));
  const margin = (p.cardH - qrSize) / 2;
  const parts2d: Geom[] = [];

  /* ---- QR ---- */
  let hasQR = false;
  const payload = p.qrMode === "off" ? "" : qrPayload(p);
  if (payload) {
    try {
      const qr = qrcode(0, "M");
      qr.addData(payload);
      qr.make();
      const n = qr.getModuleCount();
      const m = qrSize / n;
      info.qrModules = n;
      info.qrData = payload;
      hasQR = true;
      for (let r = 0; r < n; r++) {
        let c = 0;
        while (c < n) {
          if (qr.isDark(r, c)) {
            const s = c;
            while (c < n && qr.isDark(r, c)) c++;
            parts2d.push(rectPoly(margin + s * m, margin + (n - 1 - r) * m, margin + c * m, margin + (n - r) * m));
          } else c++;
        }
      }
      if (m < 1.0) warnings.push("Модуль QR меньше 1 мм — код может плохо читаться. Увеличьте размер QR или сократите данные.");
    } catch {
      warnings.push("Данные слишком длинные для QR-кода — QR не создан.");
    }
  }

  /* ---- Текст ---- */
  const tx = hasQR ? margin + qrSize + p.gapQr : margin;
  const tw = Math.max(10, p.cardW - margin - tx);
  const tcx = tx + tw / 2;
  const lines: { mp: MultiPolygon; factor: number; phone: boolean }[] = [];
  const addLine = (t: string, factor: number, phone: boolean) => {
    if (!t.trim()) return;
    const mp = textToMP(t.trim(), fonts);
    if (mp) lines.push({ mp, factor, phone });
  };
  addLine(p.line1, 0.3, false);
  addLine(p.line2, 0.3, false);
  addLine(p.phone, 0.17, true);

  const scaledLines = lines.map((l) => {
    const bb = bboxMP(l.mp);
    const k = Math.min(tw / bb.w, (qrSize * l.factor) / bb.h);
    return { mp: mapMP(l.mp, (x, y) => [x * k, y * k]), phone: l.phone, h: bb.h * k, w: bb.w * k };
  });
  const gapBefore = (i: number) => (i === 0 ? 0 : scaledLines[i].phone ? p.gapLines * 1.5 : p.gapLines);
  let total = scaledLines.reduce((s, l, i) => s + l.h + gapBefore(i), 0);
  const avail = p.cardH * 0.9;
  const shrink = total > avail ? avail / total : 1;
  total *= shrink;
  let yCur = p.cardH / 2 + total / 2;
  scaledLines.forEach((l, i) => {
    yCur -= gapBefore(i) * shrink;
    const h = l.h * shrink;
    const w = l.w * shrink;
    parts2d.push(mapMP(l.mp, (x, y) => [tcx - w / 2 + x * shrink, yCur - h + y * shrink]));
    yCur -= h;
  });
  const design: MultiPolygon = parts2d.length ? pc.union(parts2d[0], ...parts2d.slice(1)) : [];

  /* ---- Карточка ---- */
  const cardPoly = roundedRect(p.cardW, p.cardH, p.cornerR);
  const baseParts: (THREE.BufferGeometry | null)[] = [];
  let insert: THREE.BufferGeometry | null = null;

  if (p.mode === "flat") {
    const zCut = baseT - relief;
    baseParts.push(extrude([cardPoly], 0, zCut));
    const top = design.length ? pc.difference(cardPoly, ...design) : [cardPoly];
    baseParts.push(extrude(top, zCut, relief));
    insert = extrude(design, zCut, relief);
  } else {
    baseParts.push(extrude([cardPoly], 0, baseT));
    const rel = extrude(design, baseT, relief);
    if (p.separate) insert = rel;
    else baseParts.push(rel);
  }

  /* ---- Подставка ---- */
  let leg: THREE.BufferGeometry | null = null;
  let pin: THREE.BufferGeometry | null = null;
  const HC = p.barrelR + 0.5;
  const HY = p.cardH * p.hingePos;

  if (p.stand) {
    const tilt = (p.standTilt * Math.PI) / 180;
    const phi = (p.openAngle * Math.PI) / 180;
    const psi = phi - tilt;
    const sp = Math.sin(phi), cp = Math.cos(phi);
    const tIn = HC - p.legGap;
    const L = (HY * Math.cos(tilt) - HC * Math.sin(tilt) - tIn * Math.sin(psi)) / Math.cos(psi);
    const fy = HC * sp, fz = HC * cp;
    const zm = (HC - p.tailLen * sp) / cp;
    const zlow = (yy: number) => (HC - p.legT - yy * sp) / cp;
    const reach = p.tailLen * cp - zm * sp;

    if (HY + reach > p.cardH - 1 || L < 10) {
      errors.push("Подставка не помещается: измените наклон, положение петли или длину хвоста. Ножка отключена.");
    } else {
      const x0 = p.cardW / 2 - p.legW / 2;
      const strip = rectPoly(HY - L, -p.legGap - p.legT, HY, -p.legGap);
      const barrel = circlePoly(HY, -HC, p.barrelR);
      const prof: [number, number][] = [
        [-0.5, tIn],
        [fy, fz],
        [p.tailLen, zm],
        [p.tailLen, zlow(p.tailLen)],
        [-0.5, zlow(-0.5)],
      ];
      const wedge: Polygon = [closeRing(prof.map(([yy, zz]) => [HY + yy, -HC + zz] as Pt))];
      const bore = circlePoly(HY, -HC, p.pinR + p.pinClear, 32);
      const legProfile = pc.difference(pc.union(strip, barrel, wedge), bore);
      leg = extrudeAlongX(legProfile, x0, p.legW);

      // ушки на карточке
      const lugX = [x0 - p.axial - p.lugW, x0 + p.legW + p.axial];
      const lugProfile = pc.difference(
        pc.union(rectPoly(HY - p.barrelR, -HC, HY + p.barrelR, 0.5), circlePoly(HY, -HC, p.barrelR)),
        circlePoly(HY, -HC, p.pinR + p.lugClear, 32)
      );
      for (const lx of lugX) baseParts.push(extrudeAlongX(lugProfile, lx, p.lugW));

      const spanX0 = lugX[0];
      const spanX1 = lugX[1] + p.lugW;
      const pinLen = spanX1 - spanX0 + 1;
      pin = new THREE.CylinderGeometry(p.pinR, p.pinR, pinLen, 24);
      pin.rotateZ(-Math.PI / 2);
      pin.translate(spanX0 - 0.5 + pinLen / 2, HY, -HC);
      info.legLen = L;
      info.pinLen = pinLen;
    }
  }

  const base = merge(baseParts)!;
  return { base, insert, leg, pin, HY, HC, info, errors, warnings };
}

/* ------------------------- РАСКЛАДКА ДЕТАЛЕЙ ------------------------- */
export interface Part {
  id: "base" | "insert" | "leg" | "pin";
  file: string;
  title: string;
  color: number;
  geo: THREE.BufferGeometry;
}

function flipX(g: THREE.BufferGeometry, cy: number) {
  g.translate(0, -cy, 0);
  g.rotateX(Math.PI);
  g.translate(0, cy, 0);
}

export function arrange(m: Model, p: Params, layout: "print" | "assembled"): Part[] {
  const out: Part[] = [];
  const base = m.base.clone();
  const insert = m.insert ? m.insert.clone() : null;
  const leg = m.leg ? m.leg.clone() : null;
  const pin = m.pin ? m.pin.clone() : null;

  if (layout === "print") {
    // карточка печатается лицом вниз
    flipX(base, p.cardH / 2);
    if (insert) flipX(insert, p.cardH / 2);
    base.computeBoundingBox();
    let zmin = base.boundingBox!.min.z;
    if (insert) {
      insert.computeBoundingBox();
      zmin = Math.min(zmin, insert.boundingBox!.min.z);
    }
    base.translate(0, 0, -zmin);
    insert?.translate(0, 0, -zmin);
    if (leg) {
      if (p.legPrint === "edge") leg.rotateY(-Math.PI / 2);
      else flipX(leg, m.HY);
      leg.computeBoundingBox();
      const bb = leg.boundingBox!;
      leg.translate(-bb.min.x, p.cardH + 10 - bb.min.y, -bb.min.z);
    }
  } else if (leg) {
    // ножка раскрыта на угол упора
    leg.translate(0, -m.HY, m.HC);
    leg.rotateX((p.openAngle * Math.PI) / 180);
    leg.translate(0, m.HY, -m.HC);
  }

  out.push({ id: "base", file: "Card_Base.stl", title: "Основа", color: 0xf1f1ee, geo: base });
  if (insert) out.push({ id: "insert", file: "Card_QR_and_Text.stl", title: "QR и текст", color: 0x161616, geo: insert });
  if (leg) out.push({ id: "leg", file: "Card_Stand_Leg.stl", title: "Ножка", color: 0x9cc3ff, geo: leg });
  if (layout === "assembled" && pin) out.push({ id: "pin", file: "Pin.stl", title: "Ось (пруток)", color: 0xe8863a, geo: pin });
  return out;
}

/* ------------------------------ ЭКСПОРТ ------------------------------ */
export function geometryToSTL(geometry: THREE.BufferGeometry): ArrayBuffer {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const pos = g.getAttribute("position");
  const tris = pos.count / 3;
  const buf = new ArrayBuffer(84 + tris * 50);
  const dv = new DataView(buf);
  const header = "Parking card generator";
  for (let i = 0; i < header.length; i++) dv.setUint8(i, header.charCodeAt(i));
  dv.setUint32(80, tris, true);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  let o = 84;
  for (let t = 0; t < tris; t++) {
    a.fromBufferAttribute(pos, t * 3);
    b.fromBufferAttribute(pos, t * 3 + 1);
    c.fromBufferAttribute(pos, t * 3 + 2);
    e1.subVectors(b, a);
    e2.subVectors(c, a);
    n.crossVectors(e1, e2).normalize();
    dv.setFloat32(o, n.x, true);
    dv.setFloat32(o + 4, n.y, true);
    dv.setFloat32(o + 8, n.z, true);
    o += 12;
    for (const v of [a, b, c]) {
      dv.setFloat32(o, v.x, true);
      dv.setFloat32(o + 4, v.y, true);
      dv.setFloat32(o + 8, v.z, true);
      o += 12;
    }
    dv.setUint16(o, 0, true);
    o += 2;
  }
  return buf;
}
