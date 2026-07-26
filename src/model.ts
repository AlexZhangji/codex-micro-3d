import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import codexLogoSvg from "./assets/codex-logo.svg?raw";

export type ControlPadModel = THREE.Group & {
  userData: {
    interactive: THREE.Object3D[];
    originalPositions: Map<THREE.Object3D, THREE.Vector3>;
    setExploded: (value: boolean) => void;
    edgeLightMaterial: THREE.MeshStandardMaterial;
    edgeGlowMaterial: THREE.MeshBasicMaterial;
    shellMaterial: THREE.MeshPhysicalMaterial;
    edgeLightMode: "off" | "breathe" | "reactive";
    setEdgeLighting: (mode: "off" | "breathe" | "reactive", color?: THREE.ColorRepresentation) => void;
  };
};

const COLORS = {
  shell: 0xc5c8c7,
  acrylic: 0xc8d1d4,
  white: 0xe9edef,
  black: 0x171719,
  metal: 0xc9cac6,
  blue: 0x6576c4,
  amber: 0xffaa3f,
};

function roundedBox(w: number, h: number, d: number, radius: number, segments = 5) {
  return new RoundedBoxGeometry(w, h, d, segments, radius);
}

function dishedKeycap(w: number, h: number, d: number, radius: number, segments = 7) {
  const geometry = roundedBox(w, h, d, radius, segments);
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i += 1) {
    const y = positions.getY(i);
    if (y < h * 0.34) continue;
    const x = positions.getX(i) / (w * 0.5);
    const z = positions.getZ(i) / (d * 0.5);
    const radial = Math.min(1, Math.sqrt(x * x + z * z));
    positions.setY(i, y - Math.max(0, 1 - radial) * 0.065);
  }
  positions.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function solidHalfCylinder(radius: number, height: number) {
  const shape = new THREE.Shape();
  shape.moveTo(0, -radius);
  shape.absarc(0, 0, radius, -Math.PI / 2, Math.PI / 2, false);
  shape.lineTo(0, -radius);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    steps: 1,
    curveSegments: 64,
    bevelEnabled: true,
    bevelSegments: 3,
    bevelSize: 0.018,
    bevelThickness: 0.018,
  });
  geometry.rotateX(-Math.PI / 2);
  // Keep the semicircle registered to the full dial's center line: x spans
  // 0..radius, z spans -radius..radius. Centering the whole bounding box made
  // the raised region only a narrow fin instead of one complete half of the dial.
  geometry.translate(0, -height / 2, 0);
  geometry.computeVertexNormals();
  return geometry;
}

function wedgeRoundedBox(
  w: number,
  h: number,
  d: number,
  radius: number,
  slope: number,
  segments = 7,
) {
  const geometry = roundedBox(w, h, d, radius, segments);
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i += 1) {
    const y = positions.getY(i);
    const z = positions.getZ(i);
    // Preserve the flat top interface while progressively tilting the underside.
    const lowerWeight = THREE.MathUtils.clamp((h * 0.24 - y) / (h * 0.72), 0, 1);
    positions.setY(i, y + z * slope * lowerWeight);
  }
  positions.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function roundedRectLoop(width: number, depth: number, radius: number, y: number) {
  const points: THREE.Vector3[] = [];
  const halfW = width / 2;
  const halfD = depth / 2;
  const corners = [
    { cx: halfW - radius, cz: halfD - radius, start: 0 },
    { cx: -halfW + radius, cz: halfD - radius, start: Math.PI / 2 },
    { cx: -halfW + radius, cz: -halfD + radius, start: Math.PI },
    { cx: halfW - radius, cz: -halfD + radius, start: Math.PI * 1.5 },
  ];
  for (const corner of corners) {
    for (let i = 0; i <= 12; i += 1) {
      const angle = corner.start + i / 12 * Math.PI / 2;
      points.push(new THREE.Vector3(
        corner.cx + Math.cos(angle) * radius,
        y,
        corner.cz + Math.sin(angle) * radius,
      ));
    }
  }
  return new THREE.CatmullRomCurve3(points, true, "centripetal");
}

function canvasTexture(
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
  size = 512,
) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, size, size);
  draw(ctx, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

const decalTextureCache = new Map<string, THREE.CanvasTexture>();
const dishTextureCache = new Map<"white" | "frosted", THREE.CanvasTexture>();

function noiseTexture(seed: number, repeat = 7) {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const image = ctx.createImageData(size, size);
  let state = seed >>> 0;
  for (let i = 0; i < size * size; i += 1) {
    state = (state * 1664525 + 1013904223) >>> 0;
    const value = 112 + ((state >>> 24) / 255) * 40;
    const offset = i * 4;
    image.data[offset] = value;
    image.data[offset + 1] = value;
    image.data[offset + 2] = value;
    image.data[offset + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  return texture;
}

function normalTextureFromHeightCanvas(
  canvas: HTMLCanvasElement,
  repeat: number,
  strength: number,
) {
  const size = canvas.width;
  const source = canvas.getContext("2d")!.getImageData(0, 0, size, size);
  const outputCanvas = document.createElement("canvas");
  outputCanvas.width = outputCanvas.height = size;
  const outputCtx = outputCanvas.getContext("2d")!;
  const output = outputCtx.createImageData(size, size);
  const heightAt = (x: number, y: number) => {
    const wrappedX = (x + size) % size;
    const wrappedY = (y + size) % size;
    return source.data[(wrappedY * size + wrappedX) * 4] / 255;
  };
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let nx = (heightAt(x - 1, y) - heightAt(x + 1, y)) * strength;
      let ny = (heightAt(x, y - 1) - heightAt(x, y + 1)) * strength;
      let nz = 1;
      const inverseLength = 1 / Math.hypot(nx, ny, nz);
      nx *= inverseLength;
      ny *= inverseLength;
      nz *= inverseLength;
      const offset = (y * size + x) * 4;
      output.data[offset] = Math.round((nx * 0.5 + 0.5) * 255);
      output.data[offset + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      output.data[offset + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      output.data[offset + 3] = 255;
    }
  }
  outputCtx.putImageData(output, 0, 0);
  const texture = new THREE.CanvasTexture(outputCanvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  return texture;
}

function leatherColorTextureFromHeightCanvas(canvas: HTMLCanvasElement, repeat: number) {
  const size = canvas.width;
  const source = canvas.getContext("2d")!.getImageData(0, 0, size, size);
  const outputCanvas = document.createElement("canvas");
  outputCanvas.width = outputCanvas.height = size;
  const outputCtx = outputCanvas.getContext("2d")!;
  const output = outputCtx.createImageData(size, size);
  for (let i = 0; i < size * size; i += 1) {
    const height = source.data[i * 4] / 255;
    const shade = Math.round(226 + (height - 0.45) * 28);
    const offset = i * 4;
    output.data[offset] = shade + 4;
    output.data[offset + 1] = shade + 3;
    output.data[offset + 2] = shade;
    output.data[offset + 3] = 255;
  }
  outputCtx.putImageData(output, 0, 0);
  const texture = new THREE.CanvasTexture(outputCanvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  return texture;
}

function blastedMetalColorTexture(seed: number, repeat = 1.6) {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const image = ctx.createImageData(size, size);
  let state = seed >>> 0;
  for (let i = 0; i < size * size; i += 1) {
    state = (state * 1664525 + 1013904223) >>> 0;
    const fine = ((state >>> 8) / 0xffffff) - 0.5;
    state = (state * 1664525 + 1013904223) >>> 0;
    const sparseSpark = ((state >>> 8) / 0xffffff) > 0.992 ? 10 : 0;
    const value = Math.round(222 + fine * 13 + sparseSpark);
    const offset = i * 4;
    image.data[offset] = value;
    image.data[offset + 1] = value + 1;
    image.data[offset + 2] = value + 2;
    image.data[offset + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  return texture;
}

function leatherGrainTexture(seed: number, repeat = 3.4) {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#666666";
  ctx.fillRect(0, 0, size, size);
  let state = seed >>> 0;
  const spacing = 13;
  for (let gy = -1; gy <= Math.ceil(size / spacing); gy += 1) {
    for (let gx = -1; gx <= Math.ceil(size / spacing); gx += 1) {
      state = (state * 1664525 + 1013904223) >>> 0;
      const jitterX = (((state >>> 8) / 0xffffff) - 0.5) * spacing * 0.72;
      state = (state * 1664525 + 1013904223) >>> 0;
      const jitterY = (((state >>> 8) / 0xffffff) - 0.5) * spacing * 0.72;
      state = (state * 1664525 + 1013904223) >>> 0;
      const rx = 4.8 + ((state >>> 12) / 0xfffff) * 3.5;
      state = (state * 1664525 + 1013904223) >>> 0;
      const ry = 4.3 + ((state >>> 12) / 0xfffff) * 2.9;
      state = (state * 1664525 + 1013904223) >>> 0;
      const rotation = ((state >>> 8) / 0xffffff) * Math.PI;
      const x = gx * spacing + spacing * 0.5 + jitterX;
      const y = gy * spacing + spacing * 0.5 + jitterY;

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rotation);
      ctx.scale(rx, ry);
      const gradient = ctx.createRadialGradient(-0.18, -0.24, 0.08, 0, 0, 1);
      gradient.addColorStop(0, "#bebebe");
      gradient.addColorStop(0.56, "#aaaaaa");
      gradient.addColorStop(0.83, "#858585");
      gradient.addColorStop(1, "#565656");
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  return texture;
}

const codexLogoDocument = new DOMParser().parseFromString(codexLogoSvg, "image/svg+xml");
const codexLogoViewBox = (codexLogoDocument.documentElement.getAttribute("viewBox") ?? "0 0 462 463")
  .split(/\s+/)
  .map(Number);
const codexLogoPaths = Array.from(codexLogoDocument.querySelectorAll("path")).map((path) => ({
  d: path.getAttribute("d") ?? "",
  fillRule: path.getAttribute("fill-rule") === "evenodd" ? "evenodd" as const : "nonzero" as const,
}));

function traceCodexLogoSvg(ctx: CanvasRenderingContext2D) {
  const [, , viewWidth, viewHeight] = codexLogoViewBox;
  const scale = 390 / Math.max(viewWidth, viewHeight);
  ctx.save();
  ctx.translate(-viewWidth * scale / 2, -viewHeight * scale / 2);
  ctx.scale(scale, scale);
  for (const path of codexLogoPaths) {
    ctx.fill(new Path2D(path.d), path.fillRule);
  }
  ctx.restore();
}

function decal(
  label: string,
  width: number,
  depth: number,
  color = "#202326",
  fontSize = 150,
) {
  const cacheKey = `${label}|${color}|${fontSize}`;
  let map = decalTextureCache.get(cacheKey);
  if (!map) {
    map = canvasTexture((ctx, size) => {
      ctx.save();
      ctx.translate(size / 2, size / 2);
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 25;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      const circle = () => {
        ctx.beginPath();
        ctx.arc(0, 0, 132, 0, Math.PI * 2);
        ctx.stroke();
      };
      if (label === "+") {
        ctx.beginPath();
        ctx.moveTo(-70, 0); ctx.lineTo(70, 0);
        ctx.moveTo(0, -70); ctx.lineTo(0, 70);
        ctx.stroke();
      } else if (label === "ϟ") {
        ctx.beginPath();
        ctx.moveTo(12, -150); ctx.lineTo(-105, 15); ctx.lineTo(-18, 5);
        ctx.lineTo(-48, 150); ctx.lineTo(110, -40); ctx.lineTo(22, -25);
        ctx.closePath();
        ctx.stroke();
      } else if (label === "✓") {
        circle();
        ctx.beginPath();
        ctx.moveTo(-62, 5); ctx.lineTo(-15, 58); ctx.lineTo(76, -68);
        ctx.stroke();
      } else if (label === "×") {
        circle();
        ctx.beginPath();
        ctx.moveTo(-48, -48); ctx.lineTo(48, 48);
        ctx.moveTo(48, -48); ctx.lineTo(-48, 48);
        ctx.stroke();
      } else if (label === "branch") {
        ctx.beginPath();
        ctx.moveTo(-108, 52); ctx.lineTo(-45, 52); ctx.lineTo(58, -51);
        ctx.moveTo(13, -51); ctx.lineTo(58, -51); ctx.lineTo(58, -6);
        ctx.moveTo(-12, 19); ctx.lineTo(72, 99);
        ctx.moveTo(28, 99); ctx.lineTo(72, 99); ctx.lineTo(72, 55);
        ctx.stroke();
      } else if (label === "play") {
        ctx.beginPath();
        ctx.moveTo(-78, -108);
        ctx.lineTo(105, 0);
        ctx.lineTo(-78, 108);
        ctx.closePath();
        ctx.stroke();
      } else if (label === "⌁") {
        ctx.beginPath();
        ctx.roundRect(-56, -132, 112, 178, 56);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, -22, 98, 0.12 * Math.PI, 0.88 * Math.PI);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, 78); ctx.lineTo(0, 132);
        ctx.moveTo(-58, 132); ctx.lineTo(58, 132);
        ctx.stroke();
      } else if (label === "work-logo") {
        traceCodexLogoSvg(ctx);
      } else if (label === "work-logo-recessed") {
        ctx.fillStyle = "rgba(68,72,72,0.9)";
        traceCodexLogoSvg(ctx);
        ctx.save();
        ctx.translate(-2.5, -2.5);
        ctx.fillStyle = "rgba(236,239,238,0.22)";
        traceCodexLogoSvg(ctx);
        ctx.restore();
      } else {
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = `600 ${fontSize}px Inter, Arial, sans-serif`;
        ctx.fillText(label, 0, size * 0.025);
      }
      ctx.restore();
    });
    decalTextureCache.set(cacheKey, map);
  }
  const material = new THREE.MeshBasicMaterial({
    map,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 5;
  return mesh;
}

function makeTextStrip(
  text: string,
  width: number,
  height: number,
  fontSize = 34,
  targetFill = 0.82,
) {
  const canvas = document.createElement("canvas");
  canvas.height = 320;
  canvas.width = Math.max(1024, Math.round(canvas.height * (width / height)));
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "rgba(31,34,35,0.8)";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const requestedSize = Math.max(104, fontSize * 5.05);
  const fontFamily = `"Segoe UI Variable Text", "Segoe UI", Aptos, "Helvetica Neue", Arial, sans-serif`;
  ctx.font = `350 ${requestedSize}px ${fontFamily}`;
  const measured = ctx.measureText(text).width;
  const fittedSize = Math.min(requestedSize, requestedSize * (canvas.width * targetFill) / measured);
  ctx.font = `350 ${fittedSize}px ${fontFamily}`;
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + fittedSize * 0.025);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 16;
  map.needsUpdate = true;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 6;
  return mesh;
}

function makeBoardTraceRelief() {
  const group = new THREE.Group();
  group.name = "shallow-board-trace-relief";
  const traceMaterial = new THREE.MeshStandardMaterial({
    color: 0x869291,
    roughness: 0.74,
    metalness: 0.04,
    transparent: true,
    opacity: 0.46,
    depthWrite: false,
  });
  const viaMaterial = traceMaterial.clone();
  viaMaterial.opacity = 0.42;
  const traceY = 0.632;

  const boardFrameMaterial = traceMaterial.clone();
  boardFrameMaterial.color.set(0x758180);
  boardFrameMaterial.opacity = 0.32;
  const boardFrame = new THREE.Mesh(
    new THREE.TubeGeometry(roundedRectLoop(5.68, 5.68, 0.22, traceY + 0.002), 196, 0.012, 5, true),
    boardFrameMaterial,
  );
  boardFrame.name = "pcb-perimeter-trace-frame";
  boardFrame.renderOrder = 2;
  group.add(boardFrame);

  const addRoute = (points: Array<[number, number]>) => {
    points.slice(0, -1).forEach(([x1, z1], index) => {
      const [x2, z2] = points[index + 1];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const length = Math.hypot(dx, dz);
      const segment = new THREE.Mesh(
        roundedBox(length, 0.013, 0.025, 0.007, 2),
        traceMaterial,
      );
      segment.position.set((x1 + x2) / 2, traceY, (z1 + z2) / 2);
      segment.rotation.y = -Math.atan2(dz, dx);
      segment.renderOrder = 2;
      group.add(segment);
    });

    for (const [x, z] of [points[0], points[points.length - 1]]) {
      const via = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.008, 5, 18), viaMaterial);
      via.rotation.x = Math.PI / 2;
      via.position.set(x, traceY + 0.009, z);
      via.renderOrder = 2;
      group.add(via);
    }
  };

  // These shallow, same-colour routes follow the sparse lower and side-board
  // decoration visible in the real unit; they deliberately stay beneath the controls.
  addRoute([[-2.52, 1.48], [-2.38, 1.48], [-2.3, 1.56]]);
  addRoute([[-2.5, 1.68], [-2.34, 1.68], [-2.23, 1.79]]);
  addRoute([[0.12, 2.5], [0.12, 2.43], [0.4, 2.43], [0.55, 2.28]]);
  addRoute([[0.72, 2.5], [0.72, 2.4], [1.04, 2.4], [1.18, 2.26]]);
  addRoute([[1.38, 2.5], [1.38, 2.42], [1.69, 2.42], [1.84, 2.27]]);
  addRoute([[2.42, 1.32], [2.31, 1.32], [2.2, 1.21]]);

  return group;
}

function makeRearArcLabels() {
  const map = canvasTexture((ctx, size) => {
    const center = size / 2;
    ctx.translate(center, center);
    ctx.fillStyle = "rgba(70,74,73,0.46)";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `350 ${size * 0.024}px "Segoe UI Variable Text", "Segoe UI", Aptos, "Helvetica Neue", Arial, sans-serif`;

    const drawArc = (
      text: string,
      radius: number,
      start: number,
      end: number,
      bottom = false,
    ) => {
      const chars = [...text];
      chars.forEach((character, index) => {
        const t = chars.length === 1 ? 0.5 : index / (chars.length - 1);
        const angle = THREE.MathUtils.lerp(start, end, t);
        ctx.save();
        ctx.translate(Math.cos(angle) * radius, Math.sin(angle) * radius);
        ctx.rotate(angle + (bottom ? -Math.PI / 2 : Math.PI / 2));
        ctx.fillText(character, 0, 0);
        ctx.restore();
      });
    };

    drawArc("Work Louder | OpenAI | 2026", size * 0.39, -2.1, -1.04);
    ctx.font = `350 ${size * 0.019}px "Segoe UI Variable Text", "Segoe UI", Aptos, "Helvetica Neue", Arial, sans-serif`;
    drawArc(
      "designed and engineered by Work Louder · Italy + Canada · Creator Micro 2 · made in China",
      size * 0.405,
      2.67,
      0.47,
      true,
    );
  }, 1024);
  const material = new THREE.MeshBasicMaterial({
    map,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(4.32, 4.32), material);
  mesh.rotation.x = Math.PI / 2;
  mesh.renderOrder = 8;
  return mesh;
}

function makeMaterials() {
  const shellBump = noiseTexture(17, 9);
  const shellRoughness = noiseTexture(31, 7);
  const keyBump = noiseTexture(73, 5);
  const shell = new THREE.MeshPhysicalMaterial({
    color: COLORS.shell,
    roughness: 0.57,
    metalness: 0,
    transmission: 0.34,
    thickness: 0.86,
    ior: 1.46,
    clearcoat: 0.035,
    clearcoatRoughness: 0.7,
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
    attenuationColor: new THREE.Color(0xe8e9e7),
    attenuationDistance: 3.2,
    emissive: new THREE.Color(0x000000),
    emissiveIntensity: 0,
    bumpMap: shellBump,
    bumpScale: 0.014,
    roughnessMap: shellRoughness,
  });
  const acrylic = new THREE.MeshPhysicalMaterial({
    color: COLORS.acrylic,
    roughness: 0.48,
    transmission: 0.16,
    thickness: 0.28,
    ior: 1.49,
    clearcoat: 0.12,
    clearcoatRoughness: 0.58,
    transparent: true,
    opacity: 0.86,
    depthWrite: true,
  });
  const pcb = new THREE.MeshPhysicalMaterial({
    color: 0xaeb5b6,
    roughness: 0.38,
    metalness: 0.08,
    clearcoat: 0.18,
  });
  const white = new THREE.MeshPhysicalMaterial({
    color: COLORS.white,
    roughness: 0.37,
    clearcoat: 0.08,
    clearcoatRoughness: 0.52,
  });
  const translucent = new THREE.MeshPhysicalMaterial({
    color: 0x92959c,
    roughness: 0.57,
    transmission: 0.16,
    thickness: 0.48,
    ior: 1.46,
    transparent: true,
    opacity: 0.8,
    clearcoat: 0.03,
    depthWrite: false,
    bumpMap: keyBump,
    bumpScale: 0.012,
  });
  const black = new THREE.MeshPhysicalMaterial({
    color: COLORS.black,
    roughness: 0.5,
    clearcoat: 0.04,
    clearcoatRoughness: 0.62,
  });
  const switchBlack = new THREE.MeshStandardMaterial({ color: 0x121315, roughness: 0.7 });
  const blue = new THREE.MeshPhysicalMaterial({
    color: COLORS.blue,
    roughness: 0.38,
    emissive: 0x26315d,
    emissiveIntensity: 0.2,
  });
  const metal = new THREE.MeshPhysicalMaterial({
    color: COLORS.metal,
    roughness: 0.27,
    metalness: 0.92,
    clearcoat: 0.06,
    clearcoatRoughness: 0.3,
    anisotropy: 0.82,
    anisotropyRotation: Math.PI / 2,
  });
  const amber = new THREE.MeshPhysicalMaterial({
    color: COLORS.amber,
    emissive: 0xff8a24,
    emissiveIntensity: 4,
    roughness: 0.2,
    transmission: 0.24,
    toneMapped: false,
  });
  const leatherGrain = leatherGrainTexture(149, 5.4);
  const leatherCanvas = leatherGrain.image as HTMLCanvasElement;
  const leatherNormal = normalTextureFromHeightCanvas(leatherCanvas, 5.4, 1.35);
  const leatherColor = leatherColorTextureFromHeightCanvas(leatherCanvas, 5.4);
  const leather = new THREE.MeshPhysicalMaterial({
    color: 0xf4f2eb,
    map: leatherColor,
    roughness: 0.9,
    metalness: 0,
    sheen: 0.08,
    sheenColor: new THREE.Color(0xffffff),
    sheenRoughness: 0.92,
    bumpMap: leatherGrain,
    bumpScale: 0.012,
    normalMap: leatherNormal,
    normalScale: new THREE.Vector2(0.48, 0.48),
    envMapIntensity: 0.34,
  });
  const blackLeatherGrain = leatherGrainTexture(811, 6.2);
  const blackLeather = new THREE.MeshPhysicalMaterial({
    color: 0x070809,
    roughness: 0.97,
    metalness: 0,
    sheen: 0.1,
    sheenColor: new THREE.Color(0x777a7b),
    sheenRoughness: 0.82,
    envMapIntensity: 0.48,
    bumpMap: blackLeatherGrain,
    bumpScale: 0.12,
    roughnessMap: blackLeatherGrain,
  });
  return { shell, acrylic, pcb, white, translucent, black, blackLeather, switchBlack, blue, metal, amber, leather };
}

function makeDishOverlay(width: number, depth: number, kind: "white" | "frosted" | "lit") {
  const textureKind = kind === "white" ? "white" : "frosted";
  let map = dishTextureCache.get(textureKind);
  if (!map) {
    map = canvasTexture((ctx, size) => {
      const margin = size * 0.075;
      const radius = size * 0.2;
      ctx.beginPath();
      ctx.roundRect(margin, margin, size - margin * 2, size - margin * 2, radius);
      const gradient = ctx.createRadialGradient(size * 0.42, size * 0.37, size * 0.08, size / 2, size / 2, size * 0.62);
      if (textureKind === "white") {
        gradient.addColorStop(0, "rgba(255,255,255,0.04)");
        gradient.addColorStop(0.68, "rgba(113,124,132,0.055)");
        gradient.addColorStop(1, "rgba(70,78,84,0.19)");
      } else {
        gradient.addColorStop(0, "rgba(210,214,220,0.025)");
        gradient.addColorStop(0.72, "rgba(40,43,52,0.09)");
        gradient.addColorStop(1, "rgba(24,26,34,0.24)");
      }
      ctx.fillStyle = gradient;
      ctx.fill();
    });
    dishTextureCache.set(textureKind, map);
  }
  const overlay = new THREE.Mesh(
    new THREE.PlaneGeometry(width, depth),
    new THREE.MeshBasicMaterial({
      map,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  overlay.rotation.x = -Math.PI / 2;
  overlay.renderOrder = 4;
  return overlay;
}

function addKey(
  parent: THREE.Group,
  interactive: THREE.Object3D[],
  mats: ReturnType<typeof makeMaterials>,
  id: string,
  x: number,
  z: number,
  kind: "white" | "frosted" | "lit",
  label: string,
  width = 1.05,
) {
  const key = new THREE.Group();
  key.name = id;
  key.position.set(x, 0.88, z);
  key.userData.kind = "key";
  key.userData.baseY = key.position.y;
  key.userData.soundProfile = id === "key-mic-wide"
    ? "record"
    : kind === "white"
      ? "opaque"
      : "acrylic";
  const glowColor = kind === "lit"
    ? 0xff9a35
    : id === "key-mic-wide"
      ? 0x55e0b0
      : id === "key-ai"
        ? 0xa987ff
        : kind === "frosted"
          ? 0x718cff
          : 0x74cfff;
  key.userData.effect = kind === "lit" ? "double-pulse" : id === "key-mic-wide" ? "slow-fade" : "single-pulse";

  const socket = new THREE.Mesh(
    roundedBox(width * 0.82, 0.25, 0.77, 0.09, 3),
    mats.switchBlack,
  );
  socket.position.y = -0.25;
  key.add(socket);

  if (kind !== "white") {
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.24, 18), mats.blue);
    stem.position.y = -0.04;
    key.add(stem);
    const crossA = new THREE.Mesh(roundedBox(0.34, 0.1, 0.1, 0.03, 2), mats.blue);
    const crossB = new THREE.Mesh(roundedBox(0.1, 0.1, 0.34, 0.03, 2), mats.blue);
    crossA.position.y = crossB.position.y = 0.12;
    key.add(crossA, crossB);
  }

  const skirtMaterial = (kind === "white" ? mats.white : mats.translucent).clone();
  skirtMaterial.color.offsetHSL(0, 0, -0.055);
  const skirt = new THREE.Mesh(
    roundedBox(width * 0.94, 0.24, 0.97, 0.16, 6),
    skirtMaterial,
  );
  skirt.position.y = -0.18;
  skirt.name = `${id}-lower-skirt`;
  key.add(skirt);

  const capMaterial = (kind === "white" ? mats.white : mats.translucent).clone();
  capMaterial.emissive.set(glowColor);
  capMaterial.emissiveIntensity = 0;
  const cap = new THREE.Mesh(
    dishedKeycap(width, 0.48, 1.05, 0.2, 8),
    capMaterial,
  );
  cap.position.y = 0.035;
  cap.name = `${id}-cap`;
  cap.castShadow = true;
  cap.receiveShadow = true;
  key.add(cap);

  const glowMaterial = new THREE.MeshStandardMaterial({
    color: 0x17191b,
    emissive: glowColor,
    emissiveIntensity: 0,
    roughness: 0.5,
    toneMapped: false,
  });
  const glowPlate = new THREE.Mesh(
    roundedBox(width * 0.88, 0.035, 0.88, 0.12, 4),
    glowMaterial,
  );
  glowPlate.position.y = -0.08;
  glowPlate.name = `${id}-underlight`;
  key.add(glowPlate);
  const glow = new THREE.PointLight(glowColor, 0, 1.65, 2);
  glow.position.y = 0.05;
  // Retain this object as a color/state carrier for the programmable API, but
  // do not attach one real-time PointLight per key to the scene. The emissive
  // underlight plate provides the visible effect without multiplying the cost
  // of every draw call by the number of buttons.
  key.userData.glow = glow;
  key.userData.glowMaterial = glowMaterial;
  key.userData.feedbackMaterial = capMaterial;

  // The real caps have a soft concave dish, not a raised inner frame.
  const dish = makeDishOverlay(width * 0.92, 0.91, kind);
  dish.position.y = 0.304;
  key.add(dish);

  const topRim = new THREE.Mesh(
    new THREE.TubeGeometry(
      roundedRectLoop(width * 0.82, 0.83, 0.17, 0),
      96,
      0.014,
      6,
      true,
    ),
    new THREE.MeshStandardMaterial({
      color: kind === "white" ? 0xcdd2d4 : 0x7c8389,
      roughness: 0.72,
      transparent: kind !== "white",
      opacity: kind === "white" ? 0.34 : 0.28,
    }),
  );
  topRim.position.y = 0.298;
  key.add(topRim);

  if (label) {
    const mark = decal(label, Math.min(width * 0.48, 0.55), 0.48, kind === "white" ? "#222629" : "#6675b4", label.length > 1 ? 110 : 150);
    mark.position.y = 0.312;
    key.add(mark);
  }

  parent.add(key);
  interactive.push(key);
  return key;
}

function makeHexScrew(mats: ReturnType<typeof makeMaterials>, x: number, z: number) {
  const group = new THREE.Group();
  group.position.set(x, 0.62, z);
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.2, 0.17, 20), mats.black);
  head.castShadow = true;
  const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.02, 6), new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.8 }));
  socket.position.y = 0.095;
  group.add(head, socket);
  return group;
}

function makeWhiteRotaryKnob(mats: ReturnType<typeof makeMaterials>) {
  const group = new THREE.Group();
  group.name = "white-rotary-knob";
  group.userData.kind = "knob";
  group.userData.angle = 0;
  const switchBase = new THREE.Mesh(roundedBox(1.02, 0.18, 1.02, 0.1, 4), mats.switchBlack);
  switchBase.position.y = 0.02;
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.18, 48), mats.metal);
  collar.position.y = 0.15;
  const rotor = new THREE.Group();
  rotor.name = "white-rotary-knob-rotor";
  rotor.position.y = 0.18;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.51, 0.6, 64), mats.white);
  base.position.y = 0.3;
  base.castShadow = true;
  const raisedHalf = new THREE.Mesh(solidHalfCylinder(0.465, 0.25), mats.white);
  raisedHalf.position.y = 0.695;
  raisedHalf.rotation.y = -0.48;
  raisedHalf.castShadow = true;
  const contactMaterial = new THREE.MeshStandardMaterial({ color: 0x2c8b74, roughness: 0.48, metalness: 0.2 });
  const contactA = new THREE.Mesh(roundedBox(0.13, 0.1, 0.32, 0.025, 2), contactMaterial);
  const contactB = contactA.clone();
  contactA.position.set(-0.47, 0.11, 0.24);
  contactB.position.set(0.47, 0.11, -0.24);
  rotor.add(base, raisedHalf);
  group.add(switchBase, collar, contactA, contactB, rotor);
  group.userData.knobPivot = rotor;
  return group;
}

function makeBlackJoystick(mats: ReturnType<typeof makeMaterials>) {
  const group = new THREE.Group();
  group.name = "black-navigation-joystick";
  group.userData.kind = "joystick";
  group.userData.maxTilt = 0.24;
  const switchBase = new THREE.Mesh(roundedBox(1.12, 0.2, 1.12, 0.09, 4), mats.metal);
  switchBase.position.y = 0.02;
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.57, 0.57, 0.2, 48), mats.white);
  collar.position.y = 0.19;
  const pivot = new THREE.Group();
  pivot.name = "black-navigation-joystick-pivot";
  pivot.position.y = 0.23;
  const joint = new THREE.Mesh(new THREE.SphereGeometry(0.28, 32, 18), mats.blackLeather);
  joint.scale.y = 0.78;
  joint.position.y = 0.11;
  const concaveProfile = [
    new THREE.Vector2(0, 0.04),
    new THREE.Vector2(0.43, 0.04),
    new THREE.Vector2(0.49, 0.2),
    new THREE.Vector2(0.47, 0.4),
    new THREE.Vector2(0.38, 0.48),
    new THREE.Vector2(0.19, 0.365),
    new THREE.Vector2(0, 0.335),
  ];
  const cap = new THREE.Mesh(new THREE.LatheGeometry(concaveProfile, 64), mats.blackLeather);
  cap.position.y = 0.08;
  cap.castShadow = true;
  const raisedRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.39, 0.045, 10, 64),
    mats.blackLeather,
  );
  raisedRim.rotation.x = Math.PI / 2;
  raisedRim.position.y = 0.555;
  pivot.add(joint, cap, raisedRim);
  group.add(switchBase, collar, pivot);
  const railMaterial = new THREE.MeshStandardMaterial({ color: 0xd6d9d8, roughness: 0.42, metalness: 0.18 });
  for (const z of [-0.38, -0.13, 0.13, 0.38]) {
    const rail = new THREE.Mesh(roundedBox(0.08, 0.09, 0.3, 0.025, 2), railMaterial);
    rail.position.set(0.53, 0.16, z);
    group.add(rail);
  }
  for (let i = 0; i < 3; i += 1) {
    const angle = -0.62 + i * 0.62;
    const groove = new THREE.Mesh(
      roundedBox(0.022, 0.012, 0.105, 0.01, 3),
      new THREE.MeshBasicMaterial({ color: 0x050607 }),
    );
    groove.position.set(Math.sin(angle) * 0.315, 0.555, Math.cos(angle) * 0.315);
    groove.rotation.y = angle;
    pivot.add(groove);
  }
  group.userData.joystickPivot = pivot;
  return group;
}

function makeRearEmblem() {
  const group = new THREE.Group();
  group.name = "recessed-rear-logo";
  const logo = decal("work-logo-recessed", 3.0, 3.0, "#686c6c", 130);
  logo.rotation.x = Math.PI / 2;
  logo.position.y = 0.018;
  logo.renderOrder = 9;
  group.add(logo);
  return group;
}

function makeLeatherSurface(material: THREE.Material) {
  // The visible grain comes from the leather bump/roughness maps. A dense
  // displaced ring added tens of thousands of triangles without changing the
  // silhouette at any supported camera distance.
  const geometry = new THREE.RingGeometry(2.1, 2.57, 64, 8);
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i += 1) {
    const x = positions.getX(i);
    const y = positions.getY(i);
    const radius = Math.hypot(x, y);
    const acrossRing = THREE.MathUtils.clamp((radius - 2.1) / (2.57 - 2.1), 0, 1);
    const boundaryFade = Math.pow(Math.sin(acrossRing * Math.PI), 0.72);
    const fineGrain =
      Math.sin(x * 88 + Math.sin(y * 29) * 1.15) *
      Math.sin(y * 91 + Math.sin(x * 31) * 1.1);
    const secondary = Math.sin(x * 137 + y * 73) * 0.22;
    positions.setZ(i, (fineGrain + secondary) * 0.0018 * boundaryFade);
  }
  positions.needsUpdate = true;
  geometry.computeVertexNormals();
  const surface = new THREE.Mesh(geometry, material);
  surface.name = "rear-leather-continuous-grain";
  surface.rotation.x = Math.PI / 2;
  surface.position.y = -0.895;
  surface.receiveShadow = true;
  return surface;
}

export function createControlPadModel(): ControlPadModel {
  const mats = makeMaterials();
  const root = new THREE.Group() as ControlPadModel;
  root.name = "Work Louder Control Pad";
  root.rotation.y = 0;

  const interactive: THREE.Object3D[] = [];
  const originalPositions = new Map<THREE.Object3D, THREE.Vector3>();
  const shellLayer = new THREE.Group();
  shellLayer.name = "shell-layer";
  const controlLayer = new THREE.Group();
  controlLayer.name = "control-layer";
  const rearLayer = new THREE.Group();
  rearLayer.name = "rear-layer";
  root.add(shellLayer, controlLayer, rearLayer);

  // Ergonomic wedge: controls/rear (negative Z) is thick, mic/front (positive Z) is thin.
  const shellSlope = 0.06;
  const shell = new THREE.Mesh(wedgeRoundedBox(7, 0.9, 7, 0.5, shellSlope, 16), mats.shell);
  shell.name = "frosted-shell";
  shell.castShadow = true;
  shell.receiveShadow = true;
  shellLayer.add(shell);
  const edgeLightMaterial = new THREE.MeshStandardMaterial({
    color: 0xc9cac7,
    emissive: 0xffa04f,
    emissiveIntensity: 0,
    roughness: 0.84,
    transparent: true,
    opacity: 0.05,
    depthWrite: false,
    toneMapped: true,
  });
  const edgeLight = new THREE.Mesh(
    new THREE.TubeGeometry(roundedRectLoop(6.66, 6.66, 0.42, -0.015), 220, 0.034, 8, true),
    edgeLightMaterial,
  );
  edgeLight.name = "programmable-edge-light";
  shellLayer.add(edgeLight);
  const edgeGlowMaterial = new THREE.MeshBasicMaterial({
    color: 0xffa04f,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const edgeGlow = new THREE.Mesh(
    new THREE.TubeGeometry(roundedRectLoop(6.67, 6.67, 0.42, -0.015), 220, 0.105, 10, true),
    edgeGlowMaterial,
  );
  edgeGlow.name = "programmable-edge-glow";
  edgeGlow.renderOrder = 3;
  shellLayer.add(edgeGlow);

  const darkBezel = new THREE.Mesh(
    roundedBox(6.18, 0.18, 6.18, 0.33, 7),
    new THREE.MeshPhysicalMaterial({ color: 0x6f777a, roughness: 0.34, metalness: 0.2, clearcoat: 0.14 }),
  );
  darkBezel.position.y = 0.36;
  darkBezel.name = "dark-inset-bezel";
  shellLayer.add(darkBezel);

  const innerBoard = new THREE.Mesh(roundedBox(5.96, 0.16, 5.96, 0.28, 6), mats.pcb);
  innerBoard.position.y = 0.4;
  innerBoard.name = "inner-board";
  innerBoard.receiveShadow = true;
  shellLayer.add(innerBoard);

  // Fine copper-like pads under the clear top corners.
  const padMat = new THREE.MeshStandardMaterial({ color: 0xb79a55, roughness: 0.42, metalness: 0.5 });
  for (const [x, z] of [[-2.68, -2.68], [2.68, -2.68], [-2.68, 2.68], [2.68, 2.68]]) {
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.025, 24), padMat);
    pad.position.set(x, 0.51, z);
    shellLayer.add(pad);
  }

  const topPlate = new THREE.Mesh(roundedBox(6.02, 0.14, 6.02, 0.29, 7), mats.acrylic);
  topPlate.position.y = 0.52;
  topPlate.name = "clear-top-plate";
  topPlate.castShadow = true;
  shellLayer.add(topPlate);
  shellLayer.add(makeBoardTraceRelief());

  for (const [x, z] of [[-2.7, -2.7], [2.7, -2.7], [-2.7, 2.7], [2.7, 2.7]]) {
    shellLayer.add(makeHexScrew(mats, x, z));
  }

  const leftText = makeTextStrip("Work Louder | OpenAI | 2026", 3.55, 0.3, 37, 0.84);
  leftText.position.set(-2.55, 0.626, 0.08);
  leftText.rotation.z = Math.PI / 2;
  shellLayer.add(leftText);
  const rightText = makeTextStrip("You can just build things", 3.2, 0.29, 36, 0.82);
  rightText.position.set(2.55, 0.626, -0.12);
  rightText.rotation.z = -Math.PI / 2;
  shellLayer.add(rightText);
  const bottomText = makeTextStrip("Let's build", 1.7, 0.31, 58, 0.76);
  bottomText.position.set(0.48, 0.627, 2.58);
  shellLayer.add(bottomText);
  const orientationArrow = decal("↑", 0.42, 0.42, "#232629", 170);
  orientationArrow.position.set(0, 0.618, -2.66);
  shellLayer.add(orientationArrow);

  const whiteKnob = makeWhiteRotaryKnob(mats);
  whiteKnob.position.set(-2.16, 0.58, -2.12);
  whiteKnob.scale.setScalar(0.86);
  const whiteKnobInitialAngle = 2.84;
  whiteKnob.userData.angle = whiteKnobInitialAngle;
  (whiteKnob.userData.knobPivot as THREE.Object3D).rotation.y = whiteKnobInitialAngle;
  controlLayer.add(whiteKnob);
  interactive.push(whiteKnob);

  const blackJoystick = makeBlackJoystick(mats);
  blackJoystick.position.set(2.18, 0.58, -2.12);
  blackJoystick.scale.setScalar(0.9);
  controlLayer.add(blackJoystick);
  interactive.push(blackJoystick);

  addKey(controlLayer, interactive, mats, "key-top-left", -0.66, -2.08, "frosted", "+");
  addKey(controlLayer, interactive, mats, "key-top-lit", 0.62, -2.08, "lit", "+");
  for (const [index, x] of [-1.88, -0.63, 0.62].entries()) {
    addKey(controlLayer, interactive, mats, `key-frosted-${index}`, x, -0.79, "frosted", "+");
  }
  addKey(controlLayer, interactive, mats, "key-play", 1.87, -0.79, "white", "play");
  const labels = ["ϟ", "✓", "×", "branch"];
  for (const [index, x] of [-1.88, -0.63, 0.62, 1.87].entries()) {
    addKey(controlLayer, interactive, mats, `key-white-${index}`, x, 0.52, "white", labels[index]);
  }
  addKey(controlLayer, interactive, mats, "key-mic-wide", -0.005, 1.83, "white", "⌁", 2.3);
  addKey(controlLayer, interactive, mats, "key-ai", 1.87, 1.83, "white", "work-logo");

  const lowerControl = new THREE.Group();
  lowerControl.position.set(-2.23, 0.68, 2.2);
  lowerControl.name = "lower-left-control";
  lowerControl.userData.kind = "key";
  lowerControl.userData.baseY = lowerControl.position.y;
  lowerControl.userData.soundProfile = "opaque";
  const lowerCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.11, 36), mats.metal);
  const lowerButtonLeather = mats.blackLeather.clone();
  lowerButtonLeather.color.set(0x010101);
  lowerButtonLeather.envMapIntensity = 0.12;
  lowerButtonLeather.sheen = 0.02;
  const lowerCenter = new THREE.Mesh(
    new THREE.CylinderGeometry(0.25, 0.25, 0.16, 36),
    lowerButtonLeather,
  );
  lowerCenter.position.y = 0.06;
  lowerControl.add(lowerCollar, lowerCenter);
  controlLayer.add(lowerControl);
  interactive.push(lowerControl);
  for (let i = 0; i < 3; i += 1) {
    const led = new THREE.Mesh(roundedBox(0.11, 0.07, 0.075, 0.025, 2), mats.amber);
    led.position.set(-2.79, 0.66, 1.82 + i * 0.22);
    led.name = `status-led-${i + 1}`;
    controlLayer.add(led);
  }

  const outerMetalMaterial = mats.metal.clone();
  outerMetalMaterial.color.set(0xd9dde0);
  outerMetalMaterial.roughness = 0.34;
  outerMetalMaterial.anisotropy = 0.45;

  // Structural neck: overlaps the sloped shell above and the metal/leather assembly below.
  const mountMaterial = mats.shell.clone();
  mountMaterial.color.set(0xcbd0cf);
  mountMaterial.transmission = 0.1;
  mountMaterial.opacity = 0.94;
  mountMaterial.roughness = 0.62;
  mountMaterial.thickness = 0.72;
  mountMaterial.depthWrite = true;
  const rearMount = new THREE.Mesh(
    new THREE.CylinderGeometry(2.28, 2.62, 0.72, 128),
    mountMaterial,
  );
  rearMount.position.y = -0.5;
  rearMount.name = "rear-structural-mount";
  rearMount.castShadow = true;
  rearMount.receiveShadow = true;
  rearLayer.add(rearMount);

  const outerMetalLip = new THREE.Mesh(
    new THREE.TorusGeometry(2.655, 0.075, 16, 128),
    outerMetalMaterial,
  );
  outerMetalLip.rotation.x = Math.PI / 2;
  outerMetalLip.position.y = -0.91;
  outerMetalLip.name = "rear-outer-metal-lip";
  rearLayer.add(outerMetalLip);

  const leatherPad = new THREE.Mesh(
    new THREE.CylinderGeometry(2.59, 2.59, 0.18, 128),
    mats.leather,
  );
  leatherPad.position.y = -0.8;
  leatherPad.name = "rear-pebbled-leather-pad";
  rearLayer.add(leatherPad);
  rearLayer.add(makeLeatherSurface(mats.leather));

  const blastedMetalColor = blastedMetalColorTexture(7381, 1.45);
  const blastedMetalRoughness = noiseTexture(2417, 13);
  const blastedMetalHeight = noiseTexture(1109, 17);
  const discMaterial = mats.metal.clone();
  discMaterial.color.set(0xffffff);
  discMaterial.map = blastedMetalColor;
  discMaterial.metalness = 0.82;
  discMaterial.roughness = 0.58;
  discMaterial.roughnessMap = blastedMetalRoughness;
  discMaterial.bumpMap = blastedMetalHeight;
  discMaterial.bumpScale = 0.032;
  discMaterial.envMapIntensity = 1.72;
  discMaterial.clearcoat = 0.04;
  discMaterial.clearcoatRoughness = 0.62;
  discMaterial.anisotropy = 0.32;
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(2.08, 2.08, 0.18, 128), discMaterial);
  disc.position.y = -0.9;
  disc.name = "fine-blasted-rear-disc";
  disc.castShadow = true;
  rearLayer.add(disc);
  const innerRing = new THREE.Mesh(
    new THREE.TorusGeometry(2.075, 0.026, 12, 128),
    new THREE.MeshStandardMaterial({ color: 0x9b9e9d, roughness: 0.45, metalness: 0.72 }),
  );
  innerRing.rotation.x = Math.PI / 2;
  innerRing.position.y = -1.002;
  rearLayer.add(innerRing);
  const emblem = makeRearEmblem();
  emblem.position.y = -1.013;
  emblem.rotation.y = THREE.MathUtils.degToRad(-12);
  rearLayer.add(emblem);
  const rearLabels = makeRearArcLabels();
  rearLabels.position.y = -1.018;
  rearLayer.add(rearLabels);
  // The rear circular assembly is a visibly canted base, not a flat puck.
  rearLayer.rotation.x = -0.145;
  rearLayer.rotation.z = 0.038;

  root.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      const isUnlitOverlay = materials.every((material) => material instanceof THREE.MeshBasicMaterial);
      object.castShadow = !isUnlitOverlay;
      object.receiveShadow = !isUnlitOverlay;
    }
  });
  for (const layer of [shellLayer, controlLayer, rearLayer]) {
    originalPositions.set(layer, layer.position.clone());
  }
  root.userData = {
    interactive,
    originalPositions,
    edgeLightMaterial,
    edgeGlowMaterial,
    shellMaterial: mats.shell,
    edgeLightMode: "off",
    setExploded(value: boolean) {
      shellLayer.position.y = value ? 0.25 : 0;
      controlLayer.position.y = value ? 1.15 : 0;
      rearLayer.position.y = value ? -1.15 : 0;
    },
    setEdgeLighting(mode: "off" | "breathe" | "reactive", color: THREE.ColorRepresentation = 0xffa04f) {
      root.userData.edgeLightMode = mode;
      edgeLightMaterial.emissive.set(color);
      edgeGlowMaterial.color.set(color);
      if (mode === "off") {
        edgeLightMaterial.emissiveIntensity = 0;
        edgeGlowMaterial.opacity = 0;
        mats.shell.emissiveIntensity = 0;
      }
    },
  };
  return root;
}
