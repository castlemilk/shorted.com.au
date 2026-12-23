/**
 * The glow at the bottom of the footer's mine (design system `ds/src/pit-glow.js`). The pit
 * floor brightens and dims like embers in a slow draught, and its light climbs the lowest
 * terraces a moment later. Several slow clocks that never line up drive it, so it has no
 * loop to notice. One WebGL triangle; everything else in the picture is the still.
 *
 * Positions are in the picture's own pixels, 1536 by 1024; the canvas covers it from y=370
 * down. `glowMap` is a small light map of the terraces.
 */
const VERTEX = `attribute vec2 p;varying vec2 u;
void main(){u=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}`;

const FRAGMENT = `precision highp float;varying vec2 u;uniform sampler2D A;uniform vec4 P,Q;uniform float L;
float h(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x*37.17);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
void main(){
  // How far this point is from the pit floor: 0 at the floor, 1 where its light has died away.
  vec2 x=vec2(u.x*1536.,370.+u.y*654.);vec2 q=x-vec2(938.,868.);
  float d=length(q/vec2(470.,q.y<0.?300.:105.));
  if(d>=1.){gl_FragColor=vec4(0.);return;}
  float e=texture2D(A,(x-vec2(440.,540.))/vec2(1000.,440.)).r;
  float far=1.-d;float reach=far*far*(3.-2.*far);
  // The draught: three slow waves, reaching the terraces later than the floor.
  float w=.5+.30*sin(P.x-d*2.4)+.17*sin(P.y-d*1.7)+.11*sin(P.z-d*3.1);
  // Embers: each patch of rock keeps its own time, strongest near the floor.
  vec2 y=mat2(.80,.60,-.60,.80)*x,v=mat2(.36,.93,-.93,.36)*x;
  vec4 f=vec4(n(y*.0105+3.),n(v*.0105+31.),n(v*.023+7.),n(y*.023+53.))*2.-1.;
  float m=f.x*cos(P.w)+f.y*sin(P.w)+.55*(f.z*cos(Q.x)+f.w*sin(Q.x));
  float g=clamp(w+m*.25*(1.-d*.55),0.,1.);g=g*g*(3.-2.*g);
  float core=exp(-d*d*9.);vec3 c;float o;
  if(L<.5){
    // Night: dim is the rock cooling, bright is more of its own red light and a soft bloom.
    o=reach*.64*(1.-g);
    c=g*(e*reach*vec3(1.,.36,.18)*.70+core*vec3(1.,.36,.16)*.30+reach*reach*vec3(.9,.16,.09)*.15)
      +core*(1.-g)*vec3(.17,.012,.0);
  }else{
    // Day: dim lets the stone show through, bright is a deeper red with a hot centre.
    float s=reach*.56*(1.-g);float r=clamp(reach*(.30+.55*e)*g*.80,0.,1.);float k=core*g*.52;
    c=vec3(.80,.715,.67)*s;o=s;
    c=c*(1.-r)+vec3(.965,.27,.18)*r;o=o+r-o*r;
    c=c*(1.-k)+vec3(1.,.76,.55)*k;o=o+k-o*k;
  }
  // One level of grain hides the banding soft light shows on a dark screen.
  float z=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.;
  gl_FragColor=vec4(max(c+z*reach,0.),o);
}`;

const TURN = Math.PI * 2;
/** Device pixels per CSS pixel. Late frames step down this list: fewer pixels, not fewer frames. */
const DENSITY = [1.5, 1, 0.75, 0.5];

export interface PitGlow {
  start(): void;
  stop(): void;
}

/** Returns null where WebGL is missing or refuses; the still is then the whole picture. */
export function createPitGlow(
  canvas: HTMLCanvasElement,
  glowMap: HTMLImageElement,
  light: boolean,
): PitGlow | null {
  const gl = canvas.getContext("webgl", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    powerPreference: "low-power",
  });
  if (!gl) return null;

  // Null when the context is lost. TypeScript 5.3 says so, later versions do not.
  const program = gl.createProgram() as WebGLProgram | null;
  if (!program) return null;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, "p");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, glowMap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  gl.uniform1i(gl.getUniformLocation(program, "A"), 0);
  gl.uniform1f(gl.getUniformLocation(program, "L"), light ? 1 : 0);
  const slow = gl.getUniformLocation(program, "P");
  const slower = gl.getUniformLocation(program, "Q");

  let raf = 0;
  let last = 0;
  let clock = 40;
  let density = 0;
  let frames = 0;
  let late = 0;

  const fit = () => {
    const scale = Math.min(window.devicePixelRatio || 1, DENSITY[density] ?? 1);
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * scale));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * scale));
    gl.viewport(0, 0, canvas.width, canvas.height);
  };
  const draw = (now: number) => {
    const gap = last ? now - last : 16.7;
    last = now;
    if (gap < 250) {
      frames += 1;
      if (gap > 24) late += 1;
    }
    if (frames >= 90) {
      if (late > 30 && density < DENSITY.length - 1) {
        density += 1;
        fit();
      }
      frames = late = 0;
    }
    clock += Math.min(gap, 50) / 1000;
    const t = clock;
    gl.uniform4f(slow, (t * 0.68) % TURN, (t * 0.39) % TURN, (t * 1.05) % TURN, (t * 0.43) % TURN);
    gl.uniform4f(slower, (t * 0.71) % TURN, 0, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    raf = requestAnimationFrame(draw);
  };
  const resize = new ResizeObserver(() => fit());

  return {
    start() {
      if (raf || gl.isContextLost()) return;
      fit();
      resize.observe(canvas);
      last = 0;
      raf = requestAnimationFrame(draw);
    },
    stop() {
      cancelAnimationFrame(raf);
      raf = 0;
      resize.disconnect();
    },
  };
}
