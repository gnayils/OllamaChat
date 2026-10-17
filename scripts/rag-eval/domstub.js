/**
 * Minimal DOM shims for running pdf.js under Node.
 *
 * pdf.js touches these at import time even when only a text layer is wanted.
 * The stubs are inert: nothing in the extraction path measures them.
 */

class DOMMatrixStub {
  constructor() {
    this.a = 1;
    this.b = 0;
    this.c = 0;
    this.d = 1;
    this.e = 0;
    this.f = 0;
  }

  multiplySelf() { return this; }
  invertSelf() { return this; }
  translateSelf() { return this; }
  scaleSelf() { return this; }
  rotateSelf() { return this; }
  appendTransform() { return this; }
}

class ImageDataStub {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.data = new Uint8ClampedArray(width * height * 4);
  }
}

globalThis.DOMMatrix = DOMMatrixStub;
globalThis.ImageData = ImageDataStub;
globalThis.Path2D = class {};
