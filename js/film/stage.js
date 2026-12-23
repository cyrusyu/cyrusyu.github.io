/**
 * Draws the film. The picture between two film frames is made by moving both along the scene's own motion
 * and blending, so it flows at whatever rate the screen refreshes, however slowly or quickly it is scrolled.
 * Falling snow is drawn on top, in the same pass over the canvas, so it moves with every refresh too.
 */
const VERTEX = `#version 300 es
out vec2 uv;
void main(){ vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.); uv = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 uv; out vec4 colour;
uniform sampler2D a, b, motion, old, still, cover; // two film frames, how the first moves into the second (scene, car), the picture being left, the sharp picture of a stop, the car's outline
uniform vec4 view, oldView; uniform vec2 cell; uniform float t, leaving, resting; uniform int looks; uniform vec3 car; // the car's own motion, and whether it is in view
vec2 flow(vec2 p){ return texture(motion, p).rg; }
vec3 at(sampler2D s, vec2 p){ return texture(s, vec2(p.x, 1. - p.y)).rgb; }
// Some video hardware leaves a coloured line along the picture's last row: never read right at the edge.
vec3 shot(sampler2D s, vec2 p){ vec2 e = 2. / vec2(textureSize(s, 0)); return at(s, clamp(p, e, 1. - e)); }
float isCar(vec2 p){ return car.z * smoothstep(.1, .75, texture(cover, p).r); }
float inside(vec2 p){ vec2 q = step(vec2(0.), p) * step(p, vec2(1.)); return q.x * q.y; }
void main(){
  vec2 p = view.xy + uv * view.zw; vec3 c;
  if (t <= .002) c = shot(a, p);
  else if (t >= .998) c = shot(b, p);
  else {
    // The car and its fire move on their own, over everything else; at the rim of their outline the two layers melt together.
    vec3 own = vec3(0.); float over = 0.;
    if (car.z > 0.) {
      vec2 f = texture(motion, p - car.xy * t).ba, pa = p - f * t; f = texture(motion, pa).ba; pa = p - f * t;
      over = isCar(pa);
      if (over > 0.) { vec2 pb = p + f * (1. - t); own = mix(shot(a, pa), shot(b, pb), t * inside(pb)); }
    }
    // At an edge between near and far, the neighbour whose two pictures agree best is the right one.
    // (Weighed, not picked outright: where none agrees, as in thin smoke, that gives a soft edge and not a ragged one.)
    c = own;
    if (over < 1.) {
      vec3 scene = vec3(0.); float sum = 0.;
      for (int k = 0; k < looks; k++) {
        vec2 o = k == 0 ? vec2(0.) : k == 1 ? vec2(cell.x, 0.) : k == 2 ? vec2(-cell.x, 0.) : k == 3 ? vec2(0., cell.y) : vec2(0., -cell.y);
        vec2 f = flow(p + o); f = flow(p + o - f * t);
        vec2 pa = p - f * t, pb = p + f * (1. - t); // (nor may the car, passing in front in one picture, leave its mark on the scene)
        float ia = inside(pa) * (1. - isCar(pa)), ib = inside(pb) * (1. - isCar(pb - car.xy));
        vec3 x = shot(a, pa), y = shot(b, pb), d = abs(x - y);
        float both = ia * ib, e = (d.r + d.g + d.b) * both + (k == 0 ? 0. : .045) + (1. - both) * .3;
        float wa = (1. - t) * ia + 1e-4, wb = t * ib + 1e-4, w = exp(-e * 40.) + 1e-6; // a picture that can't see this spot has no say
        sum += w; scene += w * (x * wa + y * wb) / (wa + wb);
        if (k == 0 && e < .03) break;
      }
      c = mix(scene / sum, own, over);
    }
  }
  // The files hold faint colours about twice as strong, so compression can't smudge them (tools/film/encode.mjs).
  float y = dot(c, vec3(.2126, .7152, .0722)); vec3 d = c - y; float m = max(abs(d.r), max(abs(d.g), abs(d.b)));
  c = clamp((y - .045) / .91 + d / (2.2 - 1.2 * min(m, 1.)), 0., 1.);
  if (resting > 0.) c = mix(c, at(still, p), resting);
  // The grade: cooler snow, deeper shadows, richer colour (the stills get the same from #grade in index.html), and a lens's darker corners.
  c = clamp(mat3(1.1907, -0.0319, -0.0319,  -0.1101, 1.1439, -0.1101,  -0.0116, -0.0116, 1.2988) * c - 0.06, 0., 1.);
  c *= 1. - .3 * smoothstep(.42, .98, length((uv - .5) * vec2(1.15, 1.05)));
  if (leaving > 0.) c = mix(c, at(old, oldView.xy + uv * oldView.zw), leaving);
  colour = vec4(c, 1.);
}`;
const FLAKE = `#version 300 es
in vec4 seed; uniform vec2 size; uniform float clock, scale, flurry; uniform vec2 drift; out float strength;
void main(){
  float near = pow(seed.z, 3.2), side = (14. + near * 46.) * clock + sin(clock * .7 + seed.w * 6.28) * (10. + near * 22.) + drift.x * (.2 + near);
  float down = (26. + near * 120.) * clock + drift.y * (.2 + near), radius = (1.7 + near * 11.) * scale;
  vec2 room = size + 40. * scale, at = mod(seed.xy * room + vec2(side, down) * scale, room) - 20. * scale;
  strength = (.85 - near * .5) * flurry; gl_PointSize = radius; gl_Position = vec4(at.x / size.x * 2. - 1., 1. - at.y / size.y * 2., 0., 1.);
}`;
const DOT = `#version 300 es
precision mediump float; in float strength; out vec4 colour;
void main(){ float r = length(gl_PointCoord * 2. - 1.); float f = 1. - smoothstep(.15, 1., r); colour = vec4(vec3(f * strength), f * strength); }`;

function link(gl, vertex, fragment) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`Film shader: ${gl.getProgramInfoLog(program)}`);
  const names = Array.from({ length: gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) }, (_, i) => gl.getActiveUniform(program, i).name);
  return { program, at: Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(program, n)])) };
}

/** Throws when the browser has no WebGL2; the page then shows still pictures instead. */
export function createStage(canvas, { flakes = 260 } = {}) {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "high-performance" });
  if (!gl) throw new Error("WebGL2 unavailable");
  const film = link(gl, VERTEX, FRAGMENT);
  const snow = flakes ? link(gl, FLAKE, DOT) : null;
  const screen = gl.createVertexArray();
  const sky = gl.createVertexArray();
  if (snow) {
    gl.bindVertexArray(sky);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from({ length: flakes * 4 }, Math.random), gl.STATIC_DRAW);
    const seed = gl.getAttribLocation(snow.program, "seed");
    gl.enableVertexAttribArray(seed);
    gl.vertexAttribPointer(seed, 4, gl.FLOAT, false, 0, 0);
  }
  gl.useProgram(film.program);
  ["a", "b", "motion", "old", "still", "cover"].forEach((name, unit) => gl.uniform1i(film.at[name], unit));
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.disable(gl.DEPTH_TEST);
  const WORK = 7; // a texture unit of its own for uploads, so they never disturb the ones being drawn

  const use = (x) => {
    gl.activeTexture(gl.TEXTURE0 + WORK);
    gl.bindTexture(gl.TEXTURE_2D, x);
  };
  function texture() {
    const x = gl.createTexture();
    use(x);
    for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
    return x;
  }
  return {
    gl,
    texture,
    free: (x) => gl.deleteTexture(x),
    /** Copies a decoded video frame or picture into a texture. */
    picture(x, source, width, height) {
      use(x);
      if (x.width === width && x.height === height) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
      x.width = width;
      x.height = height;
    },
    /** Motion vectors as fractions of the picture ([scene x, y, car x, y] for each cell), and the cells the car covers. */
    vectors(motion, cover, { flow, rides }, width, height) {
      use(motion);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.FLOAT, flow);
      if (!rides) return;
      use(cover);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, width, height, 0, gl.RED, gl.UNSIGNED_BYTE, rides);
    },
    /** Keeps what is on the canvas right now (call straight after draw). */
    keep(x) {
      use(x);
      gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGB8, 0, 0, canvas.width, canvas.height, 0);
    },
    draw({ a, b, motion, cover = null, car = null, grid, t, view, looks = 5, old = null, leaving = 0, still = null, resting = 0, snowfall = null }) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.bindVertexArray(screen);
      gl.useProgram(film.program);
      const blend = b && motion && t > 0;
      [a, blend ? b : a, motion, old, still, cover].forEach((x, unit) => {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, x ?? null);
      });
      gl.uniform1f(film.at.t, blend ? t : 0);
      gl.uniform1f(film.at.leaving, old ? leaving : 0);
      gl.uniform1f(film.at.resting, still ? resting : 0);
      gl.uniform1i(film.at.looks, looks);
      gl.uniform4fv(film.at.view, view);
      gl.uniform4f(film.at.oldView, 0, 1, 1, -1); // a kept canvas is stored bottom row first
      gl.uniform3f(film.at.car, car?.[0] ?? 0, car?.[1] ?? 0, car ? 1 : 0);
      if (grid) gl.uniform2f(film.at.cell, 1.6 / grid[0], 1.6 / grid[1]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (!snow || !snowfall) return;
      gl.useProgram(snow.program);
      gl.bindVertexArray(sky);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform2f(snow.at.size, canvas.width, canvas.height);
      gl.uniform1f(snow.at.clock, snowfall.clock);
      gl.uniform1f(snow.at.scale, snowfall.scale);
      gl.uniform1f(snow.at.flurry, snowfall.flurry);
      gl.uniform2f(snow.at.drift, snowfall.x, snowfall.y);
      gl.drawArrays(gl.POINTS, 0, flakes);
      gl.disable(gl.BLEND);
    },
  };
}
