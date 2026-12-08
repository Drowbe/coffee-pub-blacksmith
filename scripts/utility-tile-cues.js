// ==================================================================
// ===== UTILITY-TILE-CUES.JS =======================================
// ==================================================================
// What a tile's cue looks like: one additive mesh over the tile's art, drawn by one shader. It reads the art's
// shape from its alpha, so every animation follows the picture and not the rectangle, and it adds a warm light
// of its own, so dark art still shows. Pure PIXI: when and for whom is manager-tile-interactions.js.

export const CUE_ANIMATIONS = { pulse: 'Pulse', glint: 'Glint', outline: 'Outline glow', sparkles: 'Sparkles' };

const MODES = Object.keys(CUE_ANIMATIONS);

/** Room around the art for the outline glow, in map pixels. */
const PAD = 16;

const VERTEX = `
attribute vec2 aVertexPosition;
attribute vec2 aUv;
uniform mat3 translationMatrix;
uniform mat3 projectionMatrix;
varying vec2 vUv;
void main() {
    vUv = aUv;
    gl_Position = vec4((projectionMatrix * translationMatrix * vec3(aVertexPosition, 1.0)).xy, 0.0, 1.0);
}`;

const FRAGMENT = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uSampler;
uniform vec4 uFrame;   // where the art sits in its texture: x, y, width, height, as fractions
uniform vec2 uSize;    // the art's size on the map, in pixels
uniform float uTime;
uniform float uMode;   // 0 pulse, 1 glint, 2 outline, 3 sparkles
uniform float uHover;

const vec3 WARM = vec3(1.0, 0.82, 0.45);

vec4 art(vec2 uv) {
    if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec4(0.0);
    return texture2D(uSampler, uFrame.xy + uv * uFrame.zw);
}

float hash(vec2 p) {
    return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
    vec4 here = art(vUv);
    vec3 own = here.rgb * here.a;
    vec3 light = vec3(0.0);

    if (uMode < 0.5) {
        // Pulse: the art brightens and fades, without a pause.
        float wave = 0.5 - 0.5 * cos(uTime * 3.9);
        light = (own * 0.35 + WARM * here.a * 0.24) * wave;
    } else if (uMode < 1.5) {
        // Glint: a thin, soft streak crosses from corner to corner, then waits.
        float along = (vUv.x * uSize.x + vUv.y * uSize.y) / (uSize.x + uSize.y);
        float sweep = mod(uTime, 4.0) / 1.2 * 1.4 - 0.2;
        float band = 1.0 - smoothstep(0.0, 0.055, abs(along - sweep));
        light = WARM * band * here.a * 0.45;
    } else if (uMode < 2.5) {
        // Outline glow: light just outside the art's shape.
        float near = 0.0;
        float far = 0.0;
        for (int i = 0; i < 16; i++) {
            float angle = float(i) * 0.3926991;
            vec2 offset = vec2(cos(angle), sin(angle)) / uSize;
            near = max(near, art(vUv + offset * 5.0).a);
            far = max(far, art(vUv + offset * 12.0).a);
        }
        float halo = max(near, far * 0.45) * (1.0 - here.a);
        light = WARM * halo * (0.75 + 0.25 * sin(uTime * 3.0));
    } else {
        // Sparkles: small four-point stars that blink on the art, one to a cell of the map.
        vec2 point = vUv * uSize;
        vec2 cell = floor(point / 26.0);
        float turn = uTime * 0.8 + hash(cell);
        vec2 jitter = vec2(hash(cell + 17.0), hash(cell + 31.0));
        vec2 centre = (cell + 0.35 + 0.3 * jitter) * 26.0;
        float twinkle = pow(max(0.0, sin(fract(turn) * 3.14159)), 4.0);
        float lit = step(0.4, hash(cell + floor(turn) * 7.0));
        vec2 d = abs(point - centre);
        float star = max(0.0, 1.0 - (d.x / 1.5 + d.y / 8.0))
            + max(0.0, 1.0 - (d.y / 1.5 + d.x / 8.0))
            + max(0.0, 1.0 - length(d) / 3.5);
        light = vec3(1.0, 0.95, 0.8) * clamp(star, 0.0, 1.0) * twinkle * lit * step(0.5, art(centre / uSize).a);
    }

    light += own * 0.3 * uHover;
    gl_FragColor = vec4(light, max(light.r, max(light.g, light.b)));
}`;

export class TileCue {
    /** @param {PIXI.Container} parent - The layer to draw on */
    constructor(parent) {
        this.shader = PIXI.Shader.from(VERTEX, FRAGMENT, {
            uSampler: PIXI.Texture.EMPTY,
            uFrame: new Float32Array(4),
            uSize: new Float32Array(2),
            uTime: 0,
            uMode: 0,
            uHover: 0
        });
        this.shape = '';
        this.mesh = new PIXI.Mesh(new PIXI.Geometry()
            .addAttribute('aVertexPosition', new Float32Array(8), 2)
            .addAttribute('aUv', new Float32Array(8), 2)
            .addIndex([0, 1, 2, 0, 2, 3]), this.shader);
        this.mesh.blendMode = PIXI.BLEND_MODES.ADD;
        this.mesh.eventMode = 'none';
        parent.addChild(this.mesh);
    }

    get destroyed() {
        return this.mesh.destroyed;
    }

    /**
     * Lay the cue over the art as it is now.
     * @param {object} source - The tile's mesh: `texture`, `position`, `anchor`, `scale`, `rotation`
     * @param {{ animation: string, hovered: boolean, time: number }} state - `time` in seconds
     */
    update(source, { animation, hovered, time }) {
        const { texture, anchor, scale } = source;
        const { width, height, frame, baseTexture } = texture;
        const scaleX = Math.abs(scale.x) || 1;
        const scaleY = Math.abs(scale.y) || 1;

        const shape = `${width}|${height}|${anchor.x}|${anchor.y}|${scaleX}|${scaleY}`;
        if (shape !== this.shape) {
            this.shape = shape;
            const padX = PAD / scaleX;
            const padY = PAD / scaleY;
            const left = (-anchor.x * width) - padX;
            const right = ((1 - anchor.x) * width) + padX;
            const top = (-anchor.y * height) - padY;
            const bottom = ((1 - anchor.y) * height) + padY;
            const u = padX / width;
            const v = padY / height;
            const positions = this.mesh.geometry.getBuffer('aVertexPosition');
            positions.update(new Float32Array([left, top, right, top, right, bottom, left, bottom]));
            const uvs = this.mesh.geometry.getBuffer('aUv');
            uvs.update(new Float32Array([-u, -v, 1 + u, -v, 1 + u, 1 + v, -u, 1 + v]));
        }

        this.mesh.position.copyFrom(source.position);
        this.mesh.scale.copyFrom(scale);
        this.mesh.rotation = source.rotation;

        const uniforms = this.shader.uniforms;
        uniforms.uSampler = texture;
        uniforms.uFrame.set([frame.x / baseTexture.width, frame.y / baseTexture.height, frame.width / baseTexture.width, frame.height / baseTexture.height]);
        uniforms.uSize.set([width * scaleX, height * scaleY]);
        uniforms.uTime = time % 600;
        uniforms.uMode = Math.max(0, MODES.indexOf(animation));
        uniforms.uHover = hovered ? 1 : 0;
    }

    destroy() {
        if (!this.mesh.destroyed) this.mesh.destroy();
    }
}
