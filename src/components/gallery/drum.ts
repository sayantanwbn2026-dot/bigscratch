import * as THREE from "three";
import { Governor } from "../../system/quality";

/* The zoetrope: pictures line the inside of a spinning steel drum. The side nearest the viewer
   is left open, so nothing crosses in front of the pictures, and the camera holds still.

   The pictures are packed side by side into one long strip on the GPU. While the drum is at
   speed the strip is read from pre-smeared copies of itself, softer the further round a picture
   is, so the blur is smooth and costs the same at any speed. The picture at the back is held
   still and sharp, the way a zoetrope's slots freeze it. */

const R = 6.2;
const HI = 4.7;
const AROUND = 12; /* pictures round the drum at once */
const PIC = { w: 0.9, h: 0.93 }; /* picture size within its cell */
const CELL_W = (2 * Math.PI * R) / AROUND;
const TOP = HI / 2;
const SMEAR = [0.16, 0.42, 0.95, 1.9]; /* blur widths of the smeared copies, in cells */
const FOV = 35;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const HOME_LOOK = new THREE.Vector3(0, -0.64, -R);

const QUAD_VERT = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;
/* one picture into its cell; colours stay sRGB-encoded in the strip */
const PLACE = /* glsl */ `
  uniform sampler2D src; uniform float aspect; varying vec2 vUv;
  void main(){
    vec2 size = vec2(${PIC.w.toFixed(3)}, ${PIC.h.toFixed(3)});
    vec2 q = (vUv - .5) / size;
    float want = ${((CELL_W * PIC.w) / (HI * PIC.h)).toFixed(4)};
    vec2 fit = aspect > want ? vec2(want / aspect, 1.) : vec2(1., aspect / want);
    vec4 c = texture2D(src, q * fit + .5);
    bool inside = abs(q.x) < .5 && abs(q.y) < .5;
    gl_FragColor = inside ? vec4(c.rgb, 1.) : vec4(.043, .027, .024, 1.);
  }`;
/* sideways smear, in linear light so highlights streak like film */
const BLUR = /* glsl */ `
  uniform sampler2D src; uniform float width; varying vec2 vUv;
  void main(){
    vec3 sum = vec3(0.);
    for (int i = 0; i < 28; i++) {
      vec3 c = texture2D(src, vec2(vUv.x + ((float(i) + .5) / 28. - .5) * width, vUv.y)).rgb;
      sum += pow(c, vec3(2.2));
    }
    gl_FragColor = vec4(pow(sum / 28., vec3(1. / 2.2)), 1.);
  }`;

export type DrumState = {
  rot: number; /* picture index at the back, fractional while turning */
  speed: number; /* 0..1, how smeared */
  held: [number, number, number]; /* frozen picture: from, to, mix */
  open: number; /* 0..1, camera pushed in on the picture at the back */
  hover: number | null; /* picture position being touched, in cells from the back */
  hoverAmt: number;
  beat: number;
};

export class Drum {
  readonly canvas: HTMLCanvasElement;
  private gl: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(FOV, 2, 0.1, 100);
  private strip: THREE.WebGLRenderTarget;
  private smears: THREE.WebGLRenderTarget[];
  private lamp: THREE.SpotLight;
  private core: THREE.PointLight;
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private quadCam = new THREE.OrthographicCamera();
  private uniforms: Record<string, THREE.IUniform>;
  private dead = false;
  private readonly n: number;

  constructor(host: HTMLElement, count: number) {
    this.n = count;
    const gl = (this.gl = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" }));
    this.canvas = gl.domElement;
    host.appendChild(this.canvas);
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = 1.2;
    gl.debug.checkShaderErrors = import.meta.env.DEV; /* reading the log back stalls the page */

    /* strip: as sharp as the device can hold, but no more than the pictures have */
    const phone = Math.min(screen.width, screen.height) < 600;
    const width = Math.min(gl.capabilities.maxTextureSize, phone ? 6144 : devicePixelRatio > 1.25 ? 12288 : 8192, count * 1024);
    const height = Math.round((width / count) * (HI / CELL_W));
    const target = (w: number, h: number, mips: boolean) => {
      const t = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, generateMipmaps: mips, minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter });
      t.texture.wrapS = THREE.RepeatWrapping;
      if (mips) t.texture.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
      return t;
    };
    this.strip = target(width, height, true);
    this.smears = SMEAR.map((_, i) => target(Math.max(1024, width >> (i + 1)), 512, false));

    this.uniforms = {
      uStrip: { value: this.strip.texture },
      uS0: { value: this.smears[0].texture },
      uS1: { value: this.smears[1].texture },
      uS2: { value: this.smears[2].texture },
      uS3: { value: this.smears[3].texture },
      uRot: { value: 0 },
      uSpeed: { value: 0 },
      uHeld: { value: new THREE.Vector3() },
      uHover: { value: new THREE.Vector2(99, 0) },
      uDim: { value: 0 },
    };
    this.lamp = new THREE.SpotLight(0xffe0bc, 620, 40, 0.42, 0.85, 1.7);
    this.core = new THREE.PointLight(0xff7a32, 12, 14, 1.6);
    this.build();
  }

  /* ---------------- the object ---------------- */
  private pictures(side: THREE.Side) {
    const m = new THREE.MeshStandardMaterial({ side, roughness: 0.5, emissive: 0xffffff, emissiveIntensity: 0.22 });
    m.defines = { ...m.defines, USE_UV: "" };
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uniforms);
      s.fragmentShader = s.fragmentShader
        .replace(
          "#include <common>",
          /* glsl */ `#include <common>
          uniform sampler2D uStrip, uS0, uS1, uS2, uS3;
          uniform float uRot, uSpeed, uDim; uniform vec3 uHeld; uniform vec2 uHover;
          vec3 toLin(vec3 c){ return mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(.04045, c)); }
          vec3 sharp(float cell, float v){ return toLin(texture2D(uStrip, vec2(cell / ${this.n.toFixed(1)}, v)).rgb); }
          /* only the two copies either side of this much blur are read; none at all while the drum is still */
          vec3 smeared(float cell, float v, float blur){
            vec2 p = vec2(cell / ${this.n.toFixed(1)}, v);
            vec3 a; vec3 b; float k;
            if (blur < ${SMEAR[0]}) { a = textureLod(uStrip, p, .8).rgb; b = textureLod(uS0, p, 0.).rgb; k = blur / ${SMEAR[0]}; }
            else if (blur < ${SMEAR[1]}) { a = textureLod(uS0, p, 0.).rgb; b = textureLod(uS1, p, 0.).rgb; k = (blur - ${SMEAR[0]}) / ${(SMEAR[1] - SMEAR[0]).toFixed(3)}; }
            else if (blur < ${SMEAR[2]}) { a = textureLod(uS1, p, 0.).rgb; b = textureLod(uS2, p, 0.).rgb; k = (blur - ${SMEAR[1]}) / ${(SMEAR[2] - SMEAR[1]).toFixed(3)}; }
            else { a = textureLod(uS2, p, 0.).rgb; b = textureLod(uS3, p, 0.).rgb; k = min(1., (blur - ${SMEAR[2]}) / ${(SMEAR[3] - SMEAR[2]).toFixed(3)}); }
            return toLin(mix(a, b, k));
          }
          vec3 pictureColor;`,
        )
        .replace(
          "#include <map_fragment>",
          /* glsl */ `{
            float x = (.5 - vUv.x) * ${AROUND.toFixed(1)}; /* cells from the back of the drum */
            float d = abs(x);
            if (uSpeed < .001) pictureColor = sharp(x + uRot + .5, vUv.y);
            else {
              pictureColor = smeared(x + uRot + .5, vUv.y, uSpeed * (.16 + d * .2));
              vec3 frozen = sharp(x + uHeld.y + .5, vUv.y);
              if (uHeld.z < 1.) frozen = mix(sharp(x + uHeld.x + .5, vUv.y), frozen, uHeld.z);
              pictureColor = mix(pictureColor, frozen, smoothstep(.15, .6, uSpeed) * (1. - smoothstep(.485, .515, d)));
            }
            float touched = 1. - smoothstep(.47, .5, abs(x - uHover.x));
            pictureColor *= 1. + touched * uHover.y * .55;
            pictureColor *= 1. - uDim * .955 * smoothstep(.46, .5, d);
            diffuseColor.rgb *= pictureColor;
          }`,
        )
        .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance *= pictureColor;");
    };
    return m;
  }

  private build() {
    const { scene } = this;
    const drum = new THREE.Group();
    scene.add(drum);
    const wall = new THREE.CylinderGeometry(R, R, HI, 240, 1, true);
    drum.add(new THREE.Mesh(wall, this.pictures(THREE.BackSide)));
    /* the polished floor mirrors the pictures */
    const mirror = new THREE.Mesh(wall, this.pictures(THREE.FrontSide));
    mirror.scale.y = -1;
    mirror.position.y = -HI;
    drum.add(mirror);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(R, 120), new THREE.MeshStandardMaterial({ color: 0x1a100c, metalness: 0.75, roughness: 0.6, transparent: true, opacity: 0.8 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -TOP;
    drum.add(floor);

    const steel = new THREE.MeshStandardMaterial({ color: 0x8a7364, metalness: 0.7, roughness: 0.4, side: THREE.DoubleSide });
    const band = (y0: number, y1: number, a0: number, a1: number, rad = R + 0.1) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, y1 - y0, Math.max(3, Math.round((a1 - a0) * 38)), 1, true, a0, a1 - a0), steel);
      m.position.y = (y0 + y1) / 2;
      return m;
    };
    /* rims stop short of the near side, at a point outside the picture frame */
    const OPEN = 0.9; /* radians left open either side of the camera */
    drum.add(band(-TOP - 0.25, -TOP + 0.3, OPEN, Math.PI * 2 - OPEN, R + 0.12));
    for (const rad of [R + 0.02, R + 0.14])
      for (const y of [TOP + 0.02, -TOP - 0.25]) {
        const e = new THREE.Mesh(new THREE.TorusGeometry(rad, 0.055, 12, 220, Math.PI * 2 - OPEN * 2), steel);
        e.geometry.rotateZ(Math.PI / 2 + OPEN);
        e.rotation.x = Math.PI / 2;
        e.position.y = y;
        drum.add(e);
      }
    scene.add(new THREE.AmbientLight(0xffb48a, 0.35));
    this.lamp.position.set(0, 10.5, 5.5);
    this.lamp.target.position.set(0, 0, -R);
    this.core.position.set(0, 0.4, -1);
    scene.add(this.lamp, this.lamp.target, this.core);
    for (const [x, c, i] of [[-13, 0xff3c0e, 420], [13, 0xff5a1e, 260]] as const) {
      const k = new THREE.PointLight(c, i, 60, 1.8);
      k.position.set(x, 4, 11);
      scene.add(k);
    }
  }

  /* ---------------- pictures ---------------- */
  private pass(target: THREE.WebGLRenderTarget, frag: string, uniforms: Record<string, THREE.IUniform>) {
    const mat = new THREE.ShaderMaterial({ vertexShader: QUAD_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
    this.quad.material = mat;
    this.gl.setRenderTarget(target);
    this.gl.render(this.quad, this.quadCam);
    this.gl.setRenderTarget(null);
    mat.dispose();
  }

  /** decode off the main thread and pack one picture per frame, so loading never stalls the page */
  async load(urls: string[], calm: () => Promise<void>) {
    const files = urls.map(async (u) => (await fetch(u)).blob());
    const { width, height } = this.strip;
    this.gl.compileAsync(this.scene, this.cam).catch(() => {}); /* built in the background while the pictures load */
    for (let i = 0; i < files.length; i++) {
      /* a missing photo leaves its frame dark */
      const bmp = await files[i].then((b) => createImageBitmap(b, { imageOrientation: "flipY" })).catch(() => null);
      await calm();
      if (this.dead) return;
      if (!bmp) continue;
      const tex = new THREE.Texture(bmp);
      tex.flipY = false;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.needsUpdate = true;
      const x0 = Math.round((i * width) / this.n);
      const x1 = Math.round(((i + 1) * width) / this.n);
      this.strip.viewport.set(x0, 0, x1 - x0, height);
      this.strip.scissor.set(x0, 0, x1 - x0, height);
      this.strip.scissorTest = true;
      /* the smaller copies are made with the first picture (which reserves them) and the last, not twelve times */
      this.strip.texture.generateMipmaps = i === 0 || i === files.length - 1;
      this.pass(this.strip, PLACE, { src: { value: tex }, aspect: { value: bmp.width / bmp.height } });
      tex.dispose();
      bmp.close();
    }
    for (let i = 0; i < SMEAR.length; i++) {
      await calm();
      if (this.dead) return;
      const from = i ? this.smears[i - 1] : this.strip;
      this.pass(this.smears[i], BLUR, { src: { value: from.texture }, width: { value: SMEAR[i] / this.n } });
    }
  }

  /* ---------------- view ---------------- */
  private governor = new Governor([1, 0.88, 0.78], (k) => {
    this.sharp = k;
    this.gl.setPixelRatio(Math.min(devicePixelRatio, 1.75) * k);
  });
  private sharp = 1;
  resize(w: number, h: number) {
    this.gl.setPixelRatio(Math.min(devicePixelRatio, 1.75) * this.sharp);
    this.gl.setSize(w, h);
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
  }

  private eye = new THREE.Vector3();
  private look = new THREE.Vector3();
  private near = new THREE.Vector3();
  render(s: DrumState) {
    if (s.speed > 0) this.governor.tick(performance.now());
    const u = this.uniforms;
    u.uRot.value = s.rot % this.n;
    u.uSpeed.value = s.speed;
    u.uHeld.value.set(s.held[0] % this.n, s.held[1] % this.n, s.held[2]);
    u.uHover.value.set(s.hover ?? 99, s.hoverAmt);
    u.uDim.value = s.open;

    /* opened: straight on to the picture at the back, sized to fit under the header */
    const see = 2 * Math.tan((FOV * Math.PI) / 360);
    const dist = Math.max((HI * PIC.h) / (0.8 * see), (CELL_W * PIC.w) / (0.88 * see * this.cam.aspect));
    const o = s.open;
    /* on an upright phone the camera stands closer, so the picture fills the width */
    const tall = clamp01((0.95 - this.cam.aspect) / 0.35);
    const lift = tall * 0.075 * see * dist; /* opened, it also sits higher, clear of its title */
    this.eye.set(0, 4.1 - tall * 0.5, 9.3 - tall * 3.5).lerp(this.near.set(0, 0.16 - lift, dist - R), o);
    this.look.copy(HOME_LOOK).setY(HOME_LOOK.y - tall * 0.25).lerp(this.near.set(0, 0.16 - lift, -R), o);
    this.cam.position.copy(this.eye);
    this.cam.lookAt(this.look);

    this.core.intensity = 12 + s.beat * 26;
    this.gl.render(this.scene, this.cam);
  }

  /** what is under a point of the canvas (0..1): cells from the back of the drum, or null */
  private ray = new THREE.Raycaster();
  at(x: number, y: number) {
    this.ray.setFromCamera(new THREE.Vector2(x * 2 - 1, 1 - y * 2), this.cam);
    const { origin: o, direction: d } = this.ray.ray;
    const a = d.x * d.x + d.z * d.z;
    const b = o.x * d.x + o.z * d.z;
    const c = o.x * o.x + o.z * o.z - R * R;
    const q = b * b - a * c;
    if (q <= 0) return null;
    const far = (-b + Math.sqrt(q)) / a;
    const py = o.y + d.y * far;
    const px = o.x + d.x * far;
    const pz = o.z + d.z * far;
    if (Math.abs(py) > TOP || pz > 0) return null;
    return (Math.atan2(px, -pz) / (Math.PI * 2)) * AROUND;
  }

  dispose() {
    this.dead = true;
    this.scene.traverse((m) => {
      if (!(m instanceof THREE.Mesh)) return;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    });
    this.quad.geometry.dispose();
    [this.strip, ...this.smears].forEach((t) => t.dispose());
    this.gl.dispose();
    this.gl.forceContextLoss();
    this.canvas.remove();
  }
}

