/* Paper aging in one WebGL2 shader. Everything is measured in units of a
   1600 px page, so the preview and a large export look the same. */
const STYLES = {
  new: { name: 'Fresh volume', note: 'Smooth cream paper, crisp ink', paper: [246,240,224], edge: [228,212,178], ink: [34,32,33], soft: .35,
    set: { tone: 100, edges: 25, grain: 25, show: 17, spine: 45, wear: 0, fade: 100 } },
  magazine: { name: 'Weekly magazine', note: 'Rough gray pulp, softer ink', paper: [222,214,196], edge: [196,178,142], ink: [52,49,50], soft: .65,
    set: { tone: 100, edges: 35, grain: 75, show: 50, spine: 60, wear: 25, fade: 100 } },

};
const SLIDERS = [
  ['tone', 'Paper color', 150], ['edges', 'Browned edges', 100], ['grain', 'Paper texture', 100], ['show', 'Back page showing through', 100],
  ['spine', 'Spine shadow', 100], ['wear', 'Creases and dust', 100], ['fade', 'Faded ink', 150],
];
/* One "age" amount moves every setting together; color and ink move more gently. */
const aged = (set, age) => Object.fromEntries(Object.entries(set).map(([k, v]) => [k, v * (k === 'tone' || k === 'fade' ? 1 + (age / 100 - 1) * .45 : age / 100)]));

const VERT = `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv = vec2(p.x, 1. - p.y); gl_Position = vec4(p * 2. - 1., 0, 1); }`;
const FRAG = `#version 300 es
precision highp float; precision highp int;
in vec2 uv; out vec4 o;
uniform sampler2D art, back;
uniform vec2 size;            // page size in 1600-px units
uniform vec3 paper, edge, ink;
uniform float soft, tone, edges, grain, show, spine, wear, fade, hasBack, lod;
uniform int gutter;           // 0 left, 1 right, 2 center
uniform uint seed;

vec3 hash(ivec2 c, uint k){
  uvec3 v = uvec3(c + 32768, k * 7919u + seed) * 1664525u + 1013904223u;
  v.x += v.y*v.z; v.y += v.z*v.x; v.z += v.x*v.y; v ^= v >> 16u;
  v.x += v.y*v.z; v.y += v.z*v.x; v.z += v.x*v.y;
  return vec3(v >> 8u) / 16777215.;
}
float noise(vec2 p, uint k){  // about -1..1
  ivec2 i = ivec2(floor(p)); vec2 f = fract(p); f = f*f*f*(f*(f*6.-15.)+10.);
  return 2.*mix(mix(hash(i,k).x, hash(i+ivec2(1,0),k).x, f.x),
                mix(hash(i+ivec2(0,1),k).x, hash(i+1,k).x, f.x), f.y) - 1.;
}
float cloud(vec2 p, uint k){ return noise(p,k)*.6 + noise(p*2.1+7.,k+1u)*.3 + noise(p*4.3+3.,k+2u)*.15; }
float seg(vec2 p, vec2 a, vec2 b){ p -= a; b -= a; return length(p - b*clamp(dot(p,b)/dot(b,b),0.,1.)); }

void main(){
  vec2 q = uv * size;
  float gx = gutter==0 ? uv.x : gutter==1 ? 1.-uv.x : abs(uv.x-.5)*2.;

  // the page bends into the spine
  vec2 a = uv;
  if (gutter < 2) a.x += (gutter==0 ? 1. : -1.) * .02 * spine * exp(-gx/.07);

  // ink soaks into the paper
  vec2 r = vec2(soft*1.3) / size;
  vec3 img = texture(art,a).rgb*.28;
  for (int i=0;i<8;i++){ float t=float(i)*.7854; img += texture(art, a+vec2(cos(t),sin(t))*r).rgb*.09; }

  // paper, browning unevenly from the open edges
  vec3 pc = 1.-(1.-paper)*tone;
  float dx = gutter==0 ? 1.-uv.x : gutter==1 ? uv.x : min(uv.x,1.-uv.x);
  float d = min(min(uv.y,1.-uv.y)*size.y, dx*size.x) / (.16*min(size.x,size.y));
  d += .42*cloud(q/150.,11u) + .10*noise(q/26.,15u);
  float brown = exp(-max(d,0.)*1.6)*edges;
  vec3 sheet = mix(pc, edge, clamp(brown,0.,1.));

  // fibres and faint blotches
  float fib = noise(q*vec2(.95,.42),21u)*.8 + noise(q*vec2(.5,.2)+9.,22u)*.5 + noise(q*vec2(.3,.75)+4.,23u)*.35;
  sheet *= 1. + grain*(.075*fib + .05*cloud(q/95.,25u));

  // reverse side of the leaf, mirrored and blurred
  if (hasBack > .5) {
    float b = 0.; vec2 m = vec2(1.-uv.x, uv.y);
    for (int i=0;i<4;i++){ float t=float(i)*1.5708+.6; b += dot(textureLod(back, m+vec2(cos(t),sin(t))*2.4/size, lod).rgb, vec3(.25/3.)); }
    sheet *= 1. - .15*show*(1.-b);
  }

  // print: ink where the art is dark, paper where it is light
  vec3 col = ink*fade + (sheet-ink*fade)*img;

  // creased outer corners and dust that lifted the ink
  if (wear > 0.) {
    for (int i=0;i<4;i++){
      vec3 h = hash(ivec2(i,5),41u), k = hash(ivec2(i,6),42u);
      if (h.x > wear*.85) continue;
      bool right = gutter==0 || (gutter==2 && k.z>.5), low = h.y>.5;
      vec2 p1 = vec2((.05+.16*h.z)*size.x, 0.), p2 = vec2(0., (.05+.16*k.x)*size.x);
      if (right){ p1.x = size.x-p1.x; p2.x = size.x; }
      if (low){ p1.y = size.y; p2.y = size.y-p2.y; }
      vec2 w = q + vec2(noise(q/40.,43u),noise(q/40.,44u))*2.;
      float dk = exp(-pow(seg(w,p1,p2)/1.1,2.)), lt = exp(-pow(seg(w-vec2(0,1.8),p1,p2)/1.1,2.));
      col *= 1.-.34*dk; col = mix(col, sheet, .4*lt);
    }
    ivec2 g = ivec2(floor(q/34.)); vec3 h = hash(g,51u), k = hash(g,52u);
    if (h.z < wear*.1) { float rad=.7+1.1*k.x; col = mix(col, sheet, .6*(1.-smoothstep(rad*.6,rad*1.3,length(q-(vec2(g)+.1+h.xy*.8)*34.)))); }
  }

  // shadow falling into the spine
  col *= 1. - .5*spine*exp(-gx/.045) - .07*spine*exp(-gx/.2) + .03*spine*exp(-pow((gx-.22)/.09,2.));
  o = vec4(clamp(col,0.,1.),1);
}`;

class Ager {
  constructor() {
    this.canvas = document.createElement('canvas');
    const gl = this.gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false });
    if (!gl) throw new Error('webgl');
    const prog = this.prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog); gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0,0,1,0,0,1,1,1]), gl.STATIC_DRAW);
    const at = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    this.loc = {};
    for (let i = 0; i < gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS); i++) {
      const n = gl.getActiveUniform(prog, i).name; this.loc[n] = gl.getUniformLocation(prog, n);
    }
    this.maxSide = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE));
  }
  texture(canvas) {
    const gl = this.gl, t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.generateMipmap(gl.TEXTURE_2D);
    for (const [k, v] of [['MIN_FILTER', gl.LINEAR_MIPMAP_LINEAR], ['MAG_FILTER', gl.LINEAR], ['WRAP_S', gl.CLAMP_TO_EDGE], ['WRAP_T', gl.CLAMP_TO_EDGE]])
      gl.texParameteri(gl.TEXTURE_2D, gl['TEXTURE_' + k], v);
    return t;
  }
  free(t) { this.gl.deleteTexture(t); }
  /* Draws into this.canvas; copy it out in the same task. */
  draw({ art, back, w, h, style, set, gutter, seed }) {
    const gl = this.gl, L = this.loc, st = STYLES[style], unit = Math.max(w, h) / 1600;
    this.canvas.width = w; this.canvas.height = h; gl.viewport(0, 0, w, h);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, back || art); gl.uniform1i(L.back, 1);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, art); gl.uniform1i(L.art, 0);
    gl.uniform2f(L.size, w / unit, h / unit);
    for (const k of ['paper', 'edge', 'ink']) gl.uniform3fv(L[k], st[k].map(v => v / 255));
    for (const [k] of SLIDERS) gl.uniform1f(L[k], set[k] / 100);
    gl.uniform1f(L.soft, st.soft); gl.uniform1f(L.hasBack, back ? 1 : 0);
    gl.uniform1f(L.lod, Math.max(0, Math.log2(2.5 * unit)));
    gl.uniform1i(L.gutter, { left: 0, right: 1, center: 2 }[gutter]); gl.uniform1ui(L.seed, seed >>> 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return this.canvas;
  }
}
