/**
 * WebGL plumbing shared by the two globes: compiling a program, and keeping the four maps of
 * Earth (day, night lights, relief + water, clouds) on texture units 0 to 3.
 */
import { subscribeEarthTextures } from './earthTextures.js';

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  if (import.meta.env?.DEV) console.error(gl.getShaderInfoLog(shader));
  gl.deleteShader(shader);
  return null;
}

/** A linked program, or null when the driver refuses the shaders. */
export function program(gl, vertexSource, fragmentSource) {
  const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
  if (!vertex || !fragment) return null;
  const linked = gl.createProgram();
  gl.attachShader(linked, vertex);
  gl.attachShader(linked, fragment);
  gl.linkProgram(linked);
  // Once linked the program keeps what it needs; the shader objects can go.
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (gl.getProgramParameter(linked, gl.LINK_STATUS)) return linked;
  if (import.meta.env?.DEV) console.error(gl.getProgramInfoLog(linked));
  gl.deleteProgram(linked);
  return null;
}

/** Explicit texture gradients: with them the map has no seam at the date line. */
export function hasGradients(gl) {
  return Boolean(gl.getExtension('OES_standard_derivatives') && gl.getExtension('EXT_shader_texture_lod'));
}

/** The locations of a list of uniforms, by name. */
export function uniforms(gl, linked, names) {
  return Object.fromEntries(names.map((name) => [name, gl.getUniformLocation(linked, name)]));
}

/** Is this the name of a renderer that computes every pixel on the processor? */
export const isSoftwareRenderer = (name) => /swiftshader|llvmpipe|software|basic render/i.test(name);

/**
 * Without a graphics card the processor computes every pixel of the shader, a full-window
 * frame takes it a good part of a second, and the page waits for it. A globe is then drawn
 * with at most this many pixels and stretched to its box: softer, and several times quicker.
 */
export const SOFTWARE_PIXELS = 420_000;

/**
 * How many canvas pixels to draw per CSS pixel, for a box of the given size:
 * the screen's own density (at most `most`) on a graphics card, the budget above without one.
 */
export function pixelScale({ software, width, height, most = 2 }) {
  const density = Math.min(window.devicePixelRatio || 1, most);
  if (!software) return density;
  return Math.min(density, Math.sqrt(SOFTWARE_PIXELS / Math.max(1, width * height)));
}

const UNIT = { day: 0, night: 1, aux: 2, clouds: 3 };
// What each unit shows for the instant before its map arrives: deep ocean, no lights, flat sea, clear sky.
const PLACEHOLDER = { day: [14, 52, 118, 255], night: [0, 0, 0, 255], aux: [128, 128, 255, 255], clouds: [0, 0, 0, 255] };

/**
 * Puts the maps of Earth on texture units 0..3 and keeps them current: the small maps that
 * ship inside the bundle arrive at once, the 4K ones replace them when they have loaded.
 *
 *   onChange(slot)  called each time a map is uploaded, so the caller can redraw
 *
 * Returns { restore, dispose }: restore() uploads everything again after a lost context.
 */
export function earthMaps(gl, onChange) {
  const anisotropic =
    gl.getExtension('EXT_texture_filter_anisotropic') ||
    gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic') ||
    gl.getExtension('MOZ_EXT_texture_filter_anisotropic');
  const maxAnisotropy = anisotropic ? Math.min(8, gl.getParameter(anisotropic.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 4) : 0;
  const maxSize = Math.min(4096, Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096);
  let disposed = false;

  const textures = {};
  for (const slot of Object.keys(UNIT)) {
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + UNIT[slot]);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(PLACEHOLDER[slot]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    textures[slot] = texture;
  }

  // Mipmaps need power-of-two sizes here, and no side may exceed what the card allows.
  const fitted = (image) => {
    if (image.width <= maxSize && image.height <= maxSize) return image;
    if (typeof document === 'undefined') return image;
    const canvas = document.createElement('canvas');
    const ratio = Math.min(maxSize / image.width, maxSize / image.height);
    canvas.width = Math.max(2, 2 ** Math.floor(Math.log2(image.width * ratio)));
    canvas.height = Math.max(2, 2 ** Math.floor(Math.log2(image.height * ratio)));
    canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  };

  /** Copies a decoded picture into its texture. */
  const put = (slot, picture) => {
    try {
      gl.activeTexture(gl.TEXTURE0 + UNIT[slot]);
      gl.bindTexture(gl.TEXTURE_2D, textures[slot]);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, fitted(picture));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.generateMipmap(gl.TEXTURE_2D);
      if (anisotropic && maxAnisotropy > 1) gl.texParameterf(gl.TEXTURE_2D, anisotropic.TEXTURE_MAX_ANISOTROPY_EXT, maxAnisotropy);
      onChange?.(slot);
    } catch {
      /* the context was lost mid-upload: the previous texture stays, restore() tries again */
    }
  };

  // A map arrives either as an <img> (the small ones in the bundle, which decode in a few
  // milliseconds and go straight in) or as the bytes of a 4K file (earthTextures.js). Those are
  // decoded here, on a thread of the browser's own, into a bitmap; the upload is then only a copy.
  const isFile = (source) => typeof Blob !== 'undefined' && source instanceof Blob;

  const latest = {};
  const turn = {}; // per map, the number of its newest request: a slow decode must not replace a newer map
  const upload = (slot, source) => {
    if (disposed || !source || !(slot in UNIT)) return;
    latest[slot] = source;
    const mine = (turn[slot] = (turn[slot] ?? 0) + 1);
    if (!isFile(source)) {
      put(slot, source);
      return;
    }
    createImageBitmap(source, { premultiplyAlpha: 'none' })
      .catch(() => createImageBitmap(source)) // an older browser that takes no options
      .then((picture) => {
        if (!disposed && turn[slot] === mine) put(slot, picture);
        picture.close?.();
      })
      .catch(() => {
        /* it cannot be decoded here: the small map already on the globe stays */
      });
  };

  const unsubscribe = subscribeEarthTextures(upload);

  return {
    restore() {
      for (const slot of Object.keys(latest)) upload(slot, latest[slot]);
    },
    dispose() {
      disposed = true;
      unsubscribe();
      for (const texture of Object.values(textures)) gl.deleteTexture(texture);
    },
  };
}

/** Points a program's four map samplers at their texture units. The program must be in use. */
export function bindMapSamplers(gl, locations) {
  gl.uniform1i(locations.uDay, UNIT.day);
  gl.uniform1i(locations.uNight, UNIT.night);
  gl.uniform1i(locations.uAux, UNIT.aux);
  gl.uniform1i(locations.uClouds, UNIT.clouds);
}
