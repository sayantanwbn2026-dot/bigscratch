import { Suspense, useEffect, useMemo, useRef, useState, useLayoutEffect } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Environment, Lightformer, PerspectiveCamera, useTexture } from "@react-three/drei";
import type { MotionValue } from "framer-motion";
import * as THREE from "three";
import { deck } from "../audio/deck";
import { Governor } from "../system/quality";
import { velocity } from "../system/smoothScroll";
import shape from "../assets/cassette-shape.json";

/* =========================================================================
   3D cassette built from the real photos (scripts/build_cassette_assets.py):
   two shell halves extruded from the traced silhouette, each cut with the
   through-holes of its own photo, the front/back photos as their faces, a
   moulded seam groove between them, and clearcoat over everything so
   reflections slide across the plastic as it turns, catching its scratches.
   Behind the window the tape itself is modelled: two packs that wind from the
   left reel to the right one over the length of the site.

   The same scene opens and closes the story. At the start the camera flies in
   through the right hub; at the end it comes back out through the left one,
   and the cassette settles in the mirror image of the pose it began in.
   ========================================================================= */

const W = 3;
const H = W * shape.aspect;
const DEPTH = 0.34; /* real cassette: 12mm deep on 100mm wide */
const BEVEL = { thickness: 0.014, size: 0.009 };
const HALF = DEPTH / 2 - 2 * BEVEL.thickness;

type UV = number[][];
const toXY = ([u, v]: number[]) => new THREE.Vector2((u - 0.5) * W, (0.5 - v) * H);

function shapeWith(holes: UV[]) {
  const s = new THREE.Shape(shape.outline.map(toXY));
  for (const h of holes) s.holes.push(new THREE.Path(h.map(toXY)));
  return s;
}

/* Lids map straight onto the photo. Side walls: u picks the texture column
   (0.25 = outer wall, 0.75 = hole tunnel), v = 0 at the seam, 1 at the face. */
function uvGenerator(holes: UV[], seamAtStart: boolean): THREE.UVGenerator {
  const span = HALF + 2 * BEVEL.thickness;
  const sideV = (z: number) => {
    const t = (z + BEVEL.thickness) / span;
    return seamAtStart ? t : 1 - t;
  };
  const rings = holes.map((h) => {
    const pts = h.map(toXY);
    const c = pts.reduce((acc, p) => acc.add(p), new THREE.Vector2()).divideScalar(pts.length);
    return { c, r: Math.max(...pts.map((p) => p.distanceTo(c))) + 0.03 };
  });
  const onHole = (x: number, y: number) => rings.some(({ c, r }) => Math.hypot(x - c.x, y - c.y) < r);
  return {
    generateTopUV(_g, v, a, b, c) {
      return [a, b, c].map((i) => new THREE.Vector2(v[i * 3] / W + 0.5, v[i * 3 + 1] / H + 0.5));
    },
    generateSideWallUV(_g, v, a, b, c, d) {
      const u = onHole(v[a * 3], v[a * 3 + 1]) ? 0.75 : 0.25;
      return [a, b, c, d].map((i) => new THREE.Vector2(u, sideV(v[i * 3 + 2])));
    },
  };
}

/* material slots: 0 = front photo, 1 = side plastic, 2 = back photo */
function shellHalf(holes: UV[], front: boolean) {
  const geo = new THREE.ExtrudeGeometry(shapeWith(holes), {
    depth: HALF,
    bevelEnabled: true,
    bevelThickness: BEVEL.thickness,
    bevelSize: BEVEL.size,
    bevelSegments: 4,
    UVGenerator: uvGenerator(holes, front),
  });
  /* ExtrudeGeometry puts both lids in group 0 (rear lid first); split them */
  const [lids, sides] = geo.groups;
  const half = lids.count / 2;
  geo.clearGroups();
  geo.addGroup(lids.start, half, front ? 1 : 2);
  geo.addGroup(lids.start + half, half, front ? 0 : 1);
  geo.addGroup(sides.start, sides.count, 1);
  geo.translate(0, 0, front ? -(HALF + BEVEL.thickness) : -(DEPTH - BEVEL.thickness));
  return geo;
}

const SPROCKET = { teeth: 6, toothTip: 1.0, ringIn: 1.19, ringOut: 1.43, toothHalf: 0.17, depth: 0.012, bevel: 0.006 };

/* spindle holes (the 72-point circles); each gets a modelled sprocket, so the shell is cut
   wider there, right out to the sprocket's ring */
const wide = (holes: UV[]): UV[] =>
  holes.map((h) => {
    if (h.length !== 72) return h;
    const c = [0, 1].map((k) => h.reduce((a, p) => a + p[k], 0) / h.length);
    return h.map((p) => [0, 1].map((k) => c[k] + (p[k] - c[k]) * (SPROCKET.ringIn + 0.03)));
  });

const HUBS = shape.frontHoles
  .filter((h) => h.length === 72)
  .map((h) => {
    const pts = h.map(toXY);
    const c = pts.reduce((acc, p) => acc.add(p), new THREE.Vector2()).divideScalar(pts.length);
    const r = pts.reduce((acc, p) => acc + p.distanceTo(c), 0) / pts.length;
    return { c, r };
  });

const LEFT = HUBS.find(({ c }) => c.x < 0)!;
const RIGHT = HUBS.find(({ c }) => c.x > 0)!;

/* Hub sprocket, modelled (not photo) so it stays crisp when the camera flies
   right up to it: a ring from 1.19r to 1.43r with six teeth reaching in to the
   spindle hole at r, measured off the photo. The ring is a thin flange on the
   face; the teeth carry on as ribs down a tube through the shell. */

function sprocketGeometry(r: number, outer: number, depth: number) {
  const s = SPROCKET;
  const shape = new THREE.Shape();
  shape.absarc(0, 0, r * outer, 0, Math.PI * 2, false);
  /* inner contour: the ring's inner circle, stepping in to the hole for each tooth */
  const inner = new THREE.Path();
  const pts: THREE.Vector2[] = [];
  const arc = (rad: number, a0: number, a1: number) => {
    const n = Math.max(2, Math.ceil(((a1 - a0) / (Math.PI * 2)) * 160));
    for (let j = 0; j <= n; j++) {
      const a = a0 + ((a1 - a0) * j) / n;
      pts.push(new THREE.Vector2(Math.cos(a) * rad, Math.sin(a) * rad));
    }
  };
  for (let k = 0; k < s.teeth; k++) {
    const mid = (k / s.teeth) * Math.PI * 2;
    const next = ((k + 1) / s.teeth) * Math.PI * 2;
    const tipHalf = s.toothHalf * (s.ringIn / s.toothTip); /* keep the tooth's sides parallel */
    arc(r * s.toothTip, mid - tipHalf * 0.82, mid + tipHalf * 0.82);
    arc(r * s.ringIn, mid + s.toothHalf, next - s.toothHalf);
  }
  inner.setFromPoints(pts);
  shape.holes.push(inner);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: s.bevel,
    bevelSize: s.bevel * 0.7,
    bevelSegments: 4,
    curveSegments: 96,
  });
  geo.translate(0, 0, s.depth + s.bevel - depth);
  /* light falls off down the tube */
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const into = THREE.MathUtils.clamp(-pos.getZ(i) / (DEPTH * 0.8), 0, 1);
    const k = 0.05 + 0.95 * Math.pow(1 - into, 2.6);
    col.set([k, k * (1 - into * 0.22), k * (1 - into * 0.4)], i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return geo;
}

/* the flat ring around it, on the face */
function flangeGeometry(r: number) {
  const s = SPROCKET;
  const ring = new THREE.Shape();
  ring.absarc(0, 0, r * s.ringOut, 0, Math.PI * 2, false);
  ring.holes.push(new THREE.Path().absarc(0, 0, r * (s.ringIn + 0.045), 0, Math.PI * 2, true));
  const geo = new THREE.ExtrudeGeometry(ring, { depth: s.depth, bevelEnabled: true, bevelThickness: s.bevel, bevelSize: s.bevel * 0.7, bevelSegments: 4, curveSegments: 96 });
  geo.translate(0, 0, s.bevel);
  geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 3).fill(0.92), 3));
  return geo;
}

/* The floor is black and polished. The cassette is drawn once more, upside down below it, from
   small soft copies of its photo, fading out with depth: added as light, so the page shows through. */
const FLOOR = -1.29;
const FLIP_DOWN = new THREE.Matrix4().makeScale(1, -1, 1).setPosition(0, FLOOR * 2, 0);

function floorReflection(face: THREE.Texture, back: THREE.Texture) {
  const amount = { value: 0 };
  const make = (map: THREE.Texture | null, color: string) => {
    const m = new THREE.MeshBasicMaterial({ map, color, transparent: true, toneMapped: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uAmount = amount;
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nvarying float vDown;")
        .replace("#include <begin_vertex>", `#include <begin_vertex>\nvDown = ${FLOOR.toFixed(3)} - ( modelMatrix * vec4( position, 1. ) ).y;`);
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform float uAmount; varying float vDown;")
        .replace("#include <map_fragment>", map ? "diffuseColor.rgb *= texture2D( map, vMapUv, 2.4 + vDown * 3.2 ).rgb;" : "")
        .replace("#include <opaque_fragment>", "float fade = uAmount * .34 * pow( clamp( 1. - vDown / .95, 0., 1. ), 2.2 ); gl_FragColor = vec4( outgoingLight * fade, 0. );");
    };
    return m;
  };
  const side = make(null, "#1c0a04");
  return { amount, materials: [make(face, "#ffffff"), side, make(back, "#ffffff")] };
}

/* side walls: left column smoky amber outer wall, right column near-black
   hole tunnel; both darken into the moulded seam at v = 0 */
function useSideTexture() {
  return useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 2;
    c.height = 256;
    const ctx = c.getContext("2d")!;
    const column = (x: number, stops: [number, string][]) => {
      const g = ctx.createLinearGradient(0, c.height, 0, 0); /* canvas y runs opposite to uv v */
      for (const [o, col] of stops) g.addColorStop(o, col);
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, 1, c.height);
    };
    column(0, [[0, "#030202"], [0.08, "#0d0705"], [0.2, "#1d100a"], [0.6, "#2a160d"], [0.9, "#4a2616"], [1, "#7a4226"]]);
    column(1, [[0, "#010101"], [0.7, "#070504"], [1, "#1e110a"]]);
    const color = new THREE.CanvasTexture(c);
    color.colorSpace = THREE.SRGBColorSpace;

    /* R = clearcoat amount, G = roughness: glossy outer wall, matte tunnels
       (otherwise the orange softboxes reflect inside the holes) */
    const p = document.createElement("canvas");
    p.width = 2;
    p.height = 1;
    const pctx = p.getContext("2d")!;
    pctx.fillStyle = "rgb(255,38,0)";
    pctx.fillRect(0, 0, 1, 1);
    pctx.fillStyle = "rgb(0,255,0)";
    pctx.fillRect(1, 0, 1, 1);
    const props = new THREE.CanvasTexture(p);

    for (const t of [color, props]) {
      t.generateMipmaps = false;
      t.minFilter = THREE.LinearFilter;
    }
    return { color, props };
  }, []);
}

/* ---------------------------------------------------------------------- */
export type CassetteMotion = {
  tiltX?: MotionValue<number>;
  tiltY?: MotionValue<number>;
  scroll?: MotionValue<number>;
  /** false holds the cassette turned away, waiting for the loader; it swings into its rest pose after */
  ready?: boolean;
  /** hover state for the site cursor: what a click would do */
  onHover?: (over: "tape" | "hub" | null) => void;
  /** the end of the story: out through the left hub, mirrored, with the tape fully wound */
  end?: boolean;
  /** true turns the cassette over to its other side */
  flipped?: boolean;
  /** a click on the shell / on the right hub */
  onTape?: () => void;
  onHub?: () => void;
  /** stage lights, 0..1: how brightly the scene is lit */
  power?: MotionValue<number>;
  /** written each frame: on-screen circle (px) of the right hub's spindle hole */
  portal?: { x: MotionValue<number>; y: MotionValue<number>; r: MotionValue<number> };
};

/* rest pose ("leaning back"): x = pitch (negative tips the top away), y = yaw, z = roll */
const REST = { x: -0.32, y: 0.28, z: 0.12, scale: 1.25 };

/* scroll choreography over the pinned hero, p = 0..1 */
const SCROLL = {
  face: [0.04, 0.42], /* cassette turns to face the camera */
  settle: [0.02, 0.25], /* mouse tilt + idle sway fade out */
  aim: [0.12, 0.6], /* camera lines up on the right hub */
  dolly: [0.12, 1], /* camera pushes in and through the spindle hole */
  warp: [0.75, 1], /* fov opens as it passes through */
} as const;

/* the angle between what the face reflects in the opening pose and in the closing one */
const STUDIO_TURN = -1.26;

const ORIGIN = new THREE.Vector3();
const DIM = new THREE.Color("#0d0a08");
const LIT = new THREE.Color("#c23a08");

const smooth = (edge: readonly [number, number], x: number) => THREE.MathUtils.smoothstep(x, edge[0], edge[1]);

/* state the cassette writes each frame and the camera rig reads after it.
   `snap` takes the next frame straight to where the scroll is; `unseen` marks a frame drawn
   only to keep the scene ready in graphics memory. */
type Shared = { p: number; hub: THREE.Vector3; holeR: number; soft: { value: number }; snap: boolean; unseen: boolean };

/* ---------------- the tape behind the window ----------------
   Drawn by the face's own shader: the view ray is carried on past the glass to where it meets
   the two packs, so they sit behind it and shift against the frame as the cassette turns.
   Measured off the photo: the window's opening, and packs whose radii keep the same amount of
   tape between them however far it is wound. */
const WINDOW = { c: toXY([0.499, 0.4387]), half: new THREE.Vector2(0.339, 0.1885), r: 0.022 };
const PACK = { core: 0.335, full: 0.655 };
const packRadius = (share: number) => Math.sqrt(PACK.core ** 2 + (PACK.full ** 2 - PACK.core ** 2) * share);

const TAPE_GLSL = /* glsl */ `
  uniform float uSoft; uniform vec4 uPack; uniform vec2 uTurn; uniform vec4 uHubs; uniform mat3 normalMatrix;
  varying vec3 vObj; varying vec3 vEye;
  float h1(float n){ return fract(sin(n * 127.1) * 43758.5453); }
  float n1(float x){ float i = floor(x); float f = fract(x); return mix(h1(i), h1(i + 1.), f * f * (3. - 2. * f)); }
  float windowMask(vec2 p){
    vec2 q = abs(p - vec2(${WINDOW.c.x.toFixed(4)}, ${WINDOW.c.y.toFixed(4)})) - vec2(${WINDOW.half.x.toFixed(4)}, ${WINDOW.half.y.toFixed(4)}) + ${WINDOW.r.toFixed(4)};
    float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - ${WINDOW.r.toFixed(4)};
    float w = fwidth(d);
    return 1. - smoothstep(-w, w, d);
  }
  /* one pack of tape, edge on: thousands of turns, so light runs off it in two soft fans, like a record */
  vec3 pack(vec2 d, float R, float turn, vec3 view, float px){
    float r = length(d);
    float a = atan(d.y, d.x) - turn;
    float wobble = .0016 * sin(a + 1.3) + .0009 * sin(a * 2. + .4);
    float k = r + wobble;
    float fine = (n1(k * 760.) - .5) * clamp(.0016 / px, 0., 1.);
    float mid = n1(k * 170. + 9.) - .5;
    float wide = n1(k * 34. + 3.) - .5;
    vec3 T = normalize(normalMatrix * vec3(-d.y, d.x, 0.) / max(r, 1e-4));
    vec3 N = normalize(normalMatrix * vec3(0., 0., 1.));
    vec3 H1 = normalize(normalize(vec3(-.55, .75, .62)) + view);
    vec3 H2 = normalize(normalize(vec3(.85, -.12, .5)) + view);
    float t1 = dot(T, H1); float t2 = dot(T, H2);
    float s1 = pow(max(0., 1. - t1 * t1), 26.); float s2 = pow(max(0., 1. - t2 * t2), 20.);
    float grain = 1. + fine * .9 + mid * .75 + wide * .5;
    vec3 c = vec3(.030, .022, .018) * grain;
    c += vec3(1., .80, .62) * s1 * .125 * (.55 + .9 * grain * .5 + mid * .9);
    c += vec3(1., .34, .10) * s2 * .10 * grain;
    c *= 1. + .16 * sin(a * 3. + 1.) * n1(k * 21.); /* slightly uneven winding: this is what you see turning */
    c *= .35 + .65 * smoothstep(${PACK.core.toFixed(3)}, ${(PACK.core + 0.03).toFixed(3)}, r);
    return c * mix(1., .45, smoothstep(R - .012, R, r) * .6);
  }
  vec3 behindGlass(vec2 p, vec3 view, float w){
    vec3 V = normalize(vEye - vObj);
    vec2 slide = -V.xy / max(V.z, .25) * .72; /* bent a little by the glass */
    vec2 top = p + slide * .05; vec2 low = p + slide * .135; vec2 back = p + slide * .26;
    /* the far side of the shell, in the dark, lit a little from the right */
    vec3 c = vec3(.008, .005, .004) + vec3(.026, .008, .003) * smoothstep(.3, -.25, length(back - vec2(.1, .02)) - .1);
    c *= .85 + .3 * n1(back.x * 60. + back.y * 23.);
    for (int i = 0; i < 2; i++) {
      vec2 o = i == 0 ? uHubs.xy : uHubs.zw;
      float R = i == 0 ? uPack.x : uPack.y; float turn = i == 0 ? uTurn.x : uTurn.y;
      vec2 dt = top - o; vec2 dl = low - o;
      float rt = length(dt); float rl = length(dl);
      float shadow = smoothstep(R + .07, R - .01, length(back - o - vec2(.018, -.02)));
      c *= 1. - .75 * shadow;
      float side = 1. - smoothstep(R - w, R + w, rl);
      c = mix(c, vec3(.05, .026, .016) * (.5 + .5 * n1(rl * 900.)), side);
      float face = 1. - smoothstep(R - w, R + w, rt);
      vec3 hubCol = vec3(.021, .018, .016) + vec3(.02) * smoothstep(.006, .0, abs(rt - ${(PACK.core - 0.02).toFixed(3)}));
      c = mix(c, rt < ${PACK.core.toFixed(3)} ? hubCol : pack(dt, R, turn, view, w), face);
    }
    /* the frame's own shadow falls inwards */
    vec2 e = vec2(${WINDOW.half.x.toFixed(4)}, ${WINDOW.half.y.toFixed(4)}) - abs(top - vec2(${WINDOW.c.x.toFixed(4)}, ${WINDOW.c.y.toFixed(4)}) + vec2(.0, .012));
    c *= .25 + .75 * smoothstep(-.012, .05, min(e.x, e.y));
    return c;
  }`;

function Cassette({ playing, motion, shared }: { playing: boolean; motion: CassetteMotion; shared: Shared }) {
  const group = useRef<THREE.Group>(null!);
  const hubRefs = useRef<THREE.Group[]>([]);
  const motor = useRef(0); /* 0 = stopped, 1 = full play speed; eased like a deck motor */
  const lamp = useRef<THREE.PointLight>(null!);
  /* hover / press / beat, all eased: over = pointer on the shell, hub = hub under the pointer */
  const feel = useRef({ over: false, hub: -1, lift: 0, press: 0, pressV: 0, beat: 0, arrive: 0, wind: [0, 0], ry: REST.y - 1.5, turn: 0, turnV: 0, way: 1 });
  const maxAniso = useThree((s) => s.gl.capabilities.getMaxAnisotropy());

  const [face, faceBump, back, backBump, wear] = useTexture([
    "/models/cassette/face.webp",
    "/models/cassette/bump.jpg",
    "/models/cassette/back.webp",
    "/models/cassette/back-bump.jpg",
    "/models/cassette/wear.webp",
  ]);
  const side = useSideTexture();

  const { geometries, materials, sprocketMats, tape, hubs } = useMemo(() => {
    for (const t of [face, back]) t.colorSpace = THREE.SRGBColorSpace;
    for (const t of [face, faceBump, back, backBump, wear]) t.anisotropy = maxAniso;
    const tape = {
      uPack: { value: new THREE.Vector4(packRadius(1), packRadius(0), 0, 0) },
      uTurn: { value: new THREE.Vector2() },
      uHubs: { value: new THREE.Vector4(LEFT.c.x, LEFT.c.y, RIGHT.c.x, RIGHT.c.y) },
    };

    const photo = (map: THREE.Texture, bump: THREE.Texture, glass: boolean) => {
      const m = new THREE.MeshPhysicalMaterial({
        map,
        emissiveMap: map,
        emissive: new THREE.Color("#ffffff"),
        emissiveIntensity: 0.4,
        bumpMap: bump,
        bumpScale: 1.1,
        roughness: 0.42,
        clearcoat: 1,
        clearcoatRoughness: 1, /* times the wear map */
        clearcoatRoughnessMap: wear,
        envMapIntensity: 0.8,
      });
      /* focus pull: the photo is read from a smaller, softer copy of itself as the camera closes in */
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uSoft = shared.soft;
        const read = "vec4 texel = texture2D( map, vMapUv, uSoft );";
        if (!glass) {
          sh.fragmentShader = sh.fragmentShader
            .replace("#include <common>", "#include <common>\nuniform float uSoft;")
            .replace("#include <map_fragment>", `${read} diffuseColor *= texel;`)
            .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance *= texel.rgb;"); /* the same photo: one read does for both */
          return;
        }
        Object.assign(sh.uniforms, tape);
        sh.vertexShader = sh.vertexShader
          .replace("#include <common>", "#include <common>\nvarying vec3 vObj; varying vec3 vEye;")
          .replace("#include <begin_vertex>", "#include <begin_vertex>\nvObj = position; vEye = ( inverse( modelMatrix ) * vec4( cameraPosition, 1. ) ).xyz;");
        sh.fragmentShader = sh.fragmentShader
          .replace("#include <common>", `#include <common>\n${TAPE_GLSL}`)
          .replace("#include <map_fragment>", `${read} float inWindow = windowMask(vObj.xy); diffuseColor *= texel; diffuseColor.rgb *= 1. - inWindow;`)
          .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 1., inWindow);")
          .replace(
            "#include <emissivemap_fragment>",
            `totalEmissiveRadiance *= texel.rgb;
            float pxSize = max(fwidth(vObj.x), fwidth(vObj.y));
            if (inWindow > 0.) totalEmissiveRadiance = mix(totalEmissiveRadiance, behindGlass(vObj.xy, normalize(vViewPosition), pxSize), inWindow);`,
          );
      };
      return m;
    };
    /* no alpha cut-out: the extruded geometry already follows the silhouette and
       holes, and its edges stay smooth at any zoom (alphaTest stair-steps when magnified) */
    const frontMat = photo(face, faceBump, true);
    const backMat = photo(back, backBump, false);
    const sprocketMat = new THREE.MeshPhysicalMaterial({
      color: "#e0d6c8",
      vertexColors: true,
      roughness: 0.34,
      clearcoat: 0.6,
      clearcoatRoughness: 0.14,
      envMapIntensity: 0.85,
      emissive: DIM.clone(),
    });
    const sideMat = new THREE.MeshPhysicalMaterial({
      map: side.color,
      roughness: 1,
      roughnessMap: side.props,
      clearcoat: 1,
      clearcoatMap: side.props,
      clearcoatRoughness: 0.08,
      emissive: new THREE.Color("#ff5a1f"),
      emissiveIntensity: 0.03,
      envMapIntensity: 1.1,
    });

    return {
      geometries: [shellHalf(wide(shape.frontHoles), true), shellHalf(wide(shape.backHoles), false)],
      materials: [frontMat, sideMat, backMat],
      sprocketMats: HUBS.map(() => sprocketMat.clone()), /* one each, so a hub can light up on its own */
      tape,
      hubs: HUBS.map(({ c, r }) => ({ c, flange: flangeGeometry(r), tube: sprocketGeometry(r, SPROCKET.ringIn + 0.03, DEPTH + 0.03) })),
    };
  }, [face, faceBump, back, backBump, wear, side, maxAniso, shared]);

  /* in through the right-hand hub, back out through the left */
  const end = !!motion.end;
  const targetHub = HUBS.indexOf(end ? LEFT : RIGHT);
  const mirror = useRef<THREE.Group>(null!);
  const reflection = useMemo(() => floorReflection(face, back), [face, back]);

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    const g = group.current;
    const tx = motion.tiltX?.get() ?? 0;
    const ty = motion.tiltY?.get() ?? 0;
    const at = motion.scroll?.get() ?? 0;
    if (shared.snap) {
      shared.p = at;
      if (motion.ready) feel.current.arrive = 1;
    }
    const p = shared.unseen ? 0.6 : (shared.p = THREE.MathUtils.damp(shared.p, at, 6, delta));

    shared.soft.value = 3.2 * smooth([0.72, 0.9], p);
    const facing = smooth(SCROLL.face, p);
    const live = 1 - smooth(SCROLL.settle, p);
    /* arrival: swings round from a deep turn once the loader clears */
    const f = feel.current;
    f.arrive = THREE.MathUtils.damp(f.arrive, motion.ready === false ? 0 : 1, 1.9, delta);
    const away = 1 - f.arrive;
    f.lift = THREE.MathUtils.damp(f.lift, f.over ? 1 : 0, 6, delta);
    f.beat = THREE.MathUtils.damp(f.beat, deck.level(), 14, delta);
    f.pressV += (-190 * f.press - 15 * f.pressV) * Math.min(delta, 0.033);
    f.press += f.pressV * Math.min(delta, 0.033);
    const reach = 1 + f.lift * 0.35; /* it leans further towards the pointer while touched */
    const lean = end ? -1 : 1; /* the last pose is the first one in a mirror */
    const targetY = THREE.MathUtils.lerp(REST.y * lean, 0, facing) + (tx * 0.42 * reach + Math.sin(t * 0.21) * 0.05 - away * 1.5 * lean) * live;
    const targetX = THREE.MathUtils.lerp(REST.x, 0, facing) + (ty * 0.3 * reach + Math.sin(t * 0.27) * 0.025 + away * 0.35 + f.press * 0.5) * live;
    /* turned over: half a turn about its own middle, lifted clear of the floor on the way */
    f.turnV += (26 * ((motion.flipped ? 1 : 0) - f.turn) - 9 * f.turnV) * Math.min(delta, 0.033);
    f.turn += f.turnV * Math.min(delta, 0.033);
    const over = f.turn * live;
    /* the studio turns with the closing pose, so the plastic catches it as it does in the opening one */
    state.scene.environmentRotation.y = end ? STUDIO_TURN * (1 - facing) : 0;
    f.ry = shared.snap ? targetY : THREE.MathUtils.damp(f.ry, targetY, 4, delta);
    g.rotation.y = f.ry + over * Math.PI;
    g.rotation.x = shared.snap ? targetX : THREE.MathUtils.damp(g.rotation.x, targetX, 4, delta);
    g.rotation.z = THREE.MathUtils.lerp(REST.z * lean, 0, facing) * (1 - 2 * over) + Math.sin(t * 0.33) * 0.015 * live;
    const arc = Math.sin(Math.PI * THREE.MathUtils.clamp(over, 0, 1));
    g.position.y = Math.sin(t * 0.6) * 0.05 * live + arc * 0.16;
    g.position.z = (f.lift * 0.16 + f.press - away * 1.4) * live - arc * 0.5;
    if (!shared.unseen) shared.snap = false;
    g.scale.setScalar(REST.scale * (1 + f.beat * 0.022 * live)); /* breathes with the kick */

    /* a warm lamp under the pointer: its highlight slides across the clear plastic */
    const view = state.viewport.getCurrentViewport(state.camera, ORIGIN);
    lamp.current.position.set(tx * view.width, -ty * view.height, 1.9);
    lamp.current.intensity = 5 * f.lift * live;

    /* the tape winds from left to right over the whole story: full on the left at the start, full on
       the right at the end. Both spools turn counter-clockwise from the front, and, as on a deck, the
       fuller one is slower. Scrolling turns them too, backwards when the page is wound back */
    const wound = end ? 1 - 0.09 * p : 0.09 * p;
    const radii = [packRadius(1 - wound), packRadius(wound)];
    tape.uPack.value.set(radii[0], radii[1], 0, 0);
    motor.current = THREE.MathUtils.damp(motor.current, playing ? 1 : 0, 2.2, delta);
    const pull = velocity.get();
    if (Math.abs(pull) > 0.5) f.way = THREE.MathUtils.damp(f.way, Math.sign(pull), 7, delta);
    const scrollSpin = smooth([0.02, 0.2], p) * (0.35 + p * 0.9) * f.way;
    hubs.forEach(({ c }, i) => {
      const m = hubRefs.current[i];
      f.wind[i] = THREE.MathUtils.damp(f.wind[i], f.hub === i ? 1 : 0, f.hub === i ? 5 : 1.6, delta); /* touched hubs wind up, then coast */
      const radius = radii[c.x < 0 ? 0 : 1];
      if (m) {
        m.rotation.z += delta * ((motor.current + scrollSpin) * (1 / radius) + f.wind[i] * (c.x < 0 ? -6.5 : 6.5));
        tape.uTurn.value.setComponent(c.x < 0 ? 0 : 1, m.rotation.z % (Math.PI * 2));
      }
      sprocketMats[i].emissive.copy(DIM).lerp(LIT, f.wind[i] * live);
    });

    hubRefs.current[targetHub]?.getWorldPosition(shared.hub);
    shared.holeR = (HUBS[targetHub]?.r ?? 0) * REST.scale;

    /* what the polished floor gives back */
    g.updateMatrixWorld();
    mirror.current.matrix.copy(g.matrixWorld).premultiply(FLIP_DOWN);
    mirror.current.matrixWorldNeedsUpdate = true;
    const shine = (1 - smooth([0.03, 0.3], p)) * f.arrive;
    mirror.current.visible = shine > 0.01;
    reflection.amount.value = shine;
  }, -1); /* before the camera rig (priority 0), which reads shared.hub */

  /* invisible planes catch the pointer (cheaper and steadier than the detailed shell) */
  const hover = (over: boolean, hub: number) => {
    const f = feel.current;
    f.over = over;
    f.hub = hub;
    motion.onHover?.(!over ? null : hub === targetHub ? "hub" : "tape");
  };
  const press = (go?: () => void) => (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    feel.current.pressV = -2.2;
    go?.();
  };

  return (
    <>
    <pointLight ref={lamp} color="#ffe2c2" distance={5} decay={2} intensity={0} />
    <group ref={group} rotation={[REST.x, REST.y - 1.5, REST.z]} scale={REST.scale}>
      <mesh position={[0, 0, DEPTH / 2 + 0.03]} onPointerMove={(e) => (e.stopPropagation(), hover(true, -1))} onPointerOut={() => hover(false, -1)} onClick={press(motion.onTape)}>
        <planeGeometry args={[W * 0.97, H * 0.97]} />
        <meshBasicMaterial visible={false} side={THREE.DoubleSide} />
      </mesh>
      {HUBS.map(({ c, r }, i) => (
        <mesh key={i} position={[c.x, c.y, DEPTH / 2 + 0.06]} onPointerMove={(e) => (e.stopPropagation(), hover(true, i))} onPointerOut={() => hover(false, -1)} onClick={press(i === targetHub ? motion.onHub : motion.onTape)}>
          <circleGeometry args={[r * 1.7, 32]} />
          <meshBasicMaterial visible={false} />
        </mesh>
      ))}
      {/* centre the depth on the pivot so it turns about its own middle */}
      <group position={[0, 0, DEPTH / 2]}>
        {geometries.map((geo, i) => (
          <mesh key={i} geometry={geo} material={materials} />
        ))}
        {hubs.map(({ c, flange, tube }, i) => (
          <group
            key={i}
            ref={(g) => {
              if (g) hubRefs.current[i] = g;
            }}
            position={[c.x, c.y, 0.0008]}
          >
            <mesh geometry={flange} material={sprocketMats[i]} />
            <mesh geometry={tube} material={sprocketMats[i]} />
          </group>
        ))}
      </group>
    </group>
    <group ref={mirror} matrixAutoUpdate={false}>
      {geometries.map((geo, i) => (
        <mesh key={i} position={[0, 0, DEPTH / 2]} geometry={geo} material={reflection.materials} renderOrder={-2} />
      ))}
    </group>
    </>
  );
}

/* ---------------------------------------------------------------------- */
const FOV = 26;
const FORWARD = new THREE.Vector3(0, 0, -1);

/* Frames the cassette at the size the old 1.5:1 canvas box gave it (a box
   min(1500px, 125vh, 150vw) wide, camera 7.2 away), now on a full-screen
   canvas so the camera can fly through the right hub without being cropped. */
function CameraRig({ shared, portal }: { shared: Shared; portal?: CassetteMotion["portal"] }) {
  const size = useThree((s) => s.size);
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const v = useMemo(
    () => ({
      start: new THREE.Vector3(),
      restDir: new THREE.Vector3(),
      dir: new THREE.Vector3(),
      look: new THREE.Vector3(),
      c: new THREE.Vector3(),
      rim: new THREE.Vector3(),
      axis: new THREE.Vector3(),
      cam: new THREE.Vector3(),
    }),
    [],
  );

  /* on-screen circle of the spindle hole: projected centre, and the larger of
     its horizontal / vertical projected radii (the hole is an ellipse when tilted) */
  const writePortal = () => {
    if (!portal || shared.unseen) return;
    camera.updateMatrixWorld();
    const hub = shared.hub;
    v.cam.copy(hub).applyMatrix4(camera.matrixWorldInverse);
    if (v.cam.z > -camera.near * 2) {
      /* camera is through the hole: fully open */
      portal.x.set(size.width / 2);
      portal.y.set(size.height / 2);
      portal.r.set(1e5);
      return;
    }
    v.c.copy(hub).project(camera);
    let r = 0;
    for (const ax of [0, 1]) {
      v.axis.set(ax === 0 ? 1 : 0, ax === 1 ? 1 : 0, 0).applyQuaternion(camera.quaternion);
      v.rim.copy(hub).addScaledVector(v.axis, shared.holeR).project(camera);
      r = Math.max(r, Math.hypot(((v.rim.x - v.c.x) * size.width) / 2, ((v.rim.y - v.c.y) * size.height) / 2));
    }
    portal.x.set(((v.c.x + 1) / 2) * size.width);
    portal.y.set(((1 - v.c.y) / 2) * size.height);
    portal.r.set(r * 1.03);
  };

  useFrame(() => {
    const p = shared.unseen ? 0.6 : shared.p;
    const tall = size.width < 1100 && size.height > size.width * 1.1;
    const box = Math.min(1500, 1.25 * size.height, (tall ? 1.27 : 1.5) * size.width);
    const d0 = (7.2 * 1.5 * size.height) / box;
    const k = d0 / 7.2;
    v.start.set(0, 0.55 * k, d0);
    v.restDir.set(0, (tall ? -0.24 : -0.05) * k, 0).sub(v.start).normalize();

    const aim = smooth(SCROLL.aim, p);
    const dolly = Math.pow(smooth(SCROLL.dolly, p), 1.6); /* accelerates into the hole */
    const hub = shared.hub;
    camera.position.set(
      THREE.MathUtils.lerp(v.start.x, hub.x, aim),
      THREE.MathUtils.lerp(v.start.y, hub.y, aim),
      THREE.MathUtils.lerp(v.start.z, hub.z - 0.9, dolly), /* ends just behind the cassette */
    );
    v.dir.copy(v.restDir).lerp(FORWARD, aim).normalize();
    camera.lookAt(v.look.copy(camera.position).add(v.dir));

    const fov = FOV + 12 * smooth(SCROLL.warp, p);
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    writePortal();
  });
  return null;
}

/* Light coming through the hole during the flight: a warm rim on it, streaks rushing outwards, a soft
   flash as the camera passes. One full-screen pass inside the scene, added on top of everything. */
const FLARE_VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;
const FLARE_FRAG = `
  uniform vec2 uSize; uniform vec3 uHole; uniform vec3 uAmt; varying vec2 vUv;
  void main(){
    vec2 d = vec2(vUv.x * uSize.x, (1. - vUv.y) * uSize.y) - uHole.xy;
    float l = length(d);
    vec3 c = vec3(0.);
    float e = l - uHole.z;
    float line = smoothstep(2.2, .4, abs(e));
    float halo = exp(-abs(e) / (e > 0. ? 13. : 9.));
    c += (vec3(1., .67, .43) * .85 * line + vec3(1., .42, .09) * .5 * halo) * uAmt.x;
    float a = degrees(atan(d.y, d.x)) / 9.;
    float ray = smoothstep(.42, .5, fract(a)) * smoothstep(.58, .5, fract(a));
    float R = min(uHole.z, 4000.);
    float reach = smoothstep(R * 1.08, R * 1.7, l) * smoothstep(R * 3.2, R * 1.7, l);
    c += vec3(1., .63, .35) * .55 * ray * reach * uAmt.y;
    float far = length(uSize);
    float g = l / far;
    c += mix(vec3(1., .89, .77) * .9, vec3(1., .42, .09) * .45, smoothstep(0., .28, g)) * smoothstep(.62, .28, g) * uAmt.z;
    gl_FragColor = vec4(c, 0.);
  }`;

function Flare({ shared, portal }: { shared: Shared; portal: NonNullable<CassetteMotion["portal"]> }) {
  const mesh = useRef<THREE.Mesh>(null!);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: FLARE_VERT,
        fragmentShader: FLARE_FRAG,
        uniforms: { uSize: { value: new THREE.Vector2() }, uHole: { value: new THREE.Vector3() }, uAmt: { value: new THREE.Vector3() } },
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
      }),
    [],
  );
  const warm = useRef(3); /* a few invisible frames at the start build the shader before it is needed */
  useFrame(({ size }) => {
    const p = shared.p;
    const { uSize, uHole, uAmt } = mat.uniforms;
    uAmt.value.set(
      smooth([0.5, 0.62], p) * (1 - smooth([0.9, 0.97], p)),
      0.75 * smooth([0.72, 0.86], p) * (1 - smooth([0.88, 1], p)),
      0.42 * smooth([0.86, 0.93], p) * (1 - smooth([0.93, 1], p)),
    );
    uSize.value.set(size.width, size.height);
    uHole.value.set(portal.x.get(), portal.y.get(), portal.r.get());
    mesh.current.visible = p > 0.5 || warm.current-- > 0;
  });
  return (
    <mesh ref={mesh} material={mat} renderOrder={99} frustumCulled={false}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  );
}

/* The wall behind the cassette, with the hole in it. During the flight the shelf waits, whole, behind
   this canvas; the wall (the same colours as the stage) hides all of it except what shows through the hub. */
const WALL_FRAG = `
  uniform vec2 uSize; uniform vec3 uHole; uniform float uOn; varying vec2 vUv;
  void main(){
    vec2 px = vec2(vUv.x, 1. - vUv.y) * uSize;
    float g = length((px / uSize - .5) / vec2(.8, .65));
    vec3 c = g < .55 ? mix(vec3(.0706, .0471, .0353), vec3(.0275, .0196, .0196), g / .55) : mix(vec3(.0275, .0196, .0196), vec3(.0157), min(1., (g - .55) / .45));
    float row = mod(px.y, 3.);
    c = row < 1. ? c * .6 : row < 2. ? mix(c, vec3(1., .933, .863), .03) : c;
    c = mix(c, vec3(1., .196, .157), .035 * max(0., 1. - vUv.x / .1));
    c = mix(c, vec3(.157, .824, 1.), .035 * max(0., 1. - (1. - vUv.x) / .1));
    float a = uOn * smoothstep(-.8, .8, length(px - uHole.xy) - uHole.z);
    gl_FragColor = vec4(c * a, a);
  }`;

function Wall({ shared, portal, scroll }: { shared: Shared; portal: NonNullable<CassetteMotion["portal"]>; scroll?: MotionValue<number> }) {
  const mesh = useRef<THREE.Mesh>(null!);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: FLARE_VERT,
        fragmentShader: WALL_FRAG,
        uniforms: { uSize: { value: new THREE.Vector2() }, uHole: { value: new THREE.Vector3() }, uOn: { value: 0 } },
        blending: THREE.NoBlending, /* first thing on an empty canvas, so it is written as it is. Not `transparent`: those are always drawn last, over the cassette */
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      }),
    [],
  );
  const warm = useRef(3);
  useFrame(({ size }) => {
    const p = Math.max(shared.p, scroll?.get() ?? 0); /* up before the shelf shows, however fast the scroll */
    mat.uniforms.uOn.value = smooth([0.2, 0.36], p);
    mat.uniforms.uSize.value.set(size.width, size.height);
    mat.uniforms.uHole.value.set(portal.x.get(), portal.y.get(), portal.r.get());
    mesh.current.visible = p > 0.2 || warm.current-- > 0;
  });
  /* drawn with the solid things, before the cassette, so the cassette covers it */
  return (
    <mesh ref={mesh} material={mat} renderOrder={-10} frustumCulled={false}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  );
}

/* the cassette's shadow on the floor: a soft pool that narrows as the tape turns away */
function FloorShadow() {
  const map = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d")!;
    const f = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [o, a] of [[0, 1], [0.35, 0.72], [0.65, 0.28], [1, 0]]) f.addColorStop(o, `rgba(0,0,0,${a})`);
    g.fillStyle = f;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }, []);
  return (
    <mesh position={[0, FLOOR - 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={-1}>
      <planeGeometry args={[6.2, 2.6]} />
      <meshBasicMaterial map={map} transparent opacity={0.55} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

/* a lamp behind a diffuser: brightest in the middle, gone by the edges */
const SOFTBOX = (() => {
  const n = 128;
  const px = new Uint8Array(n * n * 4);
  const edge = (x: number) => THREE.MathUtils.smoothstep(Math.min(x, 1 - x) * 2, 0, 0.62);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const v = 255 * edge((x + 0.5) / n) * edge((y + 0.5) / n);
      px.set([v, v, v, 255], (y * n + x) * 4);
    }
  const t = new THREE.DataTexture(px, n, n);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
})();

/* A lamp behind a surface, or switched off, adds nothing to it, but three works its light out all the same.
   Skipping those gives the same picture for a good part of the cost: two lamps stand behind the cassette. */
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace(
  /RE_Direct\( directLight,/g,
  "if ( directLight.visible && max( dot( geometryNormal, directLight.direction ), dot( geometryClearcoatNormal, directLight.direction ) ) > 0.0 ) RE_Direct( directLight,",
);

/* keeps the frame rate up and the stage lights in step */
const FULL_DPR = Math.min(window.devicePixelRatio || 1, 1.75);

function Stage({ power, onDpr }: { power?: MotionValue<number>; onDpr: (dpr: number) => void }) {
  const gl = useThree((s) => s.gl);
  const governor = useMemo(() => new Governor([1, 0.88, 0.78], (k) => onDpr(FULL_DPR * k)), [onDpr]);
  useEffect(() => {
    if (!power) return;
    gl.debug.checkShaderErrors = import.meta.env.DEV; /* reading the log back stalls the page */
    const light = (v: number) => (gl.toneMappingExposure = v);
    light(power.get());
    return power.on("change", light);
  }, [gl, power]);
  useFrame(() => governor.tick(performance.now()), -2);
  return null;
}

/* Left undrawn for a while, big textures are moved out of graphics memory and the first frames back
   would stall. So while the page rests next door, the hidden scene draws a frame now and then. */
function KeepReady({ shared }: { shared: Shared }) {
  const advance = useThree((s) => s.advance);
  useEffect(() => {
    let t = 0;
    const id = window.setInterval(() => {
      if (velocity.get() || document.hidden) return;
      shared.unseen = true;
      advance((t += 0.016));
      shared.unseen = false;
    }, 350);
    return () => window.clearInterval(id);
  }, [advance, shared]);
  return null;
}

export default function CassetteScene({
  playing,
  active = true,
  nextUp = false,
  interactive = false,
  motion = {},
}: {
  playing: boolean;
  /** false stops the render loop (e.g. once the camera has flown through) */
  active?: boolean;
  /** true while unseen but one scroll away: an unseen frame now and then keeps it in graphics memory */
  nextUp?: boolean;
  /** true lets the cassette take the mouse */
  interactive?: boolean;
  motion?: CassetteMotion;
}) {
  const [dpr, setDpr] = useState(FULL_DPR);
  const shared = useMemo<Shared>(() => ({ p: 0, hub: new THREE.Vector3(), holeR: 0, soft: { value: 0 }, snap: false, unseen: false }), []);
  const end = !!motion.end;
  useLayoutEffect(() => {
    shared.snap = true; /* moved to the other end of the story: start from where the scroll is */
  }, [end, shared]);
  return (
    <div className="absolute inset-0 pointer-events-none">
      <Canvas
        frameloop={active ? "always" : "never"}
        dpr={dpr}
        /* layout size, not size on screen: this stage is scaled back when About slides over it,
           and measuring that would rebuild the whole drawing buffer on every step of the scroll */
        resize={{ scroll: false, offsetSize: true }}
        gl={{ antialias: true, alpha: true, toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 1 }}
        style={{ width: "100%", height: "100%", pointerEvents: interactive ? "auto" : "none" }}
      >
        <PerspectiveCamera makeDefault fov={FOV} near={0.05} far={100} />

        <ambientLight intensity={0.2} />
        <directionalLight position={[end ? 3 : -3, 4, 5]} intensity={1.3} color="#fff3e6" />
        <pointLight position={[-3, 1.2, -1.6]} intensity={8} color="#ff5a1a" distance={9} decay={2} />
        <pointLight position={[3.2, -0.4, -1.4]} intensity={6} color="#ff6a1f" distance={9} decay={2} />

        {/* softboxes with a soft fall-off, as in a studio: hard-edged ones are what make plastic look drawn */}
        {/* 256 on purpose: at 512 the plastic looks the same, but small graphics chips stall for 70 ms several times a flight */}
        <Environment resolution={256} frames={1}>
          <Lightformer map={SOFTBOX} intensity={3.4} color="#fff1e2" position={[0, 4, 3]} scale={[11, 3.2, 1]} target={[0, 0, 0]} />
          <Lightformer map={SOFTBOX} intensity={4.6} color="#fff6ec" position={[-3.5, 1.2, 4]} scale={[1.1, 6, 1]} target={[0, 0, 0]} />
          {/* the strip that leaves a line of gloss down the face, in both resting poses */}
          <Lightformer map={SOFTBOX} intensity={4.2} color="#ffe8d2" position={[3.9, 2.5, 3.3]} scale={[0.6, 5, 1]} target={[0, 0, 0]} />
          <Lightformer map={SOFTBOX} intensity={4.2} color="#ffe8d2" position={[-3.9, 2.5, 3.3]} scale={[0.6, 5, 1]} target={[0, 0, 0]} />
          <Lightformer map={SOFTBOX} intensity={8} color="#ff5a1a" position={[-5, 0.5, -2]} scale={[1.8, 8, 1]} target={[0, 0, 0]} />
          <Lightformer map={SOFTBOX} intensity={6.5} color="#ff6c22" position={[5, 0, -1.5]} scale={[1.8, 8, 1]} target={[0, 0, 0]} />
          <Lightformer map={SOFTBOX} intensity={2.4} color="#ff4b12" position={[0, -4, 2]} scale={[9, 1.8, 1]} target={[0, 0, 0]} />
        </Environment>

        <Suspense fallback={null}>
          <Cassette playing={playing} motion={motion} shared={shared} />
        </Suspense>
        <CameraRig shared={shared} portal={motion.portal} />

        <FloorShadow />
        {motion.portal && <Wall shared={shared} portal={motion.portal} scroll={motion.scroll} />}
        {motion.portal && <Flare shared={shared} portal={motion.portal} />}
        <Stage power={motion.power} onDpr={setDpr} />
        {nextUp && !active && <KeepReady shared={shared} />}
      </Canvas>
    </div>
  );
}
