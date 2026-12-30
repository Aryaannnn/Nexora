export const VERTEX = `
attribute vec2 position;
void main() { gl_Position = vec4(position, 0.0, 1.0); }
`;

/**
 * A glass ball with light flowing inside it. Runs once for every pixel:
 *   r < R   the ball: strands of light drift through mist, brighter towards the rim
 *   r > R   only a soft glow that fades out
 */
export const FRAGMENT = `
precision highp float;
uniform vec2 size;
uniform float time;
uniform float energy; // How awake the orb is, 0 to 1.
uniform float violet; // 0 is blue and cyan, 1 leans to violet.
uniform float amber;  // 1 when something left the computer.
uniform float grey;   // 1 when that is not known.
uniform float voice;  // How loud somebody speaks. Moves the strands, not the ball.

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float sum = 0.0, part = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += part * noise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p;
    part *= 0.5;
  }
  return sum;
}

vec3 tint(vec3 normal, vec3 warm, vec3 dull) {
  return mix(mix(normal, warm, amber), dull, grey);
}

void main() {
  vec2 p = (2.0 * gl_FragCoord.xy - size) / min(size.x, size.y);
  float r = length(p);
  float angle = atan(p.y, p.x);
  float R = 0.60 + 0.008 * sin(time * 0.9);

  vec3 blue = vec3(0.16, 0.42, 1.0);
  vec3 cyan = vec3(0.36, 0.90, 1.0);
  vec3 purple = vec3(0.56, 0.36, 1.0);
  blue = tint(blue, vec3(1.0, 0.46, 0.06), vec3(0.42, 0.46, 0.55));
  cyan = tint(cyan, vec3(1.0, 0.80, 0.34), vec3(0.74, 0.78, 0.86));
  purple = tint(purple, vec3(0.92, 0.32, 0.10), vec3(0.36, 0.39, 0.48));
  vec3 main1 = mix(blue, purple, violet * 0.75);
  vec3 main2 = mix(cyan, tint(vec3(0.70, 0.66, 1.0), cyan, cyan), violet * 0.6);

  vec3 color = vec3(0.0);
  float alpha = 0.0;

  // The ball.
  float inside = smoothstep(R + 0.008, R - 0.008, r);
  if (inside > 0.0) {
    float q = clamp(r / R, 0.0, 1.0);
    float depth = sqrt(1.0 - q * q);
    vec2 s = p / R * (1.0 + 0.55 * (1.0 - depth)); // Bends like a lens.
    float turn = time * 0.16;
    s = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * s;

    // Mist: large and soft, so that it never looks like a map.
    float mist = fbm(s * 0.9 + vec2(time * 0.10, -time * 0.07));
    float mist2 = fbm(s * 0.8 - vec2(time * 0.08, 5.0));
    color = tint(vec3(0.010, 0.018, 0.070), vec3(0.060, 0.022, 0.008), vec3(0.020, 0.023, 0.034));
    color += main1 * smoothstep(0.30, 0.85, mist) * (0.55 + 0.35 * energy);
    color += purple * smoothstep(0.38, 0.90, mist2) * 0.75;

    // Strands: thin curves that cross the ball.
    for (int i = 0; i < 6; i++) {
      float n = float(i);
      float swing = (0.20 + 0.05 * n) * (1.0 + 0.5 * voice);
      float path = sin(s.x * (1.5 + 0.22 * n) + time * (0.42 + 0.05 * n) + n * 0.55) * swing
                 + sin(s.x * 3.1 - time * 0.33 + n * 1.3) * (0.07 + 0.08 * voice);
      float gap = abs(s.y - path * depth - (n - 2.5) * 0.045);
      float strand = 0.011 / (gap + 0.011) + 0.10 * exp(-gap * 7.0);
      vec3 tint = mix(mix(main1, main2, 0.25 + 0.15 * n), purple, n > 3.5 ? 0.55 : 0.0);
      color += tint * strand * depth * (0.28 + 0.42 * energy);
    }

    float rim = pow(1.0 - depth, 2.6);
    float side = 0.55 + 0.45 * sin(angle * 1.0 + 0.9 + time * 0.12);
    color += mix(main1, main2, side) * rim * (0.75 + 0.6 * energy);

    float shine = smoothstep(0.34, 0.0, length((p / R - vec2(-0.36, 0.5)) * vec2(1.0, 1.7)));
    color += vec3(0.75, 0.88, 1.0) * shine * 0.22;
    alpha = inside;
  }

  // The glow around it, gone before the edge of the canvas.
  float away = max(r - R, 0.0);
  float glow = (exp(-away * 9.0) * 0.42 + exp(-away * 3.6) * 0.16)
             * (0.55 + 0.45 * energy) * smoothstep(1.0, 0.72, r);
  vec3 glowColor = mix(main1, main2, 0.18);
  color = mix(glowColor * glow, color, inside);
  alpha = max(alpha, clamp(glow, 0.0, 1.0) * 0.9 * (1.0 - inside));

  color = 1.0 - exp(-color * 1.35); // Keeps bright spots from burning out.
  gl_FragColor = vec4(color, alpha);
}
`;
