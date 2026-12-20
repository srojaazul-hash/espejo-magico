// Espejo mágico (versión web): efectos con el lienzo (canvas) del navegador.
// Casi todo lo hace la tarjeta gráfica con operaciones de dibujo (drawImage, composición):
// la silueta se usa como máscara de transparencia y el navegador la escala con bordes suaves,
// así no hay que recorrer en JavaScript los 300 000 píxeles de cada imagen.
import {
  CARGANDO, ESTILOS, FUEGO, INDICE_PUNTA, LANZADA, MAGIA, PULGAR_PUNTA, colorFuego, colorMagia,
} from "./logica.js";

export function lienzo(ancho, alto) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(ancho));
  c.height = Math.max(1, Math.round(alto));
  return c;
}

const rgba = ([r, g, b], a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;

/** Ensancha una máscara (máximo en un cuadrado de radio r, por filas y luego por columnas). */
export function dilatar(datos, ancho, alto, radio) {
  if (radio <= 0) return datos;
  const tmp = new Float32Array(datos.length), sal = new Float32Array(datos.length);
  for (let y = 0; y < alto; y++) {
    for (let x = 0; x < ancho; x++) {
      let m = 0;
      for (let k = Math.max(0, x - radio); k <= Math.min(ancho - 1, x + radio); k++) m = Math.max(m, datos[y * ancho + k]);
      tmp[y * ancho + x] = m;
    }
  }
  for (let y = 0; y < alto; y++) {
    for (let x = 0; x < ancho; x++) {
      let m = 0;
      for (let k = Math.max(0, y - radio); k <= Math.min(alto - 1, y + radio); k++) m = Math.max(m, tmp[k * ancho + x]);
      sal[y * ancho + x] = m;
    }
  }
  return sal;
}

/** Escribe en un lienzo (del tamaño de la máscara) píxeles blancos con transparencia alfa(m). */
export function pintarMascara(c, datos, ancho, alto, alfa = (m) => m, color = [255, 255, 255]) {
  if (c.width !== ancho || c.height !== alto) { c.width = ancho; c.height = alto; }
  const ctx = c.getContext("2d");
  const img = ctx.createImageData(ancho, alto);
  const p = img.data;
  for (let i = 0, j = 0; i < datos.length; i++, j += 4) {
    p[j] = color[0]; p[j + 1] = color[1]; p[j + 2] = color[2];
    p[j + 3] = Math.max(0, Math.min(255, alfa(datos[i]) * 255));
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// ---------- Invisibilidad ----------

export class Invisibilidad {
  constructor(ancho, alto) {
    this.ancho = ancho; this.alto = alto;
    this.fondo = lienzo(ancho, alto);         // fondo aprendido; transparente donde nunca se ha visto
    this.relleno = lienzo(ancho, alto);       // el fondo con los huecos rellenados
    this.niveles = [lienzo(ancho / 8, alto / 8), lienzo(ancho / 32, alto / 32), lienzo(1, 1)];
    this.capa = lienzo(ancho, alto);
    this.tmp = lienzo(ancho, alto);
    this.visto = lienzo(ancho, alto);         // el fondo con el brillo igualado
    this.pequena = lienzo(ancho / 16, alto / 16);
    this.mascara = lienzo(1, 1);
    this.seguro = lienzo(1, 1);
    this.borde = lienzo(1, 1);
    this.muestraA = lienzo(32, 24);
    this.muestraB = lienzo(32, 24);
    this.hayFondo = false;
    this.conocido = 0;      // fracción del fondo ya vista (0 a 1)
    this.brillo = 1;        // ganancia de brillo del fondo para igualarlo a la escena
    this._veces = 0;
  }

  /** Aprende el fondo con los píxeles que seguro que no son persona (silueta ensanchada). */
  aprender(frame, sil) {
    const radio = Math.max(1, Math.round(15 * sil.ancho / this.ancho));
    const ancha = dilatar(sil.datos, sil.ancho, sil.alto, radio);
    pintarMascara(this.seguro, ancha, sil.ancho, sil.alto, (m) => (m < 0.15 ? 1 : 0));
    const t = this.tmp.getContext("2d");
    t.globalCompositeOperation = "copy";
    t.drawImage(frame, 0, 0);
    t.globalCompositeOperation = "destination-in";
    t.drawImage(this.seguro, 0, 0, this.ancho, this.alto);
    t.globalCompositeOperation = "source-over";
    const f = this.fondo.getContext("2d");
    f.globalCompositeOperation = "destination-over";   // lo nunca visto se copia entero
    f.drawImage(this.tmp, 0, 0);
    f.globalCompositeOperation = "source-over";         // lo ya visto se mezcla poco a poco
    f.globalAlpha = 0.15;
    f.drawImage(this.tmp, 0, 0);
    f.globalAlpha = 1;
    this.hayFondo = true;
    this._rehacerRelleno();
    if (++this._veces % 10 === 1) this._medirConocido();
  }

  /** Toma la escena entera como fondo (cuando la persona ha salido del encuadre). */
  capturar(frame) {
    const f = this.fondo.getContext("2d");
    f.globalCompositeOperation = "copy";
    f.drawImage(frame, 0, 0);
    f.globalCompositeOperation = "source-over";
    this.hayFondo = true;
    this.conocido = 1;
    this._rehacerRelleno();
  }

  olvidar() {
    this.fondo.getContext("2d").clearRect(0, 0, this.ancho, this.alto);
    this.hayFondo = false;
    this.conocido = 0;
  }

  /** Rellena los huecos del fondo con versiones cada vez más pequeñas del propio fondo
   *  ("tirar y empujar"): cada hueco toma el color medio de lo que lo rodea. */
  _rehacerRelleno() {
    let fuente = this.fondo;
    for (const n of this.niveles) {
      const c = n.getContext("2d");
      c.globalCompositeOperation = "copy";
      c.imageSmoothingQuality = "high";
      c.drawImage(fuente, 0, 0, n.width, n.height);
      c.globalCompositeOperation = "source-over";
      fuente = n;
    }
    const r = this.relleno.getContext("2d");
    r.clearRect(0, 0, this.ancho, this.alto);
    for (let i = this.niveles.length - 1; i >= 0; i--) r.drawImage(this.niveles[i], 0, 0, this.ancho, this.alto);
    r.drawImage(this.fondo, 0, 0);
  }

  _medirConocido() {
    const c = this.muestraA.getContext("2d", { willReadFrequently: true });
    c.globalCompositeOperation = "copy";
    c.drawImage(this.fondo, 0, 0, 32, 24);
    const d = c.getImageData(0, 0, 32, 24).data;
    let s = 0;
    for (let i = 3; i < d.length; i += 4) s += d[i];
    this.conocido = s / (255 * 32 * 24);
  }

  /** Iguala el brillo del fondo al de la escena (la cámara cambia la exposición al entrar alguien). */
  _medirBrillo(frame, sil) {
    const a = this.muestraA.getContext("2d", { willReadFrequently: true });
    const b = this.muestraB.getContext("2d", { willReadFrequently: true });
    a.globalCompositeOperation = b.globalCompositeOperation = "copy";
    a.drawImage(frame, 0, 0, 32, 24);
    b.drawImage(this.relleno, 0, 0, 32, 24);
    const da = a.getImageData(0, 0, 32, 24).data, db = b.getImageData(0, 0, 32, 24).data;
    let sa = 0, sb = 0, n = 0;
    for (let y = 0; y < 24; y++) for (let x = 0; x < 32; x++) {
      const m = sil.datos[Math.floor(y * sil.alto / 24) * sil.ancho + Math.floor(x * sil.ancho / 32)];
      const i = (y * 32 + x) * 4;
      if (m < 0.05 && db[i + 3] > 200) {
        sa += da[i] + da[i + 1] + da[i + 2]; sb += db[i] + db[i + 1] + db[i + 2]; n++;
      }
    }
    if (n > 20 && sb > 0) {
      const g = Math.max(0.6, Math.min(1.6, sa / sb));
      this.brillo = 0.7 * this.brillo + 0.3 * g;
    }
  }

  /** Dibuja en `sal` la escena con la persona invisible.
   *  conservar(ctx, ancho, alto): dibuja (en coordenadas de la máscara) lo que debe seguir viéndose. */
  componer(sal, frame, sil, t, { ondulacion = 3, brilloBorde = 0.35, ensanchar = 0, conservar = null } = {}) {
    const datos = ensanchar > 0 ? dilatar(sil.datos, sil.ancho, sil.alto, Math.max(1, Math.round(ensanchar * sil.ancho / this.ancho))) : sil.datos;
    pintarMascara(this.mascara, datos, sil.ancho, sil.alto);
    if (conservar) {
      const m = this.mascara.getContext("2d");
      m.globalCompositeOperation = "destination-out";
      conservar(m, sil.ancho, sil.alto);
      m.globalCompositeOperation = "source-over";
    }
    // Tu imagen con un agujero donde estás tú.
    const c = this.capa.getContext("2d");
    c.globalCompositeOperation = "copy";
    c.drawImage(frame, 0, 0);
    c.globalCompositeOperation = "destination-out";
    c.drawImage(this.mascara, 0, 0, this.ancho, this.alto);
    c.globalCompositeOperation = "source-over";

    // Debajo, el fondo (con brillo igualado y una ondulación que solo se ve por el agujero).
    if (this._veces % 10 === 0 && this.hayFondo) this._medirBrillo(frame, sil);
    if (!this.hayFondo) {   // aún sin fondo: la imagen muy desenfocada (reducida y vuelta a agrandar)
      const p = this.pequena.getContext("2d");
      p.drawImage(frame, 0, 0, this.pequena.width, this.pequena.height);
      sal.drawImage(this.pequena, 0, 0, this.ancho, this.alto);
    } else {
      const fondo = this._conBrillo();
      if (ondulacion > 0) {
        for (let y = 0; y < this.alto; y += 8) {
          const dx = ondulacion * Math.sin(y / 9 + 6 * t);
          sal.drawImage(fondo, 0, y, this.ancho, 8, dx, y, this.ancho, 8);
        }
      } else {
        sal.drawImage(fondo, 0, 0);
      }
    }
    sal.drawImage(this.capa, 0, 0);

    if (brilloBorde > 0) {   // contorno brillante: donde la silueta está a medias (al agrandar queda suave)
      pintarMascara(this.borde, sil.datos, sil.ancho, sil.alto, (m) => 4 * m * (1 - m) * brilloBorde * 2.5, [170, 255, 255]);
      sal.save();
      sal.globalCompositeOperation = "lighter";
      sal.drawImage(this.borde, 0, 0, this.ancho, this.alto);
      sal.restore();
    }
  }

  /** El fondo con el brillo igualado. Sin filtros (son lentos): para aclarar se le suma una parte
   *  de sí mismo y para oscurecer se le pone negro semitransparente encima. */
  _conBrillo() {
    const g = this.brillo;
    if (Math.abs(g - 1) <= 0.02) return this.relleno;
    const v = this.visto.getContext("2d");
    v.globalCompositeOperation = "copy";
    v.drawImage(this.relleno, 0, 0);
    if (g > 1) {
      v.globalCompositeOperation = "lighter";
      v.globalAlpha = Math.min(1, g - 1);
      v.drawImage(this.relleno, 0, 0);
      v.globalAlpha = 1;
    } else {
      v.globalCompositeOperation = "source-atop";
      v.fillStyle = `rgba(0,0,0,${(1 - g).toFixed(3)})`;
      v.fillRect(0, 0, this.ancho, this.alto);
    }
    v.globalCompositeOperation = "source-over";
    return this.visto;
  }
}

// ---------- Ecos ----------

const COLORES_ECOS = [[0, 255, 255], [60, 120, 255], [200, 0, 255], [255, 0, 130], [255, 90, 0], [255, 200, 0]];

export class Ecos {
  constructor(ancho, alto, separacion = 0.12, opacidad = 0.6) {
    this.ancho = ancho; this.alto = alto;
    this.separacion = separacion; this.opacidad = opacidad;
    this.guardados = [];   // { t, lienzo }: la persona recortada a media resolución
    this.libres = [];
    this.tmp = lienzo(ancho / 2, alto / 2);
    this.persona = lienzo(ancho, alto);
  }

  /** Guarda la persona recortada (siluetaL: lienzo con transparencia = silueta). */
  anadir(t, frame, siluetaL) {
    const c = this.libres.pop() || lienzo(this.ancho / 2, this.alto / 2);
    const x = c.getContext("2d");
    x.globalCompositeOperation = "copy";
    x.drawImage(frame, 0, 0, c.width, c.height);
    x.globalCompositeOperation = "destination-in";
    x.drawImage(siluetaL, 0, 0, c.width, c.height);
    x.globalCompositeOperation = "source-over";
    this.guardados.push({ t, lienzo: c });
    const limite = t - 8 * this.separacion - 0.2;   // se guarda para 8 copias
    while (this.guardados.length && this.guardados[0].t < limite) this.libres.push(this.guardados.shift().lienzo);
  }

  _buscar(objetivo) {
    let mejor = null;
    for (const g of this.guardados) {
      const d = Math.abs(g.t - objetivo);
      if (d <= this.separacion / 2 && (!mejor || d < mejor.d)) mejor = { d, g };
    }
    return mejor && mejor.g;
  }

  componer(sal, frame, siluetaL, t, { copias = 5, colores = true } = {}) {
    sal.drawImage(frame, 0, 0);
    for (let k = copias; k >= 1; k--) {   // del más antiguo al más reciente
      const g = this._buscar(t - k * this.separacion);
      if (!g) continue;
      let fuente = g.lienzo;
      if (colores) {
        const x = this.tmp.getContext("2d");
        x.globalCompositeOperation = "copy";
        x.drawImage(g.lienzo, 0, 0);
        x.globalCompositeOperation = "source-atop";   // el color solo donde está la persona
        x.fillStyle = rgba(COLORES_ECOS[(k - 1) % COLORES_ECOS.length], 0.55);
        x.fillRect(0, 0, this.tmp.width, this.tmp.height);
        x.globalCompositeOperation = "source-over";
        fuente = this.tmp;
      }
      sal.globalAlpha = this.opacidad * (1 - (k - 1) / copias);
      sal.drawImage(fuente, 0, 0, this.ancho, this.alto);
      sal.globalAlpha = 1;
    }
    // La persona actual, nítida delante.
    const p = this.persona.getContext("2d");
    p.globalCompositeOperation = "copy";
    p.drawImage(frame, 0, 0);
    p.globalCompositeOperation = "destination-in";
    p.drawImage(siluetaL, 0, 0, this.ancho, this.alto);
    p.globalCompositeOperation = "source-over";
    sal.drawImage(this.persona, 0, 0);
  }
}

// ---------- Poderes ----------

export class Luces {
  constructor(ancho, alto) {
    this.ancho = ancho; this.alto = alto;
    this.capa = lienzo(ancho / 2, alto / 2);   // las luces se pintan a media resolución
    this.ctx = this.capa.getContext("2d");
    this.destello = 0;
    this.temblor = [0, 0];
  }

  limpiar() {
    this.ctx.clearRect(0, 0, this.capa.width, this.capa.height);
    this.ctx.globalCompositeOperation = "lighter";   // las luces se suman
    this.destello = 0;
    this.temblor = [0, 0];
  }

  particulas(p) {
    const c = this.ctx, radioBase = { fuego: 3.5, rayos: 1.5, hielo: 2.5, magia: 3 }[p.estilo] || 3;
    for (const q of p.lista) {
      const f = q.vida / q.vidaMax, intensidad = 1 - f;
      const color = p.estilo === FUEGO ? colorFuego(f) : q.color;
      c.fillStyle = rgba(color, intensidad);
      c.beginPath();
      c.arc(q.x / 2, q.y / 2, Math.max(0.8, radioBase * intensidad + 0.5), 0, 2 * Math.PI);
      c.fill();
    }
  }

  _rayo(desde, hasta, color, temblor, grosor = 1, pasos = 7) {
    const c = this.ctx;
    c.strokeStyle = rgba(color, 0.95);
    c.lineWidth = grosor;
    c.beginPath();
    for (let k = 0; k <= pasos; k++) {
      const f = k / pasos, ruido = k === 0 || k === pasos ? 0 : temblor;
      const x = desde[0] + (hasta[0] - desde[0]) * f + (Math.random() - 0.5) * 2 * ruido;
      const y = desde[1] + (hasta[1] - desde[1]) * f + (Math.random() - 0.5) * 2 * ruido;
      if (k === 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.stroke();
  }

  /** Poder rayos: arcos entre el pulgar y los demás dedos de cada mano, y entre los dos índices. */
  rayos(manos) {
    const w = this.capa.width, h = this.capa.height, color = ESTILOS.rayos.rayo;
    const px = (m, i) => [m.puntos[i][0] * w, m.puntos[i][1] * h];
    for (const m of manos.slice(0, 2)) {
      const temblor = Math.max(2, m.escala * h * 0.08);
      for (const i of [8, 12, 16, 20]) if (Math.random() < 0.7) this._rayo(px(m, PULGAR_PUNTA), px(m, i), color, temblor);
    }
    if (manos.length >= 2) {
      const a = px(manos[0], INDICE_PUNTA), b = px(manos[1], INDICE_PUNTA);
      const temblor = Math.max(3, Math.hypot(a[0] - b[0], a[1] - b[1]) * 0.06);
      for (let i = 0; i < 2; i++) this._rayo(a, b, color, temblor, 2, 10);
    }
  }

  _colores(estilo, t) {
    const e = ESTILOS[estilo];
    if (estilo === MAGIA) return [colorMagia(t * 240), e.nucleo, colorMagia(t * 240 + 80)];
    return [e.bola, e.nucleo, e.rayo];
  }

  bola(bola, manos, estilo, t) {
    const c = this.ctx, w = this.capa.width, h = this.capa.height;
    const [cBola, cNucleo, cRayo] = this._colores(estilo, t);
    const cx = bola.centro[0] * w, cy = bola.centro[1] * h, r = Math.max(3, bola.radio * h);
    const fuerza = 0.6 + 0.4 * bola.carga;
    const g = c.createRadialGradient(cx, cy, 0, cx, cy, r * 1.6);
    g.addColorStop(0, rgba(cNucleo, fuerza));
    g.addColorStop(0.3, rgba(cNucleo, fuerza));
    g.addColorStop(0.6, rgba(cBola, fuerza * 0.9));
    g.addColorStop(1, rgba(cBola, 0));
    c.fillStyle = g;
    c.beginPath(); c.arc(cx, cy, r * 1.6, 0, 2 * Math.PI); c.fill();
    const destinos = manos.slice(0, 2).map((m) => [m.puntos[INDICE_PUNTA][0] * w, m.puntos[INDICE_PUNTA][1] * h]);
    for (let i = 0; i < 3; i++) {
      const a = Math.random() * 2 * Math.PI, l = r * (1.5 + Math.random() * 1.1);
      destinos.push([cx + l * Math.cos(a), cy + l * Math.sin(a)]);
    }
    for (const d of destinos) this._rayo([cx, cy], d, cRayo, r * 0.25, 1, 6);
  }

  explosion(bola, t, estilo) {
    const c = this.ctx, w = this.capa.width, h = this.capa.height;
    const [, cNucleo, cRayo] = this._colores(estilo, t);
    const p = bola.progresoExplosion(t), fuerza = 0.4 + 0.6 * bola.potencia;
    const cx = bola.centro[0] * w, cy = bola.centro[1] * h, diagonal = Math.hypot(w, h);
    for (const retraso of [0, 0.15, 0.3]) {   // tres ondas seguidas
      const q = Math.max(0, p - retraso) / (1 - retraso);
      if (q > 0 && q < 1) {
        c.strokeStyle = rgba(cRayo, (1 - q) * fuerza);
        c.lineWidth = Math.max(1, 10 * (1 - q));
        c.beginPath(); c.arc(cx, cy, q * diagonal, 0, 2 * Math.PI); c.stroke();
      }
    }
    c.fillStyle = rgba(cNucleo, (1 - p) * fuerza);
    c.beginPath(); c.arc(cx, cy, Math.max(1, bola.radio * h * (1 + 6 * p)), 0, 2 * Math.PI); c.fill();
    const temblor = (1 - p) * 14 * fuerza;
    this.temblor = [(Math.random() - 0.5) * 2 * temblor, (Math.random() - 0.5) * 2 * temblor];
    this.destello = Math.max(this.destello, Math.max(0, 1 - p / 0.35) * 0.75 * fuerza);
  }

  /** La imagen (con temblor si hay explosión), las luces con halo encima y el fogonazo. */
  componer(sal, frame) {
    this.ctx.globalCompositeOperation = "source-over";
    sal.drawImage(frame, this.temblor[0], this.temblor[1]);
    sal.save();
    sal.globalCompositeOperation = "lighter";
    sal.filter = "blur(8px)";
    sal.drawImage(this.capa, 0, 0, this.ancho, this.alto);
    sal.filter = "none";
    sal.drawImage(this.capa, 0, 0, this.ancho, this.alto);
    sal.restore();
    if (this.destello > 0) {
      sal.fillStyle = `rgba(255,255,255,${this.destello})`;
      sal.fillRect(0, 0, this.ancho, this.alto);
    }
  }
}

/** Para "manos visibles" y "cabeza visible": dibuja (en coordenadas de la máscara) las manos y
 *  las cabezas, que luego se quitan de la silueta invisible. */
export function dibujarConservar(ctx, w, h, manos, cabezas) {
  ctx.fillStyle = "#fff";
  for (const m of manos) {   // la envolvente de los 21 puntos, un poco ampliada
    const cx = m.centro[0] * w, cy = m.centro[1] * h;
    ctx.beginPath();
    const orden = envolvente(m.puntos.map(([x, y]) => [x * w, y * h]));
    orden.forEach(([x, y], i) => {
      const ax = cx + (x - cx) * 1.25, ay = cy + (y - cy) * 1.25;
      if (i === 0) ctx.moveTo(ax, ay); else ctx.lineTo(ax, ay);
    });
    ctx.closePath();
    ctx.fill();
  }
  for (const c of cabezas) {   // elipse alrededor de la cara, ampliada hacia arriba (pelo)
    ctx.beginPath();
    ctx.ellipse((c.x + c.ancho / 2) * w, (c.y + c.alto * 0.4) * h, Math.max(1, c.ancho * w * 0.85),
      Math.max(1, c.alto * h * 1.05), 0, 0, 2 * Math.PI);
    ctx.fill();
  }
}

/** Envolvente convexa de unos puntos (algoritmo de la cadena monótona). */
export function envolvente(puntos) {
  const p = puntos.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cruz = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const abajo = [], arriba = [];
  for (const q of p) { while (abajo.length >= 2 && cruz(abajo[abajo.length - 2], abajo[abajo.length - 1], q) <= 0) abajo.pop(); abajo.push(q); }
  for (const q of p.reverse()) { while (arriba.length >= 2 && cruz(arriba[arriba.length - 2], arriba[arriba.length - 1], q) <= 0) arriba.pop(); arriba.push(q); }
  return abajo.slice(0, -1).concat(arriba.slice(0, -1));
}
