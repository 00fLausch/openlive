// Wave Orb: a liquid glass orb with a spectral wave inside, rendered with WebGL2.
// The wave, the glass shell and the state transitions are ported from the
// "siri" preset of github.com/LerSent001/orb (MIT, (c) 2026 LerSent001).
//
// WebGL lights the coat, eyes, nose and mouth together. The 2D canvas
// supplies a static fallback without WebGL. Icons keep the glass logo.

//
// Every orb on a page shares ONE WebGL2 context and copies its frame into its
// own 2D canvas: Chromium caps live WebGL contexts per page (about 16), and a
// page full of orbs would otherwise start losing the oldest ones.

const VERT = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

// The glow falls off by this much per ball radius outside the ball, and the
// contour bulges out by at most this fraction of it.
const GLOW_FALLOFF = "8.8", MAX_DEFORM = "0.09";

// uW holds every time term already reduced to one period (see RATES), so the
// shader never sees a large, float32-rounded time.
const FRAG = `#version 300 es
precision highp float;
uniform vec4 uMouth; // jaw, rounding, spread, delayed articulation
uniform vec3 uPigment; // coat colour, independent of the lights
uniform vec3 uCoat; // time, breathing, delayed speech response
uniform vec4 uFace; // lid opening, gaze x/y, speech level
uniform vec2 uSize;
uniform float uW[11];
uniform vec4 uA; // zoom, warp, ridgeAmt, shade
uniform vec4 uB; // exposure, edgeGlow, sheen, contourDeform
uniform vec4 uC; // amp, envW, braid, core
uniform vec4 uD; // pulse, sweep, ripple, radius
uniform vec3 uCol[6]; // colorA, colorB, colorC, colorD, highlight, glow
out vec4 outColor;

const vec3 SHELL_INNER = vec3(1.0);
const vec3 SHELL_MID = vec3(0.607843, 0.956863, 1.0);
const vec3 SHELL_EDGE = vec3(0.772549, 0.662745, 1.0);
const vec3 SHEEN_COLOR = vec3(0.917647, 0.956863, 1.0);
const vec3 SPEC_COLOR = vec3(0.862745, 0.917647, 1.0);
const float GLASS_OPACITY = 0.44;
const float SHELL_MID_ALPHA = 0.18;
const float SHELL_EDGE_ALPHA = 0.18;
const float GLOSS = 0.24;

// One pixel in ball radii, and how icon-sized the ball is: 1 at 24 px across or
// less, 0 from 64. At icon size the fog and threads smear the crest into a
// blob, so an icon draws the crest wider and brighter, its sine a little taller
// and longer, faint threads, almost no fog and a softer rim: the logo's sine
// still reads at 16 px. Larger orbs are untouched.
float pixel, tiny;

vec2 siriBand(vec2 q, float drift, float phaseOffset, float amplitude, float mainY, float envelope, float softness, float crisp) {
  float y = amplitude * envelope * sin(q.x + drift + phaseOffset);
  float d = abs(q.y - y);
  float line = 0.018 / (sqrt(d * d + softness * softness) + 0.026) + crisp * 0.2 * tiny * exp(-d * d / (0.45 * softness * softness));
  float bandDistance = max(0.0, max(q.y - max(mainY, y), min(mainY, y) - q.y));
  return vec2(line, 0.018 / (bandDistance + 0.075) * (1.0 - 0.95 * tiny));
}

vec3 siriFluid(vec2 p) {
  float scale = 0.74 + uA.x * 0.34;
  // The wave is the mark's mouth: it rides below the eyes and nose and narrows
  // to a mouth's width. Icon-sized orbs (tiny) keep the logo's centred wave.
  float mouth = 1.0 - tiny;
  vec2 q = vec2(p.x * mix(1.0, 1.6667 / max(uC.y, 0.45), mouth), p.y + 0.34 * mouth) / scale;
  float envelopeBase = cos(1.57079633 * min(abs(uC.y * (1.0 - 0.25 * tiny) * q.x), 1.0));
  float envelope = envelopeBase * envelopeBase;
  float low = 0.5 + 0.5 * cos(uW[0]);
  float mid = 0.5 + 0.5 * sin(uW[1] + 1.2);
  float high = 0.5 + 0.5 * cos(uW[2] + 2.1);
  float drift = uW[3];
  // Pulse bounces across the wave, sweep runs left to right and wraps where the
  // envelope is already zero, ripple swells outward from the center.
  float px = (q.x - 1.1 * sin(uW[4])) / 0.28;
  float sx = (q.x - (uW[10] * 3.4 - 1.7)) / 0.35;
  float lift = 1.0 + uD.x * 1.1 * exp(-px * px) + uD.y * 0.9 * exp(-sx * sx);
  float ripple = mix(1.0, 0.3 + 0.35 * (1.0 + cos(abs(q.x) * 5.5 - uW[6])), uD.z);
  // A mouth's wave stays shallow: the deep arch the logo rides would read as a
  // blob over the face, not a mouth. The voice still opens it wider.
  float amp = uC.x * lift * ripple * (1.0 + 0.2 * tiny) * mix(1.0, 0.4, mouth);
  float mainAmplitude = (0.25 + uA.z * 0.075 + low * 0.018) * amp;
  float bandAmplitude = mainAmplitude + (mid * 0.025 + high * 0.018) * amp;
  float mainY = mainAmplitude * envelope * sin(q.x * 1.1 + drift);
  float separation = (1.85 + uA.y * 0.2 + mid * 0.28) * mix(1.0, cos(uW[5]), uC.z);
  float pixelQ = pixel / scale;
  float softness = max(0.035 + (1.0 - uA.z) * 0.018 + mid * 0.006, pixelQ);

  vec2 b0 = siriBand(q, drift, -separation, bandAmplitude, mainY, envelope, softness, 0.0);
  vec2 b1 = siriBand(q, drift, -separation * 0.34, bandAmplitude, mainY, envelope, softness, 1.0);
  vec2 b2 = siriBand(q, drift, separation * 0.34, bandAmplitude, mainY, envelope, softness, 1.0);
  vec2 b3 = siriBand(q, drift, separation, bandAmplitude, mainY, envelope, softness, 0.0);
  float w0 = b0.x + b0.y, w1 = b1.x + b1.y, w2 = b2.x + b2.y, w3 = b3.x + b3.y;
  float d0 = w0 * w0, d1 = w1 * w1, d2 = w2 * w2, d3 = w3 * w3;
  vec3 spectral = (uCol[0] * d0 + uCol[2] * d1 + uCol[1] * d2 + uCol[3] * d3) / max(d0 + d1 + d2 + d3, 0.0001);
  float energy = (1.0 - exp(-(w0 + w1 + w2 + w3) * 0.58)) * envelope;
  float mainDistance = abs(q.y - mainY);
  float whiteCore = exp(-mainDistance * mainDistance / max(0.0028, (0.5 + 0.9 * tiny) * pixelQ * pixelQ)) * envelope * uC.w;
  vec3 atmosphere = mix(uCol[3], uCol[1], smoothstep(-0.7, 0.7, q.y)) * 0.018;
  vec3 color = atmosphere + spectral * energy * 1.14;
  color += uCol[4] * whiteCore * (0.18 + 0.1 * low) * (1.0 + 1.6 * tiny);
  color = color / (vec3(1.0) + color * 0.18);

  float shade = uA.w;
  color = mix(color, uCol[4], shade * 0.22 * smoothstep(0.15, 1.15, dot(p, vec2(-0.32, 0.78))));
  color *= 1.0 - shade * 0.34 * smoothstep(-0.1, 1.2, dot(p, vec2(0.45, -0.62)));
  color *= 1.0 - shade * 0.22 * smoothstep(0.72, 1.08, length(p));
  return clamp(color, 0.0, 1.0);
}

// The glass body: a deep shade of the state's own colours, lifted toward the
// upper-left light so it reads as lit glass rather than a hole in the desktop.
// sRGB, like uCol, so it glides with the palette. Keep drawFlat's in step.
vec3 bodyColor(vec2 p) {
  vec3 deep = mix(uCol[3], uCol[2], 0.35) * 0.24 + vec3(0.012, 0.014, 0.024);
  return deep * (0.7 + 0.75 * smoothstep(-1.0, 1.0, dot(p, vec2(-0.566529, 0.824042))));
}

vec3 over(vec3 dst, vec3 src, float a) {
  float k = clamp(a, 0.0, 1.0);
  return src * k + dst * (1.0 - k);
}

float lobe(vec2 n, vec2 dir, float cut, float power) {
  return pow(clamp((dot(n, dir) - cut) / max(1.0 - cut, 0.001), 0.0, 1.0), power);
}

vec2 contourWave(float angle) {
  float wave = sin(angle * 3.0 + uW[7]) * 0.52 + sin(angle * 5.0 - uW[8] + 1.7) * 0.31
             + sin(angle * 2.0 + uW[9] + 3.1) * 0.17;
  float slope = cos(angle * 3.0 + uW[7]) * 1.56 + cos(angle * 5.0 - uW[8] + 1.7) * 1.55
              + cos(angle * 2.0 + uW[9] + 3.1) * 0.34;
  return vec2(wave, slope);
}

// Sample a continuous field of follicles on successive shells. Following
// the same root through depth gives each fibre a curved, tapered silhouette.
float hash21(vec2 p) {
  vec3 q = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float noise2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1,0)), f.x),
             mix(hash21(i + vec2(0,1)), hash21(i + 1.0), f.x), f.y);
}

float noseDistance(vec2 q) {
  return length(q*vec2(max(0.64,1.0-5.0*q.y),1.5)) - 0.082;
}

vec4 plush(vec2 p) {
  // The chest expands more than the forehead. Keep the centre of the face steady.
  float breath = uCoat.y * smoothstep(0.18, 0.96, length(p));
  p *= 1.0 - breath * vec2(0.014, 0.021);
  p.y -= 0.009 * uCoat.y;
  // The upper lip stays near the muzzle. Most of the opening travels
  // down with the jaw. Keep the spectral wave inside the moving aperture.
  float jaw = uMouth.x, rounded = uMouth.y, spread = uMouth.z;
  // The lip corners lead the jaw on attack, then relax behind it.
  float attack = jaw-uMouth.w;
  float halfWidth = 0.278 - 0.138*rounded + 0.092*spread - 0.058*jaw + 0.064*attack;
  float x = p.x/halfWidth;
  float arch = max(0.0, 1.0-x*x);
  float shape = pow(arch, 0.82-0.37*rounded-0.19*spread);
  float tilt = 0.028*attack + 0.011*(spread-rounded);
  float bend = 0.068 - 0.104*rounded + 0.035*spread - 0.064*jaw;
  float cornerLift = bend*min(x*x,1.0) + tilt*clamp(x,-1.0,1.0);
  float line = p.y + 0.33 - cornerLift;
  // The centre of the upper lip is anchored to the muzzle at (0, -0.33).
  float top = 0.10*jaw*x*x*arch*(0.6+spread-rounded);
  float bottom = -0.255*jaw*shape*(1.0-0.25*spread+0.12*rounded+0.26*attack*x);
  // Evaluate the lip boundary once in head space. Inverse-map the surrounding
  // surface to its resting pose so follicles and light follow the same jaw.
  vec2 head = p;
  if (pixel <= 2.0/64.0) {
    float depth = -line;
    float below = smoothstep(mix(-0.18,-0.02,arch), mix(0.26,0.045-bottom,arch), depth);
    float chin = exp(-2.3*head.x*head.x);
    float drop = (0.105*jaw + 0.026*uMouth.w)*chin;
    float nearLip = exp(-16.0*(depth+bottom)*(depth+bottom));
    float pull = mix(drop, -bottom, nearLip*arch);
    p.y += below*pull;

    // Follow the corners into the cheeks. Spread raises them, rounding
    // draws them inward. Fade out the deformation below the eye sockets.
    vec2 side = vec2(abs(head.x)-halfWidth, head.y+0.29);
    float cheekWeight = exp(-5.4*side.x*side.x-7.5*side.y*side.y);
    float outer = smoothstep(0.0,0.27,abs(head.x));
    float lateral = 0.62*(halfWidth-0.278) + 0.055*jaw;
    p.x -= sign(head.x)*outer*cheekWeight*lateral;
    p.y -= cheekWeight*outer*(0.54*(cornerLift-0.068) + 0.029*spread);
    float muzzleWeight = exp(-14.0*head.x*head.x-26.0*(head.y+0.15)*(head.y+0.15));
    p.y -= (0.032*jaw+0.012*spread)*muzzleWeight;
    p.x *= 1.0 - muzzleWeight*(0.14*spread-0.16*rounded);
    p = mix(p, head, smoothstep(-0.29, -0.025, head.y));
  }

  float d = length(p);
  float z = sqrt(max(0.0, 1.0 - d*d));
  vec3 n = normalize(vec3(p, z));
  float light = smoothstep(-0.56,1.05,dot(n,vec3(-0.53,0.70,0.48)));
  float rim = smoothstep(0.72,1.15,d);
  float tuft = noise2(p * 3.2);
  float locks = noise2(p*8.0 + 1.6*tuft);
  vec2 flow = p + vec2(0.38*p.x*p.y, -0.46*p.x*p.x) + vec2(0.12 * sin(4.0*p.y + 2.0), -0.23 * (1.0-smoothstep(0.3,1.18,d)));
  // Keep the lids, iris, reflections and overlapping fur in the same eye space.
  const vec2 eyeScale = vec2(1.16,1.26);
  vec2 e = vec2(head.x-sign(head.x)*0.343, head.y-0.154)/eyeScale;
  vec2 nose = vec2(p.x, p.y+0.077);
  float blink = 1.0-uFace.x;
  float overlap = 0.0;
  // Comb hair from the brow and cheeks over the recessed features.
  float aroundEye = exp(-dot(e,e)*13.0);
  float aroundNose = exp(-dot(nose,nose)*39.0);
  flow = mix(flow, vec2(-2.7*e.x, -5.8*e.y-0.14), aroundEye);
  flow = mix(flow, -6.2*nose, aroundNose);
  // Fibres part at the moving lips and follow the stretched chin.
  float lipBand = exp(-38.0*(p.y+0.33)*(p.y+0.33)-5.0*p.x*p.x);
  flow += lipBand*jaw*vec2(0.65*p.x, 0.23*tanh(19.0*line));
  vec2 tangent = vec2(-flow.y, flow.x);
  float curl = (tuft - 0.5) * 0.85 + (locks-0.5)*0.135 + 0.085 * sin(6.0*p.x + uCoat.x);
  float face = 1.0 - smoothstep(0.26, 0.78, d);
  flow *= 1.0 - 0.52 * face;
  // Anchored roots, flexible tips. Neighbouring locks move together and
  // the cheeks relax a fraction of a second after each syllable.
  float phase = 3.2*p.x + 2.4*p.y + 2.0*tuft;
  float sway = 0.011*sin(1.7*uCoat.x + phase) + 0.004*sin(2.9*uCoat.x - phase);
  vec2 cheekDir = vec2(p.x, p.y+0.32);
  float cheeks = exp(-3.7*dot(cheekDir,cheekDir)) * (1.0-smoothstep(-0.19,0.02,head.y));
  vec2 flex = tangent*sway + 0.008*flow*sin(1.5*uCoat.x - phase);
  flex += cheekDir * cheeks * (0.075*uCoat.z + 0.025*(uFace.w-uCoat.z));
  flex += tangent * 0.024 * uCoat.z * sin(phase) * (1.0-aroundEye);
  float density = 1.0 - smoothstep(0.85, 0.98, d);
  float pile = 0.0, threads = 0.0;
  float freq = min(205.0, 0.94 / pixel);
  // Fine, irregular bends break up the combed outline. A shorter layer
  // catches light between the tips of the longer guard hairs.
  float kink = (noise2(p*21.0 + tuft)-0.5)*rim;
  float down = 0.0;
  // Interleave shell samples between adjacent pixels so flyaway fibres
  // fade into fine tips instead of rows of dots.
  float jitter = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(0.06711,0.00584))));

  for (int i = 0; i < 36; ++i) {
    float h = (float(i)+jitter) / 36.0;
    vec2 root = p - (0.13 + 0.027*locks) * h * (flow + tangent * (curl + 0.38*h - 0.12));
    root -= h*h*flex;
    root -= (0.036+0.051*tuft)*h*h*rim*(flow + tangent*(0.6*curl + 0.25*sin(phase+uCoat.x)));
    root += tangent*kink*h*h*0.034;
    float clump = noise2(root * 11.0);
    float fibre = noise2(root * freq);
    float coverage = smoothstep(0.28, 0.78, fibre + 0.36*(clump-0.5) - 0.34*h);
    coverage *= 1.0 - smoothstep(0.92, 0.99, length(root));
    // Only hairs rooted outside the bare skin can cross in front of it.
    if (h > 0.55 && abs(p.x) < 0.54 && abs(p.y) < 0.42) {
      vec2 atLid = e + (root-p)/eyeScale;
      float fromLid = length(atLid*vec2(0.94,1.08)) - 0.144;
      float fromMuzzle = noseDistance(nose + root - p) - 0.001;
      float strand = smoothstep(0.0, 0.022, min(fromLid,fromMuzzle)) * coverage;
      overlap += (1.0-overlap)*strand;
    }
    down += coverage * (1.0-h);
    threads = mix(threads, h*h*(0.4+0.6*fibre), coverage);
    pile = mix(pile, h * (0.45 + 0.8*fibre), coverage);
    density += (1.0-density) * coverage;
  }
  // Short, velvety fur around the mouth softens the transition into the cheeks.
  vec2 snoutUV = (head + vec2(0.0,0.34)) * vec2(1.85,2.9);
  float softMuzzle = 1.0-smoothstep(0.34,1.05,length(snoutUV));
  pile = mix(pile, 0.47, 0.40*face + 0.49*softMuzzle);
  // A fixed softbox lights the pale tips. The undercoat stays cooler in
  // shadow. State colour comes through the fill, not a moving light source.
  vec3 ivoryFur = vec3(1.0,0.957,0.895);
  vec3 shadeFur = vec3(0.62,0.70,0.85);
  vec3 fibreTint = mix(shadeFur,ivoryFur,light) * mix(uPigment,vec3(1),0.18*pile);
  float occlusion = 0.79 + 0.16*tuft + 0.16*locks;
  vec3 fur = fibreTint * (0.46 + 0.32*light) * occlusion * (0.74+0.38*pile);
  fur += ivoryFur * (0.053 + 0.066*light) * pile*pile;
  float fill = 1.0 - smoothstep(0.38,0.94,d);
  fur += mix(vec3(0.94,0.95,1.0),uPigment,0.48)*fill*0.10;
  // Light from the wave scatters through the short hairs on the muzzle.
  vec2 mouthPoint = p - vec2(0.0, 0.39*p.x*p.x);
  vec3 wave = siriFluid(mouthPoint) * uB.x;
  vec3 color = fur + wave;
  if (pixel <= 2.0/64.0) {
    float span = 1.0-smoothstep(0.87,1.06,abs(x));
    // The local pile breaks up the edge where it overlaps the lip.
    float lip = max(line-top, bottom-line) + jaw*(pile-0.47)*0.007;
    float aa = max(pixel,0.008);
    float cavity = (1.0-smoothstep(-aa,aa,lip))*span*smoothstep(0.0,0.11,jaw);
    float spill = exp(-12.0*max(0.0,lip))*span;
    vec2 cheek = vec2(abs(p.x)-0.30, p.y+0.14);
    float fluff = exp(-dot(cheek,cheek)*19.0);
    float jawShade = exp(-25.0*abs(line-bottom+0.046))*span;
    float foldShade = exp(-32.0*abs(line-top-0.018))*span;
    color = fur * (1.0 + 0.31*fluff - 0.20*spill - jaw*(0.105*jawShade+0.08*foldShade));
    vec3 lipTint = mix(uCol[0],uCol[4],0.54);
    float lipLight = exp(-abs(lip)*36.0)*span;
    color += lipTint * ((0.51-0.28*jaw)*lipLight + 0.15*spill) + wave * 0.072;
    float inside = clamp((line-bottom)/max(0.012,top-bottom),0.0,1.0);
    float tongueHeight = 0.33 + 0.09*spread - 0.05*rounded - 0.17*attack;
    float tongue = 1.0-smoothstep(tongueHeight-0.08,tongueHeight+0.12,inside+0.49*x*x);
    vec3 throat = 0.095*uCol[3] + 0.035*uCol[2];
    throat += mix(vec3(1.0,0.40,0.57),uCol[2],0.28)*tongue*0.77;
    throat += wave*(0.08+0.08*tongue);
    throat *= 1.0 - 0.44*smoothstep(0.58,1.0,inside);
    // Two rounded milk teeth sit under the upper lip. Clip them to the
    // opening as the jaw closes, without stretching them with the jaw.
    float toothWidth = 0.051;
    vec2 tooth = vec2(abs(head.x)-toothWidth-0.0035, head.y+0.339);
    vec2 box = abs(tooth) - vec2(toothWidth-0.024,0.027);
    float enamel = length(max(box,vec2(0))) + min(max(box.x,box.y),0.0) - 0.024;
    float visible = (1.0-smoothstep(-aa,aa,enamel)) * smoothstep(0.04,0.25,jaw);
    vec3 ivory = mix(vec3(1.0,0.965,0.91), uCol[0], 0.13);
    ivory *= 0.76 + 0.24*smoothstep(0.0,0.04,top-line);
    throat = mix(throat,ivory,visible);
    color = mix(color,throat,cavity);
    vec2 corner = vec2(abs(head.x)-halfWidth, line);
    color *= 1.0 - 0.16*exp(-dot(corner,corner)*118.0);
    color += uCol[0] * pile * 0.14 * span * exp(-abs(line-bottom+0.07)*18.0);

    // Sculpt the brow, bridge and paired muzzle pads before shading the eyes.
    vec2 pad = vec2(abs(p.x)-0.122, p.y+0.135);
    float muzzle = exp(-dot(pad,pad)*34.0) * (1.0-cavity);
    float bridge = exp(-p.x*p.x*51.0 - 20.0*(p.y-0.09)*(p.y-0.09));
    float brow = exp(-21.0*e.x*e.x-74.0*(e.y-0.168)*(e.y-0.168));
    float hollow = exp(-dot(e,e)*29.0);
    color *= 1.0 - 0.64*hollow;
    color += fur * (0.21*brow + 0.2*bridge + 0.21*muzzle);
    color += uCol[4] * (0.10*muzzle + 0.07*bridge + 0.12*brow) * pile;

    // Diffuse warmth follows the cheek fur as the mouth moves.
    vec2 blush = vec2(abs(p.x)-0.427,p.y+0.095+0.018*jaw);
    float warmth = exp(-40.0*blush.x*blush.x-105.0*blush.y*blush.y);
    color += vec3(0.191,0.045,0.085)*warmth*(0.62+0.69*pile);

    // Slide two curved lids across the eye without deforming its optics.
    vec2 lid = e;
    float arc = sqrt(max(0.0,1.0-e.x*e.x/0.025));
    float seam = -0.059*arc;
    float upper = mix((0.132+0.003*uFace.w)*arc, seam, blink);
    float lower = mix(-0.134*arc, seam, blink);
    float gap = min(upper-e.y,e.y-lower);
    float edge = length(lid*vec2(0.94,1.08)) - 0.149;
    float socket = 1.0 - smoothstep(-pixel, pixel+0.012, edge);
    float eyeMask = socket * smoothstep(-pixel,pixel,gap) * smoothstep(0.0,0.12,uFace.x);
    float fold = exp(-abs(e.y-upper)/max(0.012,pixel));
    vec3 eyelid = fur*(0.78+0.22*arc) + uCol[0]*0.095*arc;
    eyelid *= 1.0 - 0.85*fold;
    color = mix(color,eyelid,socket*blink);
    color *= 1.0-0.42*fold*arc;
    vec2 gaze = vec2(uFace.y-sign(p.x)*0.009, -uFace.z);
    vec2 iris = (lid-gaze)/0.14;
    float pupil = length(iris);
    // The pupil moves behind the corneal reflection. The upper lid shades
    // both layers, while the iris picks up light from the mouth below.
    float irisBand = smoothstep(0.46,0.79,pupil)*(1.0-smoothstep(0.79,1.20,pupil));
    float lidLight = smoothstep(0.0,0.13,upper-lid.y);
    vec3 glass = vec3(0.013,0.018,0.052) + uCol[3]*0.099;
    glass += mix(uCol[1],uCol[0],0.65) * irisBand * (0.09+0.56*lidLight*smoothstep(-0.2,0.8,-iris.y));
    glass += wave*0.27*smoothstep(0.0,0.9,-iris.y);
    vec2 glint = lid/0.145 + vec2(0.32,-0.34);
    glass += uCol[4] * (1.08*(1.0-smoothstep(0.105,0.24,length(glint))) + 0.24*exp(-dot(glint,glint)*5.0));
    glass += uCol[4] * 0.92 * (1.0-smoothstep(0.045,0.12,length(glint-vec2(0.61,-0.22))));
    glass *= 0.76 + 0.24*lidLight;
    color = mix(color, glass, eyeMask);

    // A soft triangular nose nestled in the muzzle, with a shadow underneath.
    vec2 shade = nose + vec2(-0.012,0.04);
    color *= 1.0 - 0.59*exp(-90.0*shade.x*shade.x-240.0*shade.y*shade.y);
    float snout = noseDistance(nose);
    vec2 shine = (nose-vec2(-0.023,0.022))*vec2(17.0,48.0);
    vec3 velvet = vec3(0.039,0.043,0.078) + uCol[1]*0.22*smoothstep(-0.02,0.06,nose.y)
                + uCol[4]*0.23*exp(-dot(shine,shine)) + 0.12*wave + 0.13*uCol[0];
    color = mix(color, velvet, 1.0-smoothstep(-pixel,pixel+0.007,snout));
    color = mix(color, fur * (0.69+0.61*muzzle+0.28*brow), overlap * max(eyeMask, 1.0-smoothstep(-pixel,pixel+0.007,snout)));
  }
  // The grazing light catches individual outer hairs. A broad, faint
  // diffusion beyond them keeps the ghost translucent on the desktop.
  float veil = smoothstep(0.63,1.19,d);
  float back = max(0.0,dot(n,vec3(0.79,0.54,-0.28)));
  vec3 edgeLight = vec3(0.86,0.91,1.0);
  edgeLight = mix(edgeLight,ivoryFur,light);
  float scattering = 0.162 + 0.16*back + 0.054*light;
  float halo = exp(-14.0*pow(abs(d-0.98-0.045*(tuft-0.5)),2.0));
  vec3 aura = edgeLight * halo * scattering * mix(uPigment,vec3(1),0.58);
  float undercoat = 1.0-exp(-0.54*down);
  aura += edgeLight * (0.13*undercoat*veil + 0.055*halo*(0.6+locks));
  float opacity = density * (0.89 - 0.79*veil);
  vec3 glints = edgeLight * threads * (0.025 + veil*(0.23+0.19*back));
  vec3 emitted = color * opacity + aura + glints;
  // Compress only the brightest strands, retaining their tonal separation.
  vec3 highlight = max(emitted - 0.78,vec3(0));
  emitted = min(emitted,vec3(0.78)) + highlight/(1.0+4.55*highlight);
  float alpha = max(opacity, max(emitted.r,max(emitted.g,emitted.b)));
  return clamp(vec4(emitted,alpha),0.0,1.0);
}

void main() {
  vec2 fc = gl_FragCoord.xy;
  float minSide = max(min(uSize.x, uSize.y), 1.0);
  vec2 uv = (2.0 * fc - uSize) / minSide;
  float rad = max(uD.w, 0.05);
  float deform = clamp(uB.w, 0.0, 1.0) * ${MAX_DEFORM};
  float r = length(uv);
  // atan(0, 0) is undefined in GLSL, and the center pixel of an odd-sized canvas hits it.
  vec2 contour = contourWave(r > 0.0001 ? atan(uv.y, uv.x) : 0.0);
  float contourRad = rad * (1.0 + deform * contour.x);
  pixel = 2.0 / (contourRad * minSide);
  tiny = 1.0 - smoothstep(24.0, 64.0, contourRad * minSide);
  // The reference edge is 0.02 radii wide, under a pixel on a small orb, so the
  // limb gets at least a pixel of antialiasing.
  float aa = max(0.01, 1.5 / (contourRad * minSide * 0.5));
  vec3 glow = uCol[5] * uB.y;
  vec4 c;

  if (rad * minSide >= 30.0 && r < contourRad * 1.55) {
    c = plush(uv / contourRad);
  } else if (r > contourRad * (1.0 + aa)) {
    vec3 halo = clamp(glow * exp(-max(r - contourRad, 0.0) / rad * ${GLOW_FALLOFF}), 0.0, 1.0);
    c = vec4(halo, max(halo.r, max(halo.g, halo.b)));
  } else {
    vec2 p = uv / contourRad;
    float pd = length(p);
    float clearFa = 1.0 - smoothstep(0.995, 1.04, pd);
    vec2 radial = r > 0.0001 ? uv / r : vec2(0.0);
    vec2 normal = r > 0.0001 ? normalize(radial - vec2(-radial.y, radial.x) * (rad * deform * contour.y / r)) : vec2(0.0);
    float edgeDepth = max(1.0 - pd, 0.0);
    float depth = clamp(edgeDepth / (0.015 + 0.95 * SHELL_MID_ALPHA), 0.0, 1.0);
    float profile = pow(1.0 - sqrt(max(1.0 - (1.0 - depth) * (1.0 - depth), 0.0)), 0.68);
    vec2 refracted = p - normal * 1.6 * GLASS_OPACITY * profile;
    vec3 fcol = vec3(0.0);
    if (clearFa > 0.0) {
      // One fluid evaluation per channel: dispersion through the glass lens.
      float split = 0.14 * GLOSS * GLASS_OPACITY * profile;
      fcol = vec3(siriFluid(refracted - normal * split).r, siriFluid(refracted).g,
                  siriFluid(refracted + normal * split).b);
    }
    float lum = dot(fcol, vec3(0.213, 0.715, 0.072));
    vec3 clearSat = clamp(vec3(lum) + (fcol - vec3(lum)) * 1.22, 0.0, 1.0);
    // Divided by the exposure applied below, so the body lands as is. The wave
    // is light, so it screens over the body and the threads stay as bright.
    vec3 body = bodyColor(p) / max(uB.x, 0.001);
    vec3 col = mix(body, 1.0 - (1.0 - body) * (1.0 - clearSat), clearFa);

    float surfaceBand = (1.0 - smoothstep(0.0, max(0.026 + 0.055 * SHELL_EDGE_ALPHA, 1.6 * pixel), edgeDepth)) * clearFa;
    float rim = pow(surfaceBand, 1.8) * (1.0 - 0.7 * tiny);
    col = over(col, SHELL_INNER, rim * GLASS_OPACITY * 0.45);
    float dispersion = rim * GLOSS * (0.8 + 0.8 * SHELL_EDGE_ALPHA);
    col = over(col, SHELL_MID, dispersion * lobe(normal, normalize(vec2(0.84, 0.54)), -0.32, 1.8));
    col = over(col, SHELL_EDGE, dispersion * lobe(normal, normalize(vec2(-0.62, -0.78)), -0.28, 2.0));
    col *= 1.0 - rim * (0.015 + 0.15 * SHELL_EDGE_ALPHA) * (0.15 + 0.85 * max(dot(normal, vec2(0.45, -0.89)), 0.0));
    float sheen = clamp(uB.z, 0.0, 2.0);
    col = over(col, SHEEN_COLOR, rim * lobe(normal, normalize(vec2(-0.68, 0.73)), 0.2, 2.8) * sheen * 1.4);
    col = over(col, SPEC_COLOR, rim * lobe(normal, normalize(vec2(0.74, -0.67)), 0.4, 3.6) * sheen);

    float ballA = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, pd);
    col = clamp(col * max(uB.x, 0.0), 0.0, 1.0) * ballA;
    vec3 outside = glow * exp(-max(r - contourRad, 0.0) / rad * ${GLOW_FALLOFF}) * smoothstep(contourRad - 0.005, contourRad + 0.005, r);
    vec3 final = clamp(col + outside, 0.0, 1.0);
    c = vec4(final, clamp(max(ballA, max(final.r, max(final.g, final.b))), 0.0, 1.0));
  }

  // Round, so whatever of the glow is left at the edge fades out as a circle
  // and never shows the canvas's square.
  float fitStart = min(mix(contourRad, 1.0, 0.6), 1.0 - 2.0 / minSide);
  outColor = c * (1.0 - smoothstep(fitStart, 1.0, r));
}`;

const TAU = Math.PI * 2;
// How fast each uW term turns per unit of phase, in uW order: radians, except
// the last (the sweep), which is in turns. Each is kept reduced to its own
// period here in float64, so it stays exact and continuous forever; handing the
// shader the raw phase instead made the wave jitter after about a day, once
// float32 had no fractional digits left for it.
const RATES = [0.37, 0.51, 0.73, 2.4, 1.9, 1.3, 3.2, 0.62, 0.41, 0.23, 0.35];

/** The logo's frame: the speaking wave 37.961 s in, where its drift is half a
 *  turn and the crest is one whole sine, rising on the left and falling on the
 *  right, the threads braided either side. Every orb starts here; the still
 *  marks and the brand art hold it. */
export const MARK_POSE = [1.479, 0.511, 2.579, 3.142, 3.011, 5.367, 2.095, 4.686, 2.998, 2.448, 0.286];

export function advancePhase(w: number[], by: number) {
  for (let i = 0; i < RATES.length; i++) {
    const period = i === RATES.length - 1 ? 1 : TAU;
    w[i] = (w[i]! + by * RATES[i]!) % period;
  }
}

// Per-state targets. The first eight keys are the reference's own uniforms
// (thinking = the siri preset, the rest derived from it); amp..audio extend the
// wave so states read by motion and shape, not by colour alone.
const KEYS = ["speed", "contourDeform", "zoom", "warp", "ridgeAmt", "shade", "exposure", "edgeGlow",
  "amp", "envW", "braid", "core", "pulse", "sweep", "ripple", "breathe", "stutter", "audio", "lift", "hum"] as const;
type Key = (typeof KEYS)[number];
const BASE: Record<Key, number> = { speed: 0.82, contourDeform: 0, zoom: 0.36, warp: 3.2, ridgeAmt: 0.5, shade: 0.12, exposure: 2, edgeGlow: 0,
  amp: 1, envW: 0.9, braid: 0, core: 1, pulse: 0, sweep: 0, ripple: 0, breathe: 0, stutter: 0, audio: 0, lift: 0, hum: 0 };
const CALM = { speed: 0.246, zoom: 0.3384, warp: 1.664, ridgeAmt: 0.24, exposure: 1.36 };
const SPEAKING = { speed: 1, exposure: 2.1, edgeGlow: 0.4, amp: 1.15, audio: 1.25,
  colors: ["#FFD0C8", "#FF7A6B", "#F0463F", "#8C1F24", "#FFF5F3", "#FF6A5E"] };
const IDLE = { ...CALM, speed: 0.12, amp: 0.8, breathe: 1 };
const LISTENING = { speed: 0.14, warp: 1.4, ridgeAmt: 0.45, exposure: 1.8, edgeGlow: 0.3, amp: 0.5, breathe: 0.6, audio: 2.4, lift: 1 };
const THINKING = { speed: 1.35, edgeGlow: 0.25, braid: 1, pulse: 1 };

export const WAVE_ORB_STATES = {
  // The OpenLive logo: the speaking orb mid-sentence, a steady voice (hum) in
  // place of audio, the wave at half pace and breathing.
  mark: { ...SPEAKING, speed: 0.5, hum: 0.7, breathe: 0.5 },
  off: { ...CALM, speed: 0.12, amp: 0.05, core: 0.45, exposure: 0.9,
    colors: ["#5A6272", "#4A5364", "#545B6E", "#414858", "#8A93A6", "#3A4050"] },
  idle: { ...IDLE,
    colors: ["#B6E9F5", "#6498BE", "#C4A5E8", "#505A90", "#FFF6EC", "#83AADE"] },
  connecting: { speed: 0.6, warp: 2, ridgeAmt: 0.35, exposure: 1.6, edgeGlow: 0.15, amp: 0.95, envW: 1.35, ripple: 1,
    colors: ["#CFE0FF", "#7FB0FF", "#9DB8F0", "#5B7FD8", "#FFFFFF", "#5B9DFF"] },
  loading: { speed: 0.75, warp: 2.4, ridgeAmt: 0.4, exposure: 1.7, edgeGlow: 0.15, amp: 1, envW: 1.15, ripple: 0.75,
    colors: ["#CFE0FF", "#7FB0FF", "#9DB8F0", "#5B7FD8", "#FFFFFF", "#5B9DFF"] },
  reconnecting: { speed: 0.5, warp: 1.8, ridgeAmt: 0.3, exposure: 1.05, amp: 0.6, envW: 1.2, ripple: 0.4, stutter: 1,
    colors: ["#8C9AB8", "#6A7FA6", "#7C86A8", "#56628A", "#C0C8D8", "#56628A"] },
  listening: { ...LISTENING,
    colors: ["#FFE3B8", "#FFBE6B", "#FF9E45", "#A85A1E", "#FFF8F0", "#FFB25A"] },
  thinking: { ...THINKING,
    colors: ["#CFE6FF", "#6FB1FF", "#3D8BFF", "#1F4FA8", "#F4F9FF", "#5AA2FF"] },
  // The chat's Reasoning sweep is green: the orb wears it while reasoning streams.
  reasoning: { ...THINKING, speed: 0.9,
    colors: ["#C9FFB5", "#7BEA78", "#45D46A", "#227A55", "#F3FFF1", "#4FD87A"] },
  speaking: SPEAKING,
  acting: { speed: 0.9, edgeGlow: 0.3, amp: 0.95, envW: 0.75, sweep: 1,
    colors: ["#FFB199", "#FF7A6B", "#FF5CB8", "#D94BFF", "#FFF0EC", "#FF6B8A"] },
  error: { ...CALM, speed: 0.2, exposure: 1.2, amp: 0.22, envW: 1.3, core: 0.6,
    colors: ["#C98A8A", "#A86464", "#B07878", "#7E4E56", "#E8CFCF", "#A84848"] },
  // Dictate: Flow's own idle, listening and thinking motion in chartreuse, a hue
  // no Flow phase uses, so the two modes never read as each other.
  dictateIdle: { ...IDLE,
    colors: ["#B9C98A", "#93A65A", "#A7B872", "#6F7F45", "#E3EBC8", "#93A65A"] },
  dictateListening: { ...LISTENING,
    colors: ["#F0FF8C", "#C6F135", "#A8E02A", "#7FBF12", "#FBFFE2", "#C6F135"] },
  dictateProcessing: { ...THINKING,
    colors: ["#FFF59A", "#E2F04A", "#C6F135", "#9FD11A", "#FFFFF0", "#E2F04A"] },
} satisfies Record<string, Partial<Record<Key, number>> & { colors: string[] }>;
export type WaveOrbState = keyof typeof WAVE_ORB_STATES;

/** The share of its canvas the ball's radius takes: the rest is room for the
 *  brightest glow, off the widest bulge of the contour, to fade below one step
 *  of 8-bit alpha before the edge. Any less and the edge cuts it off square. */
export const WAVE_ORB_RADIUS = 1 / (1 + Number(MAX_DEFORM)
  + Math.log(255 * Math.max(...Object.values(WAVE_ORB_STATES).map((s) => (s as Partial<Record<Key, number>>).edgeGlow ?? 0))) / Number(GLOW_FALLOFF));
export type WaveOrbBands = { low: number; mid: number; high: number; all: number };

// Entering a working state snaps in (ease-out-cubic); settling anywhere else eases (smoothstep).
const ACTIVE = new Set<WaveOrbState>(["listening", "thinking", "speaking", "acting", "dictateListening", "dictateProcessing"]);

export const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const srgb = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

const COAT_COLORS: Record<WaveOrbState, string> = {
  mark: "#BDABFF", off: "#A4ACBB", idle: "#FFF4E4",
  connecting: "#A6CEFF", loading: "#A6CEFF", reconnecting: "#B6C5D8",
  listening: "#FFB65C", thinking: "#6FB1FF", reasoning: "#79E888", speaking: "#FF7E70",
  acting: "#FF9FB5", error: "#F08B86", dictateIdle: "#D2DDA9",
  dictateListening: "#C1EF68", dictateProcessing: "#E3EE86",
};
const linearRgb = (h: string) => [1, 3, 5].map(i => lin(parseInt(h.slice(i, i + 2), 16) / 255));
type Frame = { n: number[]; c: number[]; pigment: number[] };
export const TARGETS = Object.fromEntries(Object.entries(WAVE_ORB_STATES).map(([name, s]) => [name, {
  n: KEYS.map((k) => (s as Partial<Record<Key, number>>)[k] ?? BASE[k]),
  // Colours travel in linear light, like the reference.
  c: s.colors.flatMap(linearRgb),
  pigment: linearRgb(COAT_COLORS[name as WaveOrbState]),
}])) as Record<WaveOrbState, Frame>;
const mixArr = (a: number[], b: number[], k: number) => a.map((v, i) => v + (b[i]! - v) * k);
export const mixFrame = (a: Frame, b: Frame, k: number): Frame => ({
  n: mixArr(a.n, b.n, k), c: mixArr(a.c, b.c, k), pigment: mixArr(a.pigment, b.pigment, k),
});
const K = Object.fromEntries(KEYS.map((k, i) => [k, i])) as Record<Key, number>;
const BANDS = ["low", "mid", "high", "all"] as const;

/** Ease both ends of a palette change so repeated phase changes remain fluid.
 * Resting colours settle a little more slowly than active colours. */
export function transitionTo(next: WaveOrbState, reduced: boolean) {
  if (reduced) return { dur: 300, ease: (x: number) => x * x * (3 - 2 * x) };
  return ACTIVE.has(next)
    ? { dur: 900, ease: (x: number) => x * x * (3 - 2 * x) }
    : { dur: 1200, ease: (x: number) => x * x * (3 - 2 * x) };
}

/** A voice's five octave bands (low to high) folded into the orb's three plus an
 *  overall level. Without bands, the level alone drives all four. */
export function voiceBands(bands: number[] | undefined, level: number): WaveOrbBands {
  if (!bands?.length) return { low: level, mid: level, high: level, all: level };
  const b = (i: number) => bands[i] ?? 0;
  return { low: (b(0) + b(1)) / 2, mid: b(2), high: (b(3) + b(4)) / 2, all: Math.max(level, (b(0) + b(1) + b(2) + b(3) + b(4)) / 5) };
}

// A mic's spectrum never reads zero: the room's own noise holds the low bands
// at about 0.6 in silence, and speech lifts them only 0.25 to 0.4 above that,
// which left the orb looking just as excited with nobody talking. Each band's
// floor drops to any quieter reading at once and creeps up over seconds, so the
// gaps between words keep it on the room and a sentence is never taken for it.
// For its first second the floor rises fast: a mic that has just opened ramps
// up from silence, and a floor left down there would read the room as a voice.
// Measured on a MacBook mic against `say` at a speaking level.
const FLOOR_RISE_S = 3, FLOOR_WARM_S = 1, FLOOR_WARM_RISE_S = 0.2;
const MIC_KNEE = 0.04, MIC_GAIN = 6;

/** A voice's bands with the room taken out: 0 in silence, near 1 for speech. */
export function micGate() {
  let floor: number[] | null = null, age = 0;
  return (bands: number[], dt: number) => {
    // An analyser that has not filled yet reads all zeros, which is no room at all.
    if (!bands.some((v) => v > 0)) return bands.map(() => 0);
    const f = (floor ??= [...bands]);
    age += dt;
    const k = 1 - Math.exp(-dt / (age < FLOOR_WARM_S ? FLOOR_WARM_RISE_S : FLOOR_RISE_S));
    return bands.map((v, i) => {
      f[i] = v < f[i]! ? v : f[i]! + (v - f[i]!) * k;
      return Math.min(1, Math.max(0, (v - f[i]! - MIC_KNEE) * MIC_GAIN));
    });
  };
}

/** The glass body's sRGB colour from a palette in sRGB (six rgb triples), at
 *  `lift` 0 (away from the light) to 1 (the upper-left): the shader's bodyColor. */
export const glassBody = (cols: ArrayLike<number>, lift: number) =>
  [0.012, 0.014, 0.024].map((floor, k) => ((cols[9 + k]! * 0.65 + cols[6 + k]! * 0.35) * 0.24 + floor) * (0.7 + 0.75 * lift));

const smooth01 = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
const frac = (x: number) => x - Math.floor(x);

/** A soft disc: solid centre, nothing at the rim, so a feature reads as a glow
 *  rather than a cut-out — the same softness the mouth's wave has. `stretch`
 *  squashes it vertically (the blink, the nose). */
const soft = (ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rgb: string, a: number, stretch = 1) => {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, stretch);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
  g.addColorStop(0, `rgba(${rgb},${a})`);
  g.addColorStop(0.55, `rgba(${rgb},${a})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fill();
  ctx.restore();
};

// Group neighbouring fibres into locks. Geometry is shared by all orbs,
// so a frame only needs to move the tips and tint the layers.
function coatLayer(index: number) {
  const edge = index >= 4;
  const fine = index % 2 === 1;
  const count = edge ? 155 : 225;
  const strands = [];
  let seed = 173 + index;
  const random = () => frac(Math.sin(++seed * 127.1) * 43758.5453);
  for (let i = 0; i < count; i++) {
    const a = TAU * (i + random()) / count;
    const r = edge ? 0.77 + random() * 0.19 : 0.49 + random() * 0.44;
    const x = Math.cos(a), y = Math.sin(a);
    if (!edge && r < 0.52 + 0.09 * Math.abs(y)) continue;
    const bend = 0.15 * Math.sin(7 * a + r * 4) + 0.1 * (random() - 0.5) + 0.14 * x;
    const end = edge ? 1.01 + random() * 0.13 + 0.035 * Math.sin(13 * a) : r + 0.22;
    for (let j = 0; j < (fine ? 7 : 4); j++) {
      const offset = (random() - 0.5) * 0.115;
      const root = r - random() * (edge ? 0.28 : 0.105);
      const tip = end - random() * 0.17 + (fine ? 0.06 : 0);
      const drift = bend + offset * 0.45;
      const mid = (root + tip) / 2;
      strands.push({
        x: x * root - y * offset, y: y * root + x * offset,
        mx: x * mid - y * (offset + bend), my: y * mid + x * (offset + bend),
        tx: x * tip - y * drift, ty: y * tip + x * drift,
      });
    }
  }
  return strands;
}

let flatCoat: ReturnType<typeof coatLayer>[] | undefined;

// Exact damped spring step, independent of the display refresh rate.
export function coatSpring() {
  let lift = 0, speed = 0;
  return (target: number, dt: number, still = false) => {
    if (still) { lift = speed = 0; return 0; }
    const offset = lift - target;
    const decay = Math.exp(-10 * dt);
    const c = Math.cos(12 * dt), s = Math.sin(12 * dt) / 12;
    lift = target + decay * (offset * c + (speed + 10 * offset) * s);
    speed = decay * (speed * c - (10 * speed + 244 * offset) * s);
    return lift;
  };
}

// The audio analyser reports RMS and broad spectral bands, not phonemes.
// Follow syllable attacks quickly, with a little more inertia on closure.
export function articulation() {
  let jaw = 0, round = 0, spread = 0, follow = 0;
  return (bands: WaveOrbBands, level: number, dt: number, still = false) => {
    const { low, mid, high } = bands;
    const strength = smooth01((Math.sqrt(Math.max(0, level)) - 0.13) / 0.76);
    const total = Math.max(0.1, low + mid + high);
    const bass = smooth01(((low - mid) / total - 0.015) * 4.5);
    const bright = smooth01(((mid + high - low) / total + 0.01) * 2.4);
    const hiss = smooth01((high - 0.5 * low) / total * 2);
    const opening = strength * (1 - 0.64 * hiss - 0.16 * bass - 0.10 * bright);
    // Lip shaping can begin on a quiet consonant before the jaw opens.
    const lips = Math.sqrt(strength);
    const move = (a: number, b: number, tau: number) => a + (b - a) * (1 - Math.exp(-dt / tau));
    jaw = move(jaw, opening, opening > jaw ? 0.036 : 0.053);
    round = move(round, lips * bass, 0.056);
    spread = move(spread, lips * bright, 0.060);
    follow = move(follow, opening, 0.114);
    if (still) jaw = round = spread = follow = 0;
    return { jaw, round, spread, follow };
  };
}

export function expression(t: number, voice: number, state?: WaveOrbState) {
  // Brief glances with long holds and an occasional double blink.
  const phase = t % 13;
  // Vary the timing per interval without randomising each rendered frame.
  const interval = Math.floor(t / 4.5);
  const local = t - interval * 4.5;
  const start = 2.4 + 1.14 * Math.sin(interval * 2.37);
  const blink = (at: number) => smooth01((local - at) / 0.068)
    - smooth01((local - at - 0.104) / (0.136 + 0.027 * Math.sin(interval * 1.9)));
  const double = Math.cos(interval * 2.73) < -0.88;
  const open = 1 - blink(start) - (double ? blink(start + 0.32) : 0);
  const glance = (start: number, end: number) =>
    smooth01((phase - start) / 0.29) - smooth01((phase - end) / 0.38);
  const left = glance(1.3, 2.45), right = glance(4.6, 5.4), up = glance(8.7, 10.1);
  const sleepy = state === "idle" || state === "off";
  const thinking = state === "thinking" || state === "dictateProcessing";
  return {
    open: open * (sleepy ? 0.64 + 0.1 * Math.sin(t * 0.55) : 1),
    x: (right - left + 0.55 * up) * (thinking ? 0.075 : 0.038) + 0.005 * Math.sin(2.1 * t),
    y: -0.029 * up + 0.013 * left - 0.005 * voice + (thinking ? -0.013 * Math.sin(t * 0.9) : 0),
  };
}

export function decorate(ctx: CanvasRenderingContext2D, w: number, h: number, radius: number, cols: Float32Array, t: number, voice = 0) {
  const diam = radius * Math.min(w, h);
  if (diam < 30) return;
  const R = diam / 2;
  const color = (i: number, gain = 1) =>
    [0, 1, 2].map(k => Math.round(cols[i * 3 + k]! * 255 * gain)).join(",");
  const ink = color(4), tint = color(1), shade = color(2, 0.48);
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.scale(R, R);
  const undercoat = ctx.createRadialGradient(0, 0, 0.42, 0, 0, 1.19);
  undercoat.addColorStop(0, `rgba(${shade},0)`);
  undercoat.addColorStop(0.48, `rgba(${shade},0.72)`);
  undercoat.addColorStop(0.74, `rgb(${shade})`);
  undercoat.addColorStop(1, `rgba(${tint},0)`);
  ctx.fillStyle = undercoat;
  ctx.fillRect(-1.2, -1.2, 2.4, 2.4);
  ctx.lineCap = "round";
  flatCoat ??= Array.from({ length: 8 }, (_, i) => coatLayer(i));
  flatCoat.forEach((strands, i) => {
    const fine = i % 2 === 1;
    const light = i % 4 >= 2;
    const alpha = [0.16, 0.11, 0.085, 0.08, 0.32, 0.34, 0.17, 0.24][i]!;
    ctx.strokeStyle = `rgba(${light ? (fine ? ink : tint) : (fine ? tint : "13,16,43")},${alpha})`;
    ctx.lineWidth = fine ? 0.005 : 0.033;
    ctx.beginPath();
    for (const s of strands) {
      ctx.moveTo(s.x, s.y);
      ctx.quadraticCurveTo(s.mx, s.my, s.tx, s.ty);
    }
    ctx.stroke();
  });
  if (diam < 64) { ctx.restore(); return; }

  const gaze = expression(t, voice);
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(side * 0.34, -0.235 - voice * 0.016);
    ctx.scale(1, gaze.open * (1 + 0.08 * voice));
    soft(ctx, 0, 0, 0.235, "9,11,30", 0.68);
    soft(ctx, 0, 0, 0.195, tint, 0.88, 1.1);
    const iris = ctx.createLinearGradient(0, -0.15, 0, 0.15);
    iris.addColorStop(0, "#11132b");
    iris.addColorStop(0.53, `rgb(${shade})`);
    iris.addColorStop(0.89, `rgb(${tint})`);
    iris.addColorStop(1, `rgb(${ink})`);
    ctx.fillStyle = iris;
    ctx.beginPath();
    ctx.ellipse(0, 0, 0.14, 0.155, 0, 0, TAU);
    ctx.fill();
    const px = gaze.x - side * 0.012, py = gaze.y - 0.008;
    soft(ctx, px, py, 0.126, "5,7,23", 1, 1.09);
    soft(ctx, px * 0.55 - 0.045, py * 0.55 - 0.057, 0.047, ink, 1);
    soft(ctx, px * 0.55 + 0.046, py * 0.55 - 0.015, 0.019, ink, 0.88);
    ctx.restore();
  }

  // A rounded triangular nose with the same reflected light as the eyes.
  soft(ctx, 0, 0.025, 0.133, tint, 0.42, 0.69);
  const nose = ctx.createLinearGradient(0, -0.04, 0, 0.085);
  nose.addColorStop(0, `rgb(${tint})`);
  nose.addColorStop(0.55, "#161932");
  nose.addColorStop(1, "#080b1c");
  ctx.fillStyle = nose;
  ctx.beginPath();
  ctx.moveTo(-0.085, 0.01);
  ctx.bezierCurveTo(-0.1, -0.055, 0.1, -0.055, 0.085, 0.01);
  ctx.bezierCurveTo(0.075, 0.046, 0.027, 0.083, 0, 0.083);
  ctx.bezierCurveTo(-0.027, 0.083, -0.075, 0.046, -0.085, 0.01);
  ctx.fill();
  soft(ctx, -0.018, -0.009, 0.037, ink, 0.8, 0.39);
  ctx.restore();
}

// Without WebGL2 (no GPU, a blocklisted driver, a lost context) the orb keeps
// its glass disc and a still wave in the state's colours, and still cross-fades.
function drawFlat(ctx: CanvasRenderingContext2D, w: number, h: number, radius: number, cols: Float32Array, amp: number, envW: number, glow: number, t: number) {
  const rgb = (i: number, a = 1) => `rgba(${[0, 1, 2].map((k) => Math.round(cols[i * 3 + k]! * 255))},${a})`;
  const r = (radius * Math.min(w, h)) / 2, cx = w / 2, cy = h / 2;
  // The same mouth the shader draws: the wave rides down and narrows, once the
  // ball is past icon size (the shader's tiny ramp, 24 to 64 device px across).
  const mouth = smooth01((radius * Math.min(w, h) - 24) / 40);
  const my = cy + 0.34 * r * mouth;
  const wide = Math.min(r, (0.86 * r) / Math.max(envW, 0.5));
  const half = wide + (0.6 * r - wide) * mouth, lift = 0.3 * r * Math.max(amp, 0.05) * (1 - 0.6 * mouth);
  ctx.clearRect(0, 0, w, h);
  if (glow > 0) {
    const g = ctx.createRadialGradient(cx, cy, r, cx, cy, r * 1.25);
    g.addColorStop(0, rgb(5, Math.min(1, glow)));
    g.addColorStop(1, rgb(5, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  // The shader's smoothstep lift, from the lower-right to the upper-left.
  const dx = r * 0.566529, dy = r * 0.824042;
  const body = ctx.createLinearGradient(cx + dx, cy + dy, cx - dx, cy - dy);
  for (const [at, lift] of [[0, 0], [0.25, 0.15625], [0.5, 0.5], [0.75, 0.84375], [1, 1]] as const)
    body.addColorStop(at, `rgb(${glassBody(cols, lift).map((v) => Math.round(Math.min(1, v) * 255))})`);
  ctx.fillStyle = body;
  ctx.fill();
  ctx.clip();
  const spectrum = ctx.createLinearGradient(cx - half, 0, cx + half, 0);
  [0, 2, 4, 1, 3].forEach((c, i) => spectrum.addColorStop(i / 4, rgb(c)));
  const env = (x: number) => Math.cos((Math.PI / 2) * x) ** 2;
  ctx.filter = `blur(${Math.max(0.5, r * 0.06)}px)`;
  ctx.beginPath();
  for (let i = 0; i <= 24; i++) ctx.lineTo(cx - half + (2 * half * i) / 24, my - lift * env(1 - (2 * i) / 24));
  for (let i = 24; i >= 0; i--) ctx.lineTo(cx - half + (2 * half * i) / 24, my + 0.55 * lift * env(1 - (2 * i) / 24));
  ctx.fillStyle = spectrum;
  ctx.fill();
  ctx.filter = "none";
  const core = ctx.createLinearGradient(cx - half, 0, cx + half, 0);
  core.addColorStop(0, rgb(4, 0));
  core.addColorStop(0.5, rgb(4, 0.9));
  core.addColorStop(1, rgb(4, 0));
  ctx.fillStyle = core;
  ctx.fillRect(cx - half, my - Math.max(0.5, r * 0.02), 2 * half, Math.max(1, r * 0.04));
  ctx.restore();
  ctx.beginPath();
  ctx.arc(cx, cy, r - 0.5, 0, TAU);
  ctx.strokeStyle = "rgba(255,255,255,0.35)";
  ctx.lineWidth = Math.max(1, r * 0.025);
  ctx.stroke();
  decorate(ctx, w, h, radius, cols, t);
}

type Orb = { visible: boolean; w: number; h: number; dirty: boolean; wants(): boolean; draw(now: number, dt: number, live: boolean): void };
type Uniform = "uPigment" | "uMouth" | "uCoat" | "uFace" | "uSize" | "uW" | "uA" | "uB" | "uC" | "uD" | "uCol";
const orbs = new Set<Orb>();
let gl: WebGL2RenderingContext | null = null, glCanvas: HTMLCanvasElement | null = null;
let prog: WebGLProgram | null = null, loc: Record<Uniform, WebGLUniformLocation | null> | null = null;
let raf = 0, last = 0, warned = false, paused = false;

function build(g: WebGL2RenderingContext) {
  const shader = (type: number, src: string) => {
    const s = g.createShader(type)!;
    g.shaderSource(s, src);
    g.compileShader(s);
    if (!g.getShaderParameter(s, g.COMPILE_STATUS) && !g.isContextLost()) throw new Error(g.getShaderInfoLog(s) ?? "compile failed");
    return s;
  };
  const p = g.createProgram();
  g.attachShader(p, shader(g.VERTEX_SHADER, VERT));
  g.attachShader(p, shader(g.FRAGMENT_SHADER, FRAG));
  g.linkProgram(p);
  if (!g.getProgramParameter(p, g.LINK_STATUS)) {
    if (!g.isContextLost()) console.error("wave-orb:", g.getProgramInfoLog(p));
    return;
  }
  g.useProgram(p);
  g.bindVertexArray(g.createVertexArray());
  loc = Object.fromEntries((["uPigment", "uMouth", "uCoat", "uFace", "uSize", "uW", "uA", "uB", "uC", "uD", "uCol"] as const).map((n) => [n, g.getUniformLocation(p, n)])) as typeof loc;
  prog = p;
}

const isLive = () => !!prog && !!gl && !gl.isContextLost();
const redraw = () => { for (const o of orbs) o.dirty = true; kick(); };
const onVisibility = () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else kick(); };

function ensureGL() {
  if (gl || glCanvas) return;
  document.addEventListener("visibilitychange", onVisibility);
  const c = glCanvas = document.createElement("canvas");
  // A context torn down by destroy() reports its loss after the next one may
  // already be up, so only the current canvas may touch the shared state.
  c.addEventListener("webglcontextlost", (e) => { e.preventDefault(); if (glCanvas === c) { prog = null; redraw(); } });
  c.addEventListener("webglcontextrestored", () => {
    if (glCanvas !== c || !gl) return;
    try { build(gl); } catch (err) { console.error("wave-orb:", err); }
    redraw();
  });
  gl = c.getContext("webgl2", { premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
  if (!gl) {
    if (!warned) console.warn("wave-orb: WebGL2 unavailable, drawing the flat fallback");
    warned = true;
    return;
  }
  try { build(gl); } catch (err) { console.error("wave-orb:", err); }
}

function kick() {
  if (raf || paused || document.hidden || ![...orbs].some((o) => o.visible && o.wants())) return;
  last = 0;
  raf = requestAnimationFrame(frame);
}

/** Holds every orb on the page still, for a window that is hidden but not
 *  `document.hidden`. Resuming picks the wave up where it stopped. */
export function pauseWaveOrbs(on: boolean) {
  paused = on;
  if (on) { cancelAnimationFrame(raf); raf = 0; } else kick();
}

function frame(now: number) {
  raf = 0;
  const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
  last = now;
  const live = isLive();
  let more = false;
  for (const o of orbs) {
    if (!o.visible || !o.wants()) continue;
    paint(o, now, dt, live);
    more ||= o.wants();
  }
  if (more) raf = requestAnimationFrame(frame);
}

function paint(o: Orb, now: number, dt: number, live: boolean) {
  if (!o.w || !o.h) return;
  if (live && glCanvas!.width < o.w) glCanvas!.width = o.w;
  if (live && glCanvas!.height < o.h) glCanvas!.height = o.h;
  o.draw(now, dt, live);
}

// Supersample full faces at standard DPI. Do not inflate icons past the
// shader's face threshold or supersample beyond the GPU budget on large calls.
export function orbPixelRatio(width: number, height: number, radius: number, dpr: number) {
  const native = Math.min(dpr, Math.max(2, Math.min(3, 1536 / Math.max(width, height))));
  if (Math.min(width, height) * radius < 63) return Math.min(dpr, 2);
  return Math.max(native, Math.min(2, 1024 / Math.max(width, height)));
}

/** `still` draws one frame per change (size, state) and then costs nothing:
 *  for small marks that should look like the orb without running it. */
export function createWaveOrb(canvas: HTMLCanvasElement, { state = "idle" as WaveOrbState, radius = WAVE_ORB_RADIUS, still = false, supersample = false } = {}) {
  ensureGL();
  const ctx = canvas.getContext("2d")!;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let from = TARGETS[state], to = from, name = state, start = 0, dur = 0, ease = (x: number) => x;
  const target: WaveOrbBands = { low: 0, mid: 0, high: 0, all: 0 };
  const band: WaveOrbBands = { low: 0, mid: 0, high: 0, all: 0 };
  const w = [...MARK_POSE];
  // Seconds this orb has drawn for, paused time excluded, so breathing resumes where it stopped.
  let clock = 0;
  const spring = coatSpring();
  const articulate = articulation();
  let rms = 0;
  const cols = new Float32Array(18);
  const calm = () => still || motion.matches;
  // Held by its owner while something covers it: no frames at all, not just still ones.
  let held = false;

  const current = (now: number) => mixFrame(from, to, dur ? ease(Math.min(1, Math.max(0, (now - start) / dur))) : 1);

  const o: Orb = {
    visible: true, w: 0, h: 0, dirty: true,
    // The flat fallback holds still, so it too redraws only on a change.
    wants: () => !held && (o.dirty || (!calm() && isLive())),
    draw(now, dt, live) {
      const { n, c, pigment } = current(now);
      const reduced = calm();
      // One frame past the end, so a transition never rests short of its target.
      o.dirty = now < start + dur;
      for (const b of BANDS) {
        const tau = target[b] > band[b] ? 0.07 : 0.24;
        band[b] += (target[b] - band[b]) * (1 - Math.exp(-dt / tau));
      }
      // The reference's audio rules (speed, separation, contour, shimmer,
      // exposure) with its siri strength, plus amplitude so the wave rides the voice.
      const s = 0.8 * n[K.audio]!;
      // Reduced motion drops the audio, which only moves the orb; a steady hum stays.
      const level = (b: (typeof BANDS)[number]) => Math.max(reduced ? 0 : band[b], n[K.hum]!);
      const low = level("low"), mid = level("mid"), high = level("high"), all = level("all");
      const rule = (v: number, add: number, prop: number, cap: number, level: number) =>
        Math.min(Math.max(cap, v), v * (1 + prop * level * s) + add * level * s);
      // `lift` is for a state that rests almost still, so a voice has to add
      // motion rather than scale the little there is.
      const lift = s > 0 ? n[K.lift]! : 0;
      const speed = rule(n[K.speed]!, 0, 0.7, 5, all) + lift * 1.2 * all;
      const warp = rule(n[K.warp]!, 0.85, 0, 7, mid) + lift * 2 * mid;
      const contour = rule(n[K.contourDeform]!, 0.075, 0, 1, low);
      const sheen = rule(0.28, 0.16, 0, 2, high);
      const exposure = rule(n[K.exposure]!, 0, 0.12, 4, all);
      if (!reduced) clock += dt;
      let amp = n[K.amp]! * Math.min(1.8 + lift * 1.6, 1 + s * (0.7 * low + 0.4 * all));
      let rate = 0;
      if (!reduced) {
        rate = 1;
        amp *= 1 + n[K.breathe]! * 0.16 * Math.sin(clock * 0.8);
      }
      if (n[K.stutter]! > 0 && !reduced) {
        const h = Math.abs(Math.sin(Math.floor(clock / 0.13) * 91.7) * 437.5) % 1;
        rate *= 1 + n[K.stutter]! * (h < 0.45 ? -1 : 1.3);
        amp *= 1 + n[K.stutter]! * (h - 0.5) * 0.6;
      }
      // Phase integrates speed over time, so a change of speed never makes the wave skip.
      advancePhase(w, dt * Math.max(speed, 0) * rate);
      for (let i = 0; i < 18; i++) cols[i] = srgb(c[i]!);
      if (!live) return drawFlat(ctx, o.w, o.h, radius, cols, n[K.amp]!, n[K.envW]!, n[K.edgeGlow]!, 0);
      const g = gl!, l = loc!;
      g.viewport(0, 0, o.w, o.h);
      g.uniform2f(l.uSize, o.w, o.h);
      g.uniform1fv(l.uW, w);
      g.uniform4f(l.uA, n[K.zoom]!, warp, n[K.ridgeAmt]!, n[K.shade]!);
      g.uniform4f(l.uB, exposure, n[K.edgeGlow]!, sheen, contour);
      g.uniform4f(l.uC, amp, n[K.envW]!, n[K.braid]!, n[K.core]!);
      g.uniform4f(l.uD, n[K.pulse]!, n[K.sweep]!, n[K.ripple]!, radius);
      const voice = name === "speaking" && !reduced ? band.all : 0;
      const gaze = expression(reduced ? 0 : clock, voice, name);
      const time = reduced ? 0 : (clock * 0.66) % (TAU * 10);
      const breath = Math.sin(1.5 * time + 0.23 * Math.sin(0.7 * time));
      const mouth = articulate(target, name === "speaking" ? rms : 0, dt, reduced);
      g.uniform4f(l.uMouth, mouth.jaw, mouth.round, mouth.spread, mouth.follow);
      g.uniform3f(l.uPigment, srgb(pigment[0]!), srgb(pigment[1]!), srgb(pigment[2]!));
      g.uniform3f(l.uCoat, time, breath, spring(voice, dt, reduced));
      g.uniform4f(l.uFace, gaze.open, gaze.x, gaze.y, voice);
      g.uniform3fv(l.uCol, cols);
      g.drawArrays(g.TRIANGLES, 0, 3);
      ctx.clearRect(0, 0, o.w, o.h);
      ctx.drawImage(glCanvas!, 0, glCanvas!.height - o.h, o.w, o.h, 0, 0, o.w, o.h);
    },
  };

  // The device-pixel box also reports a move to a screen of another density,
  // which the CSS box alone never does.
  const ro = new ResizeObserver(([e]) => {
    const dpr = devicePixelRatio || 1;
    const { width, height } = e!.contentRect;
    const ratio = supersample && isLive() ? orbPixelRatio(width, height, radius, dpr) : Math.min(dpr, 2);
    const cap = ratio / dpr;
    const px = e!.devicePixelContentBoxSize?.[0];
    const w = Math.max(1, Math.round((px ? px.inlineSize : e!.contentRect.width * dpr) * cap));
    const h = Math.max(1, Math.round((px ? px.blockSize : e!.contentRect.height * dpr) * cap));
    if (w === o.w && h === o.h) return;
    o.w = canvas.width = w;
    o.h = canvas.height = h;
    // Resizing blanks the canvas, and this runs after the frame's rAF, so waiting
    // for the next one would flash an empty frame.
    if (o.visible) paint(o, performance.now(), 0, isLive());
    else o.dirty = true;
    kick();
  });
  try { ro.observe(canvas, { box: "device-pixel-content-box" }); } catch { ro.observe(canvas); }
  const io = new IntersectionObserver(([e]) => { o.visible = e!.isIntersecting; kick(); });
  io.observe(canvas);
  const onMotion = () => { o.dirty = true; kick(); };
  motion.addEventListener("change", onMotion);
  orbs.add(o);

  return {
    setState(next: WaveOrbState) {
      if (next === name || !TARGETS[next]) return;
      const now = performance.now();
      from = current(now);
      to = TARGETS[next];
      name = next;
      start = now;
      ({ dur, ease } = transitionTo(next, motion.matches));
      o.dirty = true;
      kick();
    },
    hold(on: boolean) {
      held = on;
      if (!on) kick();
    },
    setBands(b: Partial<WaveOrbBands>, level = b.all ?? 0) {
      rms = Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 0;
      for (const k of BANDS) { const v = b[k]; target[k] = v !== undefined && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0; }
    },
    destroy() {
      ro.disconnect();
      io.disconnect();
      motion.removeEventListener("change", onMotion);
      orbs.delete(o);
      if (orbs.size) return;
      cancelAnimationFrame(raf);
      raf = 0;
      document.removeEventListener("visibilitychange", onVisibility);
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
      gl = glCanvas = prog = loc = null;
    },
  };
}
export type WaveOrb = ReturnType<typeof createWaveOrb>;
