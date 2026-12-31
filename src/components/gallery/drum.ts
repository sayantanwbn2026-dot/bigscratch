import * as THREE from "three";

/* The zoetrope: pictures line the inside of a spinning steel drum.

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
  mx: number;
  my: number; /* mouse, -0.5..0.5 */
  beat: number;
};

export class Drum {
  readonly canvas: HTMLCanvasElement;
  private gl: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(FOV, 2, 0.1, 100);
  private strip: THREE.WebGLRenderTarget;
  private smears: THREE.WebGLRenderTarget[];
  private front = new THREE.Group();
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
          vec3 stripAt(float cell, float v, float blur){
            vec2 p = vec2(cell / ${this.n.toFixed(1)}, v);
            vec3 c = texture2D(uStrip, p).rgb;
            c = mix(c, texture2D(uS0, p).rgb, clamp(blur / ${SMEAR[0]}, 0., 1.));
            c = mix(c, texture2D(uS1, p).rgb, clamp((blur - ${SMEAR[0]}) / ${(SMEAR[1] - SMEAR[0]).toFixed(3)}, 0., 1.));
            c = mix(c, texture2D(uS2, p).rgb, clamp((blur - ${SMEAR[1]}) / ${(SMEAR[2] - SMEAR[1]).toFixed(3)}, 0., 1.));
            c = mix(c, texture2D(uS3, p).rgb, clamp((blur - ${SMEAR[2]}) / ${(SMEAR[3] - SMEAR[2]).toFixed(3)}, 0., 1.));
            return toLin(c);
          }
          vec3 pictureColor;`,
        )
        .replace(
          "#include <map_fragment>",
          /* glsl */ `{
            float x = (.5 - vUv.x) * ${AROUND.toFixed(1)}; /* cells from the back of the drum */
            float d = abs(x);
            vec3 moving = stripAt(x + uRot + .5, vUv.y, uSpeed * (.16 + d * .2));
            vec3 frozen = mix(stripAt(x + uHeld.x + .5, vUv.y, 0.), stripAt(x + uHeld.y + .5, vUv.y, 0.), uHeld.z);
            float gate = smoothstep(.15, .6, uSpeed) * (1. - smoothstep(.485, .515, d));
            pictureColor = mix(moving, frozen, gate);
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
    const { scene, front } = this;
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
    drum.add(band(-TOP - 0.25, -TOP + 0.3, 0, Math.PI * 2, R + 0.12));
    for (const rad of [R + 0.02, R + 0.14])
      for (const y of [TOP + 0.02, -TOP - 0.25]) {
        const e = new THREE.Mesh(new THREE.TorusGeometry(rad, 0.055, 12, 260), steel);
        e.rotation.x = Math.PI / 2;
        e.position.y = y;
        drum.add(e);
      }
    /* only the near half carries the outer shell and its viewing slots; the far half is seen from inside */
    drum.add(front);
    front.add(band(-TOP, -0.25, -Math.PI / 2, Math.PI / 2), band(0.75, 0.95, 0, Math.PI * 2));
    const slots = 48;
    const w = (Math.PI * 2) / slots;
    for (let i = 0; i < slots; i++) front.add(band(-0.25, 0.75, i * w - w * 0.39, i * w + w * 0.39));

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
  async load(urls: string[]) {
    const images = urls.map(async (u) => createImageBitmap(await (await fetch(u)).blob(), { imageOrientation: "flipY" }));
    const { width, height } = this.strip;
    for (let i = 0; i < images.length; i++) {
      const bmp = await images[i].catch(() => null); /* a missing photo leaves its frame dark */
      await new Promise(requestAnimationFrame);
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
      this.pass(this.strip, PLACE, { src: { value: tex }, aspect: { value: bmp.width / bmp.height } });
      tex.dispose();
      bmp.close();
    }
    for (let i = 0; i < SMEAR.length; i++) {
      await new Promise(requestAnimationFrame);
      if (this.dead) return;
      const from = i ? this.smears[i - 1] : this.strip;
      this.pass(this.smears[i], BLUR, { src: { value: from.texture }, width: { value: SMEAR[i] / this.n } });
    }
    this.gl.compile(this.scene, this.cam);
  }

  /* ---------------- view ---------------- */
  resize(w: number, h: number) {
    this.gl.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    this.gl.setSize(w, h);
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
  }

  private eye = new THREE.Vector3();
  private look = new THREE.Vector3();
  render(s: DrumState) {
    const u = this.uniforms;
    u.uRot.value = s.rot % this.n;
    u.uSpeed.value = s.speed;
    u.uHeld.value.set(s.held[0] % this.n, s.held[1] % this.n, s.held[2]);
    u.uHover.value.set(s.hover ?? 99, s.hoverAmt);
    u.uDim.value = s.open;
    this.front.rotation.y = ((s.rot * Math.PI * 2) / AROUND) % (Math.PI * 2);
    this.front.visible = s.open < 0.6;

    /* opened: straight on to the picture at the back, sized to fit under the header */
    const see = 2 * Math.tan((FOV * Math.PI) / 360);
    const dist = Math.max((HI * PIC.h) / (0.8 * see), (CELL_W * PIC.w) / (0.88 * see * this.cam.aspect));
    const o = s.open;
    const calm = 1 - o * 0.75;
    this.eye.set(s.mx * 1.5 * calm, 4.1 - s.my * 0.9 * calm, 9.3).lerp(new THREE.Vector3(s.mx * 0.5, 0.16 - s.my * 0.3, dist - R), o);
    this.look.copy(HOME_LOOK).lerp(new THREE.Vector3(0, 0.16, -R), o);
    this.cam.position.copy(this.eye);
    this.cam.lookAt(this.look);

    this.lamp.target.position.x = s.mx * 3.4 * calm; /* the lamp leans after the mouse */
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
    const near = (-b - Math.sqrt(q)) / a;
    const far = (-b + Math.sqrt(q)) / a;
    if (near > 0 && o.y + d.y * near < 0.95) return null; /* the near wall is in the way */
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

