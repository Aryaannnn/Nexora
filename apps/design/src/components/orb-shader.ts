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
uniform float level;  // How loud it is, 0 to 1.
uniform float energy; // How awake the orb is: idle is low, speaking is high.
uniform float violet; // 0 is blue and cyan, 1 leans to violet.
uniform float life;   // 0 drains the colour, for muted and errors.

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

void main() {
  vec2 p = (2.0 * gl_FragCoord.xy - size) / min(size.x, size.y);
  float r = length(p);
  float angle = atan(p.y, p.x);
  float wobble = level * 0.014 * sin(angle * 3.0 + time * 1.6)
               + level * 0.010 * sin(angle * 2.0 - time * 1.3);
  float R = 0.60 + 0.035 * level + 0.008 * sin(time * 0.9) + wobble;

  vec3 blue = vec3(0.16, 0.42, 1.0);
  vec3 cyan = vec3(0.36, 0.90, 1.0);
  vec3 purple = vec3(0.56, 0.36, 1.0);
  vec3 main1 = mix(blue, purple, violet * 0.75);
  vec3 main2 = mix(cyan, vec3(0.70, 0.66, 1.0), violet * 0.6);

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
    color = vec3(0.010, 0.018, 0.070);
    color += main1 * smoothstep(0.30, 0.85, mist) * (0.55 + 0.35 * energy);
    color += purple * smoothstep(0.38, 0.90, mist2) * 0.75;

    // Strands: thin curves that cross the ball. Loudness makes them swing wider.
    for (int i = 0; i < 6; i++) {
      float n = float(i);
      float swing = 0.20 + 0.05 * n + 0.30 * level;
      float path = sin(s.x * (1.5 + 0.22 * n) + time * (0.42 + 0.05 * n) + n * 0.55) * swing
                 + sin(s.x * 3.1 - time * 0.33 + n * 1.3) * 0.07 * (1.0 + 2.0 * level);
      float gap = abs(s.y - path * depth - (n - 2.5) * 0.045);
      float strand = 0.011 / (gap + 0.011) + 0.10 * exp(-gap * 7.0);
      vec3 tint = mix(mix(main1, main2, 0.25 + 0.15 * n), purple, n > 3.5 ? 0.55 : 0.0);
      color += tint * strand * depth * (0.28 + 0.42 * energy + 0.35 * level);
    }

    float rim = pow(1.0 - depth, 2.6);
    float side = 0.55 + 0.45 * sin(angle * 1.0 + 0.9 + time * 0.12);
    color += mix(main1, main2, side) * rim * (0.75 + 0.6 * energy + 0.5 * level);

    float shine = smoothstep(0.34, 0.0, length((p / R - vec2(-0.36, 0.5)) * vec2(1.0, 1.7)));
    color += vec3(0.75, 0.88, 1.0) * shine * 0.22;
    alpha = inside;
  }

  // The glow around it, gone before the edge of the canvas.
  float away = max(r - R, 0.0);
  float glow = (exp(-away * 9.0) * 0.42 + exp(-away * 3.6) * 0.16)
             * (0.55 + 0.45 * energy + 0.7 * level) * smoothstep(1.0, 0.72, r);
  vec3 glowColor = mix(main1, main2, 0.18 + 0.3 * level);
  color = mix(glowColor * glow, color, inside);
  alpha = max(alpha, clamp(glow, 0.0, 1.0) * 0.9 * (1.0 - inside));

  float grey = dot(color, vec3(0.3, 0.55, 0.15));
  color = mix(vec3(grey) * vec3(0.75, 0.82, 1.0) * 0.8, color, life);
  color = 1.0 - exp(-color * 1.35); // Keeps bright spots from burning out.
  gl_FragColor = vec4(color, alpha);
}
`;
