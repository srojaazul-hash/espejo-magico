// Espejo mágico (versión web): lógica pura, sin cámara ni dibujo.
// Traducción de la versión en Python (espejo/gestos_mano.py, modos.py, personas.py, poderes.py
// y cara.py), probada con Node: `node --test` desde la carpeta web_espejo.
//
// Una mano es { puntos: [[x, y], ... 21], centro: [x, y], escala }, con coordenadas de 0 a 1
// en la imagen (x a la derecha, y hacia abajo) y la escala en alturas de imagen.

export const MUNECA = 0, PULGAR_PUNTA = 4, BASE_INDICE = 5, INDICE_PUNTA = 8, BASE_CORAZON = 9;
export const YEMAS = [4, 8, 12, 16, 20];
const DEDOS = [[8, 6], [12, 10], [16, 14], [20, 18]];   // (punta, nudillo central)
const PALMA = [0, 5, 9, 13, 17];

export const CONEXIONES = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];

/** Mano a partir de los 21 puntos de MediaPipe ({x, y} o [x, y]). aspecto = ancho / alto. */
export function crearMano(puntos, aspecto) {
  const p = puntos.map((q) => (Array.isArray(q) ? [q[0], q[1]] : [q.x, q.y]));
  const centro = [0, 1].map((k) => PALMA.reduce((s, i) => s + p[i][k], 0) / PALMA.length);
  const escala = Math.hypot((p[BASE_CORAZON][0] - p[MUNECA][0]) * aspecto, p[BASE_CORAZON][1] - p[MUNECA][1]);
  return { puntos: p, centro, escala };
}

const distancia = (a, b, aspecto) => Math.hypot((a[0] - b[0]) * aspecto, a[1] - b[1]);

// ---------- Gestos ----------

/** Punto medio entre pulgar e índice si están juntos (en tamaños de mano), o null. */
export function puntoPinza(mano, aspecto, umbral = 0.35) {
  const a = mano.puntos[PULGAR_PUNTA], b = mano.puntos[INDICE_PUNTA];
  if (mano.escala <= 0 || distancia(a, b, aspecto) > umbral * mano.escala) return null;
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

/** Pinza del menú: además, el índice adelantado. En un puño pulgar e índice también se tocan,
 *  pero el índice está doblado contra la palma; sin esto, cerrar el puño abría el menú. */
export function pinzaMenu(mano, aspecto) {
  const p = puntoPinza(mano, aspecto);
  if (!p) return null;
  if (distancia(mano.puntos[INDICE_PUNTA], mano.puntos[MUNECA], aspecto) < 0.9 * mano.escala) return null;
  return p;
}

/** Dedos extendidos (0 a 5): la punta más lejos de la muñeca que el nudillo central; el pulgar,
 *  si su punta se separa de la base del índice más de media palma. */
export function dedosExtendidos(mano, aspecto) {
  const p = mano.puntos, muneca = p[MUNECA];
  let n = 0;
  for (const [punta, nudillo] of DEDOS) {
    if (distancia(p[punta], muneca, aspecto) > 1.15 * distancia(p[nudillo], muneca, aspecto)) n++;
  }
  if (mano.escala > 0 && distancia(p[PULGAR_PUNTA], p[BASE_INDICE], aspecto) > 0.55 * mano.escala) n++;
  return n;
}

// ---------- Menú ----------
// Pinza ABRIR s abre el menú. Con el menú abierto: 1 a maxDedos dedos ELEGIR s eligen una opción
// (y se cierra); otra pinza CAMBIAR s pasa al siguiente modo; las dos manos abiertas PREGUNTAR s
// abren las preguntas finales; sin gestos CERRAR_TRAS s se cierra.
// Contar dedos solo funciona con el menú abierto. Tras cada acción hay que deshacer el gesto.

export class Menu {
  constructor({ abrir = 1.0, elegir = 0.6, cambiar = 0.6, preguntar = 1.0, cerrarTras = 4.0, huecoMax = 0.25 } = {}) {
    Object.assign(this, { abrir, elegir, cambiar, preguntar, cerrarTras, huecoMax });
    this.maxDedos = 4;
    this.abierto = false;
    this._gesto = null;          // "pinza:0" o "dedos:n"
    this._tInicio = 0;
    this._tVisto = -1e9;
    this._tActividad = 0;
    this._esperarSoltar = false;
  }

  _gestoActual(manos, aspecto) {
    for (const m of manos) {
      const p = pinzaMenu(m, aspecto);
      if (p) return { tipo: "pinza", n: 0, punto: p };
    }
    // Las dos manos abiertas (solo con el menú abierto): preguntas finales. Va antes que contar
    // dedos de una mano, porque cada mano abierta por separado también son 5 dedos.
    if (this.abierto) {
      const abiertas = manos.filter((m) => dedosExtendidos(m, aspecto) === 5);
      if (abiertas.length >= 2) {
        const [a, b] = abiertas;
        return { tipo: "dos_manos", n: 10, punto: [(a.centro[0] + b.centro[0]) / 2, (a.centro[1] + b.centro[1]) / 2] };
      }
    }
    for (const m of manos) {
      const n = dedosExtendidos(m, aspecto);
      if (n >= 1 && n <= this.maxDedos) return { tipo: "dedos", n, punto: m.centro };
    }
    return null;
  }

  /** Devuelve { abierto, gesto, dedos, progreso, punto, evento, opcion }. */
  actualizar(manos, t, aspecto) {
    const actual = this._gestoActual(manos, aspecto);
    const estado = { abierto: this.abierto, gesto: null, dedos: 0, progreso: 0, punto: null, evento: null, opcion: 0 };
    if (!actual) {
      if (t - this._tVisto > this.huecoMax) { this._gesto = null; this._esperarSoltar = false; }
      if (this.abierto && t - this._tActividad > this.cerrarTras) {
        this.abierto = false;
        estado.abierto = false;
        estado.evento = "cerrar";
      }
      return estado;
    }
    this._tVisto = t;
    this._tActividad = t;
    const clave = actual.tipo + ":" + actual.n;
    if (this._gesto !== clave) { this._gesto = clave; this._tInicio = t; this._esperarSoltar = false; }
    if (this._esperarSoltar) return estado;
    if (!this.abierto && actual.tipo !== "pinza") return estado;

    const necesario = !this.abierto ? this.abrir
      : actual.tipo === "pinza" ? this.cambiar : actual.tipo === "dos_manos" ? this.preguntar : this.elegir;
    const progreso = Math.min(1, (t - this._tInicio) / necesario);
    Object.assign(estado, { gesto: actual.tipo, dedos: actual.n, progreso, punto: actual.punto });
    if (progreso < 1) return estado;

    this._esperarSoltar = true;
    if (!this.abierto) {
      this.abierto = true;
      Object.assign(estado, { abierto: true, evento: "abrir" });
    } else if (actual.tipo === "pinza") {
      estado.evento = "siguiente_modo";
    } else if (actual.tipo === "dos_manos") {
      this.abierto = false;
      Object.assign(estado, { abierto: false, evento: "preguntas" });
    } else {
      this.abierto = false;
      Object.assign(estado, { abierto: false, evento: "opcion", opcion: actual.n });
    }
    return estado;
  }
}

// ---------- Modos y opciones ----------

export const INVISIBILIDAD = "invisibilidad", ECOS = "ecos", PODER = "poderes";
export const MODOS = [INVISIBILIDAD, ECOS, PODER];
export const NOMBRES = { [INVISIBILIDAD]: "Invisibilidad", [ECOS]: "Ecos", [PODER]: "Poderes" };
export const CAPTURAR_FONDO = "capturar_fondo";
const COPIAS_ECOS = { 1: 3, 2: 5, 3: 8 };

export const FUEGO = "fuego", RAYOS = "rayos", HIELO = "hielo", MAGIA = "magia";
export const PODERES = [FUEGO, RAYOS, HIELO, MAGIA];

// Colores RGB de cada poder: "bola" fuera, "nucleo" centro, "rayo" arcos y ondas.
export const ESTILOS = {
  [FUEGO]: { nombre: "Fuego", bola: [255, 120, 20], nucleo: [255, 240, 200], rayo: [255, 190, 60] },
  [RAYOS]: { nombre: "Rayos", bola: [40, 160, 255], nucleo: [255, 255, 255], rayo: [160, 230, 255] },
  [HIELO]: { nombre: "Hielo", bola: [150, 220, 255], nucleo: [255, 255, 255], rayo: [210, 245, 255] },
  [MAGIA]: { nombre: "Magia", bola: [255, 60, 220], nucleo: [255, 230, 255], rayo: [255, 150, 255] },
};

// Partículas de cada poder: de qué yemas salen y cuántas por yema y fotograma, velocidad media y
// dispersión (px/s), gravedad (negativa: suben), rozamiento, vida (s) y radio (px).
export const DINAMICA = {
  [FUEGO]: { yemas: YEMAS, porYema: 4, vel: [0, -110], disp: [35, 40], gravedad: -80, roce: 1.5, vida: [0.35, 0.8], radio: 3.5 },
  [RAYOS]: { yemas: YEMAS, porYema: 3, vel: [0, 0], disp: [150, 150], gravedad: 200, roce: 3.0, vida: [0.12, 0.3], radio: 1.5 },
  [HIELO]: { yemas: YEMAS, porYema: 2, vel: [0, 15], disp: [25, 12], gravedad: 40, roce: 0.8, vida: [1.0, 1.8], radio: 2.5 },
  [MAGIA]: { yemas: [INDICE_PUNTA], porYema: 6, vel: [0, 0], disp: [12, 12], gravedad: 0, roce: 2.0, vida: [0.9, 1.4], radio: 3.0 },
};

export const siguiente = (modo) => MODOS[(MODOS.indexOf(modo) + 1) % MODOS.length];
export const dedosMaximos = (modo) => (modo === PODER ? 5 : 4);

export function crearOpciones() {
  return { sombra: true, manos: false, cabeza: false, copias: 5, colores: true, poder: FUEGO, dosPersonas: false };
}

const siNo = (v) => (v ? "sí" : "no");

/** Líneas del menú del modo, una por número de dedos, con el estado actual. */
export function textosMenu(modo, op) {
  if (modo === INVISIBILIDAD) {
    return [`1 dedo · sombra (${siNo(op.sombra)})`, `2 dedos · manos visibles (${siNo(op.manos)})`,
      `3 dedos · cabeza visible (${siNo(op.cabeza)})`, "4 dedos · capturar el fondo vacío"];
  }
  if (modo === ECOS) {
    return [1, 2, 3].map((n) => `${n} ${n === 1 ? "dedo" : "dedos"} · ${COPIAS_ECOS[n]} copias${op.copias === COPIAS_ECOS[n] ? " ◀" : ""}`)
      .concat([`4 dedos · colores (${siNo(op.colores)})`]);
  }
  return PODERES.map((p, i) => `${i + 1} ${i === 0 ? "dedo" : "dedos"} · ${ESTILOS[p].nombre}${op.poder === p ? " ◀" : ""}`)
    .concat([`5 dedos · dos personas (${siNo(op.dosPersonas)})`]);
}

/** Aplica la opción n del menú del modo. Devuelve CAPTURAR_FONDO si hay que capturar el fondo. */
export function aplicarOpcion(modo, n, op) {
  if (modo === INVISIBILIDAD) {
    if (n === 1) op.sombra = !op.sombra;
    else if (n === 2) op.manos = !op.manos;
    else if (n === 3) op.cabeza = !op.cabeza;
    else if (n === 4) return CAPTURAR_FONDO;
  } else if (modo === ECOS) {
    if (COPIAS_ECOS[n]) op.copias = COPIAS_ECOS[n];
    else if (n === 4) op.colores = !op.colores;
  } else if (n >= 1 && n <= PODERES.length) {
    op.poder = PODERES[n - 1];
  } else if (n === 5) {
    op.dosPersonas = !op.dosPersonas;
  }
  return null;
}

// ---------- Personas ----------

/** Grupos de manos por persona, de izquierda a derecha (1 o 2 manos cada uno). Con dos personas
 *  una al lado de la otra, las dos manos de la izquierda son de una y las de la derecha, de otra. */
export function emparejarManos(manos, aspecto) {
  const o = manos.slice(0, 4).sort((a, b) => a.centro[0] - b.centro[0]);
  if (o.length <= 2) return o.length ? [o] : [];
  if (o.length === 3) {
    const d = (a, b) => distancia(a.centro, b.centro, aspecto);
    return d(o[0], o[1]) <= d(o[1], o[2]) ? [[o[0], o[1]], [o[2]]] : [[o[0]], [o[1], o[2]]];
  }
  return [o.slice(0, 2), o.slice(2)];
}

// ---------- Bola de energía ----------

export const NADA = "nada", CARGANDO = "cargando", LANZADA = "lanzada";

export class BolaEnergia {
  constructor({ distanciaJuntas = 2.5, tiempoCarga = 1.5, velocidadLanzar = 6.0, duracionExplosion = 0.9, huecoMax = 0.3 } = {}) {
    Object.assign(this, { distanciaJuntas, tiempoCarga, velocidadLanzar, duracionExplosion, huecoMax });
    this.estado = NADA;
    this.carga = 0;
    this.centro = [0.5, 0.5];
    this.radio = 0;          // en alturas de imagen
    this.potencia = 0;
    this.tLanzada = 0;
    this._tInicio = 0; this._tCargado = 0; this._tDosManos = -1e9;
    this._dAnterior = 0; this._tAnterior = 0; this._velocidad = 0;
  }

  progresoExplosion(t) { return Math.min(1, (t - this.tLanzada) / this.duracionExplosion); }

  /** Devuelve "carga", "lanza", "cancela" o null. */
  actualizar(manos, t, aspecto) {
    if (this.estado === LANZADA) {
      if (t - this.tLanzada >= this.duracionExplosion) this.estado = NADA;
      return null;
    }
    if (manos.length < 2) {
      if (this.estado === CARGANDO && t - this._tDosManos > this.huecoMax) { this.estado = NADA; return "cancela"; }
      return null;
    }
    const [a, b] = manos;
    this._tDosManos = t;
    const escala = (a.escala + b.escala) / 2;
    const d = distancia(a.centro, b.centro, aspecto) / Math.max(escala, 1e-6);   // en tamaños de mano
    if (this.estado === NADA) {
      if (d < this.distanciaJuntas) {
        this.estado = CARGANDO;
        this._tInicio = this._tCargado = this._tAnterior = t;
        this._dAnterior = d; this._velocidad = 0;
        this._colocar(a, b, escala, t);
        return "carga";
      }
      return null;
    }
    if (t > this._tAnterior) {
      const instantanea = (d - this._dAnterior) / (t - this._tAnterior);
      this._velocidad = 0.5 * instantanea + 0.5 * this._velocidad;
    }
    this._dAnterior = d; this._tAnterior = t;
    if (d <= this.distanciaJuntas) this._tCargado = t;   // la carga solo crece con las manos juntas
    this._colocar(a, b, escala, this._tCargado);
    if (this._velocidad > this.velocidadLanzar && this.carga >= 0.25) {
      this.estado = LANZADA; this.tLanzada = t; this.potencia = this.carga;
      return "lanza";
    }
    if (d > this.distanciaJuntas * 1.8) { this.estado = NADA; return "cancela"; }
    return null;
  }

  _colocar(a, b, escala, tCarga) {
    this.carga = Math.min(1, (tCarga - this._tInicio) / this.tiempoCarga);
    this.centro = [(a.centro[0] + b.centro[0]) / 2, (a.centro[1] + b.centro[1]) / 2];
    this.radio = escala * (0.35 + 0.9 * this.carga);
  }
}

// ---------- Partículas ----------

export function yemasPx(manos, ancho, alto, indices = YEMAS) {
  const r = [];
  for (const m of manos) for (const i of indices) r.push([m.puntos[i][0] * ancho, m.puntos[i][1] * alto]);
  return r;
}

const normal = (azar) => {   // número al azar con distribución normal (Box-Muller)
  const u = Math.max(1e-9, azar()), v = azar();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};

export function colorMagia(tono) {   // tono en grados, devuelve RGB
  const h = ((tono % 360) + 360) % 360 / 60, c = 230, x = c * (1 - Math.abs((h % 2) - 1)), m = 25;
  const [r, g, b] = h < 1 ? [c, x, 0] : h < 2 ? [x, c, 0] : h < 3 ? [0, c, x] : h < 4 ? [0, x, c] : h < 5 ? [x, 0, c] : [c, 0, x];
  return [r + m, g + m, b + m];
}

export class Particulas {
  constructor({ maximo = 1200, estilo = FUEGO, azar = Math.random } = {}) {
    this.maximo = maximo;
    this.estilo = estilo;
    this.azar = azar;
    this.lista = [];   // { x, y, vx, vy, vida, vidaMax, color }
  }

  get length() { return this.lista.length; }

  cambiarEstilo(estilo) {
    if (estilo !== this.estilo) { this.estilo = estilo; this.lista = []; }
  }

  _color(t) {
    const a = this.azar;
    if (this.estilo === MAGIA) return colorMagia(t * 240 + (a() - 0.5) * 40);
    if (this.estilo === HIELO) return a() < 0.5 ? [255, 255, 255] : [170, 235, 255];
    if (this.estilo === RAYOS) return [190, 235, 255];
    return null;   // el fuego cambia de color con la edad
  }

  emitir(puntos, porPunto, t = 0) {
    const d = DINAMICA[this.estilo], a = this.azar;
    for (const [x, y] of puntos) {
      for (let k = 0; k < porPunto; k++) {
        this.lista.push({
          x: x + normal(a) * 3, y: y + normal(a) * 3,
          vx: d.vel[0] + normal(a) * d.disp[0], vy: d.vel[1] + normal(a) * d.disp[1],
          vida: 0, vidaMax: d.vida[0] + a() * (d.vida[1] - d.vida[0]), color: this._color(t),
        });
      }
    }
    if (this.lista.length > this.maximo) this.lista.splice(0, this.lista.length - this.maximo);
  }

  emitirDesdeManos(manos, ancho, alto, t) {
    const d = DINAMICA[this.estilo];
    this.emitir(yemasPx(manos, ancho, alto, d.yemas), d.porYema, t);
  }

  actualizar(dt) {
    const d = DINAMICA[this.estilo], frena = Math.max(0, 1 - d.roce * dt);
    for (const p of this.lista) {
      p.vy += d.gravedad * dt;
      p.vx *= frena; p.vy *= frena;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vida += dt;
    }
    this.lista = this.lista.filter((p) => p.vida < p.vidaMax);
  }
}

/** Color del fuego según la edad (fracción de vida): blanco, amarillo, naranja, rojo. */
export function colorFuego(f) {
  return f < 0.25 ? [255, 240, 200] : f < 0.5 ? [255, 200, 40] : f < 0.75 ? [255, 110, 10] : [170, 30, 0];
}

// ---------- Máscaras ----------

/** Reduce una máscara (Float32Array de ancho x alto) haciendo la media de cada bloque de
 *  factor x factor. Reutiliza `destino` si ya tiene el tamaño justo. */
export function reducirMascara(datos, ancho, alto, factor, destino = null) {
  const w = Math.floor(ancho / factor), h = Math.floor(alto / factor);
  const sal = destino && destino.length === w * h ? destino : new Float32Array(w * h);
  const n = factor * factor;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let dy = 0; dy < factor; dy++) {
        const fila = (y * factor + dy) * ancho + x * factor;
        for (let dx = 0; dx < factor; dx++) s += datos[fila + dx];
      }
      sal[y * w + x] = s / n;
    }
  }
  return { datos: sal, ancho: w, alto: h };
}

// ---------- Cabezas por la silueta ----------

/** Una caja {x, y, ancho, alto} (0 a 1) por persona: la parte más alta de cada mancha de la
 *  silueta, con el ancho de la silueta un poco más abajo y 1,3 veces ese ancho de alto.
 *  mascara: Float32Array de anchoM x altoM con valores de 0 a 1. Sirve a cualquier distancia. */
export function cabezasPorSilueta(mascara, anchoM, altoM, { umbral = 0.5, areaMinima = 0.02, paso = 4 } = {}) {
  const w = Math.floor(anchoM / paso), h = Math.floor(altoM / paso);
  const bin = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    bin[y * w + x] = mascara[(y * paso) * anchoM + x * paso] > umbral ? 1 : 0;
  }
  const etiqueta = new Int32Array(w * h);
  const cajas = [];
  let siguienteEtiqueta = 0;
  for (let inicio = 0; inicio < w * h; inicio++) {
    if (!bin[inicio] || etiqueta[inicio]) continue;
    const e = ++siguienteEtiqueta;
    const pila = [inicio];
    etiqueta[inicio] = e;
    let area = 0, y0 = h, y1 = -1;
    while (pila.length) {
      const i = pila.pop(); area++;
      const x = i % w, y = (i / w) | 0;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
        if (j >= 0 && bin[j] && !etiqueta[j]) { etiqueta[j] = e; pila.push(j); }
      }
    }
    if (area < areaMinima * w * h) continue;
    const fila = Math.min(y0 + Math.max(2, Math.floor(0.06 * h)), y1);
    const xs = [];
    for (let x = 0; x < w; x++) if (etiqueta[fila * w + x] === e) xs.push(x);
    if (!xs.length) continue;
    const arriba = [];
    for (let x = 0; x < w; x++) if (etiqueta[y0 * w + x] === e) arriba.push(x);
    const xArriba = arriba.reduce((s, v) => s + v, 0) / arriba.length;
    const trozos = [[xs[0]]];   // trozos seguidos (si hay brazos levantados, varios)
    for (let k = 1; k < xs.length; k++) {
      if (xs[k] - xs[k - 1] > 1) trozos.push([]);
      trozos[trozos.length - 1].push(xs[k]);
    }
    const media = (tr) => tr.reduce((s, v) => s + v, 0) / tr.length;
    const trozo = trozos.reduce((mejor, tr) => (Math.abs(media(tr) - xArriba) < Math.abs(media(mejor) - xArriba) ? tr : mejor));
    const anchoCabeza = trozo[trozo.length - 1] - trozo[0] + 1;
    cajas.push({ x: trozo[0] / w, y: y0 / h, ancho: anchoCabeza / w, alto: Math.min(1.3 * anchoCabeza, h - y0) / h });
  }
  return cajas;
}

// ---------- Preguntas finales ----------
// Se abren desde el menú con las dos manos abiertas. Se responde "tocando en el aire": la punta del
// índice mueve un cursor y mantenerlo MANTENER s sobre una respuesta la elige. Las preguntas las
// decidió Rubén (17/12/2026); las respuestas de la 2 son nombres de modelos, no hay una correcta.

export const PREGUNTAS = [
  { id: "curso", texto: "¿De qué curso eres?", respuestas: ["1.º", "2.º", "3.º", "4.º"] },
  { id: "modelo", texto: "¿Cuál es el modelo de IA más avanzado ahora mismo?",
    respuestas: ["Claude (Anthropic)", "ChatGPT (OpenAI)", "Gemini (Google)", "Otro"] },
  { id: "proyecto", texto: "¿Has usado la IA para algún proyecto personal?", respuestas: ["Sí", "No"] },
];

/** Cajas {x, y, ancho, alto} (0 a 1 de la pantalla) de n respuestas: en fila si son 2 o 3,
 *  en cuadrícula de 2 columnas si son más. Grandes a propósito: la punta del dedo tiembla. */
export function cajasRespuestas(n, { x0 = 0.06, y0 = 0.3, x1 = 0.94, y1 = 0.94, hueco = 0.04 } = {}) {
  const columnas = n <= 3 ? n : 2, filas = Math.ceil(n / columnas);
  const ancho = (x1 - x0 - hueco * (columnas - 1)) / columnas;
  const alto = (y1 - y0 - hueco * (filas - 1)) / filas;
  return Array.from({ length: n }, (_, i) => ({
    x: x0 + (i % columnas) * (ancho + hueco), y: y0 + Math.floor(i / columnas) * (alto + hueco), ancho, alto,
  }));
}

/** La mano que apunta: la que tiene la punta del índice más alta entre las que lo tienen estirado
 *  (si ninguna lo tiene estirado, la que tiene el índice más alto). */
export function manoQueApunta(manos, aspecto) {
  if (!manos.length) return null;
  const estirado = (m) => distancia(m.puntos[INDICE_PUNTA], m.puntos[MUNECA], aspecto)
    > 1.15 * distancia(m.puntos[6], m.puntos[MUNECA], aspecto);
  const candidatas = manos.filter(estirado);
  return (candidatas.length ? candidatas : manos).reduce((a, b) => (b.puntos[INDICE_PUNTA][1] < a.puntos[INDICE_PUNTA][1] ? b : a));
}

export class Encuesta {
  /** zona: parte de la imagen [x0, y0, x1, y1] que se estira a toda la pantalla, para no tener
   *  que llevar la mano hasta los bordes. */
  constructor(preguntas = PREGUNTAS, { mantener = 1.0, suavizado = 0.5, zona = [0.15, 0.1, 0.85, 0.8],
    huecoMax = 0.3, abandono = 20, gracias = 3 } = {}) {
    Object.assign(this, { preguntas, mantener, suavizado, zona, huecoMax, abandono, gracias });
    this.activa = false;
  }

  empezar(t) {
    Object.assign(this, { activa: true, indice: 0, respuestas: {}, terminada: false, tFin: null,
      cursor: null, sobre: -1, tSobre: 0, tVisto: t, libre: false });
  }

  get pregunta() { return this.preguntas[Math.min(this.indice, this.preguntas.length - 1)]; }

  cajas() { return cajasRespuestas(this.pregunta.respuestas.length); }

  /** Cursor en la pantalla (0 a 1) a partir de la punta del índice en la imagen. */
  aPantalla([x, y]) {
    const [x0, y0, x1, y1] = this.zona;
    const lim = (v) => Math.max(0, Math.min(1, v));
    return [lim((x - x0) / (x1 - x0)), lim((y - y0) / (y1 - y0))];
  }

  /** Devuelve { activa, cursor, sobre, progreso, evento } con evento "respuesta", "fin",
   *  "salir" (tras dar las gracias) o "abandonar" (nadie delante), o null. */
  actualizar(manos, t, aspecto) {
    const estado = { activa: this.activa, cursor: null, sobre: -1, progreso: 0, evento: null };
    if (!this.activa) return estado;
    if (this.terminada) {
      if (t - this.tFin >= this.gracias) { this.activa = false; Object.assign(estado, { activa: false, evento: "salir" }); }
      return estado;
    }
    const mano = manoQueApunta(manos, aspecto);
    if (!mano) {
      if (t - this.tVisto > this.abandono) { this.activa = false; Object.assign(estado, { activa: false, evento: "abandonar" }); }
      else if (t - this.tVisto > this.huecoMax) { this.cursor = null; this.sobre = -1; }
      Object.assign(estado, { cursor: this.cursor, sobre: this.sobre });
      return estado;
    }
    this.tVisto = t;
    const nuevo = this.aPantalla(mano.puntos[INDICE_PUNTA]);
    const a = this.suavizado;
    this.cursor = this.cursor ? [this.cursor[0] + a * (nuevo[0] - this.cursor[0]), this.cursor[1] + a * (nuevo[1] - this.cursor[1])] : nuevo;
    const [cx, cy] = this.cursor;
    const sobre = this.cajas().findIndex((c) => cx >= c.x && cx <= c.x + c.ancho && cy >= c.y && cy <= c.y + c.alto);
    // Tras responder, hay que sacar el cursor de las respuestas antes de elegir otra: si no, la
    // mano quieta respondería la pregunta siguiente en el mismo sitio.
    if (sobre < 0) this.libre = true;
    if (sobre !== this.sobre) { this.sobre = sobre; this.tSobre = t; }
    Object.assign(estado, { cursor: this.cursor, sobre });
    if (sobre < 0 || !this.libre) return estado;
    estado.progreso = Math.min(1, (t - this.tSobre) / this.mantener);
    if (estado.progreso < 1) return estado;

    this.respuestas[this.pregunta.id] = this.pregunta.respuestas[sobre];
    this.libre = false;
    this.indice++;
    if (this.indice >= this.preguntas.length) {
      Object.assign(this, { terminada: true, tFin: t });
      estado.evento = "fin";
    } else {
      estado.evento = "respuesta";
    }
    return estado;
  }
}

/** Respuestas guardadas ([{ fecha, curso, modelo, proyecto }]) en CSV con punto y coma (lo que
 *  abre bien Excel en español). Las comillas se duplican, como manda el formato. */
export function respuestasCSV(lista, preguntas = PREGUNTAS) {
  const columnas = ["fecha", ...preguntas.map((p) => p.id)];
  const celda = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  return [columnas.join(";"), ...lista.map((r) => columnas.map((c) => celda(r[c])).join(";"))].join("\r\n") + "\r\n";
}
